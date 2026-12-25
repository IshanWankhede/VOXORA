'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const request = require('supertest');
const Document = require('../../src/models/Document');
const authService = require('../../src/services/authService');
const { createApp } = require('../../src/app');
const { createLocalStorage } = require('../../src/adapters/storage/localStorage');
const { createIngestionWorker } = require('../../src/jobs/ingestionWorker');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');
const { buildSingleEntryZip } = require('../fixtures/zipHelper');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function seedDocument({ userId, storage, name, mimeType, content }) {
  const key = storage.generateKey();
  const filePath = storage.getFilePath(key);
  await storage.ensureDirs();
  await fs.writeFile(filePath, content);
  const sha256 = crypto.createHash('sha256').update(content).digest('hex');

  return Document.create({
    userId,
    originalName: name,
    storageKey: key,
    mimeType,
    sizeBytes: content.length,
    sha256,
    status: 'queued',
  });
}

test('extraction worker handles good, empty, low text, Devanagari, DOCX, corrupt, encrypted, crash recovery, and reprocess', async (t) => {
  await startTestDb();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'docucall-extract-'));
  const storage = createLocalStorage({ storageDir });

  t.after(async () => {
    await stopTestDb();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  await clearTestDb();

  const admin = await authService.createAdmin({
    email: 'extract-admin@example.com',
    name: 'Extract Admin',
    password: 'extract-password-1234',
  });

  const worker = createIngestionWorker({ storage });

  // 1. Good TXT (> 200 chars) -> ready, normalized file written, not reclaimed
  const longText = 'Admissions are open for 2026. '.repeat(12);
  const goodTxt = await seedDocument({
    userId: admin.id,
    storage,
    name: 'good.txt',
    mimeType: 'text/plain',
    content: Buffer.from(longText, 'utf8'),
  });
  await worker.processOne();
  const goodAfter = await Document.findById(goodTxt._id);
  assert.equal(goodAfter.status, 'ready');
  assert.equal(goodAfter.stage, 'ready');
  assert.equal(goodAfter.leaseUntil, undefined);
  assert.deepEqual(goodAfter.warnings, []);
  assert.ok(goodAfter.charCount >= 200);
  assert.ok(goodAfter.chunkCount >= 1);
  const savedTxt = await fs.readFile(`${storage.getFilePath(goodTxt.storageKey)}.txt`, 'utf8');
  assert.ok(savedTxt.includes('Admissions are open for 2026.'));
  // Must not reclaim ready documents
  assert.equal(await worker.processOne(), null);

  // 2. Empty TXT -> failed EMPTY_DOCUMENT
  const emptyDoc = await seedDocument({
    userId: admin.id,
    storage,
    name: 'empty.txt',
    mimeType: 'text/plain',
    content: Buffer.from('   \n\t  ', 'utf8'),
  });
  await worker.processOne();
  const emptyAfter = await Document.findById(emptyDoc._id);
  assert.equal(emptyAfter.status, 'failed');
  assert.equal(emptyAfter.error.code, 'EMPTY_DOCUMENT');

  // 3. Low text TXT (< 200 chars) -> ready with LOW_TEXT warning
  const lowDoc = await seedDocument({
    userId: admin.id,
    storage,
    name: 'low.txt',
    mimeType: 'text/plain',
    content: Buffer.from('Short notice only.', 'utf8'),
  });
  await worker.processOne();
  const lowAfter = await Document.findById(lowDoc._id);
  assert.equal(lowAfter.status, 'ready');
  assert.deepEqual(lowAfter.warnings, ['LOW_TEXT']);

  // 4. Devanagari TXT -> NFC normalized
  const devanagari = 'नमस्कार, प्रवेश प्रक्रिया सुरू आहे. कि'.normalize('NFD');
  const devDoc = await seedDocument({
    userId: admin.id,
    storage,
    name: 'devanagari.txt',
    mimeType: 'text/plain',
    content: Buffer.from(devanagari, 'utf8'),
  });
  await worker.processOne();
  const devSaved = await fs.readFile(`${storage.getFilePath(devDoc.storageKey)}.txt`, 'utf8');
  assert.equal(devSaved, devanagari.normalize('NFC'));

  // 5. Corrupt PDF -> failed CORRUPT_FILE
  const corruptPdf = await seedDocument({
    userId: admin.id,
    storage,
    name: 'corrupt.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4\nnot-really-valid-pdf', 'utf8'),
  });
  await worker.processOne();
  const corruptAfter = await Document.findById(corruptPdf._id);
  assert.equal(corruptAfter.status, 'failed');
  assert.equal(corruptAfter.error.code, 'CORRUPT_FILE');

  // 6. Valid DOCX -> extracted via mammoth in worker thread
  const docxBody = 'DocuCall AI DOCX extraction test content. '.repeat(8);
  const docxBuf = buildSingleEntryZip(
    'word/document.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${docxBody}</w:t></w:r></w:p></w:body></w:document>`
    ),
    { compress: true }
  );
  const docxDoc = await seedDocument({
    userId: admin.id,
    storage,
    name: 'valid.docx',
    mimeType: DOCX_MIME,
    content: docxBuf,
  });
  await worker.processOne();
  const docxAfter = await Document.findById(docxDoc._id);
  assert.equal(docxAfter.status, 'ready');
  assert.ok(docxAfter.charCount >= 200);

  // 7. Encrypted PDF outcome mapped to ENCRYPTED_FILE
  const encryptedWorker = createIngestionWorker({
    storage,
    extractFn: async () => ({
      ok: false,
      code: 'ENCRYPTED_FILE',
      message: 'Password-protected files are not supported',
    }),
  });
  const encDoc = await seedDocument({
    userId: admin.id,
    storage,
    name: 'locked.pdf',
    mimeType: 'application/pdf',
    content: Buffer.from('%PDF-1.4\nencrypted-stub', 'utf8'),
  });
  await encryptedWorker.processOne();
  const encAfter = await Document.findById(encDoc._id);
  assert.equal(encAfter.status, 'failed');
  assert.equal(encAfter.error.code, 'ENCRYPTED_FILE');

  // 8. Crash recovery: expired extract lease is reclaimed and completed
  const crashedDoc = await seedDocument({
    userId: admin.id,
    storage,
    name: 'crashed.txt',
    mimeType: 'text/plain',
    content: Buffer.from('Recovered after worker crash.', 'utf8'),
  });
  await Document.updateOne(
    { _id: crashedDoc._id },
    {
      $set: {
        status: 'processing',
        stage: 'extract',
        attempts: 1,
        leaseUntil: new Date(Date.now() - 60_000),
      },
    }
  );
  await worker.processOne();
  const recovered = await Document.findById(crashedDoc._id);
  assert.equal(recovered.status, 'ready');
  assert.equal(recovered.attempts, 2);

  // 9. Reprocess endpoint resets document to queued and preview is returned on detail
  const app = createApp({
    documents: {
      storageDir,
      uploadRateLimiter: (_req, _res, next) => next(),
    },
  });
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email: 'extract-admin@example.com', password: 'extract-password-1234' });
  assert.equal(loginRes.status, 200);

  const detailRes = await agent.get(`/api/v1/documents/${goodTxt._id}`);
  assert.equal(detailRes.status, 200);
  assert.ok(detailRes.body.data.preview.includes('Admissions are open for 2026.'));

  const reprocessRes = await agent
    .post(`/api/v1/documents/${goodTxt._id}/reprocess`)
    .set('X-CSRF-Token', loginRes.body.data.csrfToken);
  assert.equal(reprocessRes.status, 202);
  assert.equal(reprocessRes.body.data.status, 'queued');
});
