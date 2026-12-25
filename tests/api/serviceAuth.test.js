'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { assertAgentEnv, loadConfig } = require('../../src/config/env');
const { createWebClient } = require('../../agent/webClient');

const VALID_TOKEN = 'a'.repeat(48);

test('internal routes reject missing or wrong bearer token with 401 and accept valid token', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    internal: { token: VALID_TOKEN },
  });

  const missing = await request(app).get('/internal/v1/ping');
  assert.equal(missing.status, 401);
  assert.equal(missing.body.error.code, 'UNAUTHENTICATED');

  const wrong = await request(app)
    .get('/internal/v1/ping')
    .set('Authorization', `Bearer ${'b'.repeat(48)}`);
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'UNAUTHENTICATED');

  const shortToken = await request(app)
    .get('/internal/v1/ping')
    .set('Authorization', 'Bearer short');
  assert.equal(shortToken.status, 401);

  const ok = await request(app)
    .get('/internal/v1/ping')
    .set('Authorization', `Bearer ${VALID_TOKEN}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.data, { status: 'ok' });
});

test('internal routes return 503 when service token is not configured', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    internal: { token: '' },
  });

  const res = await request(app)
    .get('/internal/v1/ping')
    .set('Authorization', `Bearer ${VALID_TOKEN}`);
  assert.equal(res.status, 503);
});

test('assertAgentEnv fails fast on missing LiveKit/internal env vars', () => {
  assert.throws(
    () => assertAgentEnv({}),
    /LIVEKIT_URL.*LIVEKIT_API_KEY.*LIVEKIT_API_SECRET.*INTERNAL_API_TOKEN/
  );
  assert.doesNotThrow(() =>
    assertAgentEnv({
      LIVEKIT_URL: 'ws://127.0.0.1:7880',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      INTERNAL_API_TOKEN: VALID_TOKEN,
    })
  );
});

test('loadConfig rejects LiveKit dev keys in production', () => {
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://example.com/db',
        SESSION_SECRET: 'a-very-long-session-secret-123',
        EMBEDDING_PROVIDER: 'gemini',
        LLM_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'test-key',
        GEMINI_LLM_MODEL: 'gemini-2.5-flash',
        LIVEKIT_API_KEY: 'devkey',
        LIVEKIT_API_SECRET: 'secret',
      }),
    /LIVEKIT_API_KEY/
  );
});

test('webClient sends bearer token and enforces 5s default timeout', async () => {
  let seenAuth = '';
  const client = createWebClient({
    baseUrl: 'http://127.0.0.1:3000',
    token: VALID_TOKEN,
    fetchFn: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:3000/internal/v1/ping');
      seenAuth = init.headers.Authorization;
      assert.ok(init.signal);
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { status: 'ok' } }),
      };
    },
  });

  assert.equal(client.timeoutMs, 5000);
  const res = await client.ping();
  assert.equal(seenAuth, `Bearer ${VALID_TOKEN}`);
  assert.deepEqual(res.data, { status: 'ok' });
});
