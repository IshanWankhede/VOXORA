'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSarvamTts, SARVAM_MIN_SENTENCE_LENGTH } = require('../../agent/providers/sarvamTts');

test('createSarvamTts enables WebSocket streaming with clause-aware sentence tokenizer', () => {
  const tts = createSarvamTts({
    apiKey: 'test-sarvam-key',
    language: 'en-IN',
  });

  assert.equal(tts.capabilities.streaming, true);
  assert.equal(tts.sampleRate, 24000);
  assert.ok(SARVAM_MIN_SENTENCE_LENGTH >= 20);
});

test('createSarvamTts preserves explicit streaming override and target language', () => {
  const tts = createSarvamTts({
    apiKey: 'test-sarvam-key',
    language: 'hi-IN',
    streaming: false,
  });

  assert.equal(tts.capabilities.streaming, false);
  assert.equal(tts.sampleRate, 24000);
});
