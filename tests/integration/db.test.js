'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const { createApp } = require('../../src/app');
const { connectDb, disconnectDb, isDbConnected, syncModelIndexes } = require('../../src/config/db');
const { startTestDb, stopTestDb } = require('../helpers/db');

test('connect/disconnect, /readyz status, and sanitizeFilter on mongodb-memory-server', async (t) => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
  });
  const modelName = 'Phase03SanitizeCheck';

  t.after(async () => {
    if (mongoose.models[modelName]) {
      mongoose.deleteModel(modelName);
    }
    await stopTestDb();
  });

  // 1. Disconnected initially -> /readyz returns 503
  assert.equal(isDbConnected(), false);
  const downRes = await request(app).get('/readyz');
  assert.equal(downRes.status, 503);
  assert.equal(downRes.body.error.code, 'SERVICE_UNAVAILABLE');
  assert.deepEqual(downRes.body.error.details, [{ mongo: 'down' }]);

  // 2. Connect to mongodb-memory-server -> /readyz returns 200
  const uri = await startTestDb();
  assert.equal(isDbConnected(), true);
  const upRes = await request(app).get('/readyz');
  assert.equal(upRes.status, 200);
  assert.deepEqual(upRes.body.data, { status: 'ok', checks: { mongo: 'up' } });

  // 3. sanitizeFilter blocks {$ne: null} operator injection
  const schema = new mongoose.Schema(
    { label: { type: String, required: true } },
    { timestamps: true, strict: 'throw' }
  );
  schema.index({ label: 1 });
  const TestModel = mongoose.model(modelName, schema);

  await TestModel.create({ label: 'alpha' });
  const synced = await syncModelIndexes();
  assert.ok(synced.includes(modelName));

  await assert.rejects(
    () => TestModel.find({ label: { $ne: null } }),
    { name: 'CastError' }
  );

  const trustedResults = await TestModel.find({ label: mongoose.trusted({ $ne: null }) });
  assert.equal(trustedResults.length, 1);

  // 4. Disconnect -> /readyz returns 503 again
  await disconnectDb();
  assert.equal(isDbConnected(), false);
  const afterDownRes = await request(app).get('/readyz');
  assert.equal(afterDownRes.status, 503);
  assert.deepEqual(afterDownRes.body.error.details, [{ mongo: 'down' }]);

  // 5. Reconnect helper works directly with connectDb
  await connectDb(uri, { autoIndex: false });
  assert.equal(isDbConnected(), true);
});
