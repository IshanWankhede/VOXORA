'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Document = require('../models/Document');
const DocumentChunk = require('../models/DocumentChunk');
const VoiceSession = require('../models/VoiceSession');
const AppError = require('../utils/AppError');
const { validateUploadedFile } = require('../utils/fileSignature');
const { createLocalStorage } = require('../adapters/storage/localStorage');

const SORT_ALLOWLIST = Object.freeze({
  createdAt: { createdAt: 1 },
  '-createdAt': { createdAt: -1 },
  name: { originalName: 1 },
  '-name': { originalName: -1 },
  status: { status: 1 },
  '-status': { status: -1 },
});

function sanitizeDisplayName(originalName) {
  const base = path.basename(String(originalName || 'document')).replace(/[\r\n\0]/g, '').trim();
  return (base || 'document').slice(0, 200);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function toDocumentSummary(doc) {
  return {
    id: String(doc._id),
    name: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    status: doc.status,
    stage: doc.stage || null,
    charCount: doc.charCount || 0,
    chunkCount: doc.chunkCount || 0,
    warnings: Array.isArray(doc.warnings) ? doc.warnings : [],
    error: doc.error && doc.error.code ? { code: doc.error.code, message: doc.error.message } : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function createDocumentService(options = {}) {
  const storage = options.storage || createLocalStorage({ storageDir: options.storageDir });

  async function ingestUpload({ userId, file }) {
    if (!file) {
      throw new AppError('VALIDATION_ERROR', 400, 'File is required');
    }

    let createdDoc = null;
    let fileMoved = false;
    const storageKey = storage.generateKey();

    try {
      const { mimeType } = await validateUploadedFile(file, {
        maxUploadBytes: options.maxUploadBytes,
      });
      const sha256 = await sha256File(file.path);
      const originalName = sanitizeDisplayName(file.originalname);

      await storage.moveFromTemp(file.path, storageKey);
      fileMoved = true;

      try {
        createdDoc = await Document.create({
          userId,
          originalName,
          storageKey,
          mimeType,
          sizeBytes: file.size,
          sha256,
          status: 'queued',
        });
      } catch (err) {
        if (err && err.code === 11000) {
          throw new AppError('DUPLICATE_DOCUMENT', 409, 'This document has already been uploaded');
        }
        throw err;
      }

      return toDocumentSummary(createdDoc);
    } catch (err) {
      if (fileMoved && !createdDoc) {
        await storage.deleteFile(storageKey).catch(() => {});
      }
      throw err;
    } finally {
      if (!fileMoved) {
        await storage.deleteTempFile(file.path).catch(() => {});
      }
    }
  }

  async function listDocuments({ userId, page = 1, limit = 20, status, q, sort = '-createdAt' }) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const sortSpec = SORT_ALLOWLIST[sort] || SORT_ALLOWLIST['-createdAt'];

    const filter = { userId };
    if (status && ['queued', 'processing', 'ready', 'failed', 'deleting'].includes(status)) {
      filter.status = status;
    }
    if (typeof q === 'string' && q.trim().length > 0) {
      filter.originalName = mongoose.trusted({
        $regex: escapeRegex(q.trim().slice(0, 100)),
        $options: 'i',
      });
    }

    const [items, total] = await Promise.all([
      Document.find(filter)
        .sort(sortSpec)
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      Document.countDocuments(filter),
    ]);

    return {
      items: items.map(toDocumentSummary),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async function readPreview(storageKey, maxChars = 1000) {
    try {
      const normalizedPath = `${storage.getFilePath(storageKey)}.txt`;
      const text = await fs.promises.readFile(normalizedPath, 'utf8');
      return text.slice(0, maxChars);
    } catch {
      return null;
    }
  }

  async function getDocument({ userId, documentId }) {
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    const doc = await Document.findOne({ _id: documentId, userId });
    if (!doc) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    const summary = toDocumentSummary(doc);
    summary.preview = await readPreview(doc.storageKey);
    return summary;
  }

  async function getDocumentStatus({ userId, documentId }) {
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    const doc = await Document.findOne({ _id: documentId, userId });
    if (!doc) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    return {
      status: doc.status,
      stage: doc.stage || null,
      error: doc.error && doc.error.code ? { code: doc.error.code, message: doc.error.message } : null,
    };
  }

  async function ensureNotInOpenSession(userId, documentId) {
    const open = await VoiceSession.findOne({
      userId,
      isOpen: true,
      selectedDocumentIds: documentId,
    }).select('sessionId');
    if (open) {
      throw new AppError(
        'DOCUMENT_IN_USE',
        409,
        'Document is currently in use by an open voice session'
      );
    }
  }

  async function reprocessDocument({ userId, documentId }) {
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    const existing = await Document.findOne({ _id: documentId, userId });
    if (!existing) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    await ensureNotInOpenSession(userId, existing._id);
    if (
      existing.status === 'processing' &&
      existing.stage !== 'chunk' &&
      existing.leaseUntil &&
      existing.leaseUntil.getTime() > Date.now()
    ) {
      throw new AppError('ALREADY_PROCESSING', 409, 'Document is already being processed');
    }

    const updated = await Document.findOneAndUpdate(
      { _id: documentId, userId },
      {
        $set: {
          status: 'queued',
          attempts: 0,
          warnings: [],
          charCount: 0,
        },
        $unset: {
          stage: 1,
          error: 1,
          leaseUntil: 1,
        },
      },
      { returnDocument: 'after' }
    );

    const normalizedPath = `${storage.getFilePath(existing.storageKey)}.txt`;
    await fs.promises.unlink(normalizedPath).catch(() => {});

    return toDocumentSummary(updated);
  }

  async function deleteDocument({ userId, documentId }) {
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    await ensureNotInOpenSession(userId, documentId);
    const doc = await Document.findOneAndDelete({ _id: documentId, userId });
    if (!doc) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    await DocumentChunk.deleteMany({ documentId: doc._id, userId });
    await storage.deleteFile(doc.storageKey);
    await fs.promises.unlink(`${storage.getFilePath(doc.storageKey)}.txt`).catch(() => {});
  }

  async function listDocumentChunks({ userId, documentId, page = 1, limit = 20 }) {
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    const doc = await Document.findOne({ _id: documentId, userId });
    if (!doc) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }

    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const version = doc.activeVersion || 0;

    if (version === 0) {
      return {
        items: [],
        pagination: { page: safePage, limit: safeLimit, total: 0, totalPages: 1 },
      };
    }

    const filter = { documentId: doc._id, userId, version };
    const [chunks, total] = await Promise.all([
      DocumentChunk.find(filter)
        .sort({ index: 1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .select('index page heading text -_id'),
      DocumentChunk.countDocuments(filter),
    ]);

    return {
      items: chunks.map((c) => ({
        index: c.index,
        page: c.page || 1,
        heading: c.heading || null,
        text: c.text,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  return {
    ingestUpload,
    listDocuments,
    getDocument,
    getDocumentStatus,
    reprocessDocument,
    deleteDocument,
    listDocumentChunks,
    storage,
  };
}

module.exports = {
  createDocumentService,
  toDocumentSummary,
};
