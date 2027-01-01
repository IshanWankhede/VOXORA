'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const SessionEvent = require('../../src/models/SessionEvent');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createLiveKitAdapter } = require('../../src/adapters/livekit');
const { createVoiceSessionService } = require('../../src/services/voiceSessionService');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

const INTERNAL_TOKEN = 't'.repeat(48);

test('internal telemetry endpoint enforces auth, strict validation, size limits, and idempotency', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const fakeLivekit = createLiveKitAdapter({
    url: 'wss://livekit.example.com',
    apiKey: 'APIKEYTEST123456',
    apiSecret: 'APISECRETTEST123456789012345678901234567890',
    agentName: 'VOXORA-agent',
    roomClient: { async listParticipants() { return []; }, async deleteRoom() {} },
    dispatchClient: { async createDispatch() {} },
    webhookReceiver: { async receive() { return {}; } },
  });

  const sessionService = createVoiceSessionService({ livekit: fakeLivekit });
  const app = createApp({
    sessions: {
      sessionService,
      createSessionLimiter: (_req, _res, next) => next(),
      tokenLimiter: (_req, _res, next) => next(),
    },
    internal: { token: INTERNAL_TOKEN, sessionService },
    webhooks: { sessionService },
  });

  const user = await authService.createAdmin({
    email: 'telemetry-user@example.com',
    name: 'Telemetry User',
    password: 'password-telemetry-1234',
  });
  const doc = await Document.create({
    userId: user.id,
    originalName: 'test.pdf',
    storageKey: crypto.randomUUID(),
    mimeType: 'application/pdf',
    sizeBytes: 512,
    sha256: crypto.createHash('sha256').update('telemetry-doc').digest('hex'),
    status: 'ready',
    stage: 'ready',
    activeVersion: 1,
    chunkCount: 1,
  });

  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'telemetry-user@example.com', password: 'password-telemetry-1234' });
  assert.equal(loginRes.status, 200);

  const created = await agent
    .post('/api/v1/sessions')
    .set('X-CSRF-Token', loginRes.body.data.csrfToken)
    .send({ documentIds: [String(doc._id)], language: 'en-IN' });
  assert.equal(created.status, 201);
  const sessionId = created.body.data.sessionId;

  // 1. Ordinary authenticated user cannot submit internal telemetry
  const userPost = await agent
    .post(`/internal/v1/sessions/${sessionId}/events`)
    .set('X-CSRF-Token', loginRes.body.data.csrfToken)
    .send({
      eventId: 'evt-user-attempt',
      type: 'turn_telemetry',
      data: { turnId: 't1', stage: 'rag_search', durationMs: 42 },
    });
  assert.equal(userPost.status, 401);

  // 2. Rejects unknown / sensitive fields (e.g. transcript)
  const badField = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/events`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({
      eventId: 'evt-bad-field',
      type: 'turn_telemetry',
      data: { turnId: 't1', stage: 'rag_search', durationMs: 42, transcript: 'secret text' },
    });
  assert.equal(badField.status, 400);

  // 3. Rejects oversized event payload (> 4096 bytes)
  const oversized = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/events`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({
      eventId: 'evt-oversized',
      type: 'error',
      data: { code: 'ERR', detail: 'x'.repeat(4200) },
    });
  assert.equal(oversized.status, 400);

  // 4. Accepts valid turn_telemetry and deduplicates repeated eventId
  const payload = {
    eventId: `${sessionId}:telemetry:t1:llm:1`,
    type: 'turn_telemetry',
    occurredAt: new Date().toISOString(),
    data: { turnId: 't1', conversationId: sessionId, stage: 'llm', ttftMs: 310, durationMs: 740 },
  };
  const ok1 = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/events`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send(payload);
  assert.equal(ok1.status, 204);

  const ok2 = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/events`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send(payload);
  assert.equal(ok2.status, 204);

  const stored = await SessionEvent.find({ eventId: payload.eventId }).lean();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].data.ttftMs, 310);
  assert.equal(stored[0].data.durationMs, 740);
});
