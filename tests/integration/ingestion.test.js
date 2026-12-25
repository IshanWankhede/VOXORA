'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const DocumentChunk = require('../../src/models/DocumentChunk');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createLocalStorage } = require('../../src/adapters/storage/localStorage');
const { createMockEmbedder } = require('../../src/adapters/embedding/mock');
const { createIngestionWorker } = require('../../src/jobs/ingestionWorker');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

test('full ingestion: versioned chunks, failure preserves old version, chunks API, delete cascade', async (t) => {
  await startTestDb();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'docucall-ingest-'));
  const storage = createLocalStorage({ storageDir });

  t.after(async () => {
    await stopTestDb();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  await clearTestDb();

  const admin = await authService.createAdmin({
    email: 'ingest-admin@example.com',
    name: 'Ingest Admin',
    password: 'ingest-password-1234',
  });

  const text = 'Admissions deadline is 31 December 2026. Tuition fee is ₹50,000. '.repeat(60);
  const content = Buffer.from(text, 'utf8');
  const key = storage.generateKey();
  await storage.ensureDirs();
  await fs.writeFile(storage.getFilePath(key), content);

  const doc = await Document.create({
    userId: admin.id,
    originalName: 'admissions.txt',
    storageKey: key,
    mimeType: 'text/plain',
    sizeBytes: content.length,
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    status: 'queued',
  });

  // 1. Ingest version 1 with mock embedder
  const mockEmbedder = createMockEmbedder({ dims: 768 });
  const worker = createIngestionWorker({ storage, embedder: mockEmbedder });
  const firstRun = await worker.processOne();
  assert.equal(firstRun.status, 'ready');
  assert.equal(firstRun.activeVersion, 1);

  const docV1 = await Document.findById(doc._id);
  const storedV1Count = await DocumentChunk.countDocuments({ documentId: doc._id, version: 1 });
  assert.equal(docV1.status, 'ready');
  assert.equal(docV1.activeVersion, 1);
  assert.equal(docV1.chunkCount, storedV1Count);
  assert.ok(storedV1Count >= 2);

  // 2. Reprocess fails during embedding -> keeps activeVersion=1 and all v1 chunks intact
  await Document.updateOne({ _id: doc._id }, { $set: { status: 'queued', attempts: 0 } });
  const failingEmbedder = {
    model: 'failing-model',
    dims: 768,
    async embedDocument() {
      throw new Error('upstream embedding failure');
    },
  };
  const failingWorker = createIngestionWorker({ storage, embedder: failingEmbedder });
  const failedRun = await failingWorker.processOne();
  assert.equal(failedRun.status, 'failed');

  const afterFailDoc = await Document.findById(doc._id);
  assert.equal(afterFailDoc.activeVersion, 1);
  assert.equal(await DocumentChunk.countDocuments({ documentId: doc._id, version: 1 }), storedV1Count);
  assert.equal(await DocumentChunk.countDocuments({ documentId: doc._id, version: 2 }), 0);

  // 3. Reprocess succeeds -> activates version 2 and removes version 1 chunks
  await Document.updateOne({ _id: doc._id }, { $set: { status: 'queued', attempts: 0 } });
  const secondRun = await worker.processOne();
  assert.equal(secondRun.status, 'ready');
  assert.equal(secondRun.activeVersion, 2);

  assert.equal(await DocumentChunk.countDocuments({ documentId: doc._id, version: 1 }), 0);
  const v2Count = await DocumentChunk.countDocuments({ documentId: doc._id, version: 2 });
  assert.equal(v2Count, storedV1Count);

  // 4. GET /api/v1/knowledge/documents/:id/chunks lists active chunks
  const app = createApp({
    documents: { storageDir, uploadRateLimiter: (_req, _res, next) => next() },
  });
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'ingest-admin@example.com', password: 'ingest-password-1234' });
  assert.equal(loginRes.status, 200);

  const chunksRes = await agent.get(`/api/v1/knowledge/documents/${doc._id}/chunks?page=1&limit=10`);
  assert.equal(chunksRes.status, 200);
  assert.equal(chunksRes.body.data.length, v2Count);
  assert.equal(chunksRes.body.data[0].index, 0);
  assert.equal(chunksRes.body.data[0].embedding, undefined);

  // 5. Delete document cascades and removes all chunks
  const delRes = await agent
    .delete(`/api/v1/documents/${doc._id}`)
    .set('X-CSRF-Token', loginRes.body.data.csrfToken);
  assert.equal(delRes.status, 204);
  assert.equal(await DocumentChunk.countDocuments({ documentId: doc._id }), 0);
});
