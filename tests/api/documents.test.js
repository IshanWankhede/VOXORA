'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { createApp } = require('../../src/app');
const authService = require('../../src/services/authService');
const { startTestDb, clearTestDb, stopTestDb } = require('../helpers/db');
const { buildSingleEntryZip, buildMultiEntryZip } = require('../fixtures/zipHelper');
const { validateUploadedFile } = require('../../src/utils/fileSignature');
const { extractInWorker } = require('../../src/services/extraction');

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

async function listStorageFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name === 'tmp') {
      const tmpFiles = await fs.readdir(path.join(dir, 'tmp'));
      for (const tf of tmpFiles) {
        files.push(path.join('tmp', tf));
      }
    } else if (entry.isFile()) {
      files.push(entry.name);
    }
  }
  return files;
}

test('document upload, validation, deduplication, zip-bomb, cross-user 404, and deletion', async (t) => {
  await startTestDb();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'VOXORA-docs-'));

  t.after(async () => {
    await stopTestDb();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  await clearTestDb();

  const app = createApp({
    documents: {
      storageProvider: 'local',
      storageDir,
      maxUploadBytes: 1024 * 64,
      uploadRateLimiter: (_req, _res, next) => next(),
    },
  });

  const adminA = await authService.createAdmin({
    email: 'owner-a@example.com',
    name: 'Admin A',
    password: 'password-admin-a-1234',
  });
  const adminB = await authService.createAdmin({
    email: 'owner-b@example.com',
    name: 'Admin B',
    password: 'password-admin-b-1234',
  });
  assert.ok(adminA.id && adminB.id);

  const sessionA = await loginAs(app, 'owner-a@example.com', 'password-admin-a-1234');
  const sessionB = await loginAs(app, 'owner-b@example.com', 'password-admin-b-1234');

  const pdfBuf = await fs.readFile(path.resolve(__dirname, '../fixtures/sample.pdf'));
  const txtBuf = await fs.readFile(path.resolve(__dirname, '../fixtures/sample.txt'));
  const docxBuf = buildSingleEntryZip(
    'word/document.xml',
    Buffer.from('<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>'),
    { compress: true }
  );

  // 1. CSRF check runs before Multer
  const noCsrf = await sessionA.agent
    .post('/api/v1/documents')
    .attach('file', pdfBuf, { filename: 'sample.pdf', contentType: 'application/pdf' });
  assert.equal(noCsrf.status, 403);
  assert.equal(noCsrf.body.error.code, 'CSRF_INVALID');

  // 2. Valid PDF, DOCX, TXT accepted with 202 and status=queued
  const pdfRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', pdfBuf, { filename: 'sample.pdf', contentType: 'application/pdf' });
  assert.equal(pdfRes.status, 202);
  assert.equal(pdfRes.body.data.status, 'queued');

  const docxRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', docxBuf, { filename: 'sample.docx', contentType: DOCX_MIME });
  assert.equal(docxRes.status, 202);
  assert.equal(docxRes.body.data.status, 'queued');

  const txtRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', txtBuf, { filename: 'sample.txt', contentType: 'text/plain' });
  assert.equal(txtRes.status, 202);
  assert.equal(txtRes.body.data.status, 'queued');

  const storedAfterValid = await listStorageFiles(storageDir);
  assert.equal(storedAfterValid.filter((f) => !f.startsWith('tmp')).length, 3);
  assert.equal(storedAfterValid.filter((f) => f.startsWith('tmp')).length, 0);

  // 3. Renamed executable rejected with 415 and no orphan files
  const exeBuf = Buffer.from('MZ\x90\x00\x03\x00\x00\x00fake-exe');
  const exeRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', exeBuf, { filename: 'evil.pdf', contentType: 'application/pdf' });
  assert.equal(exeRes.status, 415);
  assert.equal(exeRes.body.error.code, 'UNSUPPORTED_FILE_TYPE');

  // 4. Oversize rejected with 413
  const bigBuf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1024 * 70, 0x41)]);
  const bigRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', bigBuf, { filename: 'big.pdf', contentType: 'application/pdf' });
  assert.equal(bigRes.status, 413);
  assert.equal(bigRes.body.error.code, 'PAYLOAD_TOO_LARGE');

  // 5. Zip bomb DOCX (> 50 MB uncompressed) rejected with 415
  const zipBombBuf = buildSingleEntryZip(
    'word/document.xml',
    Buffer.from('<w:document/>'),
    { declaredUncompressedSize: 60 * 1024 * 1024 }
  );
  const bombRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', zipBombBuf, { filename: 'bomb.docx', contentType: DOCX_MIME });
  assert.equal(bombRes.status, 415);
  assert.equal(bombRes.body.error.code, 'UNSUPPORTED_FILE_TYPE');

  // 6. Duplicate upload returns 409
  const dupRes = await sessionA.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', sessionA.csrfToken)
    .attach('file', pdfBuf, { filename: 'sample-copy.pdf', contentType: 'application/pdf' });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.body.error.code, 'DUPLICATE_DOCUMENT');

  // 7. Concurrent duplicate uploads: exactly one 202 and one 409
  const uniqueTxt = Buffer.from('Unique concurrent upload payload 12345\n');
  const [r1, r2] = await Promise.all([
    sessionA.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', sessionA.csrfToken)
      .attach('file', uniqueTxt, { filename: 'conc1.txt', contentType: 'text/plain' }),
    sessionA.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', sessionA.csrfToken)
      .attach('file', uniqueTxt, { filename: 'conc2.txt', contentType: 'text/plain' }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [202, 409]);

  // 8. Cross-user 404 isolation
  const docId = pdfRes.body.data.id;
  const crossGet = await sessionB.agent.get(`/api/v1/documents/${docId}`);
  const crossStatus = await sessionB.agent.get(`/api/v1/documents/${docId}/status`);
  const crossDelete = await sessionB.agent
    .delete(`/api/v1/documents/${docId}`)
    .set('X-CSRF-Token', sessionB.csrfToken);
  assert.equal(crossGet.status, 404);
  assert.equal(crossStatus.status, 404);
  assert.equal(crossDelete.status, 404);

  // 9. Owner list/detail/status/delete work cleanly
  const listRes = await sessionA.agent.get('/api/v1/documents?limit=10');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data.length, 4);

  const statusRes = await sessionA.agent.get(`/api/v1/documents/${docId}/status`);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.data.status, 'queued');

  const delRes = await sessionA.agent
    .delete(`/api/v1/documents/${docId}`)
    .set('X-CSRF-Token', sessionA.csrfToken);
  assert.equal(delRes.status, 204);

  const afterDel = await sessionA.agent.get(`/api/v1/documents/${docId}`);
  assert.equal(afterDel.status, 404);

  // 10. No orphan or lingering tmp files remain
  const finalFiles = await listStorageFiles(storageDir);
  assert.equal(finalFiles.filter((f) => f.startsWith('tmp')).length, 0);
  assert.equal(finalFiles.filter((f) => !f.startsWith('tmp')).length, 3);
});

test('document upload security: unauthenticated, unsupported types, macro/traversal DOCX, malformed PDF, empty, bounds, and cleanup', async (t) => {
  await startTestDb();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'voxora-sec-docs-'));

  t.after(async () => {
    await stopTestDb();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  await clearTestDb();

  const app = createApp({
    documents: {
      storageDir,
      uploadRateLimiter: (_req, _res, next) => next(),
    },
  });

  await authService.createAdmin({
    email: 'secuser@example.com',
    password: 'Password123!',
    name: 'Sec User',
  });
  const session = await loginAs(app, 'secuser@example.com', 'Password123!');

  // 1. Unauthenticated upload rejected with 401
  const unauthRes = await request(app)
    .post('/api/v1/documents')
    .attach('file', Buffer.from('hello\n'), { filename: 'unauth.txt', contentType: 'text/plain' });
  assert.equal(unauthRes.status, 401);

  // 2. Unsupported extensions (.html, .svg, .docm, .csv, .exe) rejected with 415
  for (const [filename, contentType, data] of [
    ['page.html', 'text/html', '<script>alert(1)</script>'],
    ['icon.svg', 'image/svg+xml', '<svg onload="alert(1)"/>'],
    ['macro.docm', 'application/vnd.ms-word.document.macroEnabled.12', 'PK\x03\x04'],
    ['data.csv', 'text/csv', 'a,b\n1,2\n'],
    ['tool.exe', 'application/x-msdownload', 'MZ\x90\x00'],
  ]) {
    const res = await session.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', session.csrfToken)
      .attach('file', Buffer.from(data), { filename, contentType });
    assert.equal(res.status, 415, `${filename} should be rejected with 415`);
  }

  // 3. Empty file rejected with 400
  const emptyRes = await session.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', session.csrfToken)
    .attach('file', Buffer.alloc(0), { filename: 'empty.txt', contentType: 'text/plain' });
  assert.equal(emptyRes.status, 400);

  // 4. Malformed PDF (valid magic header, missing %%EOF) rejected with 415
  const corruptPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const corruptPdfRes = await session.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', session.csrfToken)
    .attach('file', corruptPdf, { filename: 'corrupt.pdf', contentType: 'application/pdf' });
  assert.equal(corruptPdfRes.status, 415);
  assert.equal(corruptPdfRes.body.error.code, 'UNSUPPORTED_FILE_TYPE');

  // 5. DOCX containing macro (word/vbaProject.bin) rejected with 415
  const macroDocx = buildMultiEntryZip([
    { name: 'word/document.xml', data: Buffer.from('<w:document/>') },
    { name: 'word/vbaProject.bin', data: Buffer.from('VBA') },
  ]);
  const macroRes = await session.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', session.csrfToken)
    .attach('file', macroDocx, { filename: 'macro.docx', contentType: DOCX_MIME });
  assert.equal(macroRes.status, 415);

  // 6. DOCX containing path traversal entry rejected with 415
  const traversalDocx = buildMultiEntryZip([
    { name: 'word/document.xml', data: Buffer.from('<w:document/>') },
    { name: '../../evil.txt', data: Buffer.from('pwn') },
  ]);
  const traversalRes = await session.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', session.csrfToken)
    .attach('file', traversalDocx, { filename: 'traversal.docx', contentType: DOCX_MIME });
  assert.equal(traversalRes.status, 415);

  // 7. DOCX exceeding max entry count (>1000 entries) rejected with 415
  const manyEntries = [{ name: 'word/document.xml', data: Buffer.from('<w:document/>') }];
  for (let i = 0; i < 1005; i += 1) {
    manyEntries.push({ name: `word/media/f${i}.xml`, data: Buffer.from('a') });
  }
  const manyDocx = buildMultiEntryZip(manyEntries);
  const manyRes = await session.agent
    .post('/api/v1/documents')
    .set('X-CSRF-Token', session.csrfToken)
    .attach('file', manyDocx, { filename: 'many.docx', contentType: DOCX_MIME });
  assert.equal(manyRes.status, 415);

  // 8. Per-type size limit: TXT > 2 MB (MAX_TXT_BYTES) rejected with 413
  const bigTxtPath = path.join(storageDir, 'big-test.txt');
  await fs.writeFile(bigTxtPath, 'a');
  await assert.rejects(
    () =>
      validateUploadedFile({
        path: bigTxtPath,
        originalname: 'big.txt',
        mimetype: 'text/plain',
        size: 3 * 1024 * 1024,
      }),
    (err) => err && err.status === 413 && err.code === 'PAYLOAD_TOO_LARGE'
  );
  await fs.unlink(bigTxtPath);

  // 9. Excessive extracted text fails cleanly with TOO_LARGE_TEXT
  const largeTxtPath = path.join(storageDir, 'extract-limit.txt');
  await fs.writeFile(largeTxtPath, 'A'.repeat(200), 'utf8');
  const extractRes = await extractInWorker({
    filePath: largeTxtPath,
    mimeType: 'text/plain',
    maxExtractedChars: 50,
  });
  assert.equal(extractRes.ok, false);
  assert.equal(extractRes.code, 'TOO_LARGE_TEXT');
  await fs.unlink(largeTxtPath);

  // 10. All failed uploads leave zero lingering temp or stored files
  const remaining = await listStorageFiles(storageDir);
  assert.equal(remaining.length, 0);
});
