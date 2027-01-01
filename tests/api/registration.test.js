'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { createEmailService } = require('../../src/services/emailService');
const User = require('../../src/models/User');
const Document = require('../../src/models/Document');
const DocumentChunk = require('../../src/models/DocumentChunk');
const VoiceSession = require('../../src/models/VoiceSession');
const { createEmbedder } = require('../../src/adapters/embedding');
const { createVectorStore } = require('../../src/adapters/vector');
const { createRetrievalService } = require('../../src/services/retrievalService');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

test('registration, validation, concurrent duplicate prevention, profile update, and multi-user isolation', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const app = createApp({
    auth: {
      emailService: createEmailService({ config: { EMAIL_PROVIDER: 'disabled' } }),
      loginRateLimiter: (_req, _res, next) => next(),
    },
  });

  const agentA = request.agent(app);
  const csrfA = (await agentA.get('/api/v1/auth/csrf')).body.data.csrfToken;

  // 1. Validation failures
  const mismatchRes = await agentA
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfA)
    .send({
      name: 'Alice User',
      email: 'alice@example.com',
      password: 'alice-strong-password-123',
      confirmPassword: 'different-password-123',
      acceptTerms: true,
    });
  assert.equal(mismatchRes.status, 400);

  const weakRes = await agentA
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfA)
    .send({
      name: 'Alice User',
      email: 'alice@example.com',
      password: 'short',
      confirmPassword: 'short',
      acceptTerms: true,
    });
  assert.equal(weakRes.status, 400);

  const noTermsRes = await agentA
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfA)
    .send({
      name: 'Alice User',
      email: 'alice@example.com',
      password: 'alice-strong-password-123',
      confirmPassword: 'alice-strong-password-123',
      acceptTerms: false,
    });
  assert.equal(noTermsRes.status, 400);

  // 2. Successful registration establishes session, assigns 'user' role, hashes password, normalizes email
  const regRes = await agentA
    .post('/api/v1/auth/register')
    .set('X-CSRF-Token', csrfA)
    .send({
      name: 'Alice User',
      email: '  ALICE@Example.COM ',
      password: 'alice-strong-password-123',
      confirmPassword: 'alice-strong-password-123',
      acceptTerms: true,
      role: 'admin', // Must be ignored/never granted
    });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.data.user.email, 'alice@example.com');
  assert.equal(regRes.body.data.user.role, 'user');
  assert.equal(regRes.body.data.user.passwordHash, undefined);

  assert.equal(User.collection.name, 'users');
  const aliceDb = await User.findOne({ email: 'alice@example.com' }).select('+passwordHash');
  assert.ok(aliceDb);
  assert.equal(aliceDb.role, 'user');
  assert.ok(aliceDb.passwordHash.startsWith('$argon2id$'));

  // 3. Authenticated user redirected away from /login and /register (requireGuestPage)
  const loginRedirect = await agentA.get('/login');
  assert.equal(loginRedirect.status, 302);
  assert.equal(loginRedirect.headers.location, '/');
  const regRedirect = await agentA.get('/register');
  assert.equal(regRedirect.status, 302);
  assert.equal(regRedirect.headers.location, '/');

  // 4. Duplicate and concurrent duplicate registration rejected with 409
  const agentDup1 = request.agent(app);
  const agentDup2 = request.agent(app);
  const csrfDup1 = (await agentDup1.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const csrfDup2 = (await agentDup2.get('/api/v1/auth/csrf')).body.data.csrfToken;

  const [dup1, dup2] = await Promise.all([
    agentDup1
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfDup1)
      .send({
        name: 'Bob User',
        email: 'bob@example.com',
        password: 'bob-strong-password-123',
        confirmPassword: 'bob-strong-password-123',
        acceptTerms: true,
      }),
    agentDup2
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfDup2)
      .send({
        name: 'Bob Clone',
        email: 'bob@example.com',
        password: 'bob-strong-password-123',
        confirmPassword: 'bob-strong-password-123',
        acceptTerms: true,
      }),
  ]);
  const statuses = [dup1.status, dup2.status].sort();
  assert.deepEqual(statuses, [201, 409]);

  // 5. Profile update via PATCH /api/v1/auth/profile updates name, never role/email
  const aliceCsrf = regRes.body.data.csrfToken;
  const profileRes = await agentA
    .patch('/api/v1/auth/profile')
    .set('X-CSRF-Token', aliceCsrf)
    .send({ name: 'Alice Updated', role: 'admin', email: 'hacked@example.com' });
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.body.data.name, 'Alice Updated');
  assert.equal(profileRes.body.data.role, 'user');
  assert.equal(profileRes.body.data.email, 'alice@example.com');

  // 6. Safe return URL validation on login
  const agentReturn = request.agent(app);
  const csrfReturn = (await agentReturn.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const unsafeNextLogin = await agentReturn
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfReturn)
    .send({
      email: 'alice@example.com',
      password: 'alice-strong-password-123',
      rememberMe: true,
      next: '//evil.example.com/phish',
    });
  assert.equal(unsafeNextLogin.status, 200);
  assert.equal(unsafeNextLogin.body.data.redirectTo, '/');

  // 7. Multi-user data isolation: Alice's documents, sessions, and RAG retrieval are inaccessible to Bob
  const bobDb = await User.findOne({ email: 'bob@example.com' });
  const embedder = createEmbedder({ provider: 'mock' });
  const vectorStore = createVectorStore({ store: 'memory' });
  const retrieval = createRetrievalService({ embedder, vectorStore, minScore: 0 });

  const aliceDoc = await Document.create({
    userId: aliceDb._id,
    originalName: 'alice-secret.pdf',
    storageKey: 'alice-key',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    sha256: 'a'.repeat(64),
    status: 'ready',
    activeVersion: 1,
    chunkCount: 1,
  });
  const vec = await embedder.embedDocument('Alice confidential salary formula', 'alice-secret.pdf');
  await DocumentChunk.create({
    userId: aliceDb._id,
    documentId: aliceDoc._id,
    version: 1,
    index: 0,
    text: 'Alice confidential salary formula is 42.',
    page: 1,
    embedding: vec,
  });

  const aliceSession = await VoiceSession.create({
    sessionId: 'alice-sess-1',
    userId: aliceDb._id,
    roomName: 'vs_alice-sess-1',
    participantIdentity: 'u_alice',
    selectedDocumentIds: [aliceDoc._id],
    status: 'completed',
    expiresAt: new Date(Date.now() + 86400_000),
  });

  // Bob's authenticated agent cannot read Alice's document, session, or search Alice's chunks
  const bobAgent = dup1.status === 201 ? agentDup1 : agentDup2;
  const bobDocRes = await bobAgent.get(`/api/v1/documents/${aliceDoc._id}`);
  assert.equal(bobDocRes.status, 404);

  const bobSessRes = await bobAgent.get(`/api/v1/sessions/${aliceSession.sessionId}`);
  assert.equal(bobSessRes.status, 404);

  await assert.rejects(
    () =>
      retrieval.search({
        userId: bobDb._id,
        documentIds: [String(aliceDoc._id)],
        query: 'salary formula',
      }),
    (err) => err.code === 'NOT_FOUND' && err.status === 404
  );
});
