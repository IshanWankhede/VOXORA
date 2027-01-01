'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { env } = require('../../config/env');
const { createDocumentService } = require('../../services/documentService');
const createDocumentController = require('../../controllers/documentController');
const { requireAuthApi } = require('../../middleware/requireAuth');
const { csrfProtection } = require('../../middleware/csrf');
const { createUploadRateLimiter } = require('../../middleware/rateLimit');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');

const uploadSignatureSchema = z.object({
  originalName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120).optional(),
  sizeBytes: z.coerce.number().int().min(1),
});

const completeUploadSchema = z.object({
  uploadToken: z.string().min(1).max(4096),
  storageKey: z.string().min(1).max(500),
  originalName: z.string().trim().min(1).max(200),
  mimeType: z.enum([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
  ]),
  sizeBytes: z.coerce.number().int().min(1),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['queued', 'processing', 'ready', 'failed', 'deleting']).optional(),
  q: z.string().max(100).optional(),
  sort: z
    .enum(['createdAt', '-createdAt', 'name', '-name', 'status', '-status'])
    .default('-createdAt'),
});

function createUploadMiddleware(tempDir, maxUploadBytes) {
  const storage = multer.diskStorage({
    destination(_req, _file, cb) {
      fs.mkdir(tempDir, { recursive: true }, (err) => cb(err, tempDir));
    },
    filename(_req, _file, cb) {
      cb(null, `${crypto.randomUUID()}.upload`);
    },
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: maxUploadBytes,
      files: 1,
      parts: 10,
      fields: 5,
      fieldSize: 16 * 1024,
    },
  }).single('file');

  return function handleUpload(req, res, next) {
    upload(req, res, (err) => {
      if (!err) {
        return next();
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError('PAYLOAD_TOO_LARGE', 413, 'Uploaded file exceeds the size limit'));
        }
        return next(new AppError('VALIDATION_ERROR', 400, err.message));
      }
      return next(err);
    });
  };
}

function createDocumentsRouter(options = {}) {
  const router = express.Router();
  const maxUploadBytes =
    options.maxUploadBytes ||
    Math.max(env.MAX_UPLOAD_BYTES, env.MAX_PDF_BYTES, env.MAX_DOCX_BYTES, env.MAX_TXT_BYTES);
  const documentService = options.documentService || createDocumentService({
    storageDir: options.storageDir || env.STORAGE_DIR,
    storageProvider: options.storageProvider,
    cloudinary: options.cloudinary,
    maxUploadBytes: options.maxUploadBytes,
  });
  const controller = createDocumentController(documentService);
  const uploadLimiter = options.uploadRateLimiter || createUploadRateLimiter();
  const uploadMiddleware = createUploadMiddleware(documentService.storage.tempDir, maxUploadBytes);

  router.use(requireAuthApi);

  router.post(
    '/upload-signature',
    csrfProtection,
    uploadLimiter,
    validate(uploadSignatureSchema),
    asyncHandler(controller.uploadSignature)
  );
  router.post(
    '/complete-upload',
    csrfProtection,
    uploadLimiter,
    validate(completeUploadSchema),
    asyncHandler(controller.completeUpload)
  );
  router.post(
    '/',
    csrfProtection,
    uploadLimiter,
    uploadMiddleware,
    asyncHandler(controller.upload)
  );
  router.get('/', validate(listQuerySchema, 'query'), asyncHandler(controller.list));
  router.get('/:id', asyncHandler(controller.getById));
  router.get('/:id/download', asyncHandler(controller.download));
  router.get('/:id/status', asyncHandler(controller.getStatus));
  router.post('/:id/reprocess', csrfProtection, asyncHandler(controller.reprocess));
  router.delete('/:id', csrfProtection, asyncHandler(controller.remove));

  return router;
}

module.exports = createDocumentsRouter;
