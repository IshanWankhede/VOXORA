'use strict';

const { stt } = require('@livekit/agents');
const { env } = require('../../src/config/env');
const { createSarvamStt } = require('./sarvamStt');

class MockSTT extends stt.STT {
  constructor() {
    super({ streaming: false, interimResults: false });
    this.label = 'docucall-mock-stt';
    this._model = 'mock-stt-v1';
    this.language = 'en-IN';
  }

  get model() {
    return this._model;
  }

  updateOptions(options = {}) {
    if (options.language) {
      this.language = options.language;
    }
  }

  async _recognize() {
    return {
      type: stt.SpeechEventType.FINAL_TRANSCRIPT,
      alternatives: [
        {
          language: this.language,
          text: '',
          startTime: 0,
          endTime: 0,
          confidence: 1,
        },
      ],
    };
  }

  stream() {
    throw new Error('MockSTT does not support streaming; use streaming: false');
  }
}

function createStt(options = {}) {
  const provider = options.provider || env.STT_PROVIDER;
  if (provider === 'mock') {
    return new MockSTT();
  }
  if (provider === 'sarvam') {
    return createSarvamStt(options);
  }
  throw new Error(`Unsupported STT provider: ${provider}`);
}

module.exports = {
  MockSTT,
  createStt,
};
