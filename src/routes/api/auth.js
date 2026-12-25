'use strict';

const express = require('express');
const { z } = require('zod');
const authController = require('../../controllers/authController');
const { csrfProtection } = require('../../middleware/csrf');
const { requireAuthApi } = require('../../middleware/requireAuth');
const { createLoginRateLimiter } = require('../../middleware/rateLimit');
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

function createAuthRouter(options = {}) {
  const router = express.Router();
  const loginLimiter = options.loginRateLimiter || createLoginRateLimiter();

  router.get('/csrf', authController.getCsrf);
  router.post(
    '/register',
    loginLimiter,
    csrfProtection,
    validate(registerSchema),
    asyncHandler(authController.register)
  );
  router.post(
    '/login',
    loginLimiter,
    csrfProtection,
    validate(loginSchema),
    asyncHandler(authController.login)
  );
  router.post(
    '/logout',
    requireAuthApi,
    csrfProtection,
    asyncHandler(authController.logout)
  );
  router.get('/me', requireAuthApi, asyncHandler(authController.me));
  router.patch(
    '/profile',
    requireAuthApi,
    csrfProtection,
    validate(profileSchema),
    asyncHandler(authController.updateProfile)
  );

  return router;
}

module.exports = createAuthRouter;
