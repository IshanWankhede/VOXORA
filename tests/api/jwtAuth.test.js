'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const express = require('express');
const { createApp } = require('../../src/app');
const authService = require('../../src/services/authService');
const RefreshToken = require('../../src/models/RefreshToken');
const {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  mintAccessToken,
  hashRefreshToken,
} = require('../../src/services/jwtService');
const { requireAuthApi, requireRole } = require('../../src/middleware/requireAuth');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

function extractCookieValue(setCookieHeader, name) {
  const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const cookie of cookies) {
    if (typeof cookie === 'string' && cookie.startsWith(`${name}=`)) {
      return cookie.slice(name.length + 1).split(';')[0];
    }
  }
  return null;
}

test('JWT refresh rotation, reuse detection, concurrent refresh, page restoration, and role authorization', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const app = createApp({
    auth: { loginRateLimiter: (_req, _res, next) => next() },
    mountRoutes(instance) {
      instance.get('/api/v1/admin-only', requireAuthApi, requireRole('admin'), (_req, res) => {
        res.status(200).json({ ok: true });
      });
    },
  });

  const admin = await authService.createAdmin({
    email: 'jwt-admin@example.com',
    name: 'JWT Admin',
    password: 'StrongAdminPassword123!',
  });

  const user = await authService.registerUser({
    name: 'JWT User',
    email: 'jwt-user@example.com',
    password: 'StrongUserPassword123!',
    confirmPassword: 'StrongUserPassword123!',
    acceptTerms: true,
    isEmailVerified: true,
  });

  // 1. Admin authorization vs normal user 403
  const userAgent = request.agent(app);
  const userCsrf = (await userAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const userLogin = await userAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', userCsrf)
    .send({ email: user.email, password: 'StrongUserPassword123!' });
  assert.equal(userLogin.status, 200);
  assert.equal((await userAgent.get('/api/v1/admin-only')).status, 403);

  const adminAgent = request.agent(app);
  const adminCsrf = (await adminAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const adminLogin = await adminAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', adminCsrf)
    .send({ email: admin.email, password: 'StrongAdminPassword123!' });
  assert.equal(adminLogin.status, 200);
  assert.equal((await adminAgent.get('/api/v1/admin-only')).status, 200);

  // 2. Refresh token stored ONLY as SHA-256 hash in MongoDB (never plaintext)
  const rawRt1 = extractCookieValue(userLogin.headers['set-cookie'], REFRESH_COOKIE_NAME);
  assert.ok(rawRt1);
  const storedRt1 = await RefreshToken.findOne({ tokenHash: hashRefreshToken(rawRt1) });
  assert.ok(storedRt1);
  assert.equal(storedRt1.revokedAt, null);
  assert.equal(await RefreshToken.findOne({ tokenHash: rawRt1 }), null);

  // 3. Refresh rotation issues new access + refresh tokens and revokes old one
  const refreshRes = await userAgent
    .post('/api/v1/auth/refresh')
    .set('X-CSRF-Token', userLogin.body.data.csrfToken);
  assert.equal(refreshRes.status, 200);
  const rawRt2 = extractCookieValue(refreshRes.headers['set-cookie'], REFRESH_COOKIE_NAME);
  assert.ok(rawRt2);
  assert.notEqual(rawRt2, rawRt1);

  const oldRtAfterRotate = await RefreshToken.findById(storedRt1._id);
  assert.ok(oldRtAfterRotate.revokedAt);
  assert.ok(oldRtAfterRotate.replacedByTokenId);

  // 4. Refresh token reuse detection (>2s grace) revokes entire family
  await RefreshToken.updateOne(
    { _id: storedRt1._id },
    { $set: { revokedAt: new Date(Date.now() - 5000) } }
  );

  const replayAgent = request.agent(app);
  const replayCsrf = (await replayAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const replayRes = await replayAgent
    .post('/api/v1/auth/refresh')
    .set('X-CSRF-Token', replayCsrf)
    .set('Cookie', `${REFRESH_COOKIE_NAME}=${rawRt1}; voxora.csrf=${replayCsrf}`);
  assert.equal(replayRes.status, 401);
  assert.equal(replayRes.body.error.code, 'TOKEN_REUSE');

  // Even rawRt2 in the same family is now revoked
  const familyCheck = await userAgent
    .post('/api/v1/auth/refresh')
    .set('X-CSRF-Token', refreshRes.body.data.csrfToken);
  assert.equal(familyCheck.status, 401);

  // 5. Concurrent refresh requests share in-flight rotation cleanly
  const concAgent = request.agent(app);
  const concCsrf = (await concAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const concLogin = await concAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', concCsrf)
    .send({ email: user.email, password: 'StrongUserPassword123!' });
  assert.equal(concLogin.status, 200);

  const [rA, rB] = await Promise.all([
    concAgent.post('/api/v1/auth/refresh').set('X-CSRF-Token', concLogin.body.data.csrfToken),
    concAgent.post('/api/v1/auth/refresh').set('X-CSRF-Token', concLogin.body.data.csrfToken),
  ]);
  assert.equal(rA.status, 200);
  assert.equal(rB.status, 200);

  // 6. Expired access token on API returns 401 ACCESS_TOKEN_EXPIRED, while page refresh restores session
  const expiredAt = mintAccessToken(user, -10);
  const concRt = extractCookieValue(rA.headers['set-cookie'], REFRESH_COOKIE_NAME);
  const apiExpiredRes = await request(app)
    .get('/api/v1/auth/me')
    .set('Cookie', `${ACCESS_COOKIE_NAME}=${expiredAt}`);
  assert.equal(apiExpiredRes.status, 401);
  assert.equal(apiExpiredRes.body.error.code, 'ACCESS_TOKEN_EXPIRED');

  const pageRestoreRes = await request(app)
    .get('/documents')
    .set('Cookie', `${ACCESS_COOKIE_NAME}=${expiredAt}; ${REFRESH_COOKIE_NAME}=${concRt}`);
  assert.equal(pageRestoreRes.status, 200);
  assert.ok(extractCookieValue(pageRestoreRes.headers['set-cookie'], ACCESS_COOKIE_NAME));
  assert.ok(extractCookieValue(pageRestoreRes.headers['set-cookie'], REFRESH_COOKIE_NAME));
});

// Ensure unused express import warning doesn't trigger
assert.ok(express);
