'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const VoiceSession = require('../../src/models/VoiceSession');
const SessionEvent = require('../../src/models/SessionEvent');
const ConversationMessage = require('../../src/models/ConversationMessage');
const authService = require('../../src/services/authService');
const { getDashboardAnalytics } = require('../../src/services/analyticsService');
const { createApp } = require('../../src/app');
const { createLiveKitAdapter } = require('../../src/adapters/livekit');
const { createVoiceSessionService } = require('../../src/services/voiceSessionService');
const { createSessionCleanupJob } = require('../../src/jobs/sessionCleanup');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

const INTERNAL_TOKEN = 't'.repeat(48);

async function loginAs(app, email, password) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email, password });
  assert.equal(loginRes.status, 200);
  return { agent, csrfToken: loginRes.body.data.csrfToken };
}

test('transcripts: duplicate batches, interrupted turns, cross-user 404, delete cascade, retention, analytics', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const livekit = createLiveKitAdapter({
    url: 'wss://livekit.example.com',
    apiKey: 'APIKEYTEST123456',
    apiSecret: 'APISECRETTEST123456789012345678901234567890',
    agentName: 'docucall-agent',
    roomClient: { async deleteRoom() {} },
  });
  const sessionService = createVoiceSessionService({ livekit });
  const app = createApp({
    sessions: {
      sessionService,
      createSessionLimiter: (_req, _res, next) => next(),
      tokenLimiter: (_req, _res, next) => next(),
    },
    internal: { token: INTERNAL_TOKEN, sessionService },
  });

  const adminA = await authService.createAdmin({
    email: 'tr-a@example.com',
    name: 'Admin A',
    password: 'password-tr-a-1234',
  });
  await authService.createAdmin({
    email: 'tr-b@example.com',
    name: 'Admin B',
    password: 'password-tr-b-1234',
  });

  const doc = await Document.create({
    userId: adminA.id,
    originalName: 'fees.pdf',
    storageKey: crypto.randomUUID(),
    mimeType: 'application/pdf',
    sizeBytes: 1000,
    sha256: crypto.createHash('sha256').update('fees').digest('hex'),
    status: 'ready',
    stage: 'ready',
    activeVersion: 1,
    chunkCount: 1,
  });

  const sessionId = crypto.randomUUID();
  const vs = await VoiceSession.create({
    sessionId,
    userId: adminA.id,
    roomName: `vs_${sessionId}`,
    participantIdentity: `u_${adminA.id}_${sessionId}`,
    selectedDocumentIds: [doc._id],
    documentSnapshot: [{ documentId: doc._id, name: 'fees.pdf', version: 1 }],
    status: 'active',
    isOpen: true,
    language: 'auto',
    duration: 180,
    expiresAt: new Date(Date.now() + 86400_000),
  });

  const batch = {
    messages: [
      { messageId: 'm1', seq: 0, role: 'user', text: 'What is the fee?', language: 'en-IN' },
      {
        messageId: 'm2',
        seq: 1,
        role: 'assistant',
        text: 'The annual fee is 50,000',
        language: 'en-IN',
        interrupted: true,
        grounded: true,
        sources: [{ documentId: String(doc._id), chunkIndex: 0, page: 1 }],
      },
    ],
  };

  // 1. Save batch twice (idempotent duplicate handling)
  const r1 = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/messages`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send(batch);
  assert.equal(r1.status, 204);

  const r2 = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/messages`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send(batch);
  assert.equal(r2.status, 204);

  assert.equal(await ConversationMessage.countDocuments({ voiceSessionId: vs._id }), 2);

  // 2. Owner reads ordered transcript; other user gets 404
  const sessionA = await loginAs(app, 'tr-a@example.com', 'password-tr-a-1234');
  const sessionB = await loginAs(app, 'tr-b@example.com', 'password-tr-b-1234');

  const crossRead = await sessionB.agent.get(`/api/v1/sessions/${sessionId}/messages`);
  assert.equal(crossRead.status, 404);

  const readRes = await sessionA.agent.get(`/api/v1/sessions/${sessionId}/messages`);
  assert.equal(readRes.status, 200);
  assert.equal(readRes.body.data.length, 2);
  assert.equal(readRes.body.data[0].seq, 0);
  assert.equal(readRes.body.data[1].interrupted, true);
  assert.equal(readRes.body.data[1].grounded, true);

  // 3. Cannot delete open session (409 SESSION_OPEN)
  const delOpen = await sessionA.agent
    .delete(`/api/v1/sessions/${sessionId}`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(delOpen.status, 409);
  assert.equal(delOpen.body.error.code, 'SESSION_OPEN');

  // 4. Analytics match seeded data
  const analytics = await getDashboardAnalytics(adminA.id);
  assert.equal(analytics.readyDocuments, 1);
  assert.equal(analytics.totalSessions, 1);
  assert.equal(analytics.totalMinutes, 3);
  assert.equal(analytics.sessionsPerDay.length, 14);

  // 5. Close session, then delete cascades messages, events, and session
  await VoiceSession.updateOne(
    { _id: vs._id },
    { $set: { status: 'completed', endReason: 'user', endedAt: new Date() }, $unset: { isOpen: 1 } }
  );
  await SessionEvent.create({
    voiceSessionId: vs._id,
    eventId: 'e-del-1',
    source: 'web',
    type: 'ended',
    occurredAt: new Date(),
    expiresAt: new Date(Date.now() + 86400_000),
  });

  const delClosed = await sessionA.agent
    .delete(`/api/v1/sessions/${sessionId}`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(delClosed.status, 204);
  assert.equal(await ConversationMessage.countDocuments({ voiceSessionId: vs._id }), 0);
  assert.equal(await SessionEvent.countDocuments({ voiceSessionId: vs._id }), 0);
  assert.equal(await VoiceSession.countDocuments({ _id: vs._id }), 0);

  // 6. Cleanup job purges expired session and its messages
  const expId = crypto.randomUUID();
  const expSession = await VoiceSession.create({
    sessionId: expId,
    userId: adminA.id,
    roomName: `vs_${expId}`,
    participantIdentity: `u_${adminA.id}_${expId}`,
    selectedDocumentIds: [doc._id],
    documentSnapshot: [{ documentId: doc._id, name: 'fees.pdf', version: 1 }],
    status: 'completed',
    endReason: 'user',
    expiresAt: new Date(Date.now() - 1000),
  });
  await ConversationMessage.create({
    voiceSessionId: expSession._id,
    userId: adminA.id,
    messageId: 'exp-m1',
    seq: 0,
    role: 'user',
    text: 'old message',
    expiresAt: new Date(Date.now() - 1000),
  });

  const cleanup = createSessionCleanupJob({ livekit });
  const purgeRes = await cleanup.runOnce();
  assert.equal(purgeRes.purgedSessions, 1);
  assert.equal(await ConversationMessage.countDocuments({ voiceSessionId: expSession._id }), 0);
});
