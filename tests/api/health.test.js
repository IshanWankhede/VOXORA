'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../../src/app');
const AppError = require('../../src/utils/AppError');
const asyncHandler = require('../../src/utils/asyncHandler');

test('GET /healthz returns 200 envelope with security headers and requestId', async () => {
  const app = createApp({ sessionMiddleware: (_req, _res, next) => next() });
  const res = await request(app).get('/healthz');

  assert.equal(res.status, 200);
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.ok(res.headers['x-content-type-options']);
  assert.ok(res.headers['x-request-id']);
  assert.deepEqual(res.body.data, { status: 'ok' });
  assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
});

test('GET /healthz preserves a safe incoming X-Request-Id', async () => {
  const app = createApp({ sessionMiddleware: (_req, _res, next) => next() });
  const res = await request(app).get('/healthz').set('X-Request-Id', 'req_abc-123');

  assert.equal(res.status, 200);
  assert.equal(res.headers['x-request-id'], 'req_abc-123');
  assert.equal(res.body.meta.requestId, 'req_abc-123');
});

test('unknown route returns 404 with API.md error envelope', async () => {
  const app = createApp({ sessionMiddleware: (_req, _res, next) => next() });
  const res = await request(app).get('/does-not-exist');

  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.equal(typeof res.body.error.message, 'string');
  assert.deepEqual(res.body.error.details, []);
  assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
});

test('thrown error yields 500 envelope without stack trace', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    mountRoutes(instance) {
      instance.get('/boom', () => {
        throw new Error('sensitive internal detail');
      });
    },
  });

  const res = await request(app).get('/boom');

  assert.equal(res.status, 500);
  assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  assert.equal(res.body.error.message, 'An unexpected error occurred');
  assert.deepEqual(res.body.error.details, []);
  assert.equal(res.body.error.stack, undefined);
  assert.equal(JSON.stringify(res.body).includes('sensitive internal detail'), false);
  assert.equal(JSON.stringify(res.body).includes('at '), false);
  assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
});

test('asyncHandler forwards rejected promises to error handler without stack', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    mountRoutes(instance) {
      instance.get(
        '/async-boom',
        asyncHandler(async () => {
          throw new Error('async secret error');
        })
      );
    },
  });

  const res = await request(app).get('/async-boom');

  assert.equal(res.status, 500);
  assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  assert.equal(res.body.error.stack, undefined);
  assert.equal(JSON.stringify(res.body).includes('async secret error'), false);
});

test('AppError returns its configured status, code, message, and details', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    mountRoutes(instance) {
      instance.get('/app-error', () => {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid input', [{ field: 'name' }]);
      });
    },
  });

  const res = await request(app).get('/app-error');

  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.equal(res.body.error.message, 'Invalid input');
  assert.deepEqual(res.body.error.details, [{ field: 'name' }]);
  assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
});

test('JSON body larger than 100kb is rejected with 413 envelope', async () => {
  const app = createApp({
    sessionMiddleware: (_req, _res, next) => next(),
    mountRoutes(instance) {
      instance.post('/echo', (req, res) => {
        res.status(200).json({ data: req.body, meta: { requestId: req.id } });
      });
    },
  });

  const oversized = { text: 'a'.repeat(110 * 1024) };
  const res = await request(app).post('/echo').send(oversized);

  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
});
