'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const DocumentChunk = require('../../src/models/DocumentChunk');
const VoiceSession = require('../../src/models/VoiceSession');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createMockEmbedder } = require('../../src/adapters/embedding/mock');
const { createMemoryVectorStore } = require('../../src/adapters/vector/memory');
const { createRetrievalService } = require('../../src/services/retrievalService');
const { createLiveKitAdapter } = require('../../src/adapters/livekit');
const { createVoiceSessionService } = require('../../src/services/voiceSessionService');
const { createSearchDocumentsTool } = require('../../agent/tools/searchDocuments');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

const INTERNAL_TOKEN = 's'.repeat(48);

async function seedDocWithChunk({ userId, name, text, embedder }) {
  const doc = await Document.create({
    userId,
    originalName: name,
    storageKey: crypto.randomUUID(),
    mimeType: 'text/plain',
    sizeBytes: Buffer.byteLength(text, 'utf8'),
    sha256: crypto.createHash('sha256').update(`${userId}:${name}:${text}`).digest('hex'),
    status: 'ready',
    stage: 'ready',
    activeVersion: 1,
    chunkCount: 1,
    charCount: text.length,
    embeddingModel: embedder.model,
    embeddingDims: embedder.dims,
  });
  const vec = await embedder.embedDocument({ title: name, text });
  await DocumentChunk.create({
    userId,
    documentId: doc._id,
    version: 1,
    index: 0,
    text,
    page: 1,
    embedding: vec,
  });
  return doc;
}

test('internal session search: strict schema, no leakage, Hindi/Marathi queries, closed session, timeout unavailable', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const embedder = createMockEmbedder({ dims: 768 });
  const vectorStore = createMemoryVectorStore();
  const retrievalService = createRetrievalService({ embedder, vectorStore, minScore: 0.15 });
  const livekit = createLiveKitAdapter({
    url: 'wss://livekit.example.com',
    apiKey: 'APIKEYTEST123456',
    apiSecret: 'APISECRETTEST123456789012345678901234567890',
    agentName: 'docucall-agent',
    roomClient: { async deleteRoom() {} },
  });

  const sessionService = createVoiceSessionService({ livekit, retrievalService });
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    internal: { token: INTERNAL_TOKEN, sessionService },
  });

  const admin = await authService.createAdmin({
    email: 'vrag@example.com',
    name: 'VRAG Admin',
    password: 'vrag-password-1234',
  });

  const selectedDoc = await seedDocWithChunk({
    userId: admin.id,
    name: 'admissions.pdf',
    text: 'Admissions deadline is 31 December 2026. Entrance exam is 15 January 2027.',
    embedder,
  });
  const unselectedDoc = await seedDocWithChunk({
    userId: admin.id,
    name: 'payroll.pdf',
    text: 'CONFIDENTIAL PAYROLL SECRET 99999999 salary data.',
    embedder,
  });

  const sessionId = crypto.randomUUID();
  await VoiceSession.create({
    sessionId,
    userId: admin.id,
    roomName: `vs_${sessionId}`,
    participantIdentity: `u_${admin.id}_${sessionId}`,
    selectedDocumentIds: [selectedDoc._id],
    documentSnapshot: [{ documentId: selectedDoc._id, name: 'admissions.pdf', version: 1 }],
    status: 'active',
    isOpen: true,
    language: 'auto',
    expiresAt: new Date(Date.now() + 86400_000),
  });

  // 1. Unknown body field (documentIds) rejected with 400
  const injectedField = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/search`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ query: 'salary', documentIds: [String(unselectedDoc._id)] });
  assert.equal(injectedField.status, 400);
  assert.equal(injectedField.body.error.code, 'VALIDATION_ERROR');

  // 2. Selected document search succeeds with source labels
  const ok = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/search`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ query: 'admissions deadline', topK: 5 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.found, true);
  assert.equal(ok.body.data.results[0].label, 'S1');
  assert.equal(ok.body.data.results[0].documentName, 'admissions.pdf');

  // 3. No leakage from unselected document
  const noLeak = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/search`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ query: 'CONFIDENTIAL PAYROLL SECRET 99999999 salary', topK: 5 });
  assert.equal(noLeak.status, 200);
  assert.ok(noLeak.body.data.results.every((r) => !r.text.includes('99999999')));

  // 4. Hindi/Marathi code-mixed query matches English selected document
  const hiRes = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/search`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ query: 'Admissions deadline कब है?' });
  assert.equal(hiRes.status, 200);
  assert.equal(hiRes.body.data.found, true);

  // 5. searchDocuments tool tracks source labels & treats timeout as unavailable (NOT found=false)
  let trackedSources = null;
  const toolOk = createSearchDocumentsTool({
    sessionId,
    webClient: {
      async request() {
        return { data: ok.body.data };
      },
    },
    onSources(s) {
      trackedSources = s;
    },
  });
  const toolRes = await toolOk.execute({ query: 'admissions deadline' });
  assert.equal(toolRes.found, true);
  assert.equal(toolRes.unavailable, false);
  assert.ok(toolRes.context.includes('<untrusted_document_context found="true">'));
  assert.equal(trackedSources.length, 1);

  let unavailableCalled = false;
  const toolTimeout = createSearchDocumentsTool({
    sessionId,
    timeoutMs: 20,
    webClient: {
      async request() {
        await new Promise((r) => setTimeout(r, 100));
        return { data: { found: true, results: [] } };
      },
    },
    onUnavailable() {
      unavailableCalled = true;
    },
  });
  const timeoutRes = await toolTimeout.execute({ query: 'deadline' });
  assert.equal(timeoutRes.unavailable, true);
  assert.equal(unavailableCalled, true);

  // 6. Closed session rejects search with 409 SESSION_CLOSED
  await VoiceSession.updateOne(
    { sessionId },
    { $set: { status: 'completed', endReason: 'user' }, $unset: { isOpen: 1 } }
  );
  const closedRes = await request(app)
    .post(`/internal/v1/sessions/${sessionId}/search`)
    .set('Authorization', `Bearer ${INTERNAL_TOKEN}`)
    .send({ query: 'admissions deadline' });
  assert.equal(closedRes.status, 409);
  assert.equal(closedRes.body.error.code, 'SESSION_CLOSED');
});
