'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { loadConfig } = require('../../src/config/env');

test('loadConfig returns frozen defaults when optional values are omitted', () => {
  const cfg = loadConfig({});
  assert.equal(cfg.NODE_ENV, 'development');
  assert.equal(cfg.PORT, 3000);
  assert.equal(cfg.APP_BASE_URL, 'http://localhost:3000');
  assert.equal(cfg.LOG_LEVEL, 'info');
  assert.equal(Object.isFrozen(cfg), true);
});

test('loadConfig sets LOG_LEVEL to silent in test environment by default', () => {
  const cfg = loadConfig({ NODE_ENV: 'test' });
  assert.equal(cfg.LOG_LEVEL, 'silent');
});

test('loadConfig fails fast on invalid values without printing them', () => {
  const secretPort = 'not-a-port-SECRET123';
  const secretUrl = 'not-a-url-SECRET456';
  const secretEnv = 'invalid-env-SECRET789';

  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: secretEnv,
        PORT: secretPort,
        APP_BASE_URL: secretUrl,
      }),
    (err) => {
      assert.match(err.message, /Invalid environment configuration/);
      assert.match(err.message, /NODE_ENV/);
      assert.match(err.message, /PORT/);
      assert.match(err.message, /APP_BASE_URL/);
      assert.equal(err.message.includes(secretPort), false);
      assert.equal(err.message.includes(secretUrl), false);
      assert.equal(err.message.includes(secretEnv), false);
      return true;
    }
  );
});

test('requiring src/config/env.js exits non-zero on invalid env without leaking value', () => {
  const secretVal = 'super-secret-bad-port-999';
  const envModulePath = path.resolve(__dirname, '../../src/config/env.js');

  const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(envModulePath)})`], {
    env: {
      ...process.env,
      PORT: secretVal,
    },
    encoding: 'utf8',
  });

  assert.notEqual(result.status, 0);
  const combinedOutput = `${result.stdout || ''}${result.stderr || ''}`;
  assert.equal(combinedOutput.includes(secretVal), false);
  assert.match(combinedOutput, /PORT/);
});
