/* global window */
'use strict';

const { test, expect } = require('@playwright/test');
const { startE2EServer, loginInBrowser } = require('./helpers/server');
const { ACCESS_COOKIE_NAME, mintAccessToken } = require('../../src/services/jwtService');

let env;

test.beforeAll(async () => {
  env = await startE2EServer();
});

test.afterAll(async () => {
  if (env) {
    await env.stop();
  }
});

test('unauthenticated redirect, login, page-refresh token rotation, API 401 refresh, and logout', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  // 1. Unauthenticated access to /voice redirects to /login
  await page.goto(`${env.baseUrl}/voice`);
  await expect(page).toHaveURL(/\/login/);

  const unauthApi = await page.request.get(`${env.baseUrl}/api/v1/sessions`);
  expect(unauthApi.status()).toBe(401);

  // 2. Login succeeds and reaches dashboard
  await loginInBrowser(page, env.baseUrl, env.owner.email);
  await expect(page).toHaveURL(`${env.baseUrl}/`);

  // Ensure tokens are never stored in localStorage
  const localStorageTokens = await page.evaluate(() => ({
    at: window.localStorage.getItem('accessToken'),
    rt: window.localStorage.getItem('refreshToken'),
  }));
  expect(localStorageTokens.at).toBeNull();
  expect(localStorageTokens.rt).toBeNull();

  // 3. Replace access cookie with an expired JWT -> page reload restores session via refresh cookie
  const expiredAt = mintAccessToken(env.owner, -10);
  await context.addCookies([
    {
      name: ACCESS_COOKIE_NAME,
      value: expiredAt,
      url: env.baseUrl,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);

  await page.goto(`${env.baseUrl}/voice`);
  await expect(page).toHaveURL(`${env.baseUrl}/voice`);
  await expect(page.locator('#voice-heading')).toBeVisible();

  // 4. Expired access token on browser fetch triggers auth-client.js single-flight refresh & retry
  await context.addCookies([
    {
      name: ACCESS_COOKIE_NAME,
      value: mintAccessToken(env.owner, -10),
      url: env.baseUrl,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const meStatus = await page.evaluate(async () => {
    const res = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
    return res.status;
  });
  expect(meStatus).toBe(200);

  // 5. Logout revokes session and blocks subsequent protected access
  const csrf = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  const logoutStatus = await page.evaluate(async (token) => {
    const res = await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': token },
    });
    return res.status;
  }, csrf);
  expect(logoutStatus).toBe(204);

  await page.goto(`${env.baseUrl}/voice`);
  await expect(page).toHaveURL(/\/login/);

  await context.close();
});
