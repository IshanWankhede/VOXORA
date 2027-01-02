'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { connectDb, disconnectDb } = require('../../src/config/db');
const { loadConfig } = require('../../src/config/env');
const { createDocumentService } = require('../../src/services/documentService');
const { createIngestionDispatchService } = require('../../src/services/ingestionDispatchService');

function createCaptureLogger() {
  const entries = [];
  const push = (level) => (obj, msg) => {
    entries.push({ level, obj, msg, serialized: JSON.stringify({ obj, msg }) });
  };
  return {
    entries,
    info: push('info'),
    warn: push('warn'),
    error: push('error'),
    debug: push('debug'),
  };
}

test('loadConfig parses GitHub Actions dispatch environment variables with safe defaults', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    GITHUB_ACTIONS_TOKEN: '  ghp_example_token_123  ',
  });
  assert.equal(config.GITHUB_ACTIONS_TOKEN, 'ghp_example_token_123');
  assert.equal(config.GITHUB_REPOSITORY, 'IshanWankhede/VOXORA');
  assert.equal(config.GITHUB_INGEST_WORKFLOW, 'ingest-worker.yml');
  assert.equal(config.GITHUB_INGEST_REF, 'main');

  const emptyConfig = loadConfig({
    NODE_ENV: 'test',
    GITHUB_ACTIONS_TOKEN: '   ',
  });
  assert.equal(emptyConfig.GITHUB_ACTIONS_TOKEN, undefined);
});

test('ingestionDispatchService skips safely when token is missing', async () => {
  const log = createCaptureLogger();
  let called = 0;
  const service = createIngestionDispatchService({
    token: undefined,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    logger: log,
    fetchFn: async () => {
      called += 1;
      return { ok: true, status: 204 };
    },
  });

  assert.equal(service.isConfigured(), false);
  const res = await service.dispatchIngest({ documentId: 'doc-1', reason: 'upload' });
  assert.deepEqual(res, { dispatched: false, reason: 'not_configured' });
  assert.equal(called, 0);
});

test('ingestionDispatchService handles HTTP errors, timeouts, and coalesces duplicates without leaking token', async () => {
  const secretToken = 'github_pat_super_secret_value_999';
  const log = createCaptureLogger();

  for (const status of [401, 403, 404, 429, 500]) {
    const svc = createIngestionDispatchService({
      token: secretToken,
      repository: 'IshanWankhede/VOXORA',
      workflow: 'ingest-worker.yml',
      ref: 'main',
      cooldownMs: 0,
      logger: log,
      fetchFn: async () => ({
        ok: false,
        status,
        headers: { get: (k) => (k === 'x-ratelimit-remaining' ? '0' : null) },
      }),
    });
    const res = await svc.dispatchIngest({ documentId: 'doc-err', reason: 'upload' });
    assert.equal(res.dispatched, false);
    assert.equal(res.reason, 'http_error');
    assert.equal(res.status, status);
  }

  // Network error containing token in message must be redacted
  const netSvc = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 0,
    logger: log,
    fetchFn: async () => {
      throw new Error(`Request failed with ${secretToken}`);
    },
  });
  const netRes = await netSvc.dispatchIngest({ documentId: 'doc-net', reason: 'upload' });
  assert.deepEqual(netRes, { dispatched: false, reason: 'network_error' });

  // Timeout when fetch never resolves (even if it ignores signal) and signal must be aborted
  let capturedSignal = null;
  const timeoutSvc = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 0,
    timeoutMs: 20,
    logger: log,
    fetchFn: (_url, init) => {
      capturedSignal = init.signal;
      return new Promise(() => {});
    },
  });
  const timeoutRes = await timeoutSvc.dispatchIngest({ documentId: 'doc-to', reason: 'upload' });
  assert.deepEqual(timeoutRes, { dispatched: false, reason: 'timeout' });
  assert.equal(capturedSignal.aborted, true);

  // Timer cleanup after success and failure: long timeoutMs must be cleared immediately
  const successCleanupSvc = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 0,
    timeoutMs: 60_000,
    logger: log,
    fetchFn: async () => ({ ok: true, status: 204 }),
  });
  const tStart = Date.now();
  assert.deepEqual(await successCleanupSvc.dispatchIngest({ documentId: 'doc-ok', reason: 'upload' }), {
    dispatched: true,
    status: 204,
  });
  assert.ok(Date.now() - tStart < 1000);

  const failCleanupSvc = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 0,
    timeoutMs: 60_000,
    logger: log,
    fetchFn: async () => {
      throw new Error('ECONNRESET');
    },
  });
  const fStart = Date.now();
  assert.deepEqual(await failCleanupSvc.dispatchIngest({ documentId: 'doc-fail', reason: 'upload' }), {
    dispatched: false,
    reason: 'network_error',
  });
  assert.ok(Date.now() - fStart < 1000);

  // Coalesce concurrent and rapid bursts into one GitHub API call
  let calls = 0;
  let releaseFetch;
  const burstSvc = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 5000,
    logger: log,
    fetchFn: async () => {
      calls += 1;
      await new Promise((r) => {
        releaseFetch = r;
      });
      return { ok: true, status: 204 };
    },
  });

  const p1 = burstSvc.dispatchIngest({ documentId: 'doc-a', reason: 'upload' });
  const p2 = burstSvc.dispatchIngest({ documentId: 'doc-b', reason: 'upload' });
  assert.deepEqual(await p2, { dispatched: false, reason: 'in_flight' });
  releaseFetch();
  assert.deepEqual(await p1, { dispatched: true, status: 204 });
  const p3 = await burstSvc.dispatchIngest({ documentId: 'doc-c', reason: 'upload' });
  assert.deepEqual(p3, { dispatched: false, reason: 'coalesced' });
  assert.equal(calls, 1);

  for (const entry of log.entries) {
    assert.equal(entry.serialized.includes(secretToken), false);
  }
});

test('documentService triggers GitHub dispatch only after queued persistence and never fails upload on dispatch error', async (t) => {
  const mongod = await MongoMemoryServer.create();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxora-dispatch-'));
  await connectDb(mongod.getUri());

  t.after(async () => {
    await disconnectDb();
    await mongod.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const userId = new mongoose.Types.ObjectId();
  const secretToken = 'github_pat_doc_service_test_secret';
  const log = createCaptureLogger();
  const requests = [];

  const ingestionDispatch = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 0,
    logger: log,
    fetchFn: async (url, init) => {
      requests.push({ url, method: init.method, body: JSON.parse(init.body), headers: init.headers });
      return { ok: true, status: 204 };
    },
  });

  const storageDir = path.join(tmpDir, 'storage');
  const docService = createDocumentService({
    storageDir,
    storageProvider: 'local',
    ingestionDispatch,
  });

  const file1Path = path.join(tmpDir, 'sample1.txt');
  fs.writeFileSync(file1Path, 'VOXORA automatic ingestion dispatch test document 1');

  const doc1 = await docService.ingestUpload({
    userId,
    file: {
      path: file1Path,
      originalname: 'sample1.txt',
      mimetype: 'text/plain',
      size: fs.statSync(file1Path).size,
    },
  });
  await ingestionDispatch.whenIdle();

  assert.equal(doc1.status, 'queued');
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    'https://api.github.com/repos/IshanWankhede/VOXORA/actions/workflows/ingest-worker.yml/dispatches'
  );
  assert.equal(requests[0].method, 'POST');
  assert.deepEqual(requests[0].body, { ref: 'main' });
  assert.equal(requests[0].headers.Authorization, `Bearer ${secretToken}`);
  assert.equal(JSON.stringify(doc1).includes(secretToken), false);

  // Duplicate document (11000) fails DB persistence and must NOT trigger dispatch
  const dupPath = path.join(tmpDir, 'sample1-dup.txt');
  fs.writeFileSync(dupPath, 'VOXORA automatic ingestion dispatch test document 1');
  await assert.rejects(
    () =>
      docService.ingestUpload({
        userId,
        file: {
          path: dupPath,
          originalname: 'sample1-dup.txt',
          mimetype: 'text/plain',
          size: fs.statSync(dupPath).size,
        },
      }),
    (err) => err.code === 'DUPLICATE_DOCUMENT'
  );
  await ingestionDispatch.whenIdle();
  assert.equal(requests.length, 1);

  // GitHub API 503 failure must NOT fail document upload
  const failingDispatch = createIngestionDispatchService({
    token: secretToken,
    repository: 'IshanWankhede/VOXORA',
    workflow: 'ingest-worker.yml',
    ref: 'main',
    cooldownMs: 0,
    logger: log,
    fetchFn: async () => ({ ok: false, status: 503, headers: { get: () => null } }),
  });
  const docServiceFailingDispatch = createDocumentService({
    storageDir,
    storageProvider: 'local',
    ingestionDispatch: failingDispatch,
  });

  const file2Path = path.join(tmpDir, 'sample2.txt');
  fs.writeFileSync(file2Path, 'VOXORA upload succeeds even when GitHub API returns 503');
  const doc2 = await docServiceFailingDispatch.ingestUpload({
    userId,
    file: {
      path: file2Path,
      originalname: 'sample2.txt',
      mimetype: 'text/plain',
      size: fs.statSync(file2Path).size,
    },
  });
  await failingDispatch.whenIdle();
  assert.equal(doc2.status, 'queued');

  for (const entry of log.entries) {
    assert.equal(entry.serialized.includes(secretToken), false);
  }
});
