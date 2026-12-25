'use strict';

const { env } = require('../../config/env');
const { createMemoryVectorStore } = require('./memory');
const { createAtlasVectorStore } = require('./atlas');

function createVectorStore(options = {}) {
  const provider = options.provider || env.VECTOR_STORE;

  if (provider === 'atlas') {
    return createAtlasVectorStore({ indexName: options.indexName });
  }
  if (provider === 'memory') {
    return createMemoryVectorStore();
  }

  throw new Error(`Unsupported vector store provider: ${provider}`);
}

module.exports = { createVectorStore };
