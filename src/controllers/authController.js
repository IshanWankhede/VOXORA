'use strict';

const authService = require('../services/authService');
const auditService = require('../services/auditService');
const { generateToken } = require('../middleware/csrf');
const { SESSION_COOKIE_NAME } = require('../middleware/session');
const { sanitizeReturnUrl, REMEMBER_ME_TIMEOUT_MS } = require('../middleware/requireAuth');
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

async function establishSession(req, user, { rememberMe = false } = {}) {
  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) {
        return reject(err);
      }
      return resolve();
    });
  });

  const now = Date.now();
  req.session.adminId = user.id;
  req.session.adminName = user.name;
  req.session.adminEmail = user.email;
  req.session.userRole = user.role || 'user';
  req.session.createdAt = now;
  req.session.lastActivityAt = now;
  if (rememberMe) {
    req.session.rememberMe = true;
    req.session.cookie.maxAge = REMEMBER_ME_TIMEOUT_MS;
  }

  const csrfToken = generateToken(req, true);

  await new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) {
        return reject(err);
      }
      return resolve();
    });
  });

  return csrfToken;
}

async function register(req, res) {
  const { name, email, password, confirmPassword, acceptTerms } = req.body;

  const user = await authService.registerUser({
    name,
    email,
    password,
    confirmPassword,
    acceptTerms,
  });

  const csrfToken = await establishSession(req, user);

  await auditService.recordAudit({
    actorId: user.id,
    action: 'auth.register',
    targetType: 'Admin',
    targetId: user.id,
    ip: req.ip,
    meta: { role: user.role },
  });

  return res.status(201).json({
    data: {
      user,
      admin: user,
      csrfToken,
      redirectTo: '/?welcome=1',
    },
    meta: {
      requestId: req.id,
    },
  });
}

async function login(req, res) {
  const { email, password, rememberMe, next: rawNext } = req.body;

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

  const csrfToken = await establishSession(req, admin, { rememberMe: Boolean(rememberMe) });
  const redirectTo = sanitizeReturnUrl(rawNext);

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
      user: admin,
      csrfToken,
      redirectTo,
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

async function updateProfile(req, res) {
  const user = await authService.updateProfile({
    userId: req.adminId,
    name: req.body.name,
  });

  if (req.session) {
    req.session.adminName = user.name;
  }

  await auditService.recordAudit({
    actorId: req.adminId,
    action: 'auth.profile.update',
    targetType: 'Admin',
    targetId: String(req.adminId),
    ip: req.ip,
  });

  return res.status(200).json({
    data: user,
    meta: {
      requestId: req.id,
    },
  });
}

async function updateProfileForm(req, res) {
  const userId = req.session.adminId;
  const user = await authService.updateProfile({
    userId,
    name: req.body.name,
  });

  req.session.adminName = user.name;

  await auditService.recordAudit({
    actorId: userId,
    action: 'auth.profile.update',
    targetType: 'Admin',
    targetId: String(userId),
    ip: req.ip,
  });

  return res.redirect(302, '/settings?status=profile_updated');
}

async function changePassword(req, res) {
  const currentPassword = req.body.current;
  const newPassword = req.body.new;
  const confirmPassword = req.body.confirm;
  const adminId = req.session.adminId;

  if (typeof confirmPassword === 'string' && confirmPassword !== newPassword) {
    throw new AppError('VALIDATION_ERROR', 400, 'New password and confirmation do not match');
  }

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
  register,
  login,
  logout,
  me,
  updateProfile,
  updateProfileForm,
  changePassword,
};
