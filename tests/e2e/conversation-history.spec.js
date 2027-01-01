'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startE2EServer, loginInBrowser } = require('./helpers/server');

let env;

test.beforeAll(async () => {
  env = await startE2EServer();
});

test.afterAll(async () => {
  if (env) {
    await env.stop();
  }
});

test('conversation transcripts persist, render in /history and /history/:id, and enforce cross-user 404', async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const ownerPage = await ownerCtx.newPage();
  await loginInBrowser(ownerPage, env.baseUrl, env.owner.email);

  const csrf = await ownerPage.locator('meta[name="csrf-token"]').getAttribute('content');
  const tmp = path.join(os.tmpdir(), 'history-e2e.txt');
  await fs.writeFile(tmp, 'Project Aurora has a maintenance budget of INR 47,500.\n', 'utf8');
  const uploadRes = await ownerPage.request.post(`${env.baseUrl}/api/v1/documents`, {
    headers: { 'X-CSRF-Token': csrf },
    multipart: {
      file: { name: 'history-e2e.txt', mimeType: 'text/plain', buffer: await fs.readFile(tmp) },
    },
  });
  await fs.rm(tmp, { force: true }).catch(() => {});
  const docId = (await uploadRes.json()).data.id;

  await expect
    .poll(
      async () => (await (await ownerPage.request.get(`${env.baseUrl}/api/v1/documents/${docId}/status`)).json()).data.status,
      { timeout: 15_000, intervals: [200, 300, 500] }
    )
    .toBe('ready');

  // Create session, persist transcript batch via internal API, and end session
  const sessRes = await ownerPage.request.post(`${env.baseUrl}/api/v1/sessions`, {
    headers: { 'X-CSRF-Token': csrf },
    data: { documentIds: [docId], language: 'en-IN' },
  });
  expect(sessRes.status()).toBe(201);
  const sessionId = (await sessRes.json()).data.sessionId;

  const msgRes = await ownerPage.request.post(`${env.baseUrl}/internal/v1/sessions/${sessionId}/messages`, {
    headers: { Authorization: `Bearer ${env.internalToken}` },
    data: {
      messages: [
        { messageId: 'm1', seq: 0, role: 'user', text: 'What is the maintenance budget for Project Aurora?', language: 'en-IN' },
        {
          messageId: 'm2',
          seq: 1,
          role: 'assistant',
          text: 'The maintenance budget for Project Aurora is INR 47,500.',
          language: 'en-IN',
          grounded: true,
          sources: [{ documentId: docId, chunkIndex: 0, page: 1 }],
        },
      ],
    },
  });
  expect(msgRes.status()).toBe(204);

  const endRes = await ownerPage.request.post(`${env.baseUrl}/api/v1/sessions/${sessionId}/end`, {
    headers: { 'X-CSRF-Token': csrf },
  });
  expect(endRes.status()).toBe(200);

  // Verify /history and /history/:id render the session and messages
  await ownerPage.goto(`${env.baseUrl}/history`);
  await expect(ownerPage.locator('body')).toContainText('history-e2e.txt');

  await ownerPage.goto(`${env.baseUrl}/history/${sessionId}`);
  await expect(ownerPage.locator('body')).toContainText('What is the maintenance budget for Project Aurora?');
  await expect(ownerPage.locator('body')).toContainText('INR 47,500');

  // Other user cannot access owner's session or messages
  const otherCtx = await browser.newContext();
  const otherPage = await otherCtx.newPage();
  await loginInBrowser(otherPage, env.baseUrl, env.other.email);
  const otherApi = await otherPage.request.get(`${env.baseUrl}/api/v1/sessions/${sessionId}/messages`);
  expect(otherApi.status()).toBe(404);

  await ownerCtx.close();
  await otherCtx.close();
});
