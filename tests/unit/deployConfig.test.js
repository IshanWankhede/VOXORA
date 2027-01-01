'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');

test('CI workflow runs lint, unit/integration tests, Playwright E2E, and production audit', () => {
  const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /npm run lint/);
  assert.match(ci, /npm test/);
  assert.match(ci, /npm run test:e2e/);
  assert.match(ci, /npm audit --omit=dev/);
});

test('Deploy workflow gates on CI, builds linux/arm64 on ubuntu-24.04-arm, and deploys to Vercel', () => {
  const deploy = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  assert.match(deploy, /workflow_run:/);
  assert.match(deploy, /conclusion == 'success'/);
  assert.match(deploy, /runs-on:\s*ubuntu-24\.04-arm/);
  assert.match(deploy, /platforms:\s*linux\/arm64/);
  assert.match(deploy, /arm64-latest/);
  assert.match(deploy, /vercel deploy --prebuilt --prod/);
  assert.match(deploy, /cancel-in-progress:\s*false/);
});

test('OCI Compose runs only worker and agent with immutable IMAGE_TAG and no exposed ports', () => {
  const ociCompose = fs.readFileSync(path.join(ROOT, 'deploy/oci/docker-compose.oci.yml'), 'utf8');
  assert.match(ociCompose, /^\s*worker:/m);
  assert.match(ociCompose, /^\s*agent:/m);
  assert.doesNotMatch(ociCompose, /^\s*web:/m);
  assert.doesNotMatch(ociCompose, /^\s*ports:/m);
  assert.match(ociCompose, /\$\{IMAGE_TAG:\?IMAGE_TAG is required\}/);
});

test('vercel.json disables Express auto-detection of src/app.js and api/index.js exports a handler function', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.equal(vercel.version, 2);
  assert.equal(vercel.framework, null);
  assert.ok(Array.isArray(vercel.rewrites));
  assert.equal(vercel.rewrites[0].destination, '/api/index.js');

  const handler = require(path.join(ROOT, 'api/index.js'));
  assert.equal(typeof handler, 'function');
});
