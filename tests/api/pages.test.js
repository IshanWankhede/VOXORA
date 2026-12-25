'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const authService = require('../../src/services/authService');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

const PROTECTED_PAGES = [
  { path: '/', heading: 'Overview' },
  { path: '/documents', heading: 'Documents' },
  { path: '/documents/upload', heading: 'Upload document' },
  { path: '/documents/doc-123', heading: 'Document detail' },
  { path: '/voice', heading: 'Voice Assistant' },
  { path: '/history', heading: 'History' },
  { path: '/history/sess-123', heading: 'Session detail' },
  { path: '/settings', heading: 'Settings' },
];

test('pages enforce authentication and render cleanly with strict CSP when signed in', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const app = createApp();
  const email = 'pages-admin@example.com';
  const password = 'very-strong-passphrase-1';
  await authService.createAdmin({ email, name: 'Pages Admin', password });

  // Signed-out /login renders 200 HTML
  const loginPage = await request(app).get('/login');
  assert.equal(loginPage.status, 200);
  assert.match(loginPage.headers['content-type'], /text\/html/);
  assert.equal(loginPage.headers['permissions-policy'], 'microphone=(self)');
  assert.equal(loginPage.headers['content-security-policy'].includes("'unsafe-inline'"), false);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(loginPage.text), false);
  assert.equal(/\sstyle="/i.test(loginPage.text), false);

  // All protected pages redirect signed-out users to /login (with safe next param for sub-routes)
  for (const page of PROTECTED_PAGES) {
    const res = await request(app).get(page.path);
    assert.equal(res.status, 302, `${page.path} should redirect signed out`);
    assert.ok(
      res.headers.location === '/login' || res.headers.location.startsWith('/login?next='),
      `Expected redirect to /login for ${page.path}, got ${res.headers.location}`
    );
  }

  // Signed-out /register and /forgot-password render 200 HTML
  const registerPage = await request(app).get('/register');
  assert.equal(registerPage.status, 200);
  assert.match(registerPage.headers['content-type'], /text\/html/);
  const forgotPage = await request(app).get('/forgot-password');
  assert.equal(forgotPage.status, 200);

  // Sign in with an agent to persist cookies
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/v1/auth/csrf');
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfRes.body.data.csrfToken)
    .send({ email, password });
  assert.equal(loginRes.status, 200);

  // Every protected page renders 200 with strict CSP and external scripts only
  for (const page of PROTECTED_PAGES) {
    const res = await agent.get(page.path);
    assert.equal(res.status, 200, `${page.path} should render 200 signed in`);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['permissions-policy'], 'microphone=(self)');

    const csp = res.headers['content-security-policy'];
    assert.ok(csp);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /style-src 'self'/);
    assert.equal(csp.includes("'unsafe-inline'"), false);

    assert.ok(res.text.includes(page.heading));
    assert.ok(res.text.includes('Overview'));
    assert.ok(res.text.includes('Documents'));
    assert.ok(res.text.includes('Voice Assistant'));
    assert.ok(res.text.includes('History'));
    assert.ok(res.text.includes('Settings'));
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(res.text), false);
    assert.equal(/\sstyle="/i.test(res.text), false);
  }

  // Dynamic route params remain HTML-escaped
  const payload = encodeURIComponent('<img src=x onerror=alert(1)>');
  const escapedRes = await agent.get(`/documents/${payload}`);
  assert.equal(escapedRes.status, 200);
  assert.equal(escapedRes.text.includes('<img src=x onerror=alert(1)>'), false);
  assert.ok(escapedRes.text.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('static CSS and JS assets are served cleanly', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
  });
  const assets = [
    '/css/tokens.css',
    '/css/base.css',
    '/css/components.css',
    '/css/voice.css',
    '/js/ui.js',
    '/js/nav.js',
    '/js/login.js',
    '/js/history.js',
    '/js/voice/media.js',
    '/js/voice/visualizer.js',
    '/js/voice/ui.js',
    '/js/voice/transcript.js',
    '/js/voice/session.js',
    '/vendor/livekit-client.umd.js',
  ];

  for (const asset of assets) {
    const res = await request(app).get(asset);
    assert.equal(res.status, 200, `${asset} should return 200`);
  }
});
