'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Document = require('../models/Document');
const DocumentChunk = require('../models/DocumentChunk');
const VoiceSession = require('../models/VoiceSession');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { validateUploadedFile, resolveMaxBytesForExt } = require('../utils/fileSignature');
const { createStorage } = require('../adapters/storage');
const { invalidateUserAnalytics } = require('./cacheService');
const { createIngestionDispatchService } = require('./ingestionDispatchService');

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

const EXT_TO_MIME = Object.freeze({
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
});

function signUploadToken(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyUploadToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) {
    return null;
  }
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function createDocumentService(options = {}) {
  const storage =
    options.storage ||
    createStorage({
      storageDir: options.storageDir,
      provider: options.storageProvider,
      ...(options.cloudinary || {}),
    });
  const ingestionDispatch = options.ingestionDispatch || createIngestionDispatchService();

  async function ingestUpload({ userId, file }) {
    if (!file) {
      throw new AppError('VALIDATION_ERROR', 400, 'File is required');
    }

    let createdDoc = null;
    let fileMoved = false;
    let stored = null;
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const storageKey = storage.generateKey(ext);

    try {
      const { mimeType } = await validateUploadedFile(file, {
        maxUploadBytes: options.maxUploadBytes,
      });
      const sha256 = await sha256File(file.path);
      const originalName = sanitizeDisplayName(file.originalname);

      stored = await storage.storeFromTemp(file.path, storageKey);
      fileMoved = true;

      try {
        const docPayload = {
          userId,
          originalName,
          storageKey: stored.storageKey || storageKey,
          storageProvider: stored.provider || storage.provider || 'local',
          mimeType,
          sizeBytes: file.size,
          sha256,
          status: 'queued',
        };
        if (stored.cloudinary) {
          docPayload.cloudinary = stored.cloudinary;
        }
        createdDoc = await Document.create(docPayload);
      } catch (err) {
        if (err && err.code === 11000) {
          throw new AppError('DUPLICATE_DOCUMENT', 409, 'This document has already been uploaded');
        }
        throw err;
      }

      await invalidateUserAnalytics(userId);
      ingestionDispatch.triggerInBackground({
        documentId: String(createdDoc._id),
        reason: 'upload',
      });
      return toDocumentSummary(createdDoc);
    } catch (err) {
      if (fileMoved && !createdDoc) {
        await storage
          .deleteFile(
            stored && stored.storageKey ? stored.storageKey : storageKey,
            stored ? stored.cloudinary : undefined
          )
          .catch(() => {});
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

  async function readPreview(doc, maxChars = 1000) {
    if (doc && typeof doc.previewText === 'string' && doc.previewText.length > 0) {
      return doc.previewText.slice(0, maxChars);
    }
    if (storage.provider === 'local' && typeof storage.getFilePath === 'function') {
      try {
        const normalizedPath = `${storage.getFilePath(doc.storageKey)}.txt`;
        const text = await fs.promises.readFile(normalizedPath, 'utf8');
        return text.slice(0, maxChars);
      } catch {
        return null;
      }
    }
    return null;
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
    summary.preview = await readPreview(doc);
    return summary;
  }

  async function getDownloadInfo({ userId, documentId }) {
    if (!mongoose.isValidObjectId(documentId)) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }
    const doc = await Document.findOne({ _id: documentId, userId });
    if (!doc) {
      throw new AppError('NOT_FOUND', 404, 'Document not found');
    }

    if (doc.storageProvider === 'cloudinary' || storage.provider === 'cloudinary') {
      const signed = storage.getSignedDownloadUrl(doc.storageKey, {
        ...(doc.cloudinary || {}),
        attachment: true,
      });
      if (!signed || !signed.url) {
        throw new AppError('STORAGE_ERROR', 500, 'Signed download URL unavailable');
      }
      return {
        provider: 'cloudinary',
        url: signed.url,
        expiresAt: signed.expiresAt,
        expiresInSeconds: signed.expiresInSeconds,
        fileName: doc.originalName,
        mimeType: doc.mimeType,
      };
    }

    return {
      provider: 'local',
      filePath: storage.getFilePath(doc.storageKey),
      fileName: doc.originalName,
      mimeType: doc.mimeType,
    };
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
          previewText: 1,
        },
      },
      { returnDocument: 'after' }
    );

    if (storage.provider === 'local' && typeof storage.getFilePath === 'function') {
      const normalizedPath = `${storage.getFilePath(existing.storageKey)}.txt`;
      await fs.promises.unlink(normalizedPath).catch(() => {});
    }

    ingestionDispatch.triggerInBackground({
      documentId: String(updated._id),
      reason: 'reprocess',
    });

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
    await storage.deleteFile(doc.storageKey, doc.cloudinary || undefined);
    if (storage.provider === 'local' && typeof storage.getFilePath === 'function') {
      await fs.promises.unlink(`${storage.getFilePath(doc.storageKey)}.txt`).catch(() => {});
    }
    await invalidateUserAnalytics(userId);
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

  const signingSecret =
    options.uploadSigningSecret ||
    env.JWT_ACCESS_SECRET ||
    env.CLOUDINARY_API_SECRET ||
    'voxora-dev-upload-signing-secret';

  async function createUploadSignature({ userId, originalName, mimeType, sizeBytes }) {
    const cleanName = sanitizeDisplayName(originalName);
    const ext = path.extname(cleanName).toLowerCase();
    const expectedMime = EXT_TO_MIME[ext];
    if (!expectedMime || (mimeType && mimeType !== expectedMime)) {
      throw new AppError(
        'UNSUPPORTED_FILE_TYPE',
        415,
        'Only PDF, DOCX, and TXT files with matching extensions are allowed'
      );
    }

    const numericSize = Number(sizeBytes);
    if (!Number.isInteger(numericSize) || numericSize < 1) {
      throw new AppError('VALIDATION_ERROR', 400, 'File size must be a positive integer');
    }

    const maxBytes = resolveMaxBytesForExt(ext, { maxUploadBytes: options.maxUploadBytes });
    if (numericSize > maxBytes) {
      throw new AppError('PAYLOAD_TOO_LARGE', 413, 'Uploaded file exceeds the size limit');
    }

    if (
      storage.provider !== 'cloudinary' ||
      typeof storage.createSignedUploadParams !== 'function'
    ) {
      return { mode: 'proxy' };
    }

    const folder = String(storage.folder || env.CLOUDINARY_FOLDER || 'voxora/documents')
      .replace(/^\/+|\/+$/g, '');
    const storageKey = `${folder}/${String(userId)}/${crypto.randomUUID()}${ext}`;
    const signed = storage.createSignedUploadParams({ storageKey });
    const exp = Math.floor(Date.now() / 1000) + 900;
    const uploadToken = signUploadToken(
      {
        userId: String(userId),
        storageKey,
        originalName: cleanName,
        mimeType: expectedMime,
        sizeBytes: numericSize,
        exp,
      },
      signingSecret
    );

    return {
      mode: 'direct',
      uploadUrl: signed.uploadUrl,
      fields: signed.fields,
      storageKey,
      uploadToken,
      expiresAt: signed.expiresAt,
    };
  }

  async function completeDirectUpload({ userId, uploadToken, storageKey, originalName, mimeType, sizeBytes }) {
    if (
      storage.provider !== 'cloudinary' ||
      typeof storage.verifyUploadedObject !== 'function'
    ) {
      throw new AppError('VALIDATION_ERROR', 400, 'Direct upload is only supported with Cloudinary storage');
    }

    const claims = verifyUploadToken(uploadToken, signingSecret);
    if (!claims || typeof claims.exp !== 'number' || claims.exp < Math.floor(Date.now() / 1000)) {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid or expired upload signature token');
    }
    if (claims.userId !== String(userId)) {
      throw new AppError('FORBIDDEN', 403, 'Upload token does not belong to the authenticated user');
    }

    const folder = String(storage.folder || env.CLOUDINARY_FOLDER || 'voxora/documents')
      .replace(/^\/+|\/+$/g, '');
    const expectedPrefix = `${folder}/${String(userId)}/`;
    if (typeof storageKey !== 'string' || !storageKey.startsWith(expectedPrefix)) {
      throw new AppError('FORBIDDEN', 403, 'Storage key is not scoped to the authenticated user');
    }

    const cleanName = sanitizeDisplayName(originalName);
    if (
      claims.storageKey !== storageKey ||
      claims.originalName !== cleanName ||
      claims.mimeType !== mimeType ||
      claims.sizeBytes !== Number(sizeBytes)
    ) {
      throw new AppError('VALIDATION_ERROR', 400, 'Upload metadata does not match signed request');
    }

    const existingByKey = await Document.findOne({ storageKey }).select('_id').lean();
    if (existingByKey) {
      throw new AppError('DUPLICATE_DOCUMENT', 409, 'This upload has already been completed');
    }

    const verified = await storage.verifyUploadedObject(storageKey);
    const ext = path.extname(cleanName).toLowerCase();
    const maxBytes = resolveMaxBytesForExt(ext, { maxUploadBytes: options.maxUploadBytes });
    if (!verified || verified.bytes < 1 || verified.bytes > maxBytes || verified.bytes !== claims.sizeBytes) {
      await storage.deleteFile(storageKey, verified).catch(() => {});
      throw new AppError('VALIDATION_ERROR', 400, 'Uploaded asset size or type failed verification');
    }

    const materialized = await storage.materializeToTemp(storageKey, verified);
    let createdDoc = null;
    try {
      const { mimeType: verifiedMime } = await validateUploadedFile(
        {
          path: materialized.filePath,
          originalname: cleanName,
          mimetype: claims.mimeType,
          size: verified.bytes,
        },
        { maxUploadBytes: options.maxUploadBytes }
      );
      if (verifiedMime !== claims.mimeType) {
        throw new AppError('UNSUPPORTED_FILE_TYPE', 415, 'Uploaded file content does not match declared type');
      }
      const sha256 = await sha256File(materialized.filePath);

      try {
        createdDoc = await Document.create({
          userId,
          originalName: cleanName,
          storageKey,
          storageProvider: 'cloudinary',
          cloudinary: {
            publicId: verified.publicId,
            assetId: verified.assetId,
            resourceType: verified.resourceType,
            deliveryType: verified.deliveryType,
            format: verified.format,
            version: verified.version,
          },
          mimeType: verifiedMime,
          sizeBytes: verified.bytes,
          sha256,
          status: 'queued',
        });
      } catch (err) {
        if (err && err.code === 11000) {
          throw new AppError('DUPLICATE_DOCUMENT', 409, 'This document has already been uploaded');
        }
        throw err;
      }

      await invalidateUserAnalytics(userId);
      ingestionDispatch.triggerInBackground({
        documentId: String(createdDoc._id),
        reason: 'direct_upload',
      });
      return toDocumentSummary(createdDoc);
    } catch (err) {
      if (!createdDoc) {
        await storage.deleteFile(storageKey, verified).catch(() => {});
      }
      throw err;
    } finally {
      await materialized.cleanup().catch(() => {});
    }
  }

  return {
    ingestUpload,
    createUploadSignature,
    completeDirectUpload,
    listDocuments,
    getDocument,
    getDownloadInfo,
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
