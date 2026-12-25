'use strict';

const AppError = require('../utils/AppError');

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const REMEMBER_ME_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;
const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000;

function sanitizeReturnUrl(raw) {
  if (typeof raw !== 'string') {
    return '/';
  }
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    trimmed.startsWith('/login') ||
    trimmed.startsWith('/register')
  ) {
    return '/';
  }
  return trimmed;
}

function isSessionExpired(session) {
  if (!session || !session.adminId || !session.createdAt || !session.lastActivityAt) {
    return true;
  }
  const now = Date.now();
  const maxAbsolute = session.rememberMe ? REMEMBER_ME_TIMEOUT_MS : ABSOLUTE_TIMEOUT_MS;
  const maxIdle = session.rememberMe ? REMEMBER_ME_TIMEOUT_MS : IDLE_TIMEOUT_MS;
  if (now - session.createdAt > maxAbsolute) {
    return true;
  }
  if (now - session.lastActivityAt > maxIdle) {
    return true;
  }
  return false;
}

function destroyExpiredSession(req, res, callback) {
  res.clearCookie('dc.sid');
  if (req.session && typeof req.session.destroy === 'function') {
    return req.session.destroy(() => callback());
  }
  return callback();
}

function requireAuthPage(req, res, next) {
  if (!req.session || !req.session.adminId) {
    const returnTo = req.method === 'GET' ? sanitizeReturnUrl(req.originalUrl) : '/';
    const target = returnTo !== '/' ? `/login?next=${encodeURIComponent(returnTo)}` : '/login';
    return res.redirect(target);
  }

  if (isSessionExpired(req.session)) {
    return destroyExpiredSession(req, res, () => res.redirect('/login'));
  }

  req.session.lastActivityAt = Date.now();
  res.locals.currentAdmin = {
    id: req.session.adminId,
    name: req.session.adminName || 'User',
    email: req.session.adminEmail || '',
    role: req.session.userRole || 'user',
  };
  return next();
}

function requireAuthApi(req, res, next) {
  if (!req.session || !req.session.adminId) {
    return next(new AppError('UNAUTHENTICATED', 401, 'Authentication required'));
  }

  if (isSessionExpired(req.session)) {
    return destroyExpiredSession(req, res, () =>
      next(new AppError('SESSION_EXPIRED', 401, 'Session expired'))
    );
  }

  req.session.lastActivityAt = Date.now();
  req.adminId = req.session.adminId;
  req.userRole = req.session.userRole || 'user';
  return next();
}

function requireGuestPage(req, res, next) {
  if (req.session && req.session.adminId && !isSessionExpired(req.session)) {
    return res.redirect('/');
  }
  return next();
}

function requireRole(role) {
  return function checkRole(req, _res, next) {
    const currentRole = req.userRole || (req.session && req.session.userRole);
    if (currentRole !== role) {
      return next(new AppError('FORBIDDEN', 403, 'Insufficient permissions'));
    }
    return next();
  };
}

module.exports = {
  requireAuthPage,
  requireAuthApi,
  requireGuestPage,
  requireRole,
  sanitizeReturnUrl,
  isSessionExpired,
  IDLE_TIMEOUT_MS,
  REMEMBER_ME_TIMEOUT_MS,
  ABSOLUTE_TIMEOUT_MS,
};
