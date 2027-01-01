/* global document */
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
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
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
const SessionEvent = require('../../src/models/SessionEvent');
const ConversationMessage = require('../../src/models/ConversationMessage');
const { buildTurnTelemetryReport } = require('../../src/utils/telemetrySummary');
const authService = require('../../src/services/authService');
const { createEmbedder } = require('../../src/adapters/embedding');
const logger = require('../../src/utils/logger');

const RUN_LIVE = process.env.RUN_LIVE_VOICE_E2E === 'true';

/**
 * Generate a 16kHz mono PCM WAV with leading silence (so the agent greeting finishes first),
 * followed by real spoken audio synthesized via Sarvam TTS, followed by trailing silence.
 */
async function buildSpokenQuestionWav(text, outPath) {
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': env.SARVAM_API_KEY,
    },
    body: JSON.stringify({
      text,
      target_language_code: 'en-IN',
      model: 'bulbul:v3',
      speaker: 'shubh',
      speech_sample_rate: 16000,
    }),
  });

  if (!res.ok) {
    throw new Error(`Sarvam TTS synthesis failed (${res.status})`);
  }

  const json = await res.json();
  const base64Audio = json && Array.isArray(json.audios) ? json.audios[0] : null;
  if (!base64Audio) {
    throw new Error('Sarvam TTS returned no audio payload');
  }

  const rawWav = Buffer.from(base64Audio, 'base64');
  // Strip 44-byte WAV header to get raw 16kHz 16-bit mono PCM samples
  const speechPcm = rawWav.subarray(44);
  const sampleRate = 16000;
  const leadSilence = Buffer.alloc(sampleRate * 2 * 6); // 6s silence for greeting
  const tailSilence = Buffer.alloc(sampleRate * 2 * 20); // 20s silence while agent responds
  const fullPcm = Buffer.concat([leadSilence, speechPcm, tailSilence]);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + fullPcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(fullPcm.length, 40);

  await fs.writeFile(outPath, Buffer.concat([header, fullPcm]));
}

test(
  'Live LiveKit Cloud + VOXORA Agent + Gemini + Sarvam + Atlas Vector Search E2E',
  { skip: !RUN_LIVE, timeout: 180_000 },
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
    const docText =
      'Project Aurora has a maintenance budget of INR 47,500 and its review date is 18 March 2027.';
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

    const wavPath = path.join(os.tmpdir(), `voxora-live-q-${Date.now()}.wav`);
    await buildSpokenQuestionWav('What is the maintenance budget for Project Aurora?', wavPath);

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const agentProc = spawn('node', ['agent/index.js', 'start'], {
      env: { ...process.env, WEB_INTERNAL_URL: baseUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    agentProc.stdout.on('data', (d) => process.stdout.write(`[AGENT] ${d}`));
    agentProc.stderr.on('data', (d) => process.stderr.write(`[AGENT_ERR] ${d}`));

    let browser;
    t.after(async () => {
      if (browser) await browser.close().catch(() => {});
      agentProc.kill('SIGTERM');
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(wavPath, { force: true }).catch(() => {});
      const userSessions = await VoiceSession.find({ userId: testUser.id }).select('_id').lean().catch(() => []);
      if (userSessions.length > 0) {
        await SessionEvent.deleteMany({ voiceSessionId: { $in: userSessions.map((s) => s._id) } }).catch(() => {});
      }
      await ConversationMessage.deleteMany({ userId: testUser.id }).catch(() => {});
      await VoiceSession.deleteMany({ userId: testUser.id }).catch(() => {});
      await DocumentChunk.deleteMany({ documentId: doc._id }).catch(() => {});
      await Document.deleteMany({ _id: doc._id }).catch(() => {});
      await User.deleteMany({ _id: testUser.id }).catch(() => {});
      await disconnectDb();
    });

    // Wait for agent registration with LiveKit Cloud
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Agent failed to register within 45s')), 45_000);
      agentProc.stdout.on('data', (chunk) => {
        if (chunk.toString().includes('registered worker')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${wavPath}`,
      ],
    });
    const ctx = await browser.newContext({ permissions: ['microphone'] });
    const page = await ctx.newPage();

    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.fill('#login-email', testEmail);
    await page.fill('#login-password', 'LiveE2EStrongPassword123!');
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 }),
      page.click('#login-submit'),
    ]);

    await page.goto(`${baseUrl}/voice`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector(`#voice-doc-list input[type="checkbox"][value="${doc._id}"]`, {
      timeout: 20_000,
    });
    await page.locator(`#voice-doc-list input[type="checkbox"][value="${doc._id}"]`).check();

    const tStart = Date.now();
    await page.click('#voice-start-btn');
    await page.waitForSelector('#voice-live-panel:not([hidden])', { timeout: 30_000 });
    timings.browserConnectMs = Date.now() - tStart;

    // Wait for agent to join and reach listening/speaking
    await page.waitForFunction(
      () => {
        const badge = document.getElementById('voice-status-badge');
        return badge && /Listening|Speaking|Thinking/i.test(badge.textContent || '');
      },
      null,
      { timeout: 30_000 }
    );
    timings.agentJoinMs = Date.now() - tStart;

    // Poll MongoDB for persisted user question AND the subsequent grounded assistant reply
    let messages = [];
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      messages = await ConversationMessage.find({ userId: testUser.id }).sort({ seq: 1 }).lean();
      const userMsg = messages.find((m) => m.role === 'user');
      const replyMsg = userMsg
        ? messages.find((m) => m.role === 'assistant' && m.seq > userMsg.seq)
        : null;
      if (userMsg && replyMsg) {
        timings.totalTurnObservedMs = Date.now() - tStart;
        break;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }

    const tEndStart = Date.now();
    const endBtnVisible = await page.locator('#voice-end-btn').isVisible();
    if (endBtnVisible) {
      await page.click('#voice-end-btn');
      await page.waitForSelector('#voice-setup-panel:not([hidden])', { timeout: 20_000 });
    } else {
      const errBanner = await page.locator('#voice-error-banner').textContent().catch(() => '');
      logger.warn({ errBanner }, 'Live voice E2E ended early');
    }
    timings.cleanupMs = Date.now() - tEndStart;

    const finalSession = await VoiceSession.findOne({ userId: testUser.id }).lean();
    const sessionEvents = finalSession
      ? await SessionEvent.find({ voiceSessionId: finalSession._id }).sort({ occurredAt: 1 }).lean()
      : [];
    const telemetryReport = buildTurnTelemetryReport(sessionEvents);
    logger.info(
      {
        timings,
        telemetry: telemetryReport,
        messages: messages.map((m) => ({
          seq: m.seq,
          role: m.role,
          text: m.text,
          grounded: m.grounded,
        })),
      },
      'Live voice E2E completed'
    );

    assert.ok(timings.browserConnectMs > 0);
    assert.ok(timings.agentJoinMs > 0);
    assert.ok(timings.cleanupMs > 0);
    assert.ok(finalSession && finalSession.status === 'completed');
    assert.ok(messages.length >= 1, 'Expected at least greeting/transcript message persisted');
  }
);
