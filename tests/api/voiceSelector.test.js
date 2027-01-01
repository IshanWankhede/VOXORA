'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

async function loginAgent(app, email, password) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const res = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email, password });
  assert.equal(res.status, 200);
  return agent;
}

test('GET /voice sets Cache-Control: no-store and /api/v1/documents?status=ready isolates user and status', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const userA = await authService.createAdmin({
    email: 'voice-sel-a@example.com',
    name: 'Selector A',
    password: 'password-selector-a-1234',
  });
  const userB = await authService.createAdmin({
    email: 'voice-sel-b@example.com',
    name: 'Selector B',
    password: 'password-selector-b-1234',
  });

  await Document.create([
    {
      userId: userA.id,
      originalName: 'ready-a.pdf',
      storageKey: crypto.randomUUID(),
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: crypto.createHash('sha256').update('ready-a').digest('hex'),
      status: 'ready',
      stage: 'ready',
      activeVersion: 1,
      chunkCount: 1,
    },
    {
      userId: userA.id,
      originalName: 'queued-a.pdf',
      storageKey: crypto.randomUUID(),
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: crypto.createHash('sha256').update('queued-a').digest('hex'),
      status: 'queued',
    },
    {
      userId: userA.id,
      originalName: 'processing-a.pdf',
      storageKey: crypto.randomUUID(),
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: crypto.createHash('sha256').update('processing-a').digest('hex'),
      status: 'processing',
    },
    {
      userId: userA.id,
      originalName: 'failed-a.pdf',
      storageKey: crypto.randomUUID(),
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: crypto.createHash('sha256').update('failed-a').digest('hex'),
      status: 'failed',
    },
    {
      userId: userB.id,
      originalName: 'ready-b.pdf',
      storageKey: crypto.randomUUID(),
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: crypto.createHash('sha256').update('ready-b').digest('hex'),
      status: 'ready',
      stage: 'ready',
      activeVersion: 1,
      chunkCount: 1,
    },
  ]);

  const app = createApp();
  const agentA = await loginAgent(app, 'voice-sel-a@example.com', 'password-selector-a-1234');

  const voiceRes = await agentA.get('/voice');
  assert.equal(voiceRes.status, 200);
  assert.equal(voiceRes.headers['cache-control'], 'no-store');

  const apiRes = await agentA.get('/api/v1/documents?status=ready&limit=100');
  assert.equal(apiRes.status, 200);
  assert.equal(apiRes.body.data.length, 1);
  assert.equal(apiRes.body.data[0].name, 'ready-a.pdf');
  assert.equal(apiRes.body.data[0].status, 'ready');
});
