'use strict';

const { env } = require('../../config/env');
const { createMockLlm } = require('./mock');
const { createGeminiLlm } = require('./gemini');

function createLlm(options = {}) {
  const provider = options.provider || env.LLM_PROVIDER;

  if (provider === 'gemini') {
    return createGeminiLlm({
      apiKey: options.apiKey || env.GEMINI_API_KEY,
      model: options.model || env.GEMINI_LLM_MODEL,
      timeoutMs: options.timeoutMs,
      client: options.client,
    });
  }

  if (provider === 'mock') {
    return createMockLlm();
  }

  throw new Error(`Unsupported LLM provider: ${provider}`);
}

module.exports = { createLlm };
