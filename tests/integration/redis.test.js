'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const request = require('supertest');
const { createApp } = require('../../src/app');
const {
  isRedisConfigured,
  getRedisClient,
  checkRedisHealth,
  safeGet,
  safeSet,
  safeDel,
} = require('../../src/config/redis');
const {
  createRedisRateLimitStore,
  createLoginRateLimiter,
  createEmailActionRateLimiter,
} = require('../../src/middleware/rateLimit');
const {
  getCachedAnalytics,
  setCachedAnalytics,
  invalidateUserAnalytics,
  analyticsCacheKey,
} = require('../../src/services/cacheService');

test('Upstash Redis health check, distributed rate limiting, caching, and failure handling', async (t) => {
  const configured = isRedisConfigured();
  const client = getRedisClient();
  const testRunId = crypto.randomUUID().slice(0, 8);
  const cleanupKeys = [];

  t.after(async () => {
    if (client && cleanupKeys.length > 0) {
      await Promise.all(cleanupKeys.map((k) => client.del(k).catch(() => {})));
    }
  });

  // 1. Live Upstash Redis connectivity & /health/redis endpoint
  if (configured) {
    const health = await checkRedisHealth();
    assert.deepEqual(health, { status: 'up' });

    const app = createApp({ sessionMiddleware: (_req, _res, next) => next() });
    const res = await request(app).get('/health/redis');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { status: 'ok', checks: { redis: 'up' } });

    // 2. Distributed rate limiting across two separate limiter instances
    const prefix = `test_rl_${testRunId}`;
    cleanupKeys.push(`voxora:rl:${prefix}:::ffff:127.0.0.1`);
    cleanupKeys.push(`voxora:rl:${prefix}:127.0.0.1`);

    const instanceA = express();
    instanceA.use(createLoginRateLimiter({ prefix, limit: 2, windowMs: 30000, useRedisInTest: true }));
    instanceA.post('/login', (_req, res2) => res2.status(200).json({ ok: true }));

    const instanceB = express();
    instanceB.use(createLoginRateLimiter({ prefix, limit: 2, windowMs: 30000, useRedisInTest: true }));
    instanceB.post('/login', (_req, res2) => res2.status(200).json({ ok: true }));

    assert.equal((await request(instanceA).post('/login')).status, 200);
    assert.equal((await request(instanceB).post('/login')).status, 200);
    assert.equal((await request(instanceA).post('/login')).status, 429);

    // 3. Independent limits for different users/emails
    const emailPrefix = `test_email_${testRunId}`;
    const emailApp = express();
    emailApp.use(express.json());
    emailApp.use(createEmailActionRateLimiter({ prefix: emailPrefix, limit: 1, windowMs: 30000, useRedisInTest: true }));
    emailApp.post('/otp', (_req, res2) => res2.status(200).json({ ok: true }));

    cleanupKeys.push(`voxora:rl:${emailPrefix}:::ffff:127.0.0.1:alice@example.com`);
    cleanupKeys.push(`voxora:rl:${emailPrefix}:::ffff:127.0.0.1:bob@example.com`);
    cleanupKeys.push(`voxora:rl:${emailPrefix}:127.0.0.1:alice@example.com`);
    cleanupKeys.push(`voxora:rl:${emailPrefix}:127.0.0.1:bob@example.com`);

    assert.equal(
      (await request(emailApp).post('/otp').send({ email: 'alice@example.com' })).status,
      200
    );
    assert.equal(
      (await request(emailApp).post('/otp').send({ email: 'alice@example.com' })).status,
      429
    );
    // Bob is unaffected by Alice's limit
    assert.equal(
      (await request(emailApp).post('/otp').send({ email: 'bob@example.com' })).status,
      200
    );

    // 4. User-scoped caching, cross-user isolation, invalidation, and TTL expiration
    const userA = `test-user-a-${testRunId}`;
    const userB = `test-user-b-${testRunId}`;
    cleanupKeys.push(analyticsCacheKey(userA), analyticsCacheKey(userB));

    await setCachedAnalytics(userA, { readyDocuments: 4, totalSessions: 2 }, 30);
    const cachedA = await getCachedAnalytics(userA);
    const cachedB = await getCachedAnalytics(userB);
    assert.deepEqual(cachedA, { readyDocuments: 4, totalSessions: 2 });
    assert.equal(cachedB, null);

    await invalidateUserAnalytics(userA);
    assert.equal(await getCachedAnalytics(userA), null);

    // TTL expiration check (1 second)
    await setCachedAnalytics(userA, { readyDocuments: 9 }, 1);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await getCachedAnalytics(userA), null);
  }

  // 5. Redis failure handling (never crashes, never exposes credentials)
  const failingClient = {
    async ping() {
      throw new Error('Simulated Upstash outage');
    },
    async get() {
      throw new Error('Simulated GET outage');
    },
    async set() {
      throw new Error('Simulated SET outage');
    },
    async del() {
      throw new Error('Simulated DEL outage');
    },
    async eval() {
      throw new Error('Simulated EVAL outage');
    },
  };

  assert.deepEqual(await checkRedisHealth(failingClient), { status: 'down' });
  assert.equal(await safeGet('k', failingClient), null);
  assert.equal(await safeSet('k', 'v', 10, failingClient), false);
  assert.equal(await safeDel('k', failingClient), false);

  const failStore = createRedisRateLimitStore({
    prefix: 'fail_test',
    windowMs: 5000,
    client: failingClient,
  });
  const inc = await failStore.increment('user:1');
  assert.equal(inc.totalHits, 1);
});
