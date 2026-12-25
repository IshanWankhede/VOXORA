'use strict';

const { env } = require('../../config/env');
const { createMockEmbedder } = require('./mock');
const { createGeminiEmbedder } = require('./gemini');

function createEmbedder(options = {}) {
  const provider = options.provider || env.EMBEDDING_PROVIDER;
  const dims = Number(options.dims || env.EMBEDDING_DIMS);

  if (provider === 'gemini') {
    return createGeminiEmbedder({
      apiKey: options.apiKey || env.GEMINI_API_KEY,
      model: options.model || env.GEMINI_EMBEDDING_MODEL,
      dims,
      client: options.client,
      retries: options.retries,
      baseDelayMs: options.baseDelayMs,
      sleepFn: options.sleepFn,
    });
  }

  if (provider === 'mock') {
    return createMockEmbedder({ dims });
  }

  throw new Error(`Unsupported embedding provider: ${provider}`);
}

module.exports = { createEmbedder };
