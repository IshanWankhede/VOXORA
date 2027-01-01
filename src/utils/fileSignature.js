'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const yauzl = require('yauzl');
const AppError = require('./AppError');

const { env } = require('../config/env');

const PDF_MAGIC = Buffer.from('%PDF-');
const PDF_HEADER_REGEX = /^%PDF-[12]\.\d/;
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_DOCX_ENTRIES = 1000;
const MAX_DOCX_COMPRESSION_RATIO = 100;
const FORBIDDEN_DOCX_ENTRY_PATTERNS = [
  /(^|\/)\.\.(\/|$)/,
  /^[/\\]/,
  /^word\/vbaproject\.bin$/i,
  /\.(bin|exe|dll|bat|cmd|ps1|vbs|js|mjs|cjs|sh|msi|scr|hta)$/i,
];
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function hasForbiddenDocxEntry(fileName) {
  const normalized = String(fileName || '').replace(/\\/g, '/');
  return FORBIDDEN_DOCX_ENTRY_PATTERNS.some((pattern) => pattern.test(normalized));
}

function resolveMaxBytesForExt(ext, options = {}) {
  let configured = env.MAX_UPLOAD_BYTES;
  if (ext === '.pdf') {
    configured = env.MAX_PDF_BYTES;
  } else if (ext === '.docx') {
    configured = env.MAX_DOCX_BYTES;
  } else if (ext === '.txt') {
    configured = env.MAX_TXT_BYTES;
  }

  const override = Number(options.maxUploadBytes);
  if (Number.isFinite(override) && override > 0) {
    return Math.min(configured, override);
  }
  return configured;
}

async function readTailBuffer(filePath, size, maxTailBytes = 4096) {
  const readSize = Math.min(size, maxTailBytes);
  const start = Math.max(0, size - readSize);
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(readSize);
    const { bytesRead } = await handle.read(buf, 0, readSize, start);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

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
      let entryCount = 0;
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

        entryCount += 1;
        if (entryCount > MAX_DOCX_ENTRIES) {
          return fail(
            new AppError(
              'UNSUPPORTED_FILE_TYPE',
              415,
              'DOCX archive exceeds the maximum allowed entry count'
            )
          );
        }

        if (hasForbiddenDocxEntry(entry.fileName)) {
          return fail(
            rejectUnsupported('DOCX archive contains forbidden or macro-enabled entries')
          );
        }

        const uncompressed = Number(entry.uncompressedSize || 0);
        const compressed = Number(entry.compressedSize || 0);
        if (!Number.isFinite(uncompressed) || uncompressed < 0) {
          return fail(rejectUnsupported('Invalid DOCX archive entry size'));
        }

        if (
          uncompressed > 64 * 1024 &&
          compressed > 0 &&
          uncompressed / compressed > MAX_DOCX_COMPRESSION_RATIO
        ) {
          return fail(
            new AppError(
              'UNSUPPORTED_FILE_TYPE',
              415,
              'DOCX archive compression ratio exceeds safe limits'
            )
          );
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
async function validateUploadedFile(file, options = {}) {
  if (!file || !file.path) {
    throw new AppError('VALIDATION_ERROR', 400, 'File is required');
  }

  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();

  if (file.size <= 0) {
    throw new AppError('VALIDATION_ERROR', 400, 'Uploaded file is empty');
  }

  if (ext === '.pdf' && mime === 'application/pdf') {
    const maxBytes = resolveMaxBytesForExt(ext, options);
    if (file.size > maxBytes) {
      throw new AppError('PAYLOAD_TOO_LARGE', 413, 'Uploaded PDF exceeds maximum allowed size');
    }
    const header = await readHeader(file.path, 8);
    if (
      header.length < PDF_MAGIC.length ||
      !header.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC) ||
      !PDF_HEADER_REGEX.test(header.toString('latin1'))
    ) {
      throw rejectUnsupported('File content does not match PDF signature');
    }
    const tail = await readTailBuffer(file.path, file.size, 4096);
    if (!tail.toString('latin1').includes('%%EOF')) {
      throw rejectUnsupported('File content does not contain valid PDF structure');
    }
    return { mimeType: 'application/pdf' };
  }

  if (ext === '.docx' && mime === DOCX_MIME) {
    const maxBytes = resolveMaxBytesForExt(ext, options);
    if (file.size > maxBytes) {
      throw new AppError('PAYLOAD_TOO_LARGE', 413, 'Uploaded DOCX exceeds maximum allowed size');
    }
    const header = await readHeader(file.path, 8);
    if (header.length < ZIP_MAGIC.length || !header.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
      throw rejectUnsupported('File content does not match DOCX ZIP signature');
    }
    await inspectDocxZip(file.path);
    return { mimeType: DOCX_MIME };
  }

  if (ext === '.txt' && mime === 'text/plain') {
    const maxBytes = resolveMaxBytesForExt(ext, options);
    if (file.size > maxBytes) {
      throw new AppError('PAYLOAD_TOO_LARGE', 413, 'Uploaded TXT exceeds maximum allowed size');
    }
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
  resolveMaxBytesForExt,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  MAX_DOCX_ENTRIES,
  MAX_DOCX_COMPRESSION_RATIO,
};
