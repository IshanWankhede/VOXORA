'use strict';

const DEFAULT_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 300;
const REQUEST_TIMEOUT_MS = 30_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(err) {
  const status = err && (err.status || err.statusCode || (err.response && err.response.status));
  return status === 429 || (typeof status === 'number' && status >= 500 && status < 600);
}

/**
 * Call an async function with bounded retries + exponential backoff and jitter on 429/5xx.
 */
async function withRetry(fn, options = {}) {
  const retries = typeof options.retries === 'number' ? options.retries : DEFAULT_RETRIES;
  const baseDelayMs = typeof options.baseDelayMs === 'number' ? options.baseDelayMs : DEFAULT_BASE_DELAY_MS;
  const sleepFn = options.sleepFn || sleep;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isRetryableStatus(err)) {
        throw err;
      }
      const backoff = baseDelayMs * 2 ** attempt;
      const jitter = Math.floor(Math.random() * Math.max(1, baseDelayMs));
      attempt += 1;
      await sleepFn(backoff + jitter);
    }
  }
}

function assertVectorDims(vector, expectedDims) {
  if (!Array.isArray(vector) || vector.length !== expectedDims) {
    throw new Error(
      `Embedding dimension mismatch: expected ${expectedDims}, received ${Array.isArray(vector) ? vector.length : 0}`
    );
  }
  return vector;
}

/**
 * Gemini embedding adapter using the official @google/genai SDK.
 * Sends one text per embedContent call to prevent aggregating multiple parts into one vector.
 * Uses DOCUMENT_PROCESSING.md prefixes:
 *   documents: `title: {name} | text: {chunk}`
 *   queries:   `task: question answering | query: {q}`
 */
function createGeminiEmbedder(options = {}) {
  const apiKey = options.apiKey;
  const model = options.model || 'gemini-embedding-2';
  const dims = Number(options.dims) || 768;
  const retries = typeof options.retries === 'number' ? options.retries : DEFAULT_RETRIES;
  const baseDelayMs = typeof options.baseDelayMs === 'number' ? options.baseDelayMs : DEFAULT_BASE_DELAY_MS;
  const sleepFn = options.sleepFn || sleep;

  let client = options.client || null;

  function getClient() {
    if (client) {
      return client;
    }
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is required for Gemini embedding adapter');
    }
    const { GoogleGenAI } = require('@google/genai');
    client = new GoogleGenAI({ apiKey });
    return client;
  }

  async function embedSingleText(contents) {
    const ai = getClient();
    const response = await withRetry(
      () =>
        ai.models.embedContent({
          model,
          contents,
          config: {
            outputDimensionality: dims,
            httpOptions: { timeout: REQUEST_TIMEOUT_MS },
          },
        }),
      { retries, baseDelayMs, sleepFn }
    );

    const values =
      (response && response.embedding && response.embedding.values) ||
      (response && Array.isArray(response.embeddings) && response.embeddings[0] && response.embeddings[0].values);

    return assertVectorDims(values, dims);
  }

  async function embedDocument({ title, text }) {
    return embedSingleText(`title: ${title || 'document'} | text: ${text}`);
  }

  async function embedQuery(query) {
    return embedSingleText(`task: question answering | query: ${query}`);
  }

  return {
    provider: 'gemini',
    model,
    dims,
    embedDocument,
    embedQuery,
  };
}

module.exports = {
  createGeminiEmbedder,
  withRetry,
  assertVectorDims,
};
