'use strict';

const express = require('express');
const { z } = require('zod');
const { rateLimit } = require('express-rate-limit');
const { createVoiceSessionService } = require('../../services/voiceSessionService');
const createSessionController = require('../../controllers/sessionController');
const { requireAuthApi } = require('../../middleware/requireAuth');
const { csrfProtection } = require('../../middleware/csrf');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');

const createSessionSchema = z.object({
  documentIds: z.array(z.string().min(1)).min(1).max(5),
  language: z.enum(['auto', 'en-IN', 'hi-IN', 'mr-IN']).default('auto'),
});

const listSessionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'active', 'completed', 'failed', 'expired']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  sort: z.enum(['createdAt', '-createdAt', 'status', '-status']).default('-createdAt'),
});

const messagesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

function createLimiter(max, message) {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_req, _res, next) {
      next(new AppError('RATE_LIMITED', 429, message));
    },
  });
}

function createSessionsRouter(options = {}) {
  const router = express.Router();
  const sessionService = options.sessionService || createVoiceSessionService();
  const controller = createSessionController(sessionService);
  const createSessionLimiter =
    options.createSessionLimiter || createLimiter(10, 'Too many voice sessions created');
  const tokenLimiter =
    options.tokenLimiter || createLimiter(30, 'Too many token requests');

  router.use(requireAuthApi);

  router.post(
    '/',
    csrfProtection,
    createSessionLimiter,
    validate(createSessionSchema),
    asyncHandler(controller.create)
  );
  router.post(
    '/:sessionId/token',
    csrfProtection,
    tokenLimiter,
    asyncHandler(controller.issueToken)
  );
  router.post('/:sessionId/end', csrfProtection, asyncHandler(controller.end));
  router.get('/', validate(listSessionsQuerySchema, 'query'), asyncHandler(controller.list));
  router.get('/:sessionId', asyncHandler(controller.getById));
  router.get(
    '/:sessionId/messages',
    validate(messagesQuerySchema, 'query'),
    asyncHandler(controller.listMessages)
  );
  router.delete('/:sessionId', csrfProtection, asyncHandler(controller.remove));

  return router;
}

module.exports = createSessionsRouter;
