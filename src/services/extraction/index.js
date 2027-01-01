'use strict';

const path = require('node:path');
const { fork } = require('node:child_process');
const logger = require('../../utils/logger');
const { env } = require('../../config/env');

const EXTRACTION_TIMEOUT_MS = 60 * 1000;
const WORKER_MEMORY_LIMIT_MB = 256;
const LOW_TEXT_THRESHOLD = 200;
const WORKER_PATH = path.resolve(__dirname, 'worker.js');

/**
 * Run document text extraction and normalization inside an isolated child process.
 * Using child_process.fork (instead of worker_threads) prevents native PDF/canvas
 * crashes in pdf-parse/pdfjs-dist from taking down the main web server process on Windows.
 * @param {{ filePath: string, mimeType: string, timeoutMs?: number }} params
 */
function extractInWorker({
  filePath,
  mimeType,
  timeoutMs = EXTRACTION_TIMEOUT_MS,
  maxPdfPages = env.MAX_PDF_PAGES,
  maxExtractedChars = env.MAX_EXTRACTED_CHARS,
}) {
  return new Promise((resolve) => {
    let settled = false;

    const child = fork(WORKER_PATH, [], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: [`--max-old-space-size=${WORKER_MEMORY_LIMIT_MB}`],
    });

    function finish(payload, killChild = false) {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (killChild) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore kill errors if process already exited
        }
      }
      resolve(payload);
    }

    const timer = setTimeout(() => {
      finish(
        {
          ok: false,
          code: 'CORRUPT_FILE',
          message: 'Document extraction timed out',
        },
        true
      );
    }, timeoutMs);
    timer.unref();

    child.on('message', (msg) => {
      // Ignore any non-protocol IPC messages.
      if (!msg || typeof msg.ok !== 'boolean') {
        return;
      }

      if (!msg.ok) {
        if (msg.debugError) {
          logger.error(
            { err: msg.debugError, mimeType, filePath },
            'Document extraction worker failed'
          );
        }
        finish({
          ok: false,
          code: msg.code ? msg.code : 'CORRUPT_FILE',
          message: msg.message ? msg.message : 'Failed to parse document content',
        });
        return;
      }

      if (msg.charCount === 0) {
        finish({
          ok: false,
          code: 'EMPTY_DOCUMENT',
          message: 'No readable text found. Scanned PDFs require OCR, which is not supported.',
        });
        return;
      }

      const warnings = [];
      if (msg.charCount < LOW_TEXT_THRESHOLD) {
        warnings.push('LOW_TEXT');
      }

      finish({
        ok: true,
        pages: msg.pages,
        text: msg.text,
        charCount: msg.charCount,
        warnings,
      });
    });

    child.once('error', (err) => {
      logger.error(
        {
          err: {
            name: err && err.name ? String(err.name) : 'Error',
            code: err && err.code ? String(err.code) : undefined,
            message: err && err.message ? String(err.message) : 'Worker error',
          },
          mimeType,
          filePath,
        },
        'Document extraction worker emitted error'
      );
      finish({
        ok: false,
        code: 'CORRUPT_FILE',
        message: 'Failed to parse document content',
      });
    });

    child.once('exit', (code) => {
      if (!settled) {
        logger.error(
          { exitCode: code, mimeType, filePath },
          'Document extraction worker exited unexpectedly'
        );
        finish({
          ok: false,
          code: 'CORRUPT_FILE',
          message: 'Document extraction worker exited unexpectedly',
        });
      }
    });

    child.send({ filePath, mimeType, maxPdfPages, maxExtractedChars });
  });
}

module.exports = {
  extractInWorker,
  EXTRACTION_TIMEOUT_MS,
  LOW_TEXT_THRESHOLD,
};
