import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getAuthToken, setAuthToken } from '../lib/api';
import { ActorIdentity, AppState, PresenceUser, Ticket } from '../types';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

function getSessionId(): string {
  const key = 'projecthub_session_id';
  let existing = sessionStorage.getItem(key);
  if (!existing) {
    existing = `sess-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, existing);
  }
  return existing;
}

function mergeTicketDelta(prev: AppState | null, updated: Ticket): AppState | null {
  if (!prev) return prev;
  const idx = prev.tickets.findIndex((t) => t.id === updated.id);
  const nextTickets =
    idx >= 0
      ? prev.tickets.map((t, i) => (i === idx ? updated : t))
      : [updated, ...prev.tickets];
  return {
    ...prev,
    meta: { ...prev.meta, revision: (prev.meta.revision || 1) + 1 },
    tickets: nextTickets,
  };
}

export function usePortalStore(authenticatedActorId: string | null) {
  const [state, setState] = useState<AppState | null>(null);
  const [publicThemeId, setPublicThemeId] = useState<string>('sgn-royal');
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'reconnecting' | 'idle'>('idle');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lastSyncedTicketId, setLastSyncedTicketId] = useState<string | null>(null);

  const sessionIdRef = useRef<string>(getSessionId());
  const wsRef = useRef<WebSocket | null>(null);
  const presencePayloadRef = useRef<{
    actor: ActorIdentity;
    activeTicketId: string | null;
    activeView: string;
  } | null>(null);

  const pushToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const sendPresence = useCallback(
    (actor: ActorIdentity, activeTicketId: string | null, activeView: string) => {
      presencePayloadRef.current = { actor, activeTicketId, activeView };
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'presence',
            payload: {
              sessionId: sessionIdRef.current,
              activeTicketId,
              activeView,
            },
          })
        );
      }
    },
    []
  );

  // Load safe non-sensitive public branding on initial unauthenticated render
  useEffect(() => {
    api
      .getPublicConfig()
      .then((cfg) => {
        if (cfg?.themeId) setPublicThemeId(cfg.themeId);
      })
      .catch(() => {});
  }, []);

  // Only fetch state & open authenticated WebSocket when signed in (SEC-01)
  useEffect(() => {
    const token = getAuthToken();
    if (!authenticatedActorId || !token) {
      setState(null);
      setPresence([]);
      setConnection('idle');
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | undefined;
    let pulseTimer: number | undefined;
    let attempt = 0;

    setConnection('connecting');
    api
      .getState()
      .then((res) => {
        if (!cancelled && res.state) {
          setState(res.state);
        }
      })
      .catch(() => {});

    function connect() {
      if (cancelled) return;
      const latestToken = getAuthToken();
      if (!latestToken) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        // First-message token auth (N-15): never transmit JWT in URL query string
        ws.send(JSON.stringify({ type: 'auth', token: latestToken }));
        setConnection('connected');
        if (presencePayloadRef.current) {
          const { actor, activeTicketId, activeView } = presencePayloadRef.current;
          sendPresence(actor, activeTicketId, activeView);
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'session:revoked') {
            setAuthToken(null);
            window.dispatchEvent(
              new CustomEvent('spoc:unauthorized', { detail: msg.reason || 'Your session was revoked.' })
            );
            return;
          }
          if (msg.type === 'state:sync' && msg.payload?.state) {
            setState(msg.payload.state);
            if (Array.isArray(msg.payload.presence)) {
              setPresence(msg.payload.presence);
            }
          } else if (msg.type === 'ticket:delta' && msg.payload?.ticket) {
            setState((prev) => mergeTicketDelta(prev, msg.payload.ticket as Ticket));
            if (msg.payload.updatedTicketId) {
              setLastSyncedTicketId(msg.payload.updatedTicketId);
              if (pulseTimer) window.clearTimeout(pulseTimer);
              pulseTimer = window.setTimeout(() => setLastSyncedTicketId(null), 1800);
            }
          } else if (msg.type === 'presence:update' && Array.isArray(msg.payload?.users)) {
            setPresence(msg.payload.users);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = (ev) => {
        if (cancelled) return;
        if (ev.code === 1008) {
          setAuthToken(null);
          window.dispatchEvent(
            new CustomEvent('spoc:unauthorized', { detail: ev.reason || 'Session ended.' })
          );
          return;
        }
        setConnection('reconnecting');
        const delay = Math.min(5000, 500 * Math.pow(1.6, attempt++));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pulseTimer) window.clearTimeout(pulseTimer);
      wsRef.current?.close();
    };
  }, [authenticatedActorId, sendPresence]);

  const runAction = useCallback(
    async <T extends { state?: AppState; ticket?: Ticket }>(
      fn: () => Promise<T>,
      successMsg?: string
    ): Promise<T | null> => {
      try {
        const res = await fn();
        if (res.state) {
          setState(res.state);
        } else if (res.ticket) {
          setState((prev) => mergeTicketDelta(prev, res.ticket as Ticket));
        }
        if (successMsg) pushToast(successMsg, 'success');
        return res;
      } catch (err) {
        const error = err as Error & { status?: number; latest?: Ticket };
        if (error.status === 409) {
          if (error.latest) {
            setState((prev) => mergeTicketDelta(prev, error.latest as Ticket));
          } else {
            api.getState().then((s) => setState(s.state)).catch(() => {});
          }
        }
        pushToast(error.message || 'Operation failed', 'error');
        return null;
      }
    },
    [pushToast]
  );

  return {
    state,
    setState,
    publicThemeId,
    presence,
    connection,
    sessionId: sessionIdRef.current,
    lastSyncedTicketId,
    toasts,
    pushToast,
    sendPresence,
    runAction,
  };
}
