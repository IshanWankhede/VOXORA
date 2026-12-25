'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_VAD_OPTIONS } = require('../../agent/providers/vad');
const { DEFAULT_TURN_HANDLING } = require('../../agent/agent');
const { createTurnController } = require('../../agent/turnHandlers');

test('DEFAULT_VAD_OPTIONS uses conservative thresholds to reject background noise and brief bursts', () => {
  assert.ok(DEFAULT_VAD_OPTIONS.activationThreshold >= 0.6);
  assert.ok(DEFAULT_VAD_OPTIONS.minSpeechDuration >= 120);
  assert.ok(DEFAULT_VAD_OPTIONS.minSilenceDuration >= 500);
  assert.equal(DEFAULT_VAD_OPTIONS.sampleRate, 16000);
});

test('DEFAULT_TURN_HANDLING requires STT-confirmed words and enables false-interruption recovery', () => {
  const { interruption, endpointing, preemptiveGeneration } = DEFAULT_TURN_HANDLING;
  assert.equal(interruption.enabled, true);
  assert.ok(interruption.minWords >= 1, 'Non-speech noise with 0 words must not interrupt');
  assert.ok(interruption.minDuration >= 550);
  assert.equal(interruption.resumeFalseInterruption, true);
  assert.ok(interruption.falseInterruptionTimeout >= 1000);
  assert.equal(endpointing.mode, 'fixed');
  assert.equal(preemptiveGeneration.enabled, true);
});

test('turnController stops speaking on explicit barge-in and preserves language state', async () => {
  let stopped = 0;
  const controller = createTurnController({
    sessionId: 'vad-test-1',
    sessionContext: { language: 'en-IN', documentNames: ['doc.pdf'] },
    onSpeak: async () => {},
    onStopSpeaking: async () => {
      stopped += 1;
    },
  });

  await controller.start();
  await controller.handleBargeIn('Wait, stop');
  assert.equal(stopped, 1);
  assert.equal(controller.getState().currentLanguage, 'en-IN');
});
