'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../../src/models/User');
const authService = require('../../src/services/authService');
const { checkDbHealth } = require('../../src/config/db');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

test('bootstrapAdmin creates initial admin once, hashes password, and checkDbHealth reports status', async (t) => {
  const downHealth = await checkDbHealth();
  assert.deepEqual(downHealth, { status: 'down', database: null });

  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const upHealth = await checkDbHealth();
  assert.equal(upHealth.status, 'up');
  assert.equal(typeof upHealth.database, 'string');
  assert.ok(upHealth.database.length > 0);

  const first = await authService.bootstrapAdmin({
    name: 'VOXORA Admin',
    email: 'admin@voxora.test',
    password: 'VeryStrongAdminPassword123!',
  });

  assert.equal(first.created, true);
  assert.equal(first.admin.email, 'admin@voxora.test');
  assert.equal(first.admin.role, 'admin');
  assert.equal(first.admin.isEmailVerified, true);
  assert.equal(first.admin.passwordHash, undefined);

  assert.equal(User.collection.name, 'users');
  const stored = await User.findOne({ email: 'admin@voxora.test' }).select('+passwordHash').lean();
  assert.ok(stored);
  assert.equal(stored.role, 'admin');
  assert.notEqual(stored.passwordHash, 'VeryStrongAdminPassword123!');
  assert.match(stored.passwordHash, /^\$argon2id\$/);

  // Second call must not create another admin
  const second = await authService.bootstrapAdmin({
    name: 'Second Admin',
    email: 'second@voxora.test',
    password: 'AnotherStrongPassword123!',
  });

  assert.equal(second.created, false);
  assert.equal(second.reason, 'ADMIN_EXISTS');
  assert.equal(second.admin.email, 'admin@voxora.test');

  const adminCount = await User.countDocuments({ role: 'admin' });
  assert.equal(adminCount, 1);
});
