'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../../../src/app');
const authService = require('../../../src/services/authService');
const { createDocumentService } = require('../../../src/services/documentService');
const { createRetrievalService } = require('../../../src/services/retrievalService');
const { createVoiceSessionService } = require('../../../src/services/voiceSessionService');
const { createIngestionWorker } = require('../../../src/jobs/ingestionWorker');
const { createEmbedder } = require('../../../src/adapters/embedding');
const { createMemoryVectorStore } = require('../../../src/adapters/vector/memory');
const { startTestDb, clearTestDb, stopTestDb } = require('../../helpers/db');

async function startE2EServer() {
  await startTestDb();
  await clearTestDb();

  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'voxora-e2e-'));
  const embedder = createEmbedder({ provider: 'mock' });
  const vectorStore = createMemoryVectorStore();

  const fakeLivekit = {
    url: 'wss://mock-livekit.voxora.test',
    isConfigured: () => true,
    mintUserToken: async ({ roomName, identity, sessionId }) =>
      `lk-mock.${roomName}.${identity}.${sessionId}`,
    deleteRoom: async () => {},
  };

  const documentService = createDocumentService({
    storageProvider: 'local',
    storageDir,
  });
  const retrievalService = createRetrievalService({ embedder, vectorStore });
  const sessionService = createVoiceSessionService({
    livekit: fakeLivekit,
    retrievalService,
  });

  const worker = createIngestionWorker({
    storageProvider: 'local',
    storageDir,
    embedder,
    pollIntervalMs: 150,
  });
  worker.start();

  const app = createApp({
    auth: {
      loginRateLimiter: (_req, _res, next) => next(),
      emailRateLimiter: (_req, _res, next) => next(),
      otpVerifyRateLimiter: (_req, _res, next) => next(),
    },
    documents: {
      documentService,
      uploadRateLimiter: (_req, _res, next) => next(),
    },
    knowledge: {
      documentService,
      retrievalService,
      searchRateLimiter: (_req, _res, next) => next(),
    },
    sessions: {
      sessionService,
      createSessionLimiter: (_req, _res, next) => next(),
      tokenLimiter: (_req, _res, next) => next(),
    },
    internal: {
      sessionService,
      token: 'e2e-internal-service-token-1234567890',
    },
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const owner = await authService.registerUser({
    name: 'E2E Owner',
    email: 'e2e-owner@voxora.test',
    password: 'StrongPassword123!',
    confirmPassword: 'StrongPassword123!',
    acceptTerms: true,
    isEmailVerified: true,
  });

  const other = await authService.registerUser({
    name: 'E2E Other',
    email: 'e2e-other@voxora.test',
    password: 'StrongPassword123!',
    confirmPassword: 'StrongPassword123!',
    acceptTerms: true,
    isEmailVerified: true,
  });

  async function stop() {
    await worker.stop();
    await new Promise((resolve) => server.close(resolve));
    await stopTestDb();
    await fs.rm(storageDir, { recursive: true, force: true });
  }

  return {
    baseUrl,
    owner,
    other,
    internalToken: 'e2e-internal-service-token-1234567890',
    storageDir,
    stop,
  };
}

async function loginInBrowser(page, baseUrl, email, password = 'StrongPassword123!') {
  await page.goto(`${baseUrl}/login`);
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login')),
    page.click('#login-submit'),
  ]);
}

module.exports = {
  startE2EServer,
  loginInBrowser,
};
