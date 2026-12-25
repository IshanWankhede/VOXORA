'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const VoiceSession = require('../../src/models/VoiceSession');
const SessionEvent = require('../../src/models/SessionEvent');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createLiveKitAdapter } = require('../../src/adapters/livekit');
const { createVoiceSessionService } = require('../../src/services/voiceSessionService');
const { createSessionCleanupJob } = require('../../src/jobs/sessionCleanup');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

const INTERNAL_TOKEN = 'x'.repeat(48);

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

test('sessions API: create, parallel create, cross-user 404, doc-in-use, token, end, internal, webhook, cleanup', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const deletedRooms = [];
  const dispatchedAgents = [];
  const fakeRoomClient = {
    async listParticipants() {
      return [];
    },
    async deleteRoom(roomName) {
      deletedRooms.push(roomName);
      if (roomName.includes('missing')) {
        const err = new Error('room not found');
        err.status = 404;
        throw err;
      }
    },
  };
  const fakeDispatchClient = {
    async createDispatch(roomName, agentName, options) {
      dispatchedAgents.push({ roomName, agentName, options });
    },
  };
  const fakeWebhookReceiver = {
    async receive(rawBody, authHeader) {
      if (authHeader !== 'Bearer valid-webhook-sig') {
        throw new Error('invalid signature');
      }
      return JSON.parse(rawBody);
    },
  };

  const livekit = createLiveKitAdapter({
    url: 'wss://livekit.example.com',
    apiKey: 'APIKEYTEST123456',
    apiSecret: 'APISECRETTEST123456789012345678901234567890',
    agentName: 'docucall-agent',
    roomClient: fakeRoomClient,
    dispatchClient: fakeDispatchClient,
    webhookReceiver: fakeWebhookReceiver,
  });

  const sessionService = createVoiceSessionService({ livekit });
  const app = createApp({
    sessions: {
      sessionService,
      createSessionLimiter: (_req, _res, next) => next(),
      tokenLimiter: (_req, _res, next) => next(),
    },
    internal: { token: INTERNAL_TOKEN, sessionService },
    webhooks: { sessionService },
  });

  const adminA = await authService.createAdmin({
    email: 'sess-a@example.com',
    name: 'Admin A',
    password: 'password-sess-a-1234',
  });
  await authService.createAdmin({
    email: 'sess-b@example.com',
    name: 'Admin B',
    password: 'password-sess-b-1234',
  });

  const docReady = await Document.create({
    userId: adminA.id,
    originalName: 'admissions.pdf',
    storageKey: crypto.randomUUID(),
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    sha256: crypto.createHash('sha256').update('ready-doc').digest('hex'),
    status: 'ready',
    stage: 'ready',
    activeVersion: 1,
    chunkCount: 2,
  });
  const docQueued = await Document.create({
    userId: adminA.id,
    originalName: 'queued.pdf',
    storageKey: crypto.randomUUID(),
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    sha256: crypto.createHash('sha256').update('queued-doc').digest('hex'),
    status: 'queued',
  });

  const sessionA = await loginAs(app, 'sess-a@example.com', 'password-sess-a-1234');
  const sessionB = await loginAs(app, 'sess-b@example.com', 'password-sess-b-1234');

  // 1. Not-ready doc -> 422 DOCUMENT_NOT_READY
  const notReadyRes = await sessionA.agent
    .post('/api/v1/sessions')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({ documentIds: [String(docQueued._id)], language: 'auto' });
  assert.equal(notReadyRes.status, 422);
  assert.equal(notReadyRes.body.error.code, 'DOCUMENT_NOT_READY');

  // 2. Cross-user create -> 404
  const crossCreate = await sessionB.agent
    .post('/api/v1/sessions')
    .set('X-CSRF-Token', sessionB.csrfToken)
    .send({ documentIds: [String(docReady._id)], language: 'auto' });
  assert.equal(crossCreate.status, 404);

  // 3. Parallel create -> exactly one 201 and one 409 SESSION_ALREADY_OPEN
  const [c1, c2] = await Promise.all([
    sessionA.agent
      .post('/api/v1/sessions')
      .set('X-CSRF-Token', sessionA.csrfToken)
      .send({
        documentIds: [String(docReady._id)],
        language: 'auto',
        roomName: 'evil-room',
        identity: 'evil-id',
      }),
    sessionA.agent
      .post('/api/v1/sessions')
      .set('X-CSRF-Token', sessionA.csrfToken)
      .send({ documentIds: [String(docReady._id)], language: 'auto' }),
  ]);
  const statuses = [c1.status, c2.status].sort();
  assert.deepEqual(statuses, [201, 409]);

  const createdRes = c1.status === 201 ? c1 : c2;
  assert.equal(createdRes.headers['cache-control'], 'no-store');
  const sessionId = createdRes.body.data.sessionId;
  assert.ok(sessionId);
  assert.ok(createdRes.body.data.token);

  // 4. Server ignored client-supplied roomName/identity
  const stored = await VoiceSession.findOne({ sessionId });
  assert.equal(stored.roomName, `vs_${sessionId}`);
  assert.equal(stored.participantIdentity, `u_${adminA.id}_${sessionId}`);

  // 5. Document in open session cannot be deleted or reprocessed (409 DOCUMENT_IN_USE)
  const delInUse = await sessionA.agent
    .delete(`/api/v1/documents/${docReady._id}`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(delInUse.status, 409);
  assert.equal(delInUse.body.error.code, 'DOCUMENT_IN_USE');

  const reprocessInUse = await sessionA.agent
    .post(`/api/v1/documents/${docReady._id}/reprocess`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(reprocessInUse.status, 409);
  assert.equal(reprocessInUse.body.error.code, 'DOCUMENT_IN_USE');

  // 6. Cross-user 404 on session detail/token/end
  assert.equal((await sessionB.agent.get(`/api/v1/sessions/${sessionId}`)).status, 404);
  assert.equal(
    (
      await sessionB.agent
        .post(`/api/v1/sessions/${sessionId}/token`)
        .set('X-CSRF-Token', sessionB.csrfToken)
    ).status,
    404
  );
  assert.equal(
    (
      await sessionB.agent
        .post(`/api/v1/sessions/${sessionId}/end`)
        .set('X-CSRF-Token', sessionB.csrfToken)
    ).status,
    404
  );

  // 7. Rejoin token works while open with no-store
  const tokenRes = await sessionA.agent
    .post(`/api/v1/sessions/${sessionId}/token`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(tokenRes.status, 200);
  assert.equal(tokenRes.headers['cache-control'], 'no-store');
  assert.ok(tokenRes.body.data.token);
  assert.equal(dispatchedAgents.length, 1);
  assert.equal(dispatchedAgents[0].roomName, stored.roomName);
  assert.equal(dispatchedAgents[0].agentName, 'docucall-agent');
  assert.deepEqual(JSON.parse(dispatchedAgents[0].options.metadata), { sessionId });

  // 8. Internal agent contract: context, agent-joined, activate, events
  const ctxRes = await request(app)
    .get(`/internal/v1/sessions/${sessionId}`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`);
  assert.equal(ctxRes.status, 200);
  assert.equal(ctxRes.body.data.roomName, stored.roomName);
  assert.equal(ctxRes.body.data.participantIdentity, stored.participantIdentity);

  const joinedRes = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/agent-joined`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ jobId: 'job-1', roomName: stored.roomName });
  assert.equal(joinedRes.status, 204);

  const activateRes = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/activate`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ participantIdentity: stored.participantIdentity });
  assert.equal(activateRes.status, 204);

  const eventRes = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/events`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ eventId: 'ev-1', type: 'language_changed', data: { language: 'mr-IN' } });
  assert.equal(eventRes.status, 204);

  // 9. Bad webhook signature -> 401; valid webhook deduplicates duplicates
  const badWebhook = await request(app)
    .post('/webhooks/livekit')
    .set('Authorization', 'Bearer bad-sig')
    .set('Content-Type', 'application/webhook+json')
    .send(JSON.stringify({ id: 'lk-1', event: 'room_finished', room: { name: stored.roomName } }));
  assert.equal(badWebhook.status, 401);

  const goodWebhook1 = await request(app)
    .post('/webhooks/livekit')
    .set('Authorization', 'Bearer valid-webhook-sig')
    .set('Content-Type', 'application/webhook+json')
    .send(JSON.stringify({ id: 'lk-1', event: 'room_finished', room: { name: stored.roomName } }));
  assert.equal(goodWebhook1.status, 200);
  assert.equal(goodWebhook1.body.data.handled, true);

  const goodWebhook2 = await request(app)
    .post('/webhooks/livekit')
    .set('Authorization', 'Bearer valid-webhook-sig')
    .set('Content-Type', 'application/webhook+json')
    .send(JSON.stringify({ id: 'lk-1', event: 'room_finished', room: { name: stored.roomName } }));
  assert.equal(goodWebhook2.status, 200);
  assert.equal(goodWebhook2.body.data.duplicate, true);
  assert.equal(await SessionEvent.countDocuments({ source: 'livekit', eventId: 'lk-1' }), 1);

  // 10. Closed session refuses /token (409 SESSION_CLOSED)
  const closedToken = await sessionA.agent
    .post(`/api/v1/sessions/${sessionId}/token`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(closedToken.status, 409);
  assert.equal(closedToken.body.error.code, 'SESSION_CLOSED');

  // 11. End is idempotent and deletes room
  const endRes = await sessionA.agent
    .post(`/api/v1/sessions/${sessionId}/end`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(endRes.status, 200);
  assert.ok(deletedRooms.includes(stored.roomName));

  // 12. Cleanup job expires stale pending session
  const staleId = crypto.randomUUID();
  await VoiceSession.collection.insertOne({
    sessionId: staleId,
    userId: (await VoiceSession.findOne({ sessionId })).userId,
    roomName: `vs_${staleId}`,
    participantIdentity: `u_${adminA.id}_${staleId}`,
    selectedDocumentIds: [docReady._id],
    documentSnapshot: [{ documentId: docReady._id, name: 'admissions.pdf', version: 1 }],
    status: 'pending',
    isOpen: true,
    language: 'auto',
    createdAt: new Date(Date.now() - 180_000),
    updatedAt: new Date(Date.now() - 180_000),
    expiresAt: new Date(Date.now() + 86400_000),
  });
  const cleanup = createSessionCleanupJob({ livekit });
  const cleanupResult = await cleanup.runOnce();
  assert.equal(cleanupResult.expiredPending, 1);
  const expiredDoc = await VoiceSession.findOne({ sessionId: staleId });
  assert.equal(expiredDoc.status, 'expired');
  assert.equal(expiredDoc.isOpen, undefined);
});
