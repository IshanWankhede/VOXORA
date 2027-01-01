/* global window */
'use strict';

const { test, expect } = require('@playwright/test');
const crypto = require('node:crypto');
const Document = require('../../src/models/Document');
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

test('voice document selector handles empty, error, dynamic post-ingestion refresh, and selection state', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  const page = await ctx.newPage();

  await loginInBrowser(page, env.baseUrl, env.owner.email);

  // 1. Seed only a queued document -> /voice shows empty state and disabled Start button
  const doc = await Document.create({
    userId: env.owner.id,
    originalName: 'queued-to-ready.txt',
    storageKey: `e2e/${crypto.randomUUID()}.txt`,
    storageProvider: 'local',
    mimeType: 'text/plain',
    sizeBytes: 64,
    sha256: crypto.createHash('sha256').update(`queued-to-ready-${Date.now()}`).digest('hex'),
    status: 'queued',
  });

  await page.goto(`${env.baseUrl}/voice`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#voice-doc-empty')).toBeVisible();
  await expect(page.locator('#voice-doc-list')).toBeHidden();
  await expect(page.locator('#voice-start-btn')).toBeDisabled();

  // 2. Simulate ingestion completing to 'ready' in DB, then trigger pageshow -> doc appears dynamically
  await Document.updateOne(
    { _id: doc._id },
    { $set: { status: 'ready', stage: 'ready', activeVersion: 1, chunkCount: 1 } }
  );

  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  const checkbox = page.locator(`#voice-doc-list input[type="checkbox"][value="${doc._id}"]`);
  await expect(checkbox).toBeVisible();
  await expect(page.locator('#voice-doc-empty')).toBeHidden();
  await expect(page.locator('#voice-start-btn')).toBeDisabled();

  // 3. Selecting the document enables Start button and preserves selection on another pageshow
  await checkbox.check();
  await expect(page.locator('#voice-start-btn')).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(checkbox).toBeChecked();

  // 4. API error displays #voice-doc-error without exposing internals
  await page.route('**/api/v1/documents?status=ready&limit=100', async (route) => {
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"message":"err"}}' });
  });
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(page.locator('#voice-doc-error')).toBeVisible();

  await ctx.close();
});
