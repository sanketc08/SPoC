import { WebSocketServer } from 'ws';
import { verifyToken } from '../utils/crypto.js';

export function createRealtimeHub(server, repo) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const presence = new Map();

  function getPresenceList() {
    return Array.from(presence.values());
  }

  function broadcastAll(type, payload) {
    const frame = JSON.stringify({ type, payload, ts: Date.now() });
    for (const client of wss.clients) {
      if (client.readyState === 1 && client.actor) {
        client.send(frame);
      }
    }
  }

  function broadcastPresence() {
    broadcastAll('presence:update', { users: getPresenceList() });
  }

  // Push lightweight per-ticket delta only to authorized connected sockets (PERF-01, PERF-03, SEC-01, N-06)
  function broadcastTicketDelta(ticketId, eventNote = null) {
    if (!ticketId) return;
    const ts = Date.now();
    for (const client of wss.clients) {
      if (client.readyState !== 1 || !client.actor) continue;
      try {
        const liveActor = repo.getActiveActorFromToken({ id: client.actor.id, role: client.actor.role, tv: client.actor.tv });
        if (!liveActor) {
          client.close(1008, 'Account inactive or revoked');
          continue;
        }
        const scopedTicket = repo.getTicketById(ticketId, liveActor);
        if (!scopedTicket) continue;
        client.send(
          JSON.stringify({
            type: 'ticket:delta',
            payload: {
              ticket: scopedTicket,
              eventNote,
              updatedTicketId: ticketId,
            },
            ts,
          })
        );
      } catch (err) {
        console.error('[SPoC WS] broadcastTicketDelta error:', err?.message || err);
      }
    }
  }

  // Push role- & org-scoped state when non-ticket entities change (projects/users/settings/allocations)
  function broadcastState(eventNote = null, updatedTicketId = null) {
    if (updatedTicketId) {
      broadcastTicketDelta(updatedTicketId, eventNote);
      return;
    }
    const ts = Date.now();
    for (const client of wss.clients) {
      if (client.readyState !== 1 || !client.actor) continue;
      try {
        const liveActor = repo.getActiveActorFromToken({ id: client.actor.id, role: client.actor.role, tv: client.actor.tv });
        if (!liveActor) {
          client.close(1008, 'Account inactive or revoked');
          continue;
        }
        client.send(
          JSON.stringify({
            type: 'state:sync',
            payload: {
              state: repo.getState(liveActor),
              eventNote,
            },
            ts,
          })
        );
      } catch (err) {
        console.error('[SPoC WS] broadcastState error:', err?.message || err);
      }
    }
  }

  // Immediately revoke active sockets when an account is suspended/deactivated (SEC-05)
  function disconnectActor(role, id) {
    for (const client of wss.clients) {
      if (!client.actor) continue;
      const matches =
        role === 'Client'
          ? client.actor.role === 'Client' && client.actor.id === id
          : client.actor.role !== 'Client' && client.actor.id === id;
      if (matches) {
        try {
          client.send(JSON.stringify({ type: 'session:revoked', reason: 'Account deactivated or suspended.' }));
        } catch {
          // Ignore send failure
        }
        client.close(1008, 'Account inactive or revoked');
      }
    }
  }

  wss.on('connection', (ws) => {
    // First-message token auth (N-15): reject query-string tokens so JWT never enters URL logs
    const authTimeout = setTimeout(() => {
      if (!ws.actor) {
        ws.close(1008, 'Authentication timeout on WebSocket connection');
      }
    }, 10000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (!ws.actor) {
          if (msg?.type !== 'auth' || !msg?.token) {
            clearTimeout(authTimeout);
            ws.close(1008, 'Authentication frame required for WebSocket connection');
            return;
          }
          const parsed = verifyToken(String(msg.token));
          const liveActor = parsed ? repo.getActiveActorFromToken(parsed) : null;
          clearTimeout(authTimeout);
          if (!liveActor || liveActor.mustChangePassword) {
            ws.close(1008, 'Authentication required for real-time WebSocket connection');
            return;
          }

          ws.actor = { ...liveActor, tv: parsed.tv ?? 1 };
          presence.set(ws, {
            sessionId: `ws-${Math.random().toString(36).slice(2, 10)}`,
            actorId: liveActor.id,
            actorName: liveActor.name,
            actorRole: liveActor.role,
            activeTicketId: null,
            activeView: `${liveActor.role} Workspace`,
            updatedAt: Date.now(),
          });

          ws.send(
            JSON.stringify({
              type: 'state:sync',
              payload: { state: repo.getState(liveActor), presence: getPresenceList() },
              ts: Date.now(),
            })
          );
          broadcastPresence();
          return;
        }

        if (msg.type === 'presence' && msg.payload) {
          // Presence identity is taken strictly from verified token, never client payload (SEC-08, NEG-13)
          const existing = presence.get(ws);
          presence.set(ws, {
            sessionId: String(msg.payload.sessionId || existing?.sessionId || 'ws'),
            actorId: ws.actor.id,
            actorName: ws.actor.name,
            actorRole: ws.actor.role,
            activeTicketId: msg.payload.activeTicketId ? String(msg.payload.activeTicketId) : null,
            activeView: String(msg.payload.activeView || 'Workspace').slice(0, 80),
            updatedAt: Date.now(),
          });
          broadcastPresence();
        }
      } catch {
        // Ignore malformed frame
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (presence.delete(ws)) {
        broadcastPresence();
      }
    });
  });

  return {
    getPresenceList,
    broadcastState,
    broadcastTicketDelta,
    broadcastPresence,
    disconnectActor,
    getOnlineCount: () => presence.size,
  };
}
