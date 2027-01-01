'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const User = require('../../src/models/User');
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

test('registration OTP workflow: validation, expiry, cooldown, max attempts, email substitution, and duplicate prevention', async (t) => {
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

  const agent = request.agent(app);
  const csrfToken = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;

  // 1. Registering without OTP verification fails with 403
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

  // 2. New email receives 6-digit OTP stored hashed
  const otpReqRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(otpReqRes.status, 200);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, 'Your VOXORA verification code');
  const firstOtp = extractOtpFromEmail(sentEmails[0].text);
  assert.match(firstOtp, /^\d{6}$/);

  const otpRecord = await EmailOtp.findOne({
    email: 'maya@example.com',
    purpose: 'registration',
  }).select('+otpHash');
  assert.ok(otpRecord.otpHash);
  assert.notEqual(otpRecord.otpHash, firstOtp);

  // 3. Resend before 60s cooldown returns 429
  const cooldownRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(cooldownRes.status, 429);
  assert.equal(cooldownRes.body.error.code, 'OTP_COOLDOWN');

  // 4. Expired OTP fails
  await EmailOtp.updateOne(
    { email: 'maya@example.com', purpose: 'registration' },
    { $set: { expiresAt: new Date(Date.now() - 1000) } }
  );
  const expiredRes = await agent
    .post('/api/v1/auth/otp/verify')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com', otp: firstOtp });
  assert.equal(expiredRes.status, 400);
  assert.equal(expiredRes.body.error.code, 'OTP_EXPIRED');

  // 5. Re-issue OTP, verify wrong OTP fails & 5 attempts lock out
  await EmailOtp.updateOne(
    { email: 'maya@example.com', purpose: 'registration' },
    { $set: { resendAvailableAt: new Date(Date.now() - 1000) } }
  );
  await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  const secondOtp = extractOtpFromEmail(sentEmails[1].text);

  // Registration OTP cannot be used for password_reset (purpose-bound!)
  const crossPurposeRes = await agent
    .post('/api/v1/auth/password-reset/otp/verify')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com', otp: secondOtp });
  assert.equal(crossPurposeRes.status, 400);

  for (let i = 0; i < 4; i += 1) {
    const badRes = await agent
      .post('/api/v1/auth/otp/verify')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'maya@example.com', otp: '000000' });
    assert.equal(badRes.status, 400);
  }
  const maxAttemptRes = await agent
    .post('/api/v1/auth/otp/verify')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com', otp: '000000' });
  assert.equal(maxAttemptRes.status, 429);
  assert.equal(maxAttemptRes.body.error.code, 'OTP_MAX_ATTEMPTS');

  // 6. Fresh OTP -> simultaneous verify -> only one succeeds; verified email cannot be substituted
  await EmailOtp.updateOne(
    { email: 'maya@example.com', purpose: 'registration' },
    { $set: { resendAvailableAt: new Date(Date.now() - 1000) } }
  );
  await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com' });
  const thirdOtp = extractOtpFromEmail(sentEmails[2].text);

  const [v1, v2] = await Promise.all([
    agent
      .post('/api/v1/auth/otp/verify')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'maya@example.com', otp: thirdOtp }),
    agent
      .post('/api/v1/auth/otp/verify')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'maya@example.com', otp: thirdOtp }),
  ]);
  assert.deepEqual([v1.status, v2.status].sort(), [200, 400]);

  // Reused OTP fails
  const reuseOtpRes = await agent
    .post('/api/v1/auth/otp/verify')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'maya@example.com', otp: thirdOtp });
  assert.equal(reuseOtpRes.status, 400);

  // Substituting a different email during registration is rejected
  const subRes = await agent
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: 'Maya User',
      email: 'attacker@example.com',
      password: 'maya-initial-password-123',
      confirmPassword: 'maya-initial-password-123',
      acceptTerms: true,
    });
  assert.equal(subRes.status, 403);

  // Complete registration with verified email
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
  assert.equal(regRes.body.data.user.isEmailVerified, true);

  // 7. Existing email does not receive registration OTP and returns 409 ACCOUNT_EXISTS
  const emailsBefore = sentEmails.length;
  const existingReqRes = await agent
    .post('/api/v1/auth/otp/request')
    .set('X-CSRF-Token', regRes.body.data.csrfToken)
    .send({ email: 'maya@example.com' });
  assert.equal(existingReqRes.status, 409);
  assert.equal(existingReqRes.body.error.code, 'ACCOUNT_EXISTS');
  assert.equal(sentEmails.length, emailsBefore);
});

test('password-reset OTP workflow: anti-enumeration, purpose isolation, strength, session revocation, and non-reuse', async (t) => {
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

  const user = await authService.registerUser({
    name: 'Reset User',
    email: 'reset-user@example.com',
    password: 'old-strong-password-123',
    confirmPassword: 'old-strong-password-123',
    acceptTerms: true,
    isEmailVerified: true,
  });

  // Active logged-in session that MUST be invalidated after password reset
  const activeAgent = request.agent(app);
  const activeCsrf = (await activeAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const activeLogin = await activeAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', activeCsrf)
    .send({ email: user.email, password: 'old-strong-password-123' });
  assert.equal(activeLogin.status, 200);

  // Unregistered email receives NO OTP, yet returns identical generic 200 response
  const anonAgent = request.agent(app);
  const anonCsrf = (await anonAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;

  const missingReq = await anonAgent
    .post('/api/v1/auth/password-reset/otp/request')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: 'nobody@example.com' });
  assert.equal(missingReq.status, 200);
  assert.equal(sentEmails.length, 0);

  // Registered email initiates reset and receives password_reset OTP
  const regReq = await anonAgent
    .post('/api/v1/auth/password-reset/otp/request')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: user.email });
  assert.equal(regReq.status, 200);
  assert.equal(missingReq.body.data.message, regReq.body.data.message);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, 'Your VOXORA password reset code');

  const resetOtp = extractOtpFromEmail(sentEmails[0].text);
  assert.match(resetOtp, /^\d{6}$/);

  // Wrong OTP fails
  const wrongOtp = await anonAgent
    .post('/api/v1/auth/password-reset/otp/verify')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: user.email, otp: '999999' });
  assert.equal(wrongOtp.status, 400);

  // Correct OTP verifies and authorizes reset WITHOUT logging the user in
  const okOtp = await anonAgent
    .post('/api/v1/auth/password-reset/otp/verify')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: user.email, otp: resetOtp });
  assert.equal(okOtp.status, 200);
  assert.equal((await anonAgent.get('/api/v1/auth/me')).status, 401);

  // Weak password & mismatch rejected
  const weakRes = await anonAgent
    .post('/api/v1/auth/password-reset/complete')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: user.email, newPassword: 'short', confirmPassword: 'short' });
  assert.equal(weakRes.status, 400);

  const mismatchRes = await anonAgent
    .post('/api/v1/auth/password-reset/complete')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      email: user.email,
      newPassword: 'new-strong-password-456',
      confirmPassword: 'different-password-456',
    });
  assert.equal(mismatchRes.status, 400);

  // Valid reset succeeds, sends password-changed alert, and revokes existing sessions
  const completeRes = await anonAgent
    .post('/api/v1/auth/password-reset/complete')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      email: user.email,
      newPassword: 'new-strong-password-456',
      confirmPassword: 'new-strong-password-456',
    });
  assert.equal(completeRes.status, 200);
  assert.equal(sentEmails.length, 2);
  assert.equal(sentEmails[1].subject, 'Your VOXORA password was changed');

  // User is NOT auto-logged in after reset
  assert.equal((await anonAgent.get('/api/v1/auth/me')).status, 401);

  // Old authenticated refresh token is revoked
  const postResetActiveCsrf = (await activeAgent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  assert.equal(
    (await activeAgent.post('/api/v1/auth/refresh').set('X-CSRF-Token', postResetActiveCsrf)).status,
    401
  );

  // Reset authorization cannot be reused
  const reuseComplete = await anonAgent
    .post('/api/v1/auth/password-reset/complete')
    .set('X-CSRF-Token', anonCsrf)
    .send({
      email: user.email,
      newPassword: 'another-password-789',
      confirmPassword: 'another-password-789',
    });
  assert.equal(reuseComplete.status, 403);

  // Old password no longer works; new password works
  const oldLogin = await anonAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: user.email, password: 'old-strong-password-123' });
  assert.equal(oldLogin.status, 401);

  const newLogin = await anonAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', anonCsrf)
    .send({ email: user.email, password: 'new-strong-password-456' });
  assert.equal(newLogin.status, 200);

  // Confirm maskEmail & unverified account login restriction
  assert.equal(otpService.maskEmail('johnfrans@gmail.com'), 'jo*******@gmail.com');
  await User.updateOne({ _id: user.id }, { $set: { isEmailVerified: false } });
  const unverifiedLogin = await anonAgent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', newLogin.body.data.csrfToken)
    .send({ email: user.email, password: 'new-strong-password-456' });
  assert.equal(unverifiedLogin.status, 403);
  assert.equal(unverifiedLogin.body.error.code, 'EMAIL_NOT_VERIFIED');
});
