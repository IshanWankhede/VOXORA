'use strict';

const express = require('express');
const { z } = require('zod');
const { createServiceAuthMiddleware } = require('../middleware/serviceAuth');
const { createVoiceSessionService } = require('../services/voiceSessionService');
const transcriptService = require('../services/transcriptService');
const validate = require('../middleware/validate');
const asyncHandler = require('../utils/asyncHandler');

const agentJoinedSchema = z.object({
  jobId: z.string().min(1).max(200),
  roomName: z.string().min(1).max(200),
});

const activateSchema = z.object({
  participantIdentity: z.string().min(1).max(200),
});

// Strict schema: rejects unknown fields such as documentIds or userId
const searchSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    topK: z.coerce.number().int().min(1).max(20).optional(),
  })
  .strict();

const messagesSchema = z.object({
  messages: z
    .array(
      z.object({
        messageId: z.string().min(1).max(200),
        seq: z.coerce.number().int().min(0),
        role: z.enum(['user', 'assistant']),
        text: z.string().max(4000),
        language: z.enum(['en-IN', 'hi-IN', 'mr-IN']).optional(),
        interrupted: z.boolean().optional(),
        grounded: z.boolean().optional(),
        sources: z
          .array(
            z.object({
              documentId: z.string().min(1),
              chunkIndex: z.coerce.number().int().min(0).optional(),
              page: z.coerce.number().int().min(1).optional(),
            })
          )
          .optional(),
      })
    )
    .min(1)
    .max(50),
});

const nonNegMs = z.number().finite().min(0).max(600_000).optional();

const turnTelemetryDataSchema = z
  .object({
    turnId: z.string().min(1).max(64),
    conversationId: z.string().min(1).max(128).optional(),
    stage: z.enum([
      'speech_end',
      'stt_final',
      'eou',
      'rag_search',
      'llm',
      'tts',
      'first_audio_speaking',
      'turn_complete',
      'barge_in',
    ]),
    durationMs: nonNegMs,
    ttftMs: nonNegMs,
    ttfbMs: nonNegMs,
    endOfUtteranceDelayMs: nonNegMs,
    transcriptionDelayMs: nonNegMs,
    audioDurationMs: nonNegMs,
    speechEndToSpeakingMs: nonNegMs,
    bargeInCancelMs: nonNegMs,
    found: z.boolean().optional(),
    resultCount: z.number().int().min(0).max(50).optional(),
    interrupted: z.boolean().optional(),
    language: z.enum(['en-IN', 'hi-IN', 'mr-IN']).optional(),
  })
  .strict();

const eventSchema = z
  .object({
    eventId: z.string().min(1).max(200),
    type: z.enum(['language_changed', 'first_audio', 'error', 'ended', 'turn_telemetry']),
    occurredAt: z.string().max(64).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.data !== undefined && JSON.stringify(val.data).length > 4096) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['data'],
        message: 'Event data payload exceeds 4096 bytes',
      });
      return;
    }
    if (val.type === 'turn_telemetry') {
      const parsed = turnTelemetryDataSchema.safeParse(val.data || {});
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['data', ...issue.path],
          });
        }
      }
    }
  });

function createInternalRouter(options = {}) {
  const router = express.Router();
  const serviceAuth = createServiceAuthMiddleware({ token: options.token });
  const sessionService = options.sessionService || createVoiceSessionService();

  router.use(serviceAuth);

  router.get('/ping', (req, res) => {
    res.status(200).json({
      data: { status: 'ok' },
      meta: { requestId: req.id },
    });
  });

  router.get(
    '/sessions/:sessionId',
    asyncHandler(async (req, res) => {
      const ctx = await sessionService.getInternalContext(req.params.sessionId);
      return res.status(200).json({
        data: ctx,
        meta: { requestId: req.id },
      });
    })
  );

  router.post(
    '/sessions/:sessionId/agent-joined',
    validate(agentJoinedSchema),
    asyncHandler(async (req, res) => {
      await sessionService.markAgentJoined({
        sessionId: req.params.sessionId,
        jobId: req.body.jobId,
        roomName: req.body.roomName,
      });
      return res.status(204).end();
    })
  );

  router.post(
    '/sessions/:sessionId/activate',
    validate(activateSchema),
    asyncHandler(async (req, res) => {
      await sessionService.activate({
        sessionId: req.params.sessionId,
        participantIdentity: req.body.participantIdentity,
      });
      return res.status(204).end();
    })
  );

  router.post(
    '/sessions/:sessionId/search',
    validate(searchSchema),
    asyncHandler(async (req, res) => {
      const result = await sessionService.searchSession({
        sessionId: req.params.sessionId,
        query: req.body.query,
        topK: req.body.topK,
      });
      return res.status(200).json({
        data: result,
        meta: { requestId: req.id },
      });
    })
  );

  router.post(
    '/sessions/:sessionId/messages',
    validate(messagesSchema),
    asyncHandler(async (req, res) => {
      await transcriptService.saveMessageBatch({
        sessionId: req.params.sessionId,
        messages: req.body.messages,
      });
      return res.status(204).end();
    })
  );

  router.post(
    '/sessions/:sessionId/events',
    validate(eventSchema),
    asyncHandler(async (req, res) => {
      await sessionService.recordInternalEvent({
        sessionId: req.params.sessionId,
        eventId: req.body.eventId,
        type: req.body.type,
        occurredAt: req.body.occurredAt,
        data: req.body.data || {},
      });
      return res.status(204).end();
    })
  );

  return router;
}

module.exports = createInternalRouter;
