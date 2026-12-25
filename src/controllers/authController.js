'use strict';

const authService = require('../services/authService');
const auditService = require('../services/auditService');
const { generateToken } = require('../middleware/csrf');
const { SESSION_COOKIE_NAME } = require('../middleware/session');
const AppError = require('../utils/AppError');

function getCsrf(req, res) {
  if (!req.session) {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Session store unavailable');
  }
  const csrfToken = generateToken(req);
  return res.status(200).json({
    data: { csrfToken },
    meta: { requestId: req.id },
  });
}

async function login(req, res) {
  const { email, password } = req.body;

  let admin;
  try {
    admin = await authService.authenticate({ email, password });
  } catch (err) {
    await auditService.recordAudit({
      action: err && err.code === 'ACCOUNT_LOCKED' ? 'auth.login.locked' : 'auth.login.failed',
      targetType: 'Admin',
      ip: req.ip,
      meta: { code: err && err.code ? err.code : 'UNKNOWN' },
    });
    throw err;
  }

  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) {
        return reject(err);
      }
      return resolve();
    });
  });

  const now = Date.now();
  req.session.adminId = admin.id;
  req.session.adminName = admin.name;
  req.session.adminEmail = admin.email;
  req.session.createdAt = now;
  req.session.lastActivityAt = now;

  const csrfToken = generateToken(req, true);

  await new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) {
        return reject(err);
      }
      return resolve();
    });
  });

  await auditService.recordAudit({
    actorId: admin.id,
    action: 'auth.login.success',
    targetType: 'Admin',
    targetId: admin.id,
    ip: req.ip,
  });

  return res.status(200).json({
    data: {
      admin,
      csrfToken,
    },
    meta: {
      requestId: req.id,
    },
  });
}

async function logout(req, res) {
  const adminId = req.session ? req.session.adminId : undefined;

  if (req.session) {
    await new Promise((resolve, reject) => {
      req.session.destroy((err) => {
        if (err) {
          return reject(err);
        }
        return resolve();
      });
    });
  }

  res.clearCookie(SESSION_COOKIE_NAME);

  await auditService.recordAudit({
    actorId: adminId,
    action: 'auth.logout',
    targetType: 'Admin',
    targetId: adminId ? String(adminId) : undefined,
    ip: req.ip,
  });

  return res.status(204).end();
}

async function me(req, res) {
  const admin = await authService.getAdminById(req.adminId);
  return res.status(200).json({
    data: admin,
    meta: {
      requestId: req.id,
    },
  });
}

async function changePassword(req, res) {
  const currentPassword = req.body.current;
  const newPassword = req.body.new;
  const adminId = req.session.adminId;

  const result = await authService.changePassword({
    adminId,
    currentPassword,
    newPassword,
    currentSessionId: req.sessionID,
  });

  await auditService.recordAudit({
    actorId: adminId,
    action: 'auth.password.change',
    targetType: 'Admin',
    targetId: String(adminId),
    ip: req.ip,
    meta: { revokedSessions: result.revokedSessions },
  });

  return res.redirect(302, '/settings?status=password_updated');
}

module.exports = {
  getCsrf,
  login,
  logout,
  me,
  changePassword,
};
