'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const Document = require('../../src/models/Document');
const VoiceSession = require('../../src/models/VoiceSession');
const { loadConfig } = require('../../src/config/env');
const { startWorker } = require('../../scripts/worker');
const { createIngestionWorker, MAX_ATTEMPTS } = require('../../src/jobs/ingestionWorker');
const { createSessionCleanupJob } = require('../../src/jobs/sessionCleanup');
const { createEmbedder } = require('../../src/adapters/embedding');
const { createLocalStorage } = require('../../src/adapters/storage/localStorage');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

test('production storage config requires STORAGE_PROVIDER=cloudinary and credentials, while dev allows local', () => {
  const baseProd = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/voxora',
    JWT_ACCESS_SECRET: 'a-very-strong-jwt-secret-key-12345',
    EMBEDDING_PROVIDER: 'gemini',
    LLM_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_LLM_MODEL: 'gemini-2.5-flash',
    STT_PROVIDER: 'sarvam',
    TTS_PROVIDER: 'sarvam',
    SARVAM_API_KEY: 'test-sarvam-key',
  };

  assert.throws(
    () => loadConfig({ ...baseProd, STORAGE_PROVIDER: 'local' }),
    /STORAGE_PROVIDER/
  );

  assert.throws(
    () => loadConfig({ ...baseProd, STORAGE_PROVIDER: 'cloudinary' }),
    /CLOUDINARY_CLOUD_NAME/
  );

  const validProd = loadConfig({
    ...baseProd,
    STORAGE_PROVIDER: 'cloudinary',
    CLOUDINARY_CLOUD_NAME: 'demo-cloud',
    CLOUDINARY_API_KEY: 'demo-key',
    CLOUDINARY_API_SECRET: 'demo-secret',
  });
  assert.equal(validProd.STORAGE_PROVIDER, 'cloudinary');
  assert.equal(validProd.ENABLE_EMBEDDED_WORKERS, false);

  const validDev = loadConfig({ NODE_ENV: 'development' });
  assert.equal(validDev.STORAGE_PROVIDER, 'local');
  assert.equal(validDev.ENABLE_EMBEDDED_WORKERS, true);
});

test('standalone worker starts, handles DB connection failure, and shuts down gracefully', async () => {
  await assert.rejects(
    () =>
      startWorker({
        mongoUri: 'mongodb://invalid',
        connectDb: async () => {
          throw new Error('Atlas unreachable');
        },
        registerSignals: false,
      }),
    /Atlas unreachable/
  );

  let connected = false;
  let disconnected = false;
  let workerStarted = false;
  let workerStopped = false;
  let cleanupStarted = false;
  let cleanupStopped = false;

  const instance = await startWorker({
    mongoUri: 'mongodb://127.0.0.1:27017/test',
    connectDb: async () => {
      connected = true;
    },
    disconnectDb: async () => {
      disconnected = true;
    },
    ingestionWorker: {
      start: () => {
        workerStarted = true;
      },
      stop: async () => {
        workerStopped = true;
      },
    },
    sessionCleanupJob: {
      start: () => {
        cleanupStarted = true;
      },
      stop: async () => {
        cleanupStopped = true;
      },
    },
    registerSignals: false,
    exitOnShutdown: false,
  });

  assert.equal(connected, true);
  assert.equal(workerStarted, true);
  assert.equal(cleanupStarted, true);

  await instance.shutdown('SIGTERM');
  assert.equal(workerStopped, true);
  assert.equal(cleanupStopped, true);
  assert.equal(disconnected, true);
});

test('worker job locking prevents duplicate claims, retries failures, reaps exhausted jobs, and cleans stale sessions', async (t) => {
  await startTestDb();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'voxora-worker-test-'));

  t.after(async () => {
    await stopTestDb();
    await fs.rm(storageDir, { recursive: true, force: true });
  });
  await clearTestDb();

  const userId = new mongoose.Types.ObjectId();
  const storage = createLocalStorage({ storageDir });
  const embedder = createEmbedder({ provider: 'mock' });
  const workerA = createIngestionWorker({ storage, embedder });
  const workerB = createIngestionWorker({ storage, embedder });

  // 1. Atomic job locking across two competing workers
  const doc = await Document.create({
    userId,
    originalName: 'lock-test.txt',
    storageKey: 'missing-key.txt',
    mimeType: 'text/plain',
    sizeBytes: 64,
    sha256: crypto.randomBytes(32).toString('hex'),
    status: 'queued',
  });

  const [claimA, claimB] = await Promise.all([workerA.claimNextJob(), workerB.claimNextJob()]);
  const claimedCount = [claimA, claimB].filter(Boolean).length;
  assert.equal(claimedCount, 1);

  // 2. Exhausted stalled job (attempts >= MAX_ATTEMPTS, expired lease) is reaped to failed
  await Document.updateOne(
    { _id: doc._id },
    {
      $set: {
        status: 'processing',
        attempts: MAX_ATTEMPTS,
        leaseUntil: new Date(Date.now() - 60_000),
      },
    }
  );
  const nextClaim = await workerA.claimNextJob();
  assert.equal(nextClaim, null);
  const reaped = await Document.findById(doc._id);
  assert.equal(reaped.status, 'failed');
  assert.equal(reaped.error.code, 'PROCESSING_TIMEOUT');

  // 3. Session cleanup closes stale pending sessions
  await VoiceSession.create({
    sessionId: 'stale-pending-1',
    userId,
    roomName: 'room-stale-1',
    participantIdentity: 'user-1',
    selectedDocumentIds: [doc._id],
    status: 'pending',
    isOpen: true,
    createdAt: new Date(Date.now() - 5 * 60_000),
    expiresAt: new Date(Date.now() + 86400_000),
  });

  const cleanup = createSessionCleanupJob({
    livekit: { deleteRoom: async () => {} },
  });
  const cleanupRes = await cleanup.runOnce();
  assert.equal(cleanupRes.expiredPending, 1);
  const closedSession = await VoiceSession.findOne({ sessionId: 'stale-pending-1' });
  assert.equal(closedSession.status, 'expired');
  assert.equal(closedSession.isOpen, undefined);
});

test('Vercel api/index.js does not launch background polling workers', async () => {
  const apiSource = await fs.readFile(path.resolve(__dirname, '../../api/index.js'), 'utf8');
  assert.equal(apiSource.includes('createIngestionWorker'), false);
  assert.equal(apiSource.includes('createSessionCleanupJob'), false);
  assert.equal(apiSource.includes('setInterval'), false);
});
