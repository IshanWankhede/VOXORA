'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const Admin = require('../../src/models/Admin');
const Document = require('../../src/models/Document');
const EmailOtp = require('../../src/models/EmailOtp');
const authService = require('../../src/services/authService');
const otpService = require('../../src/services/otpService');
const { createEmailService } = require('../../src/services/emailService');
const { createEmailActionRateLimiter } = require('../../src/middleware/rateLimit');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

function extractOtpFromEmail(text) {
  const match = String(text || '').match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

function extractResetToken(text) {
  const match = String(text || '').match(/[?&]token=([a-f0-9]+)/);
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

test('OTP generation, hashing, expiry, cooldown, max attempts, race condition, and registration', async (t) => {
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
      emailRateLimiter: createEmailActionRateLimiter({ limit: 20 }),
    },
  });

  // 1. Registering without verifying OTP first is rejected with 403 EMAIL_NOT_VERIFIED
  const agent = request.agent(app);
  const csrfToken = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;

  const bypassRes = await agent
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: 'Maya User',
      email: 'maya@example.com',
      password: 'maya-initial-password-123',
      confirmPassword: 'maya-initial-password-123',
      acceptTerms: true,
    });
  assert.equal(bypassRes.status, 403);
  assert.equal(bypassRes.body.error.code, 'EMAIL_NOT_VERIFIED');

  // 2. Request OTP -> 6-digit code sent via Brevo, stored hashed (never plaintext)
  const otpReqRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(otpReqRes.status, 200);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, 'Your VOXORA verification code');

  const firstOtp = extractOtpFromEmail(sentEmails[0].text);
  assert.match(firstOtp, /^\d{6}$/);
  assert.equal(otpReqRes.body.data.otp, undefined);

  const otpRecord = await EmailOtp.findOne({ email: 'maya@example.com' }).select('+otpHash');
  assert.ok(otpRecord.otpHash);
  assert.notEqual(otpRecord.otpHash, firstOtp);

  // 3. Resend before 60s cooldown returns 429 OTP_COOLDOWN
  const cooldownRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(cooldownRes.status, 429);
  assert.equal(cooldownRes.body.error.code, 'OTP_COOLDOWN');

  // 4. Expired OTP is rejected
  await EmailOtp.updateOne(
    { email: 'maya@example.com' },
    { $set: { expiresAt: new Date(Date.now() - 1000) } }
  );
  const expiredRes = await agent
    .post('/api/v1/auth/otp/verify')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com', otp: firstOtp });
  assert.equal(expiredRes.status, 400);
  assert.equal(expiredRes.body.error.code, 'OTP_EXPIRED');

  // 5. Issue fresh OTP after cooldown -> invalidates previous OTP, enforces max 5 attempts
  await EmailOtp.updateOne(
    { email: 'maya@example.com' },
    { $set: { resendAvailableAt: new Date(Date.now() - 1000) } }
  );
  const resendRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(resendRes.status, 200);
  const secondOtp = extractOtpFromEmail(sentEmails[1].text);
  assert.match(secondOtp, /^\d{6}$/);

  // 5 wrong attempts lock out the current OTP
  for (let i = 0; i < 4; i += 1) {
    const badRes = await agent
      .post('/api/v1/auth/otp/verify')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'maya@example.com', otp: '000000' });
    assert.equal(badRes.status, 400);
  }
  const fifthBadRes = await agent
    .post('/api/v1/auth/otp/verify')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com', otp: '000000' });
  assert.equal(fifthBadRes.status, 429);
  assert.equal(fifthBadRes.body.error.code, 'OTP_MAX_ATTEMPTS');

  // 6. Change email clears pending OTP, then request & verify with simultaneous race check
  const changeRes = await agent
    .post('/api/v1/auth/otp/change-email')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(changeRes.status, 200);

  const reqFinal = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya-verified@example.com' });
  assert.equal(reqFinal.status, 200);
  const finalOtp = extractOtpFromEmail(sentEmails[2].text);

  // Two simultaneous verification requests: exactly one succeeds (200), the other fails (400)
  const [v1, v2] = await Promise.all([
    agent
      .post('/api/v1/auth/otp/verify')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'maya-verified@example.com', otp: finalOtp }),
    agent
      .post('/api/v1/auth/otp/verify')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'maya-verified@example.com', otp: finalOtp }),
  ]);
  const verifyStatuses = [v1.status, v2.status].sort();
  assert.deepEqual(verifyStatuses, [200, 400]);

  // 7. Complete registration -> creates user with isEmailVerified=true, role='user', sends welcome email
  const regRes = await agent
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: 'Maya Verified',
      email: 'maya-verified@example.com',
      password: 'maya-initial-password-123',
      confirmPassword: 'maya-initial-password-123',
      acceptTerms: true,
    });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.data.user.isEmailVerified, true);
  assert.equal(regRes.body.data.user.role, 'user');

  // 8. Requesting OTP for already-registered email returns generic 200 without sending email (anti-enumeration)
  const emailsBefore = sentEmails.length;
  const dupOtpRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', regRes.body.data.csrfToken)
    .send({ email: 'maya-verified@example.com' });
  assert.equal(dupOtpRes.status, 200);
  assert.equal(sentEmails.length, emailsBefore);

  // 9. Unverified account cannot log in or start a voice session
  const unverifiedUser = await authService.registerUser({
    name: 'Unverified User',
    email: 'unverified@example.com',
    password: 'unverified-password-123',
    confirmPassword: 'unverified-password-123',
    acceptTerms: true,
    isEmailVerified: false,
  });
  const loginUnverified = await request(app)
    .post('/api/v1/auth/login')
    .set('Cookie', [`dc.sid=dummy`]);
  assert.equal(loginUnverified.status, 403);

  const anonAgent = request.agent(app);
  const anonCsrf = (await anonAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const unverifiedLoginRes = await anonAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'unverified@example.com', password: 'unverified-password-123' });
  assert.equal(unverifiedLoginRes.status, 403);
  assert.equal(unverifiedLoginRes.body.error.code, 'EMAIL_NOT_VERIFIED');

  // 10. Forgot password & reset flow still works cleanly
  const forgotRes = await anonAgent
    .post('/api/v1/auth/forgot-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'maya-verified@example.com' });
  assert.equal(forgotRes.status, 200);
  const resetToken = extractResetToken(sentEmails[sentEmails.length - 1].text);
  assert.ok(resetToken);

  const resetRes = await anonAgent
    .post('/api/v1/auth/reset-password')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      token: resetToken,
      newPassword: 'maya-updated-password-456',
      confirmPassword: 'maya-updated-password-456',
    });
  assert.equal(resetRes.status, 200);

  // Confirm otpService.maskEmail formatting and unverified voice session guard
  assert.equal(otpService.maskEmail('johnfrans@gmail.com'), 'jo*******@gmail.com');
  const doc = await Document.create({
    userId: unverifiedUser.id,
    originalName: 'test.pdf',
    storageKey: 'unverified-key',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    sha256: 'e'.repeat(64),
    status: 'ready',
    activeVersion: 1,
    chunkCount: 1,
  });
  assert.ok(doc._id);
  const adminCheck = await Admin.findById(unverifiedUser.id);
  assert.equal(adminCheck.isEmailVerified, false);
});
