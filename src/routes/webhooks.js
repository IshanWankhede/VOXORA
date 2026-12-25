'use strict';

const express = require('express');
const { createVoiceSessionService } = require('../services/voiceSessionService');
const asyncHandler = require('../utils/asyncHandler');

function createWebhooksRouter(options = {}) {
  const router = express.Router();
  const sessionService = options.sessionService || createVoiceSessionService();

  // Must receive raw body BEFORE express.json() parses it.
  router.post(
    '/livekit',
    express.raw({ type: '*/*', limit: '256kb' }),
    asyncHandler(async (req, res) => {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : '';
      const authHeader = req.get('authorization') || '';
      const result = await sessionService.handleLiveKitWebhook(rawBody, authHeader);
      return res.status(200).json({
        data: result,
        meta: { requestId: req.id },
      });
    })
  );

  return router;
}

module.exports = createWebhooksRouter;
