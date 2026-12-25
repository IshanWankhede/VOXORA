'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const yauzl = require('yauzl');
const AppError = require('./AppError');

const PDF_MAGIC = Buffer.from('%PDF-');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function rejectUnsupported(message) {
  return new AppError('UNSUPPORTED_FILE_TYPE', 415, message);
}

function inspectDocxZip(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, validateEntrySizes: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        return reject(rejectUnsupported('Invalid DOCX archive'));
      }

      let hasDocumentXml = false;
      let totalUncompressed = 0;
      let settled = false;

      function fail(err) {
        if (settled) {
          return;
        }
        settled = true;
        zipfile.close();
        reject(err);
      }

      zipfile.on('entry', (entry) => {
        if (settled) {
          return;
        }

        const uncompressed = Number(entry.uncompressedSize || 0);
        if (!Number.isFinite(uncompressed) || uncompressed < 0) {
          return fail(rejectUnsupported('Invalid DOCX archive entry size'));
        }

        totalUncompressed += uncompressed;
        if (totalUncompressed > MAX_DOCX_UNCOMPRESSED_BYTES) {
          return fail(
            new AppError(
              'UNSUPPORTED_FILE_TYPE',
              415,
              'DOCX uncompressed content exceeds the 50 MB limit'
            )
          );
        }

        if (entry.fileName === 'word/document.xml') {
          hasDocumentXml = true;
        }

        zipfile.readEntry();
      });

      zipfile.on('end', () => {
        if (settled) {
          return;
        }
        settled = true;
        if (!hasDocumentXml) {
          return reject(rejectUnsupported('DOCX archive is missing word/document.xml'));
        }
        return resolve({ totalUncompressed });
      });

      zipfile.on('error', () => {
        fail(rejectUnsupported('Corrupt or invalid DOCX archive'));
      });

      zipfile.readEntry();
    });
  });
}

async function readHeader(filePath, byteCount = 8) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(byteCount);
    const { bytesRead } = await handle.read(buffer, 0, byteCount, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Validate uploaded file extension, MIME type, magic signature, UTF-8 validity (TXT),
 * and ZIP uncompressed limit + word/document.xml presence (DOCX).
 * @param {{ path: string, originalname: string, mimetype: string, size: number }} file
 */
async function validateUploadedFile(file) {
  if (!file || !file.path) {
    throw new AppError('VALIDATION_ERROR', 400, 'File is required');
  }

  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();
  const header = await readHeader(file.path, 8);

  if (file.size <= 0) {
    throw new AppError('VALIDATION_ERROR', 400, 'Uploaded file is empty');
  }

  if (ext === '.pdf' && mime === 'application/pdf') {
    if (header.length < PDF_MAGIC.length || !header.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      throw rejectUnsupported('File content does not match PDF signature');
    }
    return { mimeType: 'application/pdf' };
  }

  if (ext === '.docx' && mime === DOCX_MIME) {
    if (header.length < ZIP_MAGIC.length || !header.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
      throw rejectUnsupported('File content does not match DOCX ZIP signature');
    }
    await inspectDocxZip(file.path);
    return { mimeType: DOCX_MIME };
  }

  if (ext === '.txt' && mime === 'text/plain') {
    const content = await fs.readFile(file.path);
    if (content.includes(0x00)) {
      throw rejectUnsupported('Text file must not contain NUL bytes');
    }
    try {
      utf8Decoder.decode(content);
    } catch {
      throw rejectUnsupported('Text file must be valid UTF-8');
    }
    return { mimeType: 'text/plain' };
  }

  throw rejectUnsupported('Only PDF, DOCX, and TXT files are supported');
}

module.exports = {
  validateUploadedFile,
  MAX_DOCX_UNCOMPRESSED_BYTES,
};
