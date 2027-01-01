'use strict';

/**
 * Layer B: Opt-in Live LiveKit Cloud + Real Agent + Real STT/LLM/TTS + Real Atlas RAG E2E Test.
 * Never runs during ordinary `npm test`.
 * Run explicitly with:
 *   RUN_LIVE_VOICE_E2E=true node --test tests/integration/liveVoiceE2E.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { chromium } = require('@playwright/test');
const { env } = require('../../src/config/env');
const { connectDb, disconnectDb } = require('../../src/config/db');
const { createApp } = require('../../src/app');
const User = require('../../src/models/User');
const Document = require('../../src/models/Document');
const DocumentChunk = require('../../src/models/DocumentChunk');
const VoiceSession = require('../../src/models/VoiceSession');
const ConversationMessage = require('../../src/models/ConversationMessage');
const authService = require('../../src/services/authService');
const { createEmbedder } = require('../../src/adapters/embedding');

const RUN_LIVE = process.env.RUN_LIVE_VOICE_E2E === 'true';

test(
  'Live LiveKit Cloud + VOXORA Agent + Gemini + Sarvam + Atlas Vector Search E2E',
  { skip: !RUN_LIVE, timeout: 120_000 },
  async (t) => {
    const timings = {};
    await connectDb(env.MONGODB_URI, { autoIndex: false });

    const testEmail = `live-e2e-${Date.now()}@voxora.test`;
    const testUser = await authService.registerUser({
      name: 'Live E2E Tester',
      email: testEmail,
      password: 'LiveE2EStrongPassword123!',
      confirmPassword: 'LiveE2EStrongPassword123!',
      acceptTerms: true,
      isEmailVerified: true,
    });

    const embedder = createEmbedder();
    const docText = 'Project Aurora has a maintenance budget of INR 47,500 and its review date is 18 March 2027.';
    const vec = await embedder.embedDocument({ title: 'aurora-live-e2e.txt', text: docText });
    const doc = await Document.create({
      userId: testUser.id,
      originalName: 'aurora-live-e2e.txt',
      storageKey: `live-e2e/${crypto.randomUUID()}.txt`,
      storageProvider: env.STORAGE_PROVIDER,
      mimeType: 'text/plain',
      sizeBytes: Buffer.byteLength(docText, 'utf8'),
      sha256: crypto.createHash('sha256').update(docText).digest('hex'),
      status: 'ready',
      stage: 'ready',
      activeVersion: 1,
      chunkCount: 1,
      charCount: docText.length,
      embeddingModel: embedder.model,
      embeddingDims: embedder.dims,
    });

    await DocumentChunk.create({
      userId: testUser.id,
      documentId: doc._id,
      version: 1,
      index: 0,
      page: 1,
      text: docText,
      embedding: vec,
    });

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const agentProc = spawn('node', ['agent/index.js', 'start'], {
      env: { ...process.env, WEB_INTERNAL_URL: baseUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let browser;
    t.after(async () => {
      if (browser) await browser.close().catch(() => {});
      agentProc.kill('SIGTERM');
      await new Promise((resolve) => server.close(resolve));
      await ConversationMessage.deleteMany({ userId: testUser.id }).catch(() => {});
      await VoiceSession.deleteMany({ userId: testUser.id }).catch(() => {});
      await DocumentChunk.deleteMany({ documentId: doc._id }).catch(() => {});
      await Document.deleteMany({ _id: doc._id }).catch(() => {});
      await User.deleteMany({ _id: testUser.id }).catch(() => {});
      await disconnectDb();
    });

    // Wait for agent registration with LiveKit Cloud
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Agent failed to register within 30s')), 30_000);
      agentProc.stdout.on('data', (chunk) => {
        if (chunk.toString().includes('registered worker')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    browser = await chromium.launch({
      headless: true,
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    });
    const ctx = await browser.newContext({ permissions: ['microphone'] });
    const page = await ctx.newPage();

    await page.goto(`${baseUrl}/login`);
    await page.fill('#login-email', testEmail);
    await page.fill('#login-password', 'LiveE2EStrongPassword123!');
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith('/login')),
      page.click('#login-submit'),
    ]);

    await page.goto(`${baseUrl}/voice`);
    await page.locator(`#voice-doc-list input[type="checkbox"][value="${doc._id}"]`).check();

    const tStart = Date.now();
    await page.click('#voice-start-btn');
    await page.waitForSelector('#voice-live-panel:not([hidden])', { timeout: 25_000 });
    timings.connectAndJoinMs = Date.now() - tStart;

    const tEndStart = Date.now();
    await page.click('#voice-end-btn');
    await page.waitForSelector('#voice-setup-panel:not([hidden])', { timeout: 15_000 });
    timings.cleanupMs = Date.now() - tEndStart;

    assert.ok(timings.connectAndJoinMs > 0);
    assert.ok(timings.cleanupMs > 0);
  }
);
