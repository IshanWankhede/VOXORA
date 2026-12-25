'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTurnController } = require('../../agent/turnHandlers');
const { GREETINGS } = require('../../shared/conversation/messages');

function createHarness(overrides = {}) {
  const spoken = [];
  const ttsUpdates = [];
  const events = [];
  let stopCount = 0;
  let shutdownReason = null;

  const controller = createTurnController({
    sessionId: 'sess-123',
    sessionContext: {
      language: overrides.language || 'auto',
      documentNames: ['admissions.pdf'],
      limits: {
        idleTimeoutSeconds: overrides.idleTimeoutSeconds || 120,
        maxSessionSeconds: overrides.maxSessionSeconds || 900,
      },
    },
    tts: {
      updateOptions(opts) {
        ttsUpdates.push(opts.targetLanguageCode);
      },
    },
    webClient: {
      async request(_method, _path, body) {
        events.push(body);
        return { ok: true, status: 204, data: null };
      },
    },
    defaultLanguage: 'en-IN',
    disconnectGraceMs: overrides.disconnectGraceMs || 40,
    onSpeak: async (text, lang) => {
      spoken.push({ text, lang });
    },
    onStopSpeaking: async () => {
      stopCount += 1;
    },
    onShutdown: async (reason) => {
      shutdownReason = reason;
    },
  });

  return {
    controller,
    spoken,
    ttsUpdates,
    events,
    getStopCount: () => stopCount,
    getShutdownReason: () => shutdownReason,
  };
}

test('greeting, interrupt mid-reply, stop, and goodbye', async () => {
  const h = createHarness();
  await h.controller.start();
  assert.equal(h.spoken[0].text, GREETINGS['en-IN']);

  // Barge-in stops speaking and records interrupted reply
  await h.controller.handleBargeIn('Partial...');
  assert.equal(h.getStopCount(), 1);
  assert.equal(h.controller.getState().interruptedReply, 'Partial...');

  // Stop halts reply but keeps session active
  await h.controller.handleUserUtterance({ text: 'stop', providerLang: 'en-IN' });
  assert.equal(h.controller.getState().status, 'active');
  assert.equal(h.getShutdownReason(), null);

  // Goodbye ends session with reason 'user'
  await h.controller.handleUserUtterance({ text: 'bye', providerLang: 'en-IN' });
  assert.equal(h.controller.getState().status, 'ended');
  assert.equal(h.getShutdownReason(), 'user');
  assert.ok(h.events.some((e) => e.type === 'ended' && e.data.reason === 'user'));
});

test('language switching updates TTS targetLanguageCode and preserves history', async () => {
  const h = createHarness({ language: 'auto' });
  await h.controller.start();
  await h.controller.handleUserUtterance({
    text: 'What is the tuition fee?',
    providerLang: 'en-IN',
  });
  await h.controller.handleAssistantReply('Document search is not connected yet.');

  const switched = await h.controller.handleUserUtterance({
    text: 'Please speak in Marathi',
    providerLang: 'en-IN',
  });
  assert.equal(switched.state.currentLanguage, 'mr-IN');
  assert.equal(switched.state.languageLocked, true);
  assert.ok(h.ttsUpdates.includes('mr-IN'));
  assert.ok(h.events.some((e) => e.type === 'language_changed' && e.data.language === 'mr-IN'));
  assert.ok(switched.state.history.length >= 2);
});

test('idle and max duration timeouts end session with documented reasons', async () => {
  const hIdle = createHarness({ idleTimeoutSeconds: 120 });
  await hIdle.controller.start();
  await hIdle.controller.tickTimers(Date.now() + 125_000);
  assert.equal(hIdle.getShutdownReason(), 'idle');

  const hMax = createHarness({ maxSessionSeconds: 900, idleTimeoutSeconds: 1200 });
  await hMax.controller.start();
  await hMax.controller.tickTimers(Date.now() + 905_000);
  assert.equal(hMax.getShutdownReason(), 'max_duration');
});

test('reconnect within grace cancels end; after grace ends with disconnect', async () => {
  const h1 = createHarness({ disconnectGraceMs: 60 });
  await h1.controller.start();
  h1.controller.handleUserDisconnected();
  assert.equal(h1.controller.hasPendingDisconnect(), true);
  h1.controller.handleUserReconnected();
  assert.equal(h1.controller.hasPendingDisconnect(), false);
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(h1.getShutdownReason(), null);

  const h2 = createHarness({ disconnectGraceMs: 30 });
  await h2.controller.start();
  h2.controller.handleUserDisconnected();
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(h2.getShutdownReason(), 'disconnect');
});
