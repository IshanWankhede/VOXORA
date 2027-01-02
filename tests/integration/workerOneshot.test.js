'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Document = require('../../src/models/Document');
const { runWorkerOneshot } = require('../../scripts/worker');
const { createIngestionWorker, MAX_ATTEMPTS } = require('../../src/jobs/ingestionWorker');
const { createEmbedder } = require('../../src/adapters/embedding');
const { createLocalStorage } = require('../../src/adapters/storage/localStorage');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

async function seedTxtDoc(storage, userId, name, content, overrides = {}) {
  const key = storage.generateKey('.txt');
  const tmpFile = path.join(os.tmpdir(), `oneshot-${crypto.randomUUID()}.txt`);
  await fs.writeFile(tmpFile, content, 'utf8');
  await storage.storeFromTemp(tmpFile, key);
  return Document.create({
    userId,
    originalName: name,
    storageKey: key,
    storageProvider: 'local',
    mimeType: 'text/plain',
    sizeBytes: Buffer.byteLength(content),
    sha256: crypto.createHash('sha256').update(`${name}-${content}-${Math.random()}`).digest('hex'),
    status: 'queued',
    ...overrides,
  });
}

test('runWorkerOneshot handles empty queue, batch limits, duration deadline, failures, lease recovery, and DB failure', async (t) => {
  await startTestDb();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'voxora-oneshot-'));
  t.after(async () => {
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
    await stopTestDb();
  });

  const storage = createLocalStorage({ storageDir });
  const embedder = createEmbedder({ provider: 'mock', dims: 768 });
  const fakeExtract = async ({ filePath }) => {
    const text = await fs.readFile(filePath, 'utf8');
    return { ok: true, text, charCount: text.length, warnings: [] };
  };

  // 1. Fatal DB failure rejects cleanly
  await assert.rejects(
    () =>
      runWorkerOneshot({
        mongoUri: 'mongodb://invalid',
        connectDb: async () => {
          throw new Error('Atlas down');
        },
        disconnectDb: async () => {},
      }),
    /Atlas down/
  );

  // 2. Empty queue returns zero counts and disconnects cleanly
  await clearTestDb();
  let disconnected = 0;
  let cleanupRuns = 0;
  const emptySummary = await runWorkerOneshot({
    connectDb: async () => {},
    disconnectDb: async () => {
      disconnected += 1;
    },
    ingestionWorker: createIngestionWorker({ storage, embedder, extractFn: fakeExtract }),
    sessionCleanupJob: {
      async runOnce() {
        cleanupRuns += 1;
      },
    },
  });
  assert.deepEqual(
    { claimed: emptySummary.claimed, ready: emptySummary.ready, failed: emptySummary.failed },
    { claimed: 0, ready: 0, failed: 0 }
  );
  assert.equal(disconnected, 1);
  assert.equal(cleanupRuns, 1);

  // 3. Multiple jobs + MAX_JOBS_PER_RUN limit leaves remaining job queued
  const userId = new (require('mongoose').Types.ObjectId)();
  const d1 = await seedTxtDoc(storage, userId, 'one.txt', 'First document content.');
  const d2 = await seedTxtDoc(storage, userId, 'two.txt', 'Second document content.');
  const d3 = await seedTxtDoc(storage, userId, 'three.txt', 'Third document content.');

  const batchSummary = await runWorkerOneshot({
    connectDb: async () => {},
    disconnectDb: async () => {},
    maxJobs: 2,
    ingestionWorker: createIngestionWorker({ storage, embedder, extractFn: fakeExtract }),
    sessionCleanupJob: { async runOnce() {} },
  });
  assert.equal(batchSummary.claimed, 2);
  assert.equal(batchSummary.ready, 2);
  assert.equal((await Document.findById(d1._id)).status, 'ready');
  assert.equal((await Document.findById(d2._id)).status, 'ready');
  assert.equal((await Document.findById(d3._id)).status, 'queued');

  // 4. MAX_RUN_DURATION_MS reached mid-job: active job still finishes, next job is not claimed
  const d4 = await seedTxtDoc(storage, userId, 'four.txt', 'Fourth document content.');
  const slowExtract = async ({ filePath }) => {
    await new Promise((r) => setTimeout(r, 180));
    const text = await fs.readFile(filePath, 'utf8');
    return { ok: true, text, charCount: text.length, warnings: [] };
  };
  const timedSummary = await runWorkerOneshot({
    connectDb: async () => {},
    disconnectDb: async () => {},
    maxJobs: 10,
    maxDurationMs: 120,
    ingestionWorker: createIngestionWorker({ storage, embedder, extractFn: slowExtract }),
    sessionCleanupJob: { async runOnce() {} },
  });
  assert.equal(timedSummary.claimed, 1);
  assert.equal(timedSummary.ready, 1);
  assert.equal((await Document.findById(d3._id)).status, 'ready');
  assert.equal((await Document.findById(d4._id)).status, 'queued');

  // 5. Failed document processing + lease recovery
  const dFail = await seedTxtDoc(storage, userId, 'fail.txt', 'Bad file');
  const dExpiredLease = await seedTxtDoc(storage, userId, 'lease.txt', 'Recovered lease text.', {
    status: 'processing',
    attempts: MAX_ATTEMPTS - 1,
    leaseUntil: new Date(Date.now() - 10_000),
  });
  await Document.deleteOne({ _id: d4._id });

  const mixedWorker = createIngestionWorker({
    storage,
    embedder,
    extractFn: async ({ filePath }) => {
      const text = await fs.readFile(filePath, 'utf8');
      if (text.includes('Bad file')) {
        return { ok: false, code: 'CORRUPT_FILE', message: 'Corrupt file' };
      }
      return { ok: true, text, charCount: text.length, warnings: [] };
    },
  });

  const mixedSummary = await runWorkerOneshot({
    connectDb: async () => {},
    disconnectDb: async () => {},
    ingestionWorker: mixedWorker,
    sessionCleanupJob: { async runOnce() {} },
  });
  assert.equal(mixedSummary.claimed, 2);
  assert.equal(mixedSummary.ready, 1);
  assert.equal(mixedSummary.failed, 1);
  assert.equal((await Document.findById(dFail._id)).status, 'failed');
  assert.equal((await Document.findById(dExpiredLease._id)).status, 'ready');
});
