import express from 'express';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { parseMultipartBuffer } from '../utils/multipart.js';
import { normalizeDbError } from '../utils/rules.js';

function handle(fn) {
  return async (req, res) => {
    try {
      const result = await fn(req, res);
      if (result !== undefined && !res.headersSent) {
        res.json(result);
      }
    } catch (err) {
      const mapped = normalizeDbError(err);
      const status = err?.status || mapped?.status || 500;
      const msg = mapped?.message || (status >= 500 ? 'Internal server error.' : err?.message || 'Request failed.');
      if (status >= 500) {
        console.error(`[SPoC API ERROR] ${req.method} ${req.originalUrl}:`, err);
      }
      if (!res.headersSent) {
        res.status(status).json({
          error: msg,
          latest: err?.latest || undefined,
        });
      }
    }
  };
}

export function createApiRouter(repo, realtime) {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(repo);

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      database: 'sqlite',
      online: realtime.getOnlineCount(),
    });
  });

  router.get('/public/config', (_req, res) => {
    res.json(repo.getPublicConfig());
  });

  router.post(
    '/auth/login',
    handle(async (req) => {
      const ip = req.ip || req.socket?.remoteAddress || 'local';
      const { actor, token } = await repo.loginAsync(req.body, ip);
      const state = actor.mustChangePassword ? null : repo.getState(actor);
      return { actor, token, state };
    })
  );

  router.post(
    '/auth/forgot-password',
    handle((req) => {
      const result = repo.requestPasswordReset(req.body);
      realtime.broadcastState('Password reset request logged');
      return result;
    })
  );

  // All data endpoints strictly require valid active session token (SEC-01, SEC-05)
  router.use(requireAuth);

  router.get(
    '/auth/me',
    handle((req) => ({ actor: req.actor }))
  );

  router.post(
    '/auth/change-password',
    handle(async (req) => repo.changePasswordAsync(req.actor, req.body))
  );

  router.get('/state', (req, res) => {
    res.json({ state: repo.getState(req.actor), presence: realtime.getPresenceList() });
  });

  router.get(
    '/tickets',
    handle((req) => repo.listTicketsPaginated(req.actor, req.query))
  );

  router.get(
    '/reports/director',
    requireRole('Director', 'Admin', 'Manager'),
    handle(() => repo.getDirectorAnalytics())
  );

  router.post(
    '/tickets',
    requireRole('Manager', 'Client'),
    handle((req) => {
      const ticket = repo.createTicket(req.body, req.actor);
      if (ticket) realtime.broadcastTicketDelta(ticket.id, `${req.actor.name} raised ${ticket.id}`);
      return { ticket };
    })
  );

  router.patch(
    '/tickets/:id',
    requireRole('Manager', 'Employee', 'Client'),
    handle((req) => {
      const ticket = repo.updateTicket(req.params.id, req.body, req.actor);
      if (ticket) realtime.broadcastTicketDelta(ticket.id, `${req.actor.name} updated ${ticket.id}`);
      return { ticket };
    })
  );

  router.post(
    '/tickets/:id/comments',
    requireRole('Manager', 'Employee', 'Client'),
    handle((req) => {
      const ticket = repo.addComment(req.params.id, req.body, req.actor);
      if (ticket) realtime.broadcastTicketDelta(ticket.id, `${req.actor.name} commented on ${ticket.id}`);
      return { ticket };
    })
  );

  router.post(
    '/tickets/:id/attachments',
    requireRole('Manager', 'Employee', 'Client'),
    express.raw({ type: 'multipart/form-data', limit: '6mb' }),
    handle((req) => {
      let payload = req.body;
      let fileBuffer = null;

      if (Buffer.isBuffer(req.body)) {
        const parsed = parseMultipartBuffer(req.body, req.headers['content-type']);
        if (!parsed || parsed.files.length === 0) {
          throw { status: 400, message: 'No file found in upload request.' };
        }
        const f = parsed.files[0];
        payload = {
          category: parsed.fields.category || 'General',
          fileName: f.fileName,
          mimeType: f.mimeType,
        };
        fileBuffer = f.buffer;
      }

      const ticket = repo.addAttachment(req.params.id, payload, req.actor, fileBuffer);
      if (ticket) realtime.broadcastTicketDelta(ticket.id, `${req.actor.name} attached document on ${ticket.id}`);
      return { ticket };
    })
  );

  router.get(
    '/tickets/:id/attachments/:attId/download',
    handle((req, res) => {
      const { attachment, filePath } = repo.getAttachmentRecord(req.params.id, req.params.attId, req.actor);
      res.setHeader('Content-Type', attachment.mime_type || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${attachment.file_name.replace(/"/g, '')}"`
      );
      res.sendFile(filePath);
    })
  );

  router.post(
    '/tickets/:id/hours',
    requireRole('Manager', 'Employee'),
    handle((req) => {
      const ticket = repo.logHours(req.params.id, req.body, req.actor);
      if (ticket) realtime.broadcastTicketDelta(ticket.id, `${req.actor.name} logged effort on ${ticket.id}`);
      return { ticket };
    })
  );

  router.post(
    '/tickets/:id/rating',
    requireRole('Client'),
    handle((req) => {
      const ticket = repo.rateConsultant(req.params.id, req.body, req.actor);
      if (ticket) realtime.broadcastTicketDelta(ticket.id, `${req.actor.name} rated consultant on ${ticket.id}`);
      return { ticket };
    })
  );

  router.post(
    '/users',
    requireRole('Admin'),
    handle((req) => {
      const { user, temporaryPassword } = repo.createUser(req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} created user ${user.name}`);
      return { user, temporaryPassword, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/users/:id',
    requireRole('Admin'),
    handle((req) => {
      const user = repo.updateUser(req.params.id, req.body, req.actor);
      if (req.body?.active === false) {
        realtime.disconnectActor(user.role, user.id);
      }
      realtime.broadcastState(`${req.actor.name} updated user ${user.name}`);
      return { user, state: repo.getState(req.actor) };
    })
  );

  router.post(
    '/users/:id/reset-password',
    requireRole('Admin'),
    handle((req) => {
      const { user, temporaryPassword } = repo.resetUserPassword(req.params.id, req.actor);
      realtime.broadcastState(`One-time password generated for ${user.name}`);
      return { user, temporaryPassword, state: repo.getState(req.actor) };
    })
  );

  router.post(
    '/clients',
    requireRole('Admin'),
    handle((req) => {
      const { client, temporaryPassword } = repo.createClient(req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} onboarded ${client.company}`);
      return { client, temporaryPassword, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/clients/:id',
    requireRole('Admin'),
    handle((req) => {
      const client = repo.updateClient(req.params.id, req.body, req.actor);
      if (req.body?.active === false) {
        realtime.disconnectActor('Client', client.id);
      }
      realtime.broadcastState(`${req.actor.name} updated client ${client.company}`);
      return { client, state: repo.getState(req.actor) };
    })
  );

  router.post(
    '/clients/:id/reset-password',
    requireRole('Admin'),
    handle((req) => {
      const { client, temporaryPassword } = repo.resetClientPassword(req.params.id, req.actor);
      realtime.broadcastState(`One-time password generated for ${client.company}`);
      return { client, temporaryPassword, state: repo.getState(req.actor) };
    })
  );

  router.post(
    '/projects',
    requireRole('Admin', 'Manager'),
    handle((req) => {
      const project = repo.createProject(req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} created project ${project.name}`);
      return { project, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/projects/:id',
    requireRole('Admin', 'Manager'),
    handle((req) => {
      const project = repo.updateProject(req.params.id, req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} updated project ${project.name}`);
      return { project, state: repo.getState(req.actor) };
    })
  );

  router.post(
    '/allocations',
    requireRole('Admin', 'Manager'),
    handle((req) => {
      const allocation = repo.createAllocationRequest(req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} submitted allocation request ${allocation.id}`);
      return { allocation, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/allocations/:id',
    requireRole('Admin', 'Manager'),
    handle((req) => {
      const allocation = repo.resolveAllocationRequest(req.params.id, req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} marked allocation ${allocation.id} ${allocation.status}`);
      return { allocation, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/settings',
    requireRole('Admin'),
    handle((req) => {
      const settings = repo.updateSettings(req.body, req.actor);
      realtime.broadcastState('Portal configuration updated');
      return { settings, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/services/:id',
    requireRole('Admin'),
    handle((req) => {
      const service = repo.updateServiceConfig(req.params.id, req.body, req.actor);
      realtime.broadcastState('Service Matrix updated');
      return { service, state: repo.getState(req.actor) };
    })
  );

  router.post(
    '/roles',
    requireRole('Admin'),
    handle((req) => {
      const roleDef = repo.createRole(req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} created role ${roleDef.name}`);
      return { role: roleDef, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    '/roles/:id',
    requireRole('Admin'),
    handle((req) => {
      const roleDef = repo.updateRole(req.params.id, req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} updated role ${roleDef.name}`);
      return { role: roleDef, state: repo.getState(req.actor) };
    })
  );

  router.post(
    ['/travels', '/travel-requests'],
    requireRole('Employee', 'Manager'),
    handle((req) => {
      const travel = repo.createTravelRequest(req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} submitted travel request ${travel.id}`);
      return { travel, travelRequest: travel, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    ['/travels/:id', '/travel-requests/:id'],
    requireRole('Admin', 'Manager'),
    handle((req) => {
      const travel = repo.resolveTravelRequest(req.params.id, req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} ${travel.status.toLowerCase()} travel ${travel.id}`);
      return { travel, travelRequest: travel, state: repo.getState(req.actor) };
    })
  );

  router.post(
    ['/sos', '/sos-requests'],
    requireRole('Employee', 'Manager'),
    handle((req) => {
      const sos = repo.createSosRequest(req.body, req.actor);
      realtime.broadcastState(`SOS ${sos.id} raised (${sos.category})`);
      return { sos, sosRequest: sos, state: repo.getState(req.actor) };
    })
  );

  router.patch(
    ['/sos/:id', '/sos-requests/:id'],
    requireRole('Admin', 'Manager'),
    handle((req) => {
      const sos = repo.resolveSosRequest(req.params.id, req.body, req.actor);
      realtime.broadcastState(`${req.actor.name} marked SOS ${sos.id} ${sos.status}`);
      return { sos, sosRequest: sos, state: repo.getState(req.actor) };
    })
  );

  router.post(
    ['/reset', '/reset-demo'],
    requireRole('Admin'),
    handle((req) => {
      if (process.env.NODE_ENV === 'production' && process.env.SPOC_ALLOW_RESET !== '1') {
        throw { status: 403, message: 'Workspace reset is disabled in production mode.' };
      }
      const { state, backupFile } = repo.resetWorkspace(req.body, req.actor);
      realtime.broadcastState('Workspace reset to clean Admin state');
      return { state, backupFile };
    })
  );

  return router;
}
