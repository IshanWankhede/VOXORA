'use strict';

const { llm, DEFAULT_API_CONNECT_OPTIONS } = require('@livekit/agents');
const { env } = require('../../src/config/env');
const { createGeminiAgentLlm } = require('./geminiLlm');

class MockLLMStream extends llm.LLMStream {
  constructor(instance, opts) {
    super(instance, opts);
    this.replyText = opts.replyText || 'Mock assistant reply.';
  }

  async run() {
    this.queue.put({
      id: 'mock-chunk',
      delta: {
        role: 'assistant',
        content: this.replyText,
      },
    });
  }
}

class MockLLM extends llm.LLM {
  constructor(options = {}) {
    super();
    this._model = 'mock-llm-v1';
    this._replyText = options.replyText || 'Mock assistant reply.';
  }

  label() {
    return 'docucall-mock-llm';
  }

  get model() {
    return this._model;
  }

  chat({ chatCtx, toolCtx, connOptions = DEFAULT_API_CONNECT_OPTIONS }) {
    return new MockLLMStream(this, {
      chatCtx,
      toolCtx,
      connOptions,
      replyText: this._replyText,
    });
  }
}

function createLlm(options = {}) {
  const provider = options.provider || env.LLM_PROVIDER;
  if (provider === 'mock') {
    return new MockLLM(options);
  }
  if (provider === 'gemini') {
    return createGeminiAgentLlm(options);
  }
  throw new Error(`Unsupported LLM provider: ${provider}`);
}

module.exports = {
  MockLLM,
  createLlm,
};
