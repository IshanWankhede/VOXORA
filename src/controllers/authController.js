'use strict';

const authService = require('../services/authService');
const auditService = require('../services/auditService');
const otpService = require('../services/otpService');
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

  async function requestRegistrationOtp(req, res) {
    if (!emailService.isConfigured()) {
      throw new AppError(
        'EMAIL_UNAVAILABLE',
        503,
        'Transactional email service is not configured'
      );
    }

    const email = otpService.validateEmailOrThrow(req.body.email);
    const exists = await authService.emailExists(email);

    if (exists) {
      if (req.session) {
        delete req.session.pendingOtpEmail;
        delete req.session.verifiedEmail;
      }
      await auditService.recordAudit({
        action: 'auth.otp.request_existing',
        targetType: 'Admin',
        ip: req.ip,
      });
      throw new AppError(
        'ACCOUNT_EXISTS',
        409,
        'An account with this email already exists. Please log in instead.'
      );
    }

    if (req.session) {
      req.session.pendingOtpEmail = email;
      delete req.session.verifiedEmail;
    }

    const issued = await otpService.issueOtp(email, { purpose: 'registration' });
    const tpl = emailTemplates.buildOtpVerificationEmail({
      otp: issued.otp,
      expiresMinutes: Math.round(issued.expiresInSeconds / 60),
    });

    try {
      await emailService.sendEmail({
        to: issued.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
      });
    } catch (err) {
      await otpService.clearOtp(issued.email, 'registration');
      throw err;
    }

    await auditService.recordAudit({
      action: 'auth.otp.sent',
      targetType: 'EmailOtp',
      ip: req.ip,
    });

    return res.status(200).json({
      data: {
        maskedEmail: issued.maskedEmail,
        expiresInSeconds: issued.expiresInSeconds,
        cooldownSeconds: issued.cooldownSeconds,
        message: 'If this email is eligible, a 6-digit verification code has been sent.',
      },
      meta: { requestId: req.id },
    });
  }

  async function verifyRegistrationOtp(req, res) {
    const email = otpService.validateEmailOrThrow(req.body.email);
    const result = await otpService.verifyOtp(email, req.body.otp, {
      purpose: 'registration',
    });

    if (req.session) {
      req.session.verifiedEmail = result.email;
      req.session.pendingOtpEmail = result.email;
    }

    await auditService.recordAudit({
      action: 'auth.otp.verified',
      targetType: 'EmailOtp',
      ip: req.ip,
    });

    return res.status(200).json({
      data: {
        verified: true,
        email: result.email,
      },
      meta: { requestId: req.id },
    });
  }

  async function changeRegistrationEmail(req, res) {
    const prevEmail =
      (req.session && (req.session.pendingOtpEmail || req.session.verifiedEmail)) ||
      (req.body && req.body.email);
    if (prevEmail) {
      await otpService.clearOtp(prevEmail, 'registration').catch(() => {});
    }
    if (req.session) {
      delete req.session.pendingOtpEmail;
      delete req.session.verifiedEmail;
    }
    return res.status(200).json({
      data: { cleared: true },
      meta: { requestId: req.id },
    });
  }

  async function register(req, res) {
    const { name, email, password, confirmPassword, acceptTerms } = req.body;
    const normalizedEmail = otpService.normalizeEmail(email);
    const emailRequired = emailService.isConfigured();
    let isEmailVerified = !emailRequired;

    if (emailRequired) {
      const consumed = await otpService.consumeVerifiedEmail(normalizedEmail, 'registration');
      const sessionMatched =
        !req.session ||
        !req.session.verifiedEmail ||
        req.session.verifiedEmail === normalizedEmail;
      if (!consumed || !sessionMatched) {
        throw new AppError(
          'EMAIL_NOT_VERIFIED',
          403,
          'Please verify your email address with the 6-digit code first.'
        );
      }
      isEmailVerified = true;
    }

    const user = await authService.registerUser({
      name,
      email: normalizedEmail,
      password,
      confirmPassword,
      acceptTerms,
      isEmailVerified,
    });

    if (req.session) {
      delete req.session.pendingOtpEmail;
      delete req.session.verifiedEmail;
    }

    const csrfToken = await establishSession(req, user);

    if (emailRequired && user.isEmailVerified) {
      try {
        const tpl = emailTemplates.buildWelcomeEmail({
          name: user.name,
          dashboardUrl: `${baseUrl}/`,
        });
        await emailService.sendEmail({
          to: user.email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch {
        // Welcome email failure must not block registration
      }
    }

    await auditService.recordAudit({
      actorId: user.id,
      action: 'auth.register',
      targetType: 'Admin',
      targetId: user.id,
      ip: req.ip,
      meta: { role: user.role, isEmailVerified: user.isEmailVerified },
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

  async function resendVerification(req, res) {
    if (!emailService.isConfigured()) {
      throw new AppError(
        'EMAIL_UNAVAILABLE',
        503,
        'Transactional email service is not configured'
      );
    }

    const user = await authService.getAdminById(req.adminId);
    if (user.isEmailVerified) {
      return res.status(200).json({
        data: { sent: false, alreadyVerified: true },
        meta: { requestId: req.id },
      });
    }

    const issued = await otpService.issueOtp(user.email);
    const tpl = emailTemplates.buildOtpVerificationEmail({
      otp: issued.otp,
      expiresMinutes: Math.round(issued.expiresInSeconds / 60),
    });

    try {
      await emailService.sendEmail({
        to: issued.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
      });
    } catch (err) {
      await otpService.clearOtp(issued.email, 'registration');
      throw err;
    }

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'auth.verify_email.resend_otp',
      targetType: 'Admin',
      targetId: String(req.adminId),
      ip: req.ip,
    });

    return res.status(200).json({
      data: {
        sent: true,
        alreadyVerified: false,
        maskedEmail: issued.maskedEmail,
        cooldownSeconds: issued.cooldownSeconds,
      },
      meta: {
        requestId: req.id,
      },
    });
  }

  async function confirmVerificationOtp(req, res) {
    const user = await authService.getAdminById(req.adminId);
    if (user.isEmailVerified) {
      return res.status(200).json({
        data: { verified: true, user },
        meta: { requestId: req.id },
      });
    }

    await otpService.verifyOtp(user.email, req.body.otp);
    await otpService.consumeVerifiedEmail(user.email);
    const updatedUser = await authService.markEmailVerifiedByEmail(user.email);

    if (req.session) {
      req.session.isEmailVerified = true;
    }

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'auth.verify_email.confirmed_otp',
      targetType: 'Admin',
      targetId: String(req.adminId),
      ip: req.ip,
    });

    return res.status(200).json({
      data: {
        verified: true,
        user: updatedUser,
      },
      meta: { requestId: req.id },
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

  async function requestPasswordResetOtp(req, res) {
    if (!emailService.isConfigured()) {
      throw new AppError(
        'EMAIL_UNAVAILABLE',
        503,
        'Password reset emails are not available because no email provider is configured'
      );
    }

    const email = otpService.validateEmailOrThrow(req.body.email);
    const exists = await authService.emailExists(email);
    const maskedEmail = otpService.maskEmail(email);

    if (req.session) {
      req.session.pendingResetEmail = email;
      delete req.session.passwordResetGrant;
    }

    if (exists) {
      const issued = await otpService.issueOtp(email, { purpose: 'password_reset' });
      const tpl = emailTemplates.buildPasswordResetOtpEmail({
        otp: issued.otp,
        expiresMinutes: Math.round(issued.expiresInSeconds / 60),
      });

      try {
        await emailService.sendEmail({
          to: issued.email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch (err) {
        await otpService.clearOtp(issued.email, 'password_reset');
        throw err;
      }

      await auditService.recordAudit({
        action: 'auth.password_reset.otp_sent',
        targetType: 'EmailOtp',
        ip: req.ip,
      });
    }

    // Generic response regardless of whether account exists (anti-enumeration)
    return res.status(200).json({
      data: {
        maskedEmail,
        expiresInSeconds: Math.round(otpService.OTP_TTL_MS / 1000),
        cooldownSeconds: Math.round(otpService.RESEND_COOLDOWN_MS / 1000),
        message: 'If an account with that email exists, a 6-digit reset code has been sent.',
      },
      meta: { requestId: req.id },
    });
  }

  async function verifyPasswordResetOtp(req, res) {
    const email = otpService.validateEmailOrThrow(req.body.email);
    const result = await otpService.verifyOtp(email, req.body.otp, {
      purpose: 'password_reset',
    });

    if (req.session) {
      req.session.pendingResetEmail = result.email;
      req.session.passwordResetGrant = {
        email: result.email,
        grant: result.resetGrant,
      };
    }

    await auditService.recordAudit({
      action: 'auth.password_reset.otp_verified',
      targetType: 'EmailOtp',
      ip: req.ip,
    });

    return res.status(200).json({
      data: {
        verified: true,
        email: result.email,
      },
      meta: { requestId: req.id },
    });
  }

  async function completePasswordResetOtp(req, res) {
    const sessionGrant = req.session && req.session.passwordResetGrant;
    const targetEmail = otpService.normalizeEmail(
      (sessionGrant && sessionGrant.email) || req.body.email
    );

    if (!sessionGrant || !sessionGrant.grant || sessionGrant.email !== targetEmail) {
      throw new AppError(
        'INVALID_RESET_GRANT',
        403,
        'Password reset session is invalid or expired. Please verify your code again.'
      );
    }

    const { newPassword, confirmPassword } = req.body;
    if (typeof newPassword !== 'string' || newPassword.length < authService.MIN_PASSWORD_LENGTH) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        `New password must be at least ${authService.MIN_PASSWORD_LENGTH} characters long`
      );
    }
    if (newPassword !== confirmPassword) {
      throw new AppError('VALIDATION_ERROR', 400, 'Passwords do not match');
    }

    const consumed = await otpService.consumePasswordResetGrant(targetEmail, sessionGrant.grant);
    if (!consumed) {
      if (req.session) {
        delete req.session.passwordResetGrant;
      }
      throw new AppError(
        'INVALID_RESET_GRANT',
        403,
        'Password reset authorization has expired or already been used.'
      );
    }

    const user = await authService.resetPasswordByEmail({
      email: targetEmail,
      newPassword: req.body.newPassword,
      confirmPassword: req.body.confirmPassword,
    });

    if (req.session) {
      delete req.session.passwordResetGrant;
      delete req.session.pendingResetEmail;
    }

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
        // Password is already reset; do not fail response if alert email fails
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
        redirectTo: '/login?reset=1',
      },
      meta: { requestId: req.id },
    });
  }

  async function changeResetEmail(req, res) {
    const prevEmail =
      (req.session &&
        (req.session.pendingResetEmail ||
          (req.session.passwordResetGrant && req.session.passwordResetGrant.email))) ||
      (req.body && req.body.email);
    if (prevEmail) {
      await otpService.clearOtp(prevEmail, 'password_reset').catch(() => {});
    }
    if (req.session) {
      delete req.session.pendingResetEmail;
      delete req.session.passwordResetGrant;
    }
    return res.status(200).json({
      data: { cleared: true },
      meta: { requestId: req.id },
    });
  }

  return {
    getCsrf,
    requestRegistrationOtp,
    verifyRegistrationOtp,
    changeRegistrationEmail,
    register,
    resendVerification,
    confirmVerificationOtp,
    forgotPassword,
    resetPassword,
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    completePasswordResetOtp,
    changeResetEmail,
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
