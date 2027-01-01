'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createCloudinaryStorage } = require('../../src/adapters/storage/cloudinaryStorage');
const { createDocumentService } = require('../../src/services/documentService');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');

const SAMPLE_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

async function loginUser(app, email, password) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const res = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email, password });
  assert.equal(res.status, 200);
  return { agent, csrfToken: res.body.data.csrfToken };
}

test('signed direct-to-Cloudinary upload: signature, cross-user rejection, tampered metadata, invalid asset, duplicate, and queue', async (t) => {
  await startTestDb();
  t.after(async () => {
    await stopTestDb();
  });
  await clearTestDb();

  const storedBlobs = new Map();
  const fakeCloudinaryClient = {
    utils: {
      api_sign_request(params, secret) {
        assert.equal(secret, 'super-secret-cloudinary-key');
        return crypto
          .createHash('sha1')
          .update(JSON.stringify(params) + secret)
          .digest('hex');
      },
      private_download_url(publicId) {
        return `https://fake-cloudinary.local/download/${encodeURIComponent(publicId)}`;
      },
    },
    api: {
      async resource(publicId) {
        const item = storedBlobs.get(publicId);
        if (!item) {
          const err = new Error('Not found');
          err.http_code = 404;
          throw err;
        }
        return item.meta;
      },
    },
    uploader: {
      async destroy(publicId) {
        storedBlobs.delete(publicId);
        return { result: 'ok' };
      },
    },
  };

  const storage = createCloudinaryStorage({
    cloudName: 'test-cloud',
    apiKey: 'test-api-key',
    apiSecret: 'super-secret-cloudinary-key',
    folder: 'voxora/documents',
    client: fakeCloudinaryClient,
    fetchFn: async (url) => {
      const publicId = decodeURIComponent(url.split('/download/')[1]);
      const item = storedBlobs.get(publicId);
      if (!item) {
        return { ok: false, status: 404 };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => item.bytes,
      };
    },
  });

  const documentService = createDocumentService({
    storage,
    uploadSigningSecret: 'test-upload-signing-secret-32chars',
  });

  const app = createApp({
    documents: {
      documentService,
      uploadRateLimiter: (_req, _res, next) => next(),
    },
  });

  const userA = await authService.createAdmin({
    email: 'direct-a@example.com',
    name: 'User A',
    password: 'password-direct-a-1234',
  });
  await authService.createAdmin({
    email: 'direct-b@example.com',
    name: 'User B',
    password: 'password-direct-b-1234',
  });

  const sessionA = await loginUser(app, 'direct-a@example.com', 'password-direct-a-1234');
  const sessionB = await loginUser(app, 'direct-b@example.com', 'password-direct-b-1234');

  // 1. Signature request succeeds and never exposes API secret
  const sigRes = await sessionA.agent
    .post('/api/v1/documents/upload-signature')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({
      originalName: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(sigRes.status, 200);
  assert.equal(sigRes.body.data.mode, 'direct');
  assert.ok(sigRes.body.data.storageKey.startsWith(`voxora/documents/${userA.id}/`));
  assert.ok(!JSON.stringify(sigRes.body).includes('super-secret-cloudinary-key'));

  const { storageKey, uploadToken } = sigRes.body.data;

  // 2. Cross-user completion / storageKey rejection
  const crossUser = await sessionB.agent
    .post('/api/v1/documents/complete-upload')
    .set('X-CSRF-Token', sessionB.csrfToken)
    .send({
      uploadToken,
      storageKey,
      originalName: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(crossUser.status, 403);

  // 3. Tampered metadata rejection
  const tampered = await sessionA.agent
    .post('/api/v1/documents/complete-upload')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({
      uploadToken,
      storageKey,
      originalName: 'tampered.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(tampered.status, 400);

  // 4. Missing Cloudinary asset rejection
  const missingAsset = await sessionA.agent
    .post('/api/v1/documents/complete-upload')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({
      uploadToken,
      storageKey,
      originalName: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(missingAsset.status, 400);

  // 5. Invalid file content (non-PDF magic bytes) rejection
  storedBlobs.set(storageKey, {
    bytes: Buffer.alloc(SAMPLE_PDF_BYTES.length, 0x41),
    meta: {
      public_id: storageKey,
      asset_id: 'asset-bad',
      resource_type: 'raw',
      type: 'private',
      format: 'pdf',
      version: 1,
      bytes: SAMPLE_PDF_BYTES.length,
    },
  });
  const invalidContent = await sessionA.agent
    .post('/api/v1/documents/complete-upload')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({
      uploadToken,
      storageKey,
      originalName: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(invalidContent.status, 415);

  // 6. Valid asset completion succeeds and queues ingestion
  storedBlobs.set(storageKey, {
    bytes: SAMPLE_PDF_BYTES,
    meta: {
      public_id: storageKey,
      asset_id: 'asset-good',
      resource_type: 'raw',
      type: 'private',
      format: 'pdf',
      version: 2,
      bytes: SAMPLE_PDF_BYTES.length,
    },
  });
  const okRes = await sessionA.agent
    .post('/api/v1/documents/complete-upload')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({
      uploadToken,
      storageKey,
      originalName: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(okRes.status, 202);
  assert.equal(okRes.body.data.status, 'queued');

  const doc = await Document.findById(okRes.body.data.id).lean();
  assert.ok(doc);
  assert.equal(doc.storageProvider, 'cloudinary');
  assert.equal(doc.storageKey, storageKey);

  // 7. Duplicate completion rejection
  const dupRes = await sessionA.agent
    .post('/api/v1/documents/complete-upload')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .send({
      uploadToken,
      storageKey,
      originalName: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: SAMPLE_PDF_BYTES.length,
    });
  assert.equal(dupRes.status, 409);
});
