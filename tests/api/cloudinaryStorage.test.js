'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { createApp } = require('../../src/app');
const authService = require('../../src/services/authService');
const { loadConfig } = require('../../src/config/env');
const { createCloudinaryStorage } = require('../../src/adapters/storage/cloudinaryStorage');
const { createIngestionWorker } = require('../../src/jobs/ingestionWorker');
const { createRetrievalService } = require('../../src/services/retrievalService');
const { createEmbedder } = require('../../src/adapters/embedding');
const { createMemoryVectorStore } = require('../../src/adapters/vector/memory');
const Document = require('../../src/models/Document');
const DocumentChunk = require('../../src/models/DocumentChunk');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');
const { buildSingleEntryZip } = require('../fixtures/zipHelper');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function loginAs(app, email, password) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/v1/auth/csrf');
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrfRes.body.data.csrfToken)
    .send({ email, password });
  assert.equal(loginRes.status, 200);
  return { agent, csrfToken: loginRes.body.data.csrfToken };
}

function createFakeCloudinaryClient() {
  const assets = new Map();
  const uploadCalls = [];
  const destroyCalls = [];
  let failNextUpload = false;

  return {
    assets,
    uploadCalls,
    destroyCalls,
    setFailNextUpload(val) {
      failNextUpload = val;
    },
    uploader: {
      async upload(filePath, opts) {
        uploadCalls.push({ filePath, opts });
        if (failNextUpload) {
          failNextUpload = false;
          throw new Error('Simulated Cloudinary upload outage');
        }
        const buf = await fs.readFile(filePath);
        assets.set(opts.public_id, { buffer: buf, opts });
        return {
          public_id: opts.public_id,
          asset_id: `asset_${assets.size}`,
          resource_type: opts.resource_type,
          type: opts.type,
          format: path.extname(opts.public_id).replace(/^\./, ''),
          version: 1,
          bytes: buf.length,
        };
      },
      async destroy(publicId, opts) {
        destroyCalls.push({ publicId, opts });
        const existed = assets.delete(publicId);
        return { result: existed ? 'ok' : 'not found' };
      },
    },
    utils: {
      private_download_url(publicId, _format, opts) {
        return `https://api.cloudinary.com/v1_1/test-cloud/raw/download?public_id=${encodeURIComponent(publicId)}&type=${opts.type}&expires_at=${opts.expires_at}&signature=test-sig`;
      },
    },
  };
}

test('cloudinary config fails fast when STORAGE_PROVIDER=cloudinary and credentials are missing', () => {
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: 'test',
        STORAGE_PROVIDER: 'cloudinary',
      }),
    /CLOUDINARY_CLOUD_NAME/
  );

  assert.throws(
    () =>
      createCloudinaryStorage({
        cloudName: '',
        apiKey: '',
        apiSecret: '',
      }),
    /Cloudinary credentials/
  );
});

test('cloudinary document lifecycle: upload (PDF/DOCX/TXT), validation before upload, private download, cross-user 404, ingestion + RAG, reprocess, failure, and delete', async (t) => {
  await startTestDb();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'voxora-cld-test-'));

  t.after(async () => {
    await stopTestDb();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  await clearTestDb();

  const fakeClient = createFakeCloudinaryClient();
  const cloudinaryStorage = createCloudinaryStorage({
    cloudName: 'test-cloud',
    apiKey: 'test-key',
    apiSecret: 'test-secret',
    folder: 'voxora/test-docs',
    tempDir,
    client: fakeClient,
    async fetchFn(url) {
      const parsed = new URL(url);
      const publicId = parsed.searchParams.get('public_id');
      const entry = fakeClient.assets.get(publicId);
      if (!entry) {
        return { ok: false, status: 404 };
      }
      return {
        ok: true,
        status: 200,
        async arrayBuffer() {
          return entry.buffer.buffer.slice(
            entry.buffer.byteOffset,
            entry.buffer.byteOffset + entry.buffer.byteLength
          );
        },
      };
    },
  });

  const app = createApp({
    documents: {
      storageProvider: 'cloudinary',
      cloudinary: {
        cloudName: 'test-cloud',
        apiKey: 'test-key',
        apiSecret: 'test-secret',
        tempDir,
        client: fakeClient,
        fetchFn: cloudinaryStorage.fetchFn,
      },
      documentService: require('../../src/services/documentService').createDocumentService({
        storage: cloudinaryStorage,
        maxUploadBytes: 1024 * 64,
      }),
      maxUploadBytes: 1024 * 64,
      uploadRateLimiter: (_req, _res, next) => next(),
    },
  });

  await authService.createAdmin({
    email: 'cld-owner@example.com',
    password: 'Password123!',
    name: 'Cloud Owner',
  });
  await authService.createAdmin({
    email: 'cld-other@example.com',
    password: 'Password123!',
    name: 'Other User',
  });

  const owner = await loginAs(app, 'cld-owner@example.com', 'Password123!');
  const other = await loginAs(app, 'cld-other@example.com', 'Password123!');

  const pdfBuf = await fs.readFile(path.resolve(__dirname, '../fixtures/sample.pdf'));
  const txtBuf = Buffer.from(
    'VOXORA invoice policy: refunds are processed within 7 business days after verification.\n'
  );
  const docxBuf = buildSingleEntryZip(
    'word/document.xml',
    Buffer.from('<w:document><w:body><w:p><w:r><w:t>Docx content</w:t></w:r></w:p></w:body></w:document>'),
    { compress: true }
  );

  // 1. Valid PDF, DOCX, TXT uploads -> private raw Cloudinary assets
  const pdfRes = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', pdfBuf, { filename: '../../my-secret.pdf', contentType: 'application/pdf' });
  assert.equal(pdfRes.status, 202);

  const docxRes = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', docxBuf, { filename: 'contract.docx', contentType: DOCX_MIME });
  assert.equal(docxRes.status, 202);

  const txtRes = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', txtBuf, { filename: 'policy.txt', contentType: 'text/plain' });
  assert.equal(txtRes.status, 202);

  assert.equal(fakeClient.uploadCalls.length, 3);
  for (const call of fakeClient.uploadCalls) {
    assert.equal(call.opts.resource_type, 'raw');
    assert.equal(call.opts.type, 'private');
    assert.equal(call.opts.use_filename, false);
    assert.equal(call.opts.unique_filename, false);
    assert.ok(!call.opts.public_id.includes('my-secret'));
  }

  const txtDoc = await Document.findById(txtRes.body.data.id);
  assert.equal(txtDoc.storageProvider, 'cloudinary');
  assert.equal(txtDoc.cloudinary.resourceType, 'raw');
  assert.equal(txtDoc.cloudinary.deliveryType, 'private');
  assert.ok(txtDoc.cloudinary.assetId);

  // 2. Unsupported, oversized, MIME mismatch, invalid PDF rejected BEFORE Cloudinary upload
  const uploadsBeforeRejects = fakeClient.uploadCalls.length;
  const badExt = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', Buffer.from('a,b\n1,2\n'), { filename: 'data.csv', contentType: 'text/csv' });
  assert.equal(badExt.status, 415);

  const badMime = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', Buffer.from('MZ\x90\x00'), { filename: 'evil.pdf', contentType: 'application/pdf' });
  assert.equal(badMime.status, 415);

  const badPdf = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', Buffer.from('%PDF-1.4\nno-eof'), { filename: 'broken.pdf', contentType: 'application/pdf' });
  assert.equal(badPdf.status, 415);

  const oversized = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', Buffer.alloc(1024 * 70, 0x41), { filename: 'huge.txt', contentType: 'text/plain' });
  assert.equal(oversized.status, 413);

  assert.equal(fakeClient.uploadCalls.length, uploadsBeforeRejects);

  // 3. Private download URL for owner; 404 for cross-user
  const dlOwner = await owner.agent.get(`/api/v1/documents/${txtRes.body.data.id}/download`);
  assert.equal(dlOwner.status, 200);
  assert.match(dlOwner.body.data.url, /api\.cloudinary\.com\/v1_1\/test-cloud\/raw\/download/);
  assert.match(dlOwner.body.data.url, /type=private/);

  const dlOther = await other.agent.get(`/api/v1/documents/${txtRes.body.data.id}/download`);
  assert.equal(dlOther.status, 404);

  // 4. Ingestion worker materializes from Cloudinary, indexes chunks, preserves RAG & previewText
  const embedder = createEmbedder({ provider: 'mock' });
  const worker = createIngestionWorker({
    storage: cloudinaryStorage,
    embedder,
  });

  // Process all 3 queued docs
  await worker.processOne();
  await worker.processOne();
  await worker.processOne();

  const readyTxt = await owner.agent.get(`/api/v1/documents/${txtRes.body.data.id}`);
  assert.equal(readyTxt.status, 200);
  assert.equal(readyTxt.body.data.status, 'ready');
  assert.match(readyTxt.body.data.preview, /refunds are processed within 7 business days/);

  const retrievalService = createRetrievalService({
    embedder,
    vectorStore: createMemoryVectorStore(),
  });
  const ragResult = await retrievalService.search({
    userId: txtDoc.userId,
    documentIds: [String(txtDoc._id)],
    query: 'refunds business days',
    topK: 3,
    minScoreOverride: 0,
  });
  assert.equal(ragResult.found, true);
  assert.ok(ragResult.results.length > 0);
  assert.match(ragResult.results[0].text, /refunds are processed/);

  // 5. Reprocessing re-queues and re-ingests cleanly from Cloudinary
  const reprocessRes = await owner.agent
    .post(`/api/v1/documents/${txtRes.body.data.id}/reprocess`)
    .set('X-CSRF-Token', owner.csrfToken);
  assert.equal(reprocessRes.status, 202);
  assert.equal(reprocessRes.body.data.status, 'queued');

  await worker.processOne();
  const reprocessedDoc = await Document.findById(txtRes.body.data.id);
  assert.equal(reprocessedDoc.status, 'ready');
  assert.equal(reprocessedDoc.activeVersion, 2);

  // 6. Cloudinary API failure returns 502, leaves no DB record and no temp files
  fakeClient.setFailNextUpload(true);
  const failRes = await owner.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('file', Buffer.from('Transient outage test\n'), {
      filename: 'outage.txt',
      contentType: 'text/plain',
    });
  assert.equal(failRes.status, 502);
  assert.equal(failRes.body.error.code, 'STORAGE_ERROR');
  const outageDoc = await Document.findOne({ originalName: 'outage.txt' });
  assert.equal(outageDoc, null);

  // 7. Deletion removes Cloudinary asset + MongoDB metadata & chunks
  const delRes = await owner.agent
    .delete(`/api/v1/documents/${txtRes.body.data.id}`)
    .set('X-CSRF-Token', owner.csrfToken);
  assert.equal(delRes.status, 204);
  assert.equal(fakeClient.assets.has(txtDoc.storageKey), false);
  assert.equal(await DocumentChunk.countDocuments({ documentId: txtDoc._id }), 0);

  // Verify no temp files remain
  const leftoverTemp = await fs.readdir(tempDir);
  assert.equal(leftoverTemp.length, 0);
});
