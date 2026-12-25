'use strict';

const { extractTxt } = require('./txt');
const { normalizePages } = require('./normalize');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function sendAndExit(payload, exitCode = 0) {
  if (typeof process.send === 'function') {
    process.send(payload, () => {
      process.exit(exitCode);
    });
  } else {
    process.exit(exitCode);
  }
}

async function run({ filePath, mimeType }) {
  let extracted;

  if (mimeType === 'application/pdf') {
    const { extractPdf } = require('./pdf');
    extracted = await extractPdf(filePath);
  } else if (mimeType === DOCX_MIME) {
    const { extractDocx } = require('./docx');
    extracted = await extractDocx(filePath);
  } else if (mimeType === 'text/plain') {
    extracted = await extractTxt(filePath);
  } else {
    const err = new Error('Unsupported document MIME type');
    err.code = 'CORRUPT_FILE';
    throw err;
  }

  const normalized = normalizePages(extracted.pages);
  sendAndExit({
    ok: true,
    pages: normalized.pages,
    text: normalized.text,
    charCount: normalized.charCount,
  }, 0);
}

process.once('message', (payload) => {
  run(payload || {}).catch((err) => {
    const code = err && err.code === 'ENCRYPTED_FILE' ? 'ENCRYPTED_FILE' : 'CORRUPT_FILE';
    const message =
      code === 'ENCRYPTED_FILE'
        ? 'Password-protected files are not supported'
        : 'Failed to parse document content';

    sendAndExit(
      {
        ok: false,
        code,
        message,
        debugError: {
          name: err && err.name ? String(err.name) : 'Error',
          code: err && err.code ? String(err.code) : undefined,
          message: err && err.message ? String(err.message) : 'Unknown extraction error',
        },
      },
      1
    );
  });
});
