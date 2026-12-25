'use strict';

const express = require('express');
const { z } = require('zod');
const authController = require('../../controllers/authController');
const { csrfProtection } = require('../../middleware/csrf');
const { requireAuthApi } = require('../../middleware/requireAuth');
const { createLoginRateLimiter } = require('../../middleware/rateLimit');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

function createAuthRouter(options = {}) {
  const router = express.Router();
  const loginLimiter = options.loginRateLimiter || createLoginRateLimiter();

  router.get('/csrf', authController.getCsrf);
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

  return router;
}

module.exports = createAuthRouter;
