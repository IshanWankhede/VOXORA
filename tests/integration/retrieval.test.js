'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const DocumentChunk = require('../../src/models/DocumentChunk');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createMockEmbedder } = require('../../src/adapters/embedding/mock');
const { createMemoryVectorStore } = require('../../src/adapters/vector/memory');
const { createAtlasVectorStore } = require('../../src/adapters/vector/atlas');
const { createRetrievalService } = require('../../src/services/retrievalService');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

async function seedReadyDoc({ userId, name, text, embedder, oldVersionText }) {
  const sha256 = crypto.createHash('sha256').update(`${userId}:${name}:${text}`).digest('hex');
  const doc = await Document.create({
    userId,
    originalName: name,
    storageKey: crypto.randomUUID(),
    mimeType: 'text/plain',
    sizeBytes: Buffer.byteLength(text, 'utf8'),
    sha256,
    status: 'ready',
    stage: 'ready',
    activeVersion: oldVersionText ? 2 : 1,
    chunkCount: 1,
    charCount: text.length,
    embeddingModel: embedder.model,
    embeddingDims: embedder.dims,
  });

  if (oldVersionText) {
    const oldVec = await embedder.embedDocument({ title: name, text: oldVersionText });
    await DocumentChunk.create({
      userId,
      documentId: doc._id,
      version: 1,
      index: 0,
      text: oldVersionText,
      page: 1,
      embedding: oldVec,
    });
  }

  const vec = await embedder.embedDocument({ title: name, text });
  await DocumentChunk.create({
    userId,
    documentId: doc._id,
    version: doc.activeVersion,
    index: 0,
    text,
    page: 1,
    embedding: vec,
  });

  return doc;
}

test('retrieval enforces scope isolation, excludes old versions, handles empty results and cross-language queries', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const embedder = createMockEmbedder({ dims: 768 });
  const vectorStore = createMemoryVectorStore();
  const retrievalService = createRetrievalService({
    embedder,
    vectorStore,
    minScore: 0.15,
  });

  const adminA = await authService.createAdmin({
    email: 'ret-a@example.com',
    name: 'Admin A',
    password: 'password-ret-a-1234',
  });
  const adminB = await authService.createAdmin({
    email: 'ret-b@example.com',
    name: 'Admin B',
    password: 'password-ret-b-1234',
  });

  const docA1 = await seedReadyDoc({
    userId: adminA.id,
    name: 'admissions.txt',
    text: 'Admissions deadline is 31 December 2026. प्रवेश प्रक्रिया अंतिम तारीख ३१ डिसेंबर २०२६.',
    oldVersionText: 'OBSOLETE SECRET VERSION ONE TOKEN zzz999',
    embedder,
  });
  const docA2 = await seedReadyDoc({
    userId: adminA.id,
    name: 'fees.txt',
    text: 'Annual tuition fee is ₹50,000. Hostel fee is ₹18,000.',
    embedder,
  });
  const docB1 = await seedReadyDoc({
    userId: adminB.id,
    name: 'private-b.txt',
    text: 'Admissions deadline is 31 December 2026 secret tenant B data.',
    embedder,
  });

  // 1. Empty document list rejected with 400
  await assert.rejects(
    () => retrievalService.search({ userId: adminA.id, documentIds: [], query: 'deadline' }),
    { code: 'VALIDATION_ERROR', status: 400 }
  );

  // 2. Scope isolation: searching docA2 never returns docA1 or docB1
  const feesSearch = await retrievalService.search({
    userId: adminA.id,
    documentIds: [String(docA2._id)],
    query: 'admissions deadline tuition fee',
    topK: 5,
  });
  assert.equal(feesSearch.found, true);
  assert.ok(feesSearch.results.every((r) => r.documentId === String(docA2._id)));
  assert.equal(feesSearch.results[0].label, 'S1');

  // 3. Old version chunks are excluded
  const oldSearch = await retrievalService.search({
    userId: adminA.id,
    documentIds: [String(docA1._id)],
    query: 'OBSOLETE SECRET VERSION ONE TOKEN zzz999',
    topK: 5,
  });
  assert.ok(oldSearch.results.every((r) => !r.text.includes('zzz999')));

  // 4. Empty result when nothing meets threshold
  const emptySearch = await retrievalService.search({
    userId: adminA.id,
    documentIds: [String(docA1._id)],
    query: 'weather forecast tokyo hurricane',
    topK: 5,
    minScoreOverride: 0.9,
  });
  assert.equal(emptySearch.found, false);
  assert.deepEqual(emptySearch.results, []);

  // 5. Cross-language Marathi query matches Marathi text in docA1
  const mrSearch = await retrievalService.search({
    userId: adminA.id,
    documentIds: [String(docA1._id), String(docA2._id)],
    query: 'प्रवेश प्रक्रिया अंतिम तारीख',
    topK: 5,
  });
  assert.equal(mrSearch.found, true);
  assert.equal(mrSearch.results[0].documentId, String(docA1._id));

  // 6. HTTP endpoint POST /api/v1/knowledge/search enforces auth, CSRF, and ownership (404)
  const app = createApp({
    knowledge: { retrievalService },
  });
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'ret-a@example.com', password: 'password-ret-a-1234' });
  assert.equal(loginRes.status, 200);
  const authCsrf = loginRes.body.data.csrfToken;

  const crossTenantRes = await agent
    .post('/api/v1/knowledge/search')
    .set('X-CSRF-Token', authCsrf)
    .send({ query: 'admissions deadline', documentIds: [String(docB1._id)], topK: 5 });
  assert.equal(crossTenantRes.status, 404);

  const okRes = await agent
    .post('/api/v1/knowledge/search')
    .set('X-CSRF-Token', authCsrf)
    .send({ query: 'admissions deadline', documentIds: [String(docA1._id)], topK: 5 });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.data.found, true);
  assert.equal(okRes.body.data.results[0].documentName, 'admissions.txt');

  // 7. Not-ready document returns 409 DOCUMENT_NOT_READY
  const queuedDoc = await Document.create({
    userId: adminA.id,
    originalName: 'pending.txt',
    storageKey: crypto.randomUUID(),
    mimeType: 'text/plain',
    sizeBytes: 12,
    sha256: crypto.createHash('sha256').update('pending-doc').digest('hex'),
    status: 'queued',
  });
  const notReadyRes = await agent
    .post('/api/v1/knowledge/search')
    .set('X-CSRF-Token', authCsrf)
    .send({ query: 'anything', documentIds: [String(queuedDoc._id)], topK: 5 });
  assert.equal(notReadyRes.status, 409);
  assert.equal(notReadyRes.body.error.code, 'DOCUMENT_NOT_READY');
});

test('opt-in Atlas vector search test', { skip: process.env.RUN_ATLAS_TESTS !== '1' }, async () => {
  const store = createAtlasVectorStore();
  assert.equal(store.provider, 'atlas');
  // Executed only when RUN_ATLAS_TESTS=1 against a configured Atlas cluster with chunk_vector_index.
});
