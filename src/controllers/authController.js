'use strict';

const authService = require('../services/authService');
const auditService = require('../services/auditService');
const otpService = require('../services/otpService');
const { defaultEmailService } = require('../services/emailService');
const emailTemplates = require('../services/emailTemplates');
const { env } = require('../config/env');
const { generateToken } = require('../middleware/csrf');
const { sanitizeReturnUrl } = require('../middleware/requireAuth');
const { parseCookies } = require('../utils/cookies');
const jwtService = require('../services/jwtService');
const AppError = require('../utils/AppError');

const LEGACY_SESSION_COOKIE_NAME = 'dc.sid';

function getOtpStateCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: 30 * 60 * 1000,
  };
}

function readOtpState(req) {
  const cookies = parseCookies(req);
  return jwtService.verifyOtpState(cookies[jwtService.OTP_STATE_COOKIE_NAME]);
}

function writeOtpState(res, patch) {
  const token = jwtService.signOtpState(patch);
  res.cookie(jwtService.OTP_STATE_COOKIE_NAME, token, getOtpStateCookieOptions());
}

function clearOtpState(res) {
  const opts = getOtpStateCookieOptions();
  delete opts.maxAge;
  res.clearCookie(jwtService.OTP_STATE_COOKIE_NAME, opts);
}

function createAuthController(options = {}) {
  const emailService = options.emailService || defaultEmailService;
  const baseUrl = (options.appBaseUrl || env.APP_BASE_URL || '').replace(/\/+$/, '');

  function getCsrf(req, res) {
    const csrfToken = generateToken(req, res, false);
    return res.status(200).json({
      data: { csrfToken },
      meta: { requestId: req.id },
    });
  }

  async function establishAuth(req, res, user, { rememberMe = false } = {}) {
    const tokens = await jwtService.issueAuthTokens({
      user,
      rememberMe: Boolean(rememberMe),
      userAgent: req.get('user-agent'),
      ip: req.ip,
    });
    jwtService.setAuthCookies(res, tokens);
    return generateToken(req, res, true);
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
      clearOtpState(res);
      await auditService.recordAudit({
        action: 'auth.otp.request_existing',
        targetType: 'User',
        ip: req.ip,
      });
      throw new AppError(
        'ACCOUNT_EXISTS',
        409,
        'An account with this email already exists. Please log in instead.'
      );
    }

    writeOtpState(res, { pendingOtpEmail: email });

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

    writeOtpState(res, {
      pendingOtpEmail: result.email,
      verifiedEmail: result.email,
    });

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
    const otpState = readOtpState(req);
    const prevEmail =
      otpState.pendingOtpEmail ||
      otpState.verifiedEmail ||
      (req.body && req.body.email);
    if (prevEmail) {
      await otpService.clearOtp(prevEmail, 'registration').catch(() => {});
    }
    clearOtpState(res);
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
      const otpState = readOtpState(req);
      const consumed = await otpService.consumeVerifiedEmail(normalizedEmail, 'registration');
      const stateMatched =
        !otpState.verifiedEmail || otpState.verifiedEmail === normalizedEmail;
      if (!consumed || !stateMatched) {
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

    clearOtpState(res);
    const csrfToken = await establishAuth(req, res, user);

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
      targetType: 'User',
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
      targetType: 'User',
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

    // Refresh access token cookie so isEmailVerified=true takes effect immediately
    const accessToken = jwtService.mintAccessToken(updatedUser);
    res.cookie(jwtService.ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
      maxAge: env.JWT_ACCESS_TTL_SECONDS * 1000,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'auth.verify_email.confirmed_otp',
      targetType: 'User',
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
        targetType: 'User',
        targetId: issued.user.id,
        ip: req.ip,
      });
    }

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
      targetType: 'User',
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
        targetType: 'User',
        ip: req.ip,
        meta: { code: err && err.code ? err.code : 'UNKNOWN' },
      });
      throw err;
    }

    const csrfToken = await establishAuth(req, res, admin, { rememberMe: Boolean(rememberMe) });
    const redirectTo = sanitizeReturnUrl(rawNext);

    await auditService.recordAudit({
      actorId: admin.id,
      action: 'auth.login.success',
      targetType: 'User',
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

  async function refresh(req, res) {
    const cookies = parseCookies(req);
    const rawRefreshToken = cookies[jwtService.REFRESH_COOKIE_NAME];

    if (!rawRefreshToken) {
      jwtService.clearAuthCookies(res);
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
    }

    const result = await jwtService.rotateRefreshToken({
      rawToken: rawRefreshToken,
      userAgent: req.get('user-agent'),
      ip: req.ip,
    });

    if (!result.ok) {
      if (result.reason === 'CONCURRENT_REFRESH') {
        throw new AppError(
          'CONCURRENT_REFRESH',
          409,
          'Token refresh already in progress; please retry'
        );
      }

      jwtService.clearAuthCookies(res);

      if (result.reason === 'TOKEN_REUSE') {
        await auditService.recordAudit({
          actorId: result.userId,
          action: 'auth.refresh.reuse_detected',
          targetType: 'RefreshToken',
          targetId: result.familyId,
          ip: req.ip,
        });
        throw new AppError('TOKEN_REUSE', 401, 'Session revoked due to token reuse');
      }

      throw new AppError('INVALID_REFRESH_TOKEN', 401, 'Authentication required');
    }

    jwtService.setAuthCookies(res, result);
    const csrfToken = generateToken(req, res, true);

    return res.status(200).json({
      data: {
        user: result.user,
        admin: result.user,
        csrfToken,
      },
      meta: {
        requestId: req.id,
      },
    });
  }

  async function logout(req, res) {
    const cookies = parseCookies(req);
    const rawRefreshToken = cookies[jwtService.REFRESH_COOKIE_NAME];
    if (rawRefreshToken) {
      await jwtService.revokeRefreshToken(rawRefreshToken).catch(() => {});
    }

    jwtService.clearAuthCookies(res);
    res.clearCookie(LEGACY_SESSION_COOKIE_NAME, { path: '/' });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'auth.logout',
      targetType: 'User',
      targetId: req.adminId ? String(req.adminId) : undefined,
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

    const accessToken = jwtService.mintAccessToken(user);
    res.cookie(jwtService.ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
      maxAge: env.JWT_ACCESS_TTL_SECONDS * 1000,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'auth.profile.update',
      targetType: 'User',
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
    const userId = req.adminId;
    const user = await authService.updateProfile({
      userId,
      name: req.body.name,
    });

    const accessToken = jwtService.mintAccessToken(user);
    res.cookie(jwtService.ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
      maxAge: env.JWT_ACCESS_TTL_SECONDS * 1000,
    });

    await auditService.recordAudit({
      actorId: userId,
      action: 'auth.profile.update',
      targetType: 'User',
      targetId: String(userId),
      ip: req.ip,
    });

    return res.redirect(302, '/settings?status=profile_updated');
  }

  async function changePassword(req, res) {
    const currentPassword = req.body.current;
    const newPassword = req.body.new;
    const confirmPassword = req.body.confirm;
    const adminId = req.adminId;

    if (typeof confirmPassword === 'string' && confirmPassword !== newPassword) {
      throw new AppError('VALIDATION_ERROR', 400, 'New password and confirmation do not match');
    }

    const result = await authService.changePassword({
      adminId,
      currentPassword,
      newPassword,
    });

    // Issue a fresh token pair for the current session after revoking all old refresh tokens
    await establishAuth(req, res, result.admin, { rememberMe: false });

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
      targetType: 'User',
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

    writeOtpState(res, { pendingResetEmail: email });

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

    writeOtpState(res, {
      pendingResetEmail: result.email,
      passwordResetGrant: {
        email: result.email,
        grant: result.resetGrant,
      },
    });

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
    const otpState = readOtpState(req);
    const sessionGrant = otpState.passwordResetGrant;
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
      clearOtpState(res);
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

    clearOtpState(res);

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
      targetType: 'User',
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
    const otpState = readOtpState(req);
    const prevEmail =
      otpState.pendingResetEmail ||
      (otpState.passwordResetGrant && otpState.passwordResetGrant.email) ||
      (req.body && req.body.email);
    if (prevEmail) {
      await otpService.clearOtp(prevEmail, 'password_reset').catch(() => {});
    }
    clearOtpState(res);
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
    refresh,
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
