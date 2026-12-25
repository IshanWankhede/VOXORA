'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const authService = require('../../src/services/authService');
const AuditLog = require('../../src/models/AuditLog');
const { IDLE_TIMEOUT_MS, ABSOLUTE_TIMEOUT_MS } = require('../../src/middleware/requireAuth');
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

test('authentication flows: success, failure, fixation, CSRF, expiry, lockout, password change, logout', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const app = createApp({
    auth: {
      loginRateLimiter: (_req, _res, next) => next(),
    },
  });
  const email = 'admin@example.com';
  const password = 'strong-initial-password-123';
  const newPassword = 'strong-updated-password-456';
  const created = await authService.createAdmin({ email, name: 'Test Admin', password });

  assert.equal(created.passwordHash, undefined);

  // 1. /api/v1/auth/me requires authentication
  const meUnauth = await request(app).get('/api/v1/auth/me');
  assert.equal(meUnauth.status, 401);
  assert.equal(meUnauth.body.error.code, 'UNAUTHENTICATED');

  // 2. CSRF missing and wrong token rejected with 403
  const missingCsrf = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password });
  assert.equal(missingCsrf.status, 403);
  assert.equal(missingCsrf.body.error.code, 'CSRF_INVALID');

  const agent = request.agent(app);
  const csrfInit = await agent.get('/api/v1/auth/csrf');
  assert.equal(csrfInit.status, 200);
  const preLoginCookie = extractCookieValue(csrfInit.headers['set-cookie'], 'dc.sid');
  const csrfToken = csrfInit.body.data.csrfToken;
  assert.ok(preLoginCookie);
  assert.ok(csrfToken);

  const wrongCsrf = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', 'wrong-token')
    .send({ email, password });
  assert.equal(wrongCsrf.status, 403);
  assert.equal(wrongCsrf.body.error.code, 'CSRF_INVALID');

  // 3. Unknown email and wrong password return identical error
  const unknownRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'nobody@example.com', password });
  const wrongPwRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password: 'wrong-password-attempt' });

  assert.equal(unknownRes.status, 401);
  assert.equal(wrongPwRes.status, 401);
  assert.equal(unknownRes.body.error.code, wrongPwRes.body.error.code);
  assert.equal(unknownRes.body.error.message, wrongPwRes.body.error.message);

  // 4. Login success rotates session ID (fixation protection) and never returns passwordHash
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password });

  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.data.admin.email, email);
  assert.equal(loginRes.body.data.admin.passwordHash, undefined);
  const postLoginCookie = extractCookieValue(loginRes.headers['set-cookie'], 'dc.sid');
  assert.ok(postLoginCookie);
  assert.notEqual(postLoginCookie, preLoginCookie, 'Session cookie must regenerate on login');

  const rawCookie = loginRes.headers['set-cookie'].find((c) => c.startsWith('dc.sid='));
  assert.match(rawCookie, /HttpOnly/i);
  assert.match(rawCookie, /SameSite=Lax/i);

  const authCsrf = loginRes.body.data.csrfToken;
  assert.ok(authCsrf);

  // 5. /api/v1/auth/me returns safe admin data
  const meRes = await agent.get('/api/v1/auth/me');
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.data.email, email);
  assert.equal(meRes.body.data.passwordHash, undefined);

  // 6. Second session created so we can verify password change destroys OTHER sessions
  const otherAgent = request.agent(app);
  const otherCsrf = (await otherAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const otherLogin = await otherAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', otherCsrf)
    .send({ email, password });
  assert.equal(otherLogin.status, 200);

  // 7. Password change via form POST /settings/password returns 302 and revokes other session
  const pwChangeRes = await agent
    .post('/settings/password')
    .type('form')
    .send({ _csrf: authCsrf, current: password, new: newPassword });
  assert.equal(pwChangeRes.status, 302);
  assert.equal(pwChangeRes.headers.location, '/settings?status=password_updated');

  const currentStillValid = await agent.get('/api/v1/auth/me');
  assert.equal(currentStillValid.status, 200);

  const otherRevoked = await otherAgent.get('/api/v1/auth/me');
  assert.equal(otherRevoked.status, 401);

  // 8. Idle and absolute expiry enforced
  const sessions = mongoose.connection.collection('sessions');
  await sessions.updateMany(
    { 'session.adminId': created.id },
    { $set: { 'session.lastActivityAt': Date.now() - IDLE_TIMEOUT_MS - 1000 } }
  );
  const idleExpired = await agent.get('/api/v1/auth/me');
  assert.equal(idleExpired.status, 401);
  assert.equal(idleExpired.body.error.code, 'SESSION_EXPIRED');

  // Re-login and test absolute expiry
  const agentAbs = request.agent(app);
  const absCsrf = (await agentAbs.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const absLogin = await agentAbs
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', absCsrf)
    .send({ email, password: newPassword });
  assert.equal(absLogin.status, 200);

  await sessions.updateMany(
    { 'session.adminId': created.id },
    { $set: { 'session.createdAt': Date.now() - ABSOLUTE_TIMEOUT_MS - 1000 } }
  );
  const absExpired = await agentAbs.get('/api/v1/auth/me');
  assert.equal(absExpired.status, 401);
  assert.equal(absExpired.body.error.code, 'SESSION_EXPIRED');

  // 9. Logout destroys session
  const logoutAgent = request.agent(app);
  const lCsrf = (await logoutAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const lLogin = await logoutAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', lCsrf)
    .send({ email, password: newPassword });
  assert.equal(lLogin.status, 200);

  const logoutRes = await logoutAgent
    .post('/api/v1/auth/logout')
    .set('X-CSRF-Token', lLogin.body.data.csrfToken);
  assert.equal(logoutRes.status, 204);

  const afterLogout = await logoutAgent.get('/api/v1/auth/me');
  assert.equal(afterLogout.status, 401);

  // 10. Account lockout after 5 consecutive failures
  const lockAgent = request.agent(app);
  const lockCsrf = (await lockAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  for (let i = 0; i < 4; i += 1) {
    const res = await lockAgent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', lockCsrf)
      .send({ email, password: 'incorrect-password' });
    assert.equal(res.status, 401);
  }
  const fifthRes = await lockAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', lockCsrf)
    .send({ email, password: 'incorrect-password' });
  assert.equal(fifthRes.status, 423);
  assert.equal(fifthRes.body.error.code, 'ACCOUNT_LOCKED');

  // Audit logs were recorded
  const auditCount = await AuditLog.countDocuments({});
  assert.ok(auditCount >= 5);
});

test('login rate limiter returns 429 after 10 attempts per IP', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const app = createApp();
  const agent = request.agent(app);
  const csrfToken = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;

  for (let i = 0; i < 10; i += 1) {
    const res = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'nobody@example.com', password: 'wrong-password' });
    assert.equal(res.status, 401);
  }

  const blocked = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'nobody@example.com', password: 'wrong-password' });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'RATE_LIMITED');
});
