'use strict';

const { tts, DEFAULT_API_CONNECT_OPTIONS } = require('@livekit/agents');
const { AudioFrame } = require('@livekit/rtc-node');
const { env } = require('../../src/config/env');
const { createSarvamTts } = require('./sarvamTts');

const SAMPLE_RATE = 16000;
const NUM_CHANNELS = 1;

function createToneFrame(durationMs = 120, frequencyHz = 440) {
  const numSamples = Math.floor((SAMPLE_RATE * durationMs) / 1000);
  const data = new Int16Array(numSamples);
  const amplitude = 0.08 * 32767;
  for (let i = 0; i < numSamples; i += 1) {
    data[i] = Math.round(amplitude * Math.sin((2 * Math.PI * frequencyHz * i) / SAMPLE_RATE));
  }
  return new AudioFrame(data, SAMPLE_RATE, NUM_CHANNELS, numSamples);
}

class MockChunkedStream extends tts.ChunkedStream {
  constructor(text, instance, connOptions, abortSignal) {
    super(text, instance, connOptions, abortSignal);
    this.label = 'docucall-mock-tts';
  }

  async run() {
    this.queue.put({
      requestId: 'mock-req',
      segmentId: 'mock-seg',
      frame: createToneFrame(120, 440),
      final: true,
    });
  }
}

class MockTTS extends tts.TTS {
  constructor() {
    super(SAMPLE_RATE, NUM_CHANNELS, { streaming: false });
    this.label = 'docucall-mock-tts';
    this._model = 'mock-tts-v1';
    this.targetLanguageCode = 'en-IN';
  }

  get model() {
    return this._model;
  }

  updateOptions(options = {}) {
    if (options.targetLanguageCode) {
      this.targetLanguageCode = options.targetLanguageCode;
    }
  }

  synthesize(text, connOptions = DEFAULT_API_CONNECT_OPTIONS, abortSignal) {
    return new MockChunkedStream(text, this, connOptions, abortSignal);
  }

  stream() {
    throw new Error('MockTTS does not support streaming; use streaming: false');
  }
}

function createTts(options = {}) {
  const provider = options.provider || env.TTS_PROVIDER;
  if (provider === 'mock') {
    return new MockTTS();
  }
  if (provider === 'sarvam') {
    return createSarvamTts(options);
  }
  throw new Error(`Unsupported TTS provider: ${provider}`);
}

module.exports = {
  MockTTS,
  createTts,
  createToneFrame,
  SAMPLE_RATE,
  NUM_CHANNELS,
};
