'use strict';

const authService = require('../services/authService');
const auditService = require('../services/auditService');
const { defaultEmailService } = require('../services/emailService');
const emailTemplates = require('../services/emailTemplates');
const { env } = require('../config/env');
const { generateToken } = require('../middleware/csrf');
const { SESSION_COOKIE_NAME } = require('../middleware/session');
const { sanitizeReturnUrl, REMEMBER_ME_TIMEOUT_MS } = require('../middleware/requireAuth');
const AppError = require('../utils/AppError');

function createAuthController(options = {}) {
  const emailService = options.emailService || defaultEmailService;
  const baseUrl = (options.appBaseUrl || env.APP_BASE_URL || '').replace(/\/+$/, '');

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
    req.session.isEmailVerified = Boolean(user.isEmailVerified);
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

  async function sendVerificationEmailForUser(userId) {
    if (!emailService.isConfigured()) {
      return { sent: false, reason: 'EMAIL_UNAVAILABLE' };
    }
    const issued = await authService.issueEmailVerification(userId);
    if (issued.alreadyVerified) {
      return { sent: false, alreadyVerified: true };
    }
    const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(issued.rawToken)}`;
    const tpl = emailTemplates.buildVerificationEmail({
      name: issued.user.name,
      verifyUrl,
      expiresMinutes: issued.expiresMinutes,
    });
    await emailService.sendEmail({
      to: issued.user.email,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
    });
    return { sent: true };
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

    let verificationEmailSent = false;
    if (emailService.isConfigured()) {
      try {
        const result = await sendVerificationEmailForUser(user.id);
        verificationEmailSent = Boolean(result.sent);
      } catch {
        verificationEmailSent = false;
      }
    }

    await auditService.recordAudit({
      actorId: user.id,
      action: 'auth.register',
      targetType: 'Admin',
      targetId: user.id,
      ip: req.ip,
      meta: { role: user.role, verificationEmailSent },
    });

    return res.status(201).json({
      data: {
        user,
        admin: user,
        csrfToken,
        verificationEmailSent,
        redirectTo: '/?welcome=1',
      },
      meta: {
        requestId: req.id,
      },
    });
  }

  async function resendVerification(req, res) {
    if (!emailService.isConfigured()) {
      throw new AppError(
        'EMAIL_UNAVAILABLE',
        503,
        'Transactional email service is not configured'
      );
    }

    const result = await sendVerificationEmailForUser(req.adminId);

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'auth.verify_email.resend',
      targetType: 'Admin',
      targetId: String(req.adminId),
      ip: req.ip,
      meta: { sent: Boolean(result.sent) },
    });

    return res.status(200).json({
      data: {
        sent: Boolean(result.sent),
        alreadyVerified: Boolean(result.alreadyVerified),
      },
      meta: {
        requestId: req.id,
      },
    });
  }

  async function forgotPassword(req, res) {
    if (!emailService.isConfigured()) {
      throw new AppError(
        'EMAIL_UNAVAILABLE',
        503,
        'Password reset emails are not available because no email provider is configured'
      );
    }

    const { email } = req.body;
    const issued = await authService.requestPasswordReset(email);

    if (issued.found) {
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(issued.rawToken)}`;
      const tpl = emailTemplates.buildPasswordResetEmail({
        name: issued.user.name,
        resetUrl,
        expiresMinutes: issued.expiresMinutes,
      });
      await emailService.sendEmail({
        to: issued.user.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
      });

      await auditService.recordAudit({
        actorId: issued.user.id,
        action: 'auth.password_reset.requested',
        targetType: 'Admin',
        targetId: issued.user.id,
        ip: req.ip,
      });
    }

    // Generic response to prevent account enumeration
    return res.status(200).json({
      data: {
        message: 'If an account with that email exists, a password reset link has been sent.',
      },
      meta: {
        requestId: req.id,
      },
    });
  }

  async function resetPassword(req, res) {
    const { token, newPassword, confirmPassword } = req.body;

    const user = await authService.resetPasswordWithToken({
      rawToken: token,
      newPassword,
      confirmPassword,
    });

    if (emailService.isConfigured()) {
      try {
        const tpl = emailTemplates.buildPasswordChangedEmail({ name: user.name });
        await emailService.sendEmail({
          to: user.email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch {
        // Password is already reset; do not fail response if notification email fails
      }
    }

    await auditService.recordAudit({
      actorId: user.id,
      action: 'auth.password_reset.completed',
      targetType: 'Admin',
      targetId: user.id,
      ip: req.ip,
    });

    return res.status(200).json({
      data: {
        message: 'Your password has been reset. You can now sign in with your new password.',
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

    if (emailService.isConfigured() && result.admin) {
      try {
        const tpl = emailTemplates.buildPasswordChangedEmail({ name: result.admin.name });
        await emailService.sendEmail({
          to: result.admin.email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch {
        // Password already changed; ignore email notification error
      }
    }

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

  return {
    getCsrf,
    register,
    resendVerification,
    forgotPassword,
    resetPassword,
    login,
    logout,
    me,
    updateProfile,
    updateProfileForm,
    changePassword,
  };
}

const defaultController = createAuthController();

module.exports = {
  ...defaultController,
  createAuthController,
};
