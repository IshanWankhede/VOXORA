'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { stt, tts, llm } = require('@livekit/agents');
const sarvam = require('@livekit/agents-plugin-sarvam');
const google = require('@livekit/agents-plugin-google');
const { createStt, MockSTT } = require('../../agent/providers/stt');
const { createTts, MockTTS, createToneFrame, SAMPLE_RATE } = require('../../agent/providers/tts');
const { createLlm, MockLLM } = require('../../agent/providers/llm');
const { SARVAM_STT_MODEL } = require('../../agent/providers/sarvamStt');
const { SARVAM_TTS_MODEL } = require('../../agent/providers/sarvamTts');

test('mock STT extends @livekit/agents stt.STT and returns final transcript event', async () => {
  const instance = createStt({ provider: 'mock' });
  assert.ok(instance instanceof MockSTT);
  assert.ok(instance instanceof stt.STT);
  assert.equal(instance.label, 'docucall-mock-stt');
  instance.updateOptions({ language: 'hi-IN' });
  const result = await instance._recognize(Buffer.alloc(0));
  assert.equal(result.type, stt.SpeechEventType.FINAL_TRANSCRIPT);
  assert.equal(result.alternatives[0].language, 'hi-IN');
});

test('mock TTS extends @livekit/agents tts.TTS and generates valid PCM tone frame', () => {
  const instance = createTts({ provider: 'mock' });
  assert.ok(instance instanceof MockTTS);
  assert.ok(instance instanceof tts.TTS);
  assert.equal(instance.label, 'docucall-mock-tts');
  instance.updateOptions({ targetLanguageCode: 'mr-IN' });
  assert.equal(instance.targetLanguageCode, 'mr-IN');

  const frame = createToneFrame(100, 440);
  assert.equal(frame.sampleRate, SAMPLE_RATE);
  assert.equal(frame.samplesPerChannel, 1600);
});

test('mock LLM extends @livekit/agents llm.LLM', () => {
  const instance = createLlm({ provider: 'mock' });
  assert.ok(instance instanceof MockLLM);
  assert.ok(instance instanceof llm.LLM);
  assert.equal(instance.label(), 'docucall-mock-llm');
  assert.equal(instance.model, 'mock-llm-v1');
});

test('sarvam STT/TTS and gemini LLM adapters construct with expected models and language handling', () => {
  const sStt = createStt({ provider: 'sarvam', apiKey: 'test-sarvam-key', language: 'auto' });
  assert.ok(sStt instanceof sarvam.STT);
  assert.equal(SARVAM_STT_MODEL, 'saaras:v3');

  const sTts = createTts({ provider: 'sarvam', apiKey: 'test-sarvam-key', language: 'mr-IN' });
  assert.ok(sTts instanceof sarvam.TTS);
  assert.equal(SARVAM_TTS_MODEL, 'bulbul:v3');

  const gLlm = createLlm({ provider: 'gemini', apiKey: 'test-gemini-key', model: 'gemini-2.5-flash' });
  assert.ok(gLlm instanceof google.LLM);
  assert.equal(gLlm.model, 'gemini-2.5-flash');
});

test('opt-in live speech provider test', { skip: process.env.RUN_LIVE_TESTS !== '1' }, async () => {
  const sTts = createTts({ provider: 'sarvam', language: 'en-IN' });
  assert.ok(sTts instanceof sarvam.TTS);
});
