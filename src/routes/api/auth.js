'use strict';

const express = require('express');
const { z } = require('zod');
const { createAuthController } = require('../../controllers/authController');
const { csrfProtection } = require('../../middleware/csrf');
const { requireAuthApi } = require('../../middleware/requireAuth');
const {
  createLoginRateLimiter,
  createEmailActionRateLimiter,
  createOtpVerifyRateLimiter,
} = require('../../middleware/rateLimit');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');

const otpRequestSchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
});

const otpVerifySchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
  otp: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

const confirmOtpSchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().pipe(z.email().max(254)),
  password: z.string().min(12).max(200),
  confirmPassword: z.string().min(1).max(200),
  acceptTerms: z.literal(true),
});

const loginSchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
  password: z.string().min(1).max(200),
  rememberMe: z.boolean().optional(),
  next: z.string().max(500).optional(),
});

const profileSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(32).max(200),
  newPassword: z.string().min(12).max(200),
  confirmPassword: z.string().min(1).max(200),
});

const resetCompleteOtpSchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)).optional(),
  newPassword: z.string().min(12).max(200),
  confirmPassword: z.string().min(1).max(200),
});

function createAuthRouter(options = {}) {
  const router = express.Router();
  const controller = createAuthController({ emailService: options.emailService });
  const loginLimiter = options.loginRateLimiter || createLoginRateLimiter();
  const emailLimiter = options.emailRateLimiter || createEmailActionRateLimiter();
  const otpVerifyLimiter = options.otpVerifyRateLimiter || createOtpVerifyRateLimiter();

  router.get('/csrf', controller.getCsrf);
  router.post(
    '/otp/request',
    emailLimiter,
    csrfProtection,
    validate(otpRequestSchema),
    asyncHandler(controller.requestRegistrationOtp)
  );
  router.post(
    '/otp/verify',
    otpVerifyLimiter,
    csrfProtection,
    validate(otpVerifySchema),
    asyncHandler(controller.verifyRegistrationOtp)
  );
  router.post(
    '/otp/change-email',
    csrfProtection,
    asyncHandler(controller.changeRegistrationEmail)
  );
  router.post(
    '/register',
    loginLimiter,
    csrfProtection,
    validate(registerSchema),
    asyncHandler(controller.register)
  );
  router.post(
    '/verify-email/resend',
    requireAuthApi,
    csrfProtection,
    emailLimiter,
    asyncHandler(controller.resendVerification)
  );
  router.post(
    '/verify-email/confirm',
    requireAuthApi,
    csrfProtection,
    otpVerifyLimiter,
    validate(confirmOtpSchema),
    asyncHandler(controller.confirmVerificationOtp)
  );
  router.post(
    '/forgot-password',
    emailLimiter,
    csrfProtection,
    validate(forgotPasswordSchema),
    asyncHandler(controller.forgotPassword)
  );
  router.post(
    '/reset-password',
    emailLimiter,
    csrfProtection,
    validate(resetPasswordSchema),
    asyncHandler(controller.resetPassword)
  );
  router.post(
    '/password-reset/otp/request',
    emailLimiter,
    csrfProtection,
    validate(otpRequestSchema),
    asyncHandler(controller.requestPasswordResetOtp)
  );
  router.post(
    '/password-reset/otp/verify',
    otpVerifyLimiter,
    csrfProtection,
    validate(otpVerifySchema),
    asyncHandler(controller.verifyPasswordResetOtp)
  );
  router.post(
    '/password-reset/complete',
    loginLimiter,
    csrfProtection,
    validate(resetCompleteOtpSchema),
    asyncHandler(controller.completePasswordResetOtp)
  );
  router.post(
    '/password-reset/change-email',
    csrfProtection,
    asyncHandler(controller.changeResetEmail)
  );
  router.post(
    '/login',
    loginLimiter,
    csrfProtection,
    validate(loginSchema),
    asyncHandler(controller.login)
  );
  router.post(
    '/refresh',
    csrfProtection,
    asyncHandler(controller.refresh)
  );
  router.post(
    '/logout',
    requireAuthApi,
    csrfProtection,
    asyncHandler(controller.logout)
  );
  router.get('/me', requireAuthApi, asyncHandler(controller.me));
  router.patch(
    '/profile',
    requireAuthApi,
    csrfProtection,
    validate(profileSchema),
    asyncHandler(controller.updateProfile)
  );

  return router;
}

module.exports = createAuthRouter;
