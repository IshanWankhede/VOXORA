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

async function run({ filePath, mimeType, maxPdfPages = 500, maxExtractedChars = 2000000 }) {
  let extracted;

  if (mimeType === 'application/pdf') {
    const { extractPdf } = require('./pdf');
    extracted = await extractPdf(filePath, { maxPdfPages });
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

  const rawCharCount = Array.isArray(extracted.pages)
    ? extracted.pages.reduce((sum, p) => sum + (typeof p.text === 'string' ? p.text.length : 0), 0)
    : (typeof extracted.text === 'string' ? extracted.text.length : 0);
  if (rawCharCount > maxExtractedChars) {
    const err = new Error(`Extracted text (${rawCharCount} chars) exceeds limit (${maxExtractedChars})`);
    err.code = 'TOO_LARGE_TEXT';
    throw err;
  }

  const normalized = normalizePages(extracted.pages);
  if (normalized.charCount > maxExtractedChars) {
    const err = new Error(
      `Normalized text (${normalized.charCount} chars) exceeds limit (${maxExtractedChars})`
    );
    err.code = 'TOO_LARGE_TEXT';
    throw err;
  }

  sendAndExit({
    ok: true,
    pages: normalized.pages,
    text: normalized.text,
    charCount: normalized.charCount,
  }, 0);
}

process.once('message', (payload) => {
  run(payload || {}).catch((err) => {
    let code = 'CORRUPT_FILE';
    let message = 'Failed to parse document content';
    if (err && err.code === 'ENCRYPTED_FILE') {
      code = 'ENCRYPTED_FILE';
      message = 'Password-protected files are not supported';
    } else if (err && err.code === 'TOO_LARGE_TEXT') {
      code = 'TOO_LARGE_TEXT';
      message = 'Extracted document content exceeds maximum allowed size';
    }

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
