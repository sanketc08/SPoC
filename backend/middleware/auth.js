import { verifyToken } from '../utils/crypto.js';

export function createAuthMiddleware(repo) {
  return function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    const token = authHeader.slice(7).trim();
    const parsed = verifyToken(token);
    if (!parsed || !parsed.id || !parsed.role) {
      return res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
    }

    const liveActor = repo.getActiveActorFromToken(parsed);
    if (!liveActor) {
      return res.status(401).json({
        error: 'Session invalidated: account deactivated, suspended, or credentials changed.',
      });
    }

    if (
      liveActor.mustChangePassword &&
      req.path !== '/auth/change-password' &&
      req.path !== '/auth/me'
    ) {
      return res.status(403).json({
        error: 'Password update required before continuing.',
        code: 'MUST_CHANGE_PASSWORD',
      });
    }

    req.actor = liveActor;
    return next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.actor) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.actor.role)) {
      return res.status(403).json({
        error: `Access denied for role ${req.actor.role}. Required: ${roles.join(' / ')}.`,
      });
    }
    return next();
  };
}
