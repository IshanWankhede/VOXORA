'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const Admin = require('../../src/models/Admin');
const Document = require('../../src/models/Document');
const authService = require('../../src/services/authService');
const { createEmailService } = require('../../src/services/emailService');
const { createEmailActionRateLimiter } = require('../../src/middleware/rateLimit');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

function extractTokenFromEmail(text, paramName = 'token') {
  const match = String(text || '').match(new RegExp(`[?&]${paramName}=([a-f0-9]+)`));
  return match ? match[1] : null;
}

test('emailService handles delivery, invalid SMTP credentials, and unconfigured state safely', async () => {
  const disabledSvc = createEmailService({
    config: { EMAIL_PROVIDER: 'disabled' },
  });
  assert.equal(disabledSvc.isConfigured(), false);
  const disabledVerify = await disabledSvc.verifyConnection();
  assert.equal(disabledVerify.ok, false);
  await assert.rejects(
    () => disabledSvc.sendEmail({ to: 'u@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' }),
    (err) => err.code === 'EMAIL_UNAVAILABLE' && err.status === 503
  );

  const failingSvc = createEmailService({
    config: {
      EMAIL_PROVIDER: 'brevo',
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: 'bad-user',
      SMTP_PASS: 'bad-secret-pass',
      EMAIL_FROM_NAME: 'VOXORA',
      EMAIL_FROM_ADDRESS: 'no-reply@voxora.test',
    },
    transporter: {
      verify: async () => {
        throw new Error('535 Authentication failed');
      },
      sendMail: async () => {
        throw new Error('ECONNREFUSED');
      },
    },
  });
  assert.equal(failingSvc.isConfigured(), true);
  const failVerify = await failingSvc.verifyConnection();
  assert.equal(failVerify.ok, false);
  await assert.rejects(
    () => failingSvc.sendEmail({ to: 'u@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' }),
    (err) => err.code === 'EMAIL_DELIVERY_FAILED' && err.status === 502
  );
});

test('registration email verification, voice session guard, forgot/reset password, and rate limiting', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const sentEmails = [];
  const mockEmailService = createEmailService({
    config: {
      EMAIL_PROVIDER: 'brevo',
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: 'brevo-user',
      SMTP_PASS: 'brevo-key',
      EMAIL_FROM_NAME: 'VOXORA',
      EMAIL_FROM_ADDRESS: 'no-reply@voxora.test',
    },
    transporter: {
      verify: async () => true,
      sendMail: async (mail) => {
        sentEmails.push(mail);
        return { messageId: `<msg-${sentEmails.length}@voxora.test>` };
      },
    },
  });

  const app = createApp({
    auth: {
      emailService: mockEmailService,
      loginRateLimiter: (_req, _res, next) => next(),
      emailRateLimiter: createEmailActionRateLimiter({ limit: 6 }),
    },
  });

  // 1. Register user -> verification email sent, raw token NOT stored, isEmailVerified=false
  const agent = request.agent(app);
  const csrfToken = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const regRes = await agent
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: 'Maya User',
      email: 'maya@example.com',
      password: 'maya-initial-password-123',
      confirmPassword: 'maya-initial-password-123',
      acceptTerms: true,
    });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.data.user.isEmailVerified, false);
  assert.equal(regRes.body.data.verificationEmailSent, true);
  assert.equal(sentEmails.length, 1);

  const verifyToken = extractTokenFromEmail(sentEmails[0].text, 'token');
  assert.ok(verifyToken);

  const mayaDb = await Admin.findOne({ email: 'maya@example.com' }).select(
    '+emailVerificationTokenHash +emailVerificationExpires'
  );
  assert.ok(mayaDb.emailVerificationTokenHash);
  assert.notEqual(mayaDb.emailVerificationTokenHash, verifyToken);

  // 2. Unverified user cannot start a voice session
  const doc = await Document.create({
    userId: mayaDb._id,
    originalName: 'notes.pdf',
    storageKey: 'maya-doc-key',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    sha256: 'b'.repeat(64),
    status: 'ready',
    activeVersion: 1,
    chunkCount: 1,
  });
  const unverifiedSessionRes = await agent
    .post('/api/v1/sessions')
    .set('X-CSRF-Token', regRes.body.data.csrfToken)
    .send({ documentIds: [String(doc._id)], language: 'auto' });
  assert.equal(unverifiedSessionRes.status, 403);
  assert.equal(unverifiedSessionRes.body.error.code, 'EMAIL_NOT_VERIFIED');

  // 3. Expired verification token rejected
  await Admin.updateOne(
    { _id: mayaDb._id },
    { $set: { emailVerificationExpires: new Date(Date.now() - 1000) } }
  );
  await assert.rejects(
    () => authService.verifyEmailByToken(verifyToken),
    (err) => err.code === 'INVALID_TOKEN' && err.status === 400
  );

  // 4. Resend verification email & verify successfully, then reject reuse
  const resendRes = await agent
    .post('/api/v1/auth/verify-email/resend')
    .set('X-CSRF-Token', regRes.body.data.csrfToken);
  assert.equal(resendRes.status, 200);
  assert.equal(resendRes.body.data.sent, true);
  const freshVerifyToken = extractTokenFromEmail(sentEmails[1].text, 'token');
  assert.ok(freshVerifyToken);

  const verifiedUser = await authService.verifyEmailByToken(freshVerifyToken);
  assert.equal(verifiedUser.isEmailVerified, true);

  // Reuse of same verification token fails
  await assert.rejects(
    () => authService.verifyEmailByToken(freshVerifyToken),
    (err) => err.code === 'INVALID_TOKEN' && err.status === 400
  );

  // 5. Forgot password returns identical generic 200 for existing and nonexistent emails
  const anonAgent = request.agent(app);
  const anonCsrf = (await anonAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;

  const forgotMissing = await anonAgent
    .post('/api/v1/auth/forgot-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'missing@example.com' });
  const forgotExisting = await anonAgent
    .post('/api/v1/auth/forgot-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'maya@example.com' });

  assert.equal(forgotMissing.status, 200);
  assert.equal(forgotExisting.status, 200);
  assert.equal(forgotMissing.body.data.message, forgotExisting.body.data.message);
  assert.equal(sentEmails.length, 3);

  const resetToken = extractTokenFromEmail(sentEmails[2].text, 'token');
  assert.ok(resetToken);

  // 6. Expired reset token rejected
  await Admin.updateOne(
    { _id: mayaDb._id },
    { $set: { passwordResetExpires: new Date(Date.now() - 1000) } }
  );
  const expiredResetRes = await anonAgent
    .post('/api/v1/auth/reset-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      token: resetToken,
      newPassword: 'maya-new-password-456',
      confirmPassword: 'maya-new-password-456',
    });
  assert.equal(expiredResetRes.status, 400);

  // Restore expiry and reset password -> sends notification, invalidates old sessions, rejects token reuse
  await Admin.updateOne(
    { _id: mayaDb._id },
    { $set: { passwordResetExpires: new Date(Date.now() + 300_000) } }
  );
  const resetOkRes = await anonAgent
    .post('/api/v1/auth/reset-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      token: resetToken,
      newPassword: 'maya-new-password-456',
      confirmPassword: 'maya-new-password-456',
    });
  assert.equal(resetOkRes.status, 200);
  assert.equal(sentEmails.length, 4);

  // Old session was invalidated by password reset
  const oldSessionMe = await agent.get('/api/v1/auth/me');
  assert.equal(oldSessionMe.status, 401);

  // Token cannot be reused
  const reuseResetRes = await anonAgent
    .post('/api/v1/auth/reset-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      token: resetToken,
      newPassword: 'maya-another-password-789',
      confirmPassword: 'maya-another-password-789',
    });
  assert.equal(reuseResetRes.status, 400);

  // Subsequent login succeeds with new password
  const loginRes = await anonAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'maya@example.com', password: 'maya-new-password-456' });
  assert.equal(loginRes.status, 200);

  // 7. Rate limit on email endpoints (limit: 6 configured above; 7th request returns 429)
  const rateLimitedRes = await anonAgent
    .post('/api/v1/auth/forgot-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'maya@example.com' });
  assert.equal(rateLimitedRes.status, 429);
  assert.equal(rateLimitedRes.body.error.code, 'RATE_LIMITED');
});
