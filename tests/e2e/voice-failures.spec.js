/* global window */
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

test('failure handling: mic permission denied, mic missing, LiveKit connect failure, and duplicate end', async ({ browser }) => {
  // 1. Microphone permission denied -> shows guidance + Retry, no POST /api/v1/sessions sent
  const deniedCtx = await browser.newContext();
  const deniedPage = await deniedCtx.newPage();
  await deniedPage.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const err = new Error('Permission denied');
          err.name = 'NotAllowedError';
          throw err;
        },
        enumerateDevices: async () => [],
      },
    });
  });

  await loginInBrowser(deniedPage, env.baseUrl, env.owner.email);
  const csrf = await deniedPage.locator('meta[name="csrf-token"]').getAttribute('content');
  const tmp = path.join(os.tmpdir(), 'failures-e2e.txt');
  await fs.writeFile(tmp, 'Failure handling test doc.\n', 'utf8');
  const upRes = await deniedPage.request.post(`${env.baseUrl}/api/v1/documents`, {
    headers: { 'X-CSRF-Token': csrf },
    multipart: {
      file: { name: 'failures-e2e.txt', mimeType: 'text/plain', buffer: await fs.readFile(tmp) },
    },
  });
  await fs.rm(tmp, { force: true }).catch(() => {});
  const docId = (await upRes.json()).data.id;

  await expect
    .poll(async () => (await (await deniedPage.request.get(`${env.baseUrl}/api/v1/documents/${docId}/status`)).json()).data.status)
    .toBe('ready');

  let sessionPostCount = 0;
  deniedPage.on('request', (req) => {
    if (req.url().endsWith('/api/v1/sessions') && req.method() === 'POST') {
      sessionPostCount += 1;
    }
  });

  await deniedPage.goto(`${env.baseUrl}/voice`);
  await deniedPage.locator(`#voice-doc-list input[type="checkbox"][value="${docId}"]`).check();
  await deniedPage.click('#voice-start-btn');

  await expect(deniedPage.locator('#voice-error-banner')).toBeVisible();
  await expect(deniedPage.locator('#voice-retry-btn')).toBeVisible();
  expect(sessionPostCount).toBe(0);
  await deniedCtx.close();

  // 2. Microphone unavailable (NotFoundError)
  const missingCtx = await browser.newContext();
  const missingPage = await missingCtx.newPage();
  await missingPage.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const err = new Error('No microphone');
          err.name = 'NotFoundError';
          throw err;
        },
        enumerateDevices: async () => [],
      },
    });
  });
  await loginInBrowser(missingPage, env.baseUrl, env.owner.email);
  await missingPage.goto(`${env.baseUrl}/voice`);
  await missingPage.locator(`#voice-doc-list input[type="checkbox"][value="${docId}"]`).check();
  await missingPage.click('#voice-start-btn');
  await expect(missingPage.locator('#voice-error-banner')).toBeVisible();
  await expect(missingPage.locator('#voice-retry-btn')).toBeVisible();
  await missingCtx.close();

  // 3. LiveKit connection failure shows user-friendly error + duplicate end is idempotent
  const lkFailCtx = await browser.newContext();
  const lkFailPage = await lkFailCtx.newPage();
  await lkFailPage.addInitScript(() => {
    const fakeTrack = { kind: 'audio', stop() {} };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [fakeTrack], getAudioTracks: () => [fakeTrack] }),
        enumerateDevices: async () => [],
      },
    });
    window.addEventListener('DOMContentLoaded', () => {
      window.LivekitClient = {
        Room: class {
          on() {}
          async connect() {
            throw new Error('Simulated LiveKit WebSocket failure');
          }
          async disconnect() {}
        },
        RoomEvent: {},
        Track: { Kind: { Audio: 'audio' } },
      };
    });
  });
  await loginInBrowser(lkFailPage, env.baseUrl, env.owner.email);
  await lkFailPage.goto(`${env.baseUrl}/voice`);
  await lkFailPage.locator(`#voice-doc-list input[type="checkbox"][value="${docId}"]`).check();
  await lkFailPage.click('#voice-start-btn');
  await expect(lkFailPage.locator('#voice-error-banner')).toBeVisible();

  // Verify duplicate end is handled cleanly without error
  const csrf2 = await lkFailPage.locator('meta[name="csrf-token"]').getAttribute('content');
  const sRes = await lkFailPage.request.post(`${env.baseUrl}/api/v1/sessions`, {
    headers: { 'X-CSRF-Token': csrf2 },
    data: { documentIds: [docId], language: 'auto' },
  });
  if (sRes.status() === 201) {
    const sid = (await sRes.json()).data.sessionId;
    expect((await lkFailPage.request.post(`${env.baseUrl}/api/v1/sessions/${sid}/end`, { headers: { 'X-CSRF-Token': csrf2 } })).status()).toBe(200);
    expect((await lkFailPage.request.post(`${env.baseUrl}/api/v1/sessions/${sid}/end`, { headers: { 'X-CSRF-Token': csrf2 } })).status()).toBe(200);
  }
  await lkFailCtx.close();
});
