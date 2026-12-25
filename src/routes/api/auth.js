'use strict';

const express = require('express');
const { z } = require('zod');
const { createAuthController } = require('../../controllers/authController');
const { csrfProtection } = require('../../middleware/csrf');
const { requireAuthApi } = require('../../middleware/requireAuth');
const {
  createLoginRateLimiter,
  createEmailActionRateLimiter,
} = require('../../middleware/rateLimit');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');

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

function createAuthRouter(options = {}) {
  const router = express.Router();
  const controller = createAuthController({ emailService: options.emailService });
  const loginLimiter = options.loginRateLimiter || createLoginRateLimiter();
  const emailLimiter = options.emailRateLimiter || createEmailActionRateLimiter();

  router.get('/csrf', controller.getCsrf);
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
    '/login',
    loginLimiter,
    csrfProtection,
    validate(loginSchema),
    asyncHandler(controller.login)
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
