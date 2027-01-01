'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startE2EServer, loginInBrowser } = require('./helpers/server');

let env;
let tempFile;

test.beforeAll(async () => {
  env = await startE2EServer();
  tempFile = path.join(os.tmpdir(), 'aurora-policy-e2e.txt');
  await fs.writeFile(
    tempFile,
    'Project Aurora has a maintenance budget of INR 47,500 and its review date is 18 March 2027.\n',
    'utf8'
  );
});

test.afterAll(async () => {
  if (tempFile) {
    await fs.rm(tempFile, { force: true }).catch(() => {});
  }
  if (env) {
    await env.stop();
  }
});

test('document upload, ingestion to ready, UI visibility, voice selection, and cross-user isolation', async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const ownerPage = await ownerCtx.newPage();
  await loginInBrowser(ownerPage, env.baseUrl, env.owner.email);

  // 1. Upload document via API from authenticated browser context and wait for real worker ingestion
  const csrf = await ownerPage.locator('meta[name="csrf-token"]').getAttribute('content');
  const fileBuffer = await fs.readFile(tempFile);
  const uploadRes = await ownerPage.request.post(`${env.baseUrl}/api/v1/documents`, {
    headers: { 'X-CSRF-Token': csrf },
    multipart: {
      file: {
        name: 'aurora-policy-e2e.txt',
        mimeType: 'text/plain',
        buffer: fileBuffer,
      },
    },
  });
  expect(uploadRes.status()).toBe(202);
  const uploadJson = await uploadRes.json();
  const docId = uploadJson.data.id;

  // Poll until ingestionWorker marks document ready
  await expect
    .poll(
      async () => {
        const st = await ownerPage.request.get(`${env.baseUrl}/api/v1/documents/${docId}/status`);
        const body = await st.json();
        return body.data.status;
      },
      { timeout: 15_000, intervals: [200, 300, 500] }
    )
    .toBe('ready');

  // 2. Document appears in /documents UI
  await ownerPage.goto(`${env.baseUrl}/documents`);
  await expect(ownerPage.locator('body')).toContainText('aurora-policy-e2e.txt');

  // 3. Document appears in /voice selection list
  await ownerPage.goto(`${env.baseUrl}/voice`);
  const checkbox = ownerPage.locator(`#voice-doc-list input[type="checkbox"][value="${docId}"]`);
  await expect(checkbox).toBeVisible();
  await checkbox.check();
  await expect(checkbox).toBeChecked();

  // 4. Other user cannot select owner's document to create a voice session
  const otherCtx = await browser.newContext();
  const otherPage = await otherCtx.newPage();
  await loginInBrowser(otherPage, env.baseUrl, env.other.email);
  const otherCsrf = await otherPage.locator('meta[name="csrf-token"]').getAttribute('content');

  const crossUserSession = await otherPage.request.post(`${env.baseUrl}/api/v1/sessions`, {
    headers: { 'X-CSRF-Token': otherCsrf },
    data: { documentIds: [docId], language: 'auto' },
  });
  expect(crossUserSession.status()).toBe(404);

  await ownerCtx.close();
  await otherCtx.close();
});
