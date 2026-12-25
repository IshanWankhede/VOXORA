'use strict';

const crypto = require('node:crypto');

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

/**
 * Deterministic, L2-normalized hashed bag-of-words embedding for offline tests/dev.
 * Supports meaningful cosine similarity ranking with zero network calls.
 */
function createMockEmbedder(options = {}) {
  const dims = Number(options.dims) || 768;

  function embedOne(text) {
    const vec = new Float64Array(dims);
    const tokens = tokenize(text);

    if (tokens.length === 0) {
      vec[0] = 1;
      return Array.from(vec);
    }

    for (const token of tokens) {
      const digest = crypto.createHash('sha256').update(token).digest();
      const idx = digest.readUInt32BE(0) % dims;
      const sign = (digest[4] & 1) === 0 ? 1 : -1;
      vec[idx] += sign;
    }

    let normSq = 0;
    for (let i = 0; i < dims; i += 1) {
      normSq += vec[i] * vec[i];
    }
    const norm = Math.sqrt(normSq) || 1;
    const result = new Array(dims);
    for (let i = 0; i < dims; i += 1) {
      result[i] = vec[i] / norm;
    }
    return result;
  }

  async function embedDocument({ title, text }) {
    const input = `title: ${title || 'document'} | text: ${text}`;
    return embedOne(input);
  }

  async function embedQuery(query) {
    const input = `task: question answering | query: ${query}`;
    return embedOne(input);
  }

  return {
    provider: 'mock',
    model: 'mock-bow-v1',
    dims,
    embedDocument,
    embedQuery,
  };
}

module.exports = { createMockEmbedder };
