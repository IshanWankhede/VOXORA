'use strict';

const fs = require('node:fs/promises');
const mongoose = require('mongoose');
const Document = require('../models/Document');
const DocumentChunk = require('../models/DocumentChunk');
const { createStorage } = require('../adapters/storage');
const { createEmbedder } = require('../adapters/embedding');
const { extractInWorker } = require('../services/extraction');
const { chunkText } = require('../services/chunking');
const { invalidateUserAnalytics } = require('../services/cacheService');
const logger = require('../utils/logger');

const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const DEFAULT_POLL_INTERVAL_MS = 2000;
const EMBED_CONCURRENCY = 2;

async function embedChunksWithConcurrency(chunks, { title, embedder, onProgress }) {
  const results = new Array(chunks.length);
  let nextIndex = 0;

  async function workerLoop() {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= chunks.length) {
        return;
      }
      const chunk = chunks[idx];
      const vector = await embedder.embedDocument({ title, text: chunk.text });
      if (!Array.isArray(vector) || vector.length !== embedder.dims) {
        throw new Error(
          `Embedding dimension mismatch: expected ${embedder.dims}, received ${Array.isArray(vector) ? vector.length : 0}`
        );
      }
      results[idx] = vector;
      if (typeof onProgress === 'function' && (idx + 1) % EMBED_CONCURRENCY === 0) {
        await onProgress();
      }
    }
  }

  const workers = [];
  const count = Math.min(EMBED_CONCURRENCY, Math.max(1, chunks.length));
  for (let i = 0; i < count; i += 1) {
    workers.push(workerLoop());
  }
  await Promise.all(workers);
  return results;
}

function createIngestionWorker(options = {}) {
  const storage =
    options.storage ||
    createStorage({
      storageDir: options.storageDir,
      provider: options.storageProvider,
      ...(options.cloudinary || {}),
    });
  const pollIntervalMs = options.pollIntervalMs || DEFAULT_POLL_INTERVAL_MS;
  const extractFn = options.extractFn || extractInWorker;
  const embedder = options.embedder || createEmbedder();
  const chunkFn = options.chunkFn || chunkText;

  let timer = null;
  let running = false;
  let activePromise = null;

  async function renewLease(documentId) {
    await Document.updateOne(
      { _id: documentId },
      { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } }
    );
  }

  async function reapExhaustedJobs() {
    const now = new Date();
    await Document.updateMany(
      {
        status: 'processing',
        attempts: mongoose.trusted({ $gte: MAX_ATTEMPTS }),
        leaseUntil: mongoose.trusted({ $lt: now }),
      },
      {
        $set: {
          status: 'failed',
          stage: 'extract',
          error: {
            code: 'PROCESSING_TIMEOUT',
            message: 'Document processing exceeded maximum retry attempts',
          },
        },
        $unset: { leaseUntil: 1 },
      }
    );
  }

  async function claimNextJob() {
    await reapExhaustedJobs();
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + LEASE_MS);

    return Document.findOneAndUpdate(
      {
        attempts: mongoose.trusted({ $lt: MAX_ATTEMPTS }),
        $or: [
          { status: 'queued' },
          {
            status: 'processing',
            leaseUntil: mongoose.trusted({ $lt: now }),
          },
        ],
      },
      {
        $set: {
          status: 'processing',
          stage: 'extract',
          leaseUntil,
        },
        $unset: { error: 1 },
        $inc: { attempts: 1 },
      },
      {
        returnDocument: 'after',
        sort: { createdAt: 1 },
      }
    );
  }

  async function markFailed(docId, stage, code, message) {
    await Document.updateOne(
      { _id: docId },
      {
        $set: {
          status: 'failed',
          stage,
          error: { code, message },
        },
        $unset: { leaseUntil: 1 },
      }
    );
  }

  async function processOne() {
    const doc = await claimNextJob();
    if (!doc) {
      return null;
    }

    const materialized = await storage.materializeToTemp(doc.storageKey, doc.cloudinary || {});
    let extracted;
    try {
      extracted = await extractFn({
        filePath: materialized.filePath,
        mimeType: doc.mimeType,
      });
    } finally {
      await materialized.cleanup();
    }

    if (!extracted.ok) {
      await markFailed(
        doc._id,
        'extract',
        extracted.code || 'CORRUPT_FILE',
        extracted.message || 'Extraction failed'
      );
      return { id: String(doc._id), status: 'failed', code: extracted.code };
    }

    if (storage.provider === 'local' && typeof storage.getFilePath === 'function') {
      const normalizedPath = `${storage.getFilePath(doc.storageKey)}.txt`;
      await storage.ensureDirs();
      await fs.writeFile(normalizedPath, extracted.text, 'utf8');
    }

    // Stage: chunk
    await Document.updateOne(
      { _id: doc._id },
      {
        $set: {
          stage: 'chunk',
          charCount: extracted.charCount,
          previewText: extracted.text.slice(0, 1000),
          warnings: extracted.warnings || [],
          leaseUntil: new Date(Date.now() + LEASE_MS),
        },
      }
    );

    let chunks;
    try {
      chunks = chunkFn(extracted.text, { page: 1 });
    } catch (err) {
      const code = err && err.code === 'TOO_LARGE_TEXT' ? 'TOO_LARGE_TEXT' : 'CORRUPT_FILE';
      await markFailed(doc._id, 'chunk', code, err.message || 'Chunking failed');
      return { id: String(doc._id), status: 'failed', code };
    }

    if (chunks.length === 0) {
      await markFailed(
        doc._id,
        'chunk',
        'EMPTY_DOCUMENT',
        'No readable text found. Scanned PDFs require OCR, which is not supported.'
      );
      return { id: String(doc._id), status: 'failed', code: 'EMPTY_DOCUMENT' };
    }

    // Stage: embed + versioned activation
    const nextVersion = (doc.activeVersion || 0) + 1;
    await Document.updateOne(
      { _id: doc._id },
      { $set: { stage: 'embed', leaseUntil: new Date(Date.now() + LEASE_MS) } }
    );

    try {
      const vectors = await embedChunksWithConcurrency(chunks, {
        title: doc.originalName,
        embedder,
        onProgress: () => renewLease(doc._id),
      });

      const chunkDocs = chunks.map((chunk, i) => ({
        userId: doc.userId,
        documentId: doc._id,
        version: nextVersion,
        index: chunk.index,
        text: chunk.text,
        page: chunk.page,
        heading: chunk.heading,
        tokenEstimate: chunk.tokenEstimate,
        embedding: vectors[i],
      }));

      await DocumentChunk.insertMany(chunkDocs, { ordered: true });

      const storedCount = await DocumentChunk.countDocuments({
        documentId: doc._id,
        version: nextVersion,
      });

      // Switch activeVersion and mark ready ONLY after all chunks are inserted & counted
      await Document.updateOne(
        { _id: doc._id },
        {
          $set: {
            status: 'ready',
            stage: 'ready',
            activeVersion: nextVersion,
            chunkCount: storedCount,
            embeddingModel: embedder.model,
            embeddingDims: embedder.dims,
          },
          $unset: { leaseUntil: 1, error: 1 },
        }
      );

      // Delete old versions only after activation succeeds
      await DocumentChunk.deleteMany({
        documentId: doc._id,
        version: mongoose.trusted({ $ne: nextVersion }),
      });

      await invalidateUserAnalytics(doc.userId);

      return {
        id: String(doc._id),
        status: 'ready',
        activeVersion: nextVersion,
        chunkCount: storedCount,
      };
    } catch (err) {
      // Roll back partial new version; preserve existing activeVersion chunks
      await DocumentChunk.deleteMany({
        documentId: doc._id,
        version: nextVersion,
      }).catch(() => {});

      const errCode = err && err.code === 'EMBEDDING_FAILED' ? err.code : 'EMBEDDING_FAILED';
      const errMessage =
        err && /dimension mismatch/i.test(String(err.message || ''))
          ? err.message
          : 'Failed to generate document embeddings';
      await markFailed(doc._id, 'embed', errCode, errMessage);
      return { id: String(doc._id), status: 'failed', code: errCode };
    }
  }

  async function tick() {
    if (!running || activePromise) {
      return;
    }
    activePromise = (async () => {
      try {
        await processOne();
      } catch (err) {
        logger.error(
          { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Worker error' } },
          'Ingestion worker tick failed'
        );
      } finally {
        activePromise = null;
      }
    })();
    await activePromise;
  }

  function start() {
    if (running) {
      return;
    }
    running = true;
    timer = setInterval(() => {
      tick().catch(() => {});
    }, pollIntervalMs);
    timer.unref();
    tick().catch(() => {});
  }

  async function stop() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (activePromise) {
      await activePromise.catch(() => {});
    }
  }

  return {
    start,
    stop,
    tick,
    processOne,
    claimNextJob,
  };
}

module.exports = {
  createIngestionWorker,
  LEASE_MS,
  MAX_ATTEMPTS,
  EMBED_CONCURRENCY,
};
