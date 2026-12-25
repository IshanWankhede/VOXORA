'use strict';

const AppError = require('../utils/AppError');

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000;

function isSessionExpired(session) {
  if (!session || !session.adminId || !session.createdAt || !session.lastActivityAt) {
    return true;
  }
  const now = Date.now();
  if (now - session.createdAt > ABSOLUTE_TIMEOUT_MS) {
    return true;
  }
  if (now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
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
    return res.redirect('/login');
  }

  if (isSessionExpired(req.session)) {
    return destroyExpiredSession(req, res, () => res.redirect('/login'));
  }

  req.session.lastActivityAt = Date.now();
  res.locals.currentAdmin = {
    id: req.session.adminId,
    name: req.session.adminName || 'Admin',
    email: req.session.adminEmail || '',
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
  return next();
}

module.exports = {
  requireAuthPage,
  requireAuthApi,
  isSessionExpired,
  IDLE_TIMEOUT_MS,
  ABSOLUTE_TIMEOUT_MS,
};
