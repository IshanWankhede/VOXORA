'use strict';

const auditService = require('../services/auditService');

function createDocumentController(documentService) {
  async function upload(req, res) {
    const doc = await documentService.ingestUpload({
      userId: req.adminId,
      file: req.file,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'document.upload',
      targetType: 'Document',
      targetId: doc.id,
      ip: req.ip,
      meta: { mimeType: doc.mimeType, sizeBytes: doc.sizeBytes },
    });

    return res.status(202).json({
      data: doc,
      meta: {
        requestId: req.id,
      },
    });
  }

  async function list(req, res) {
    const result = await documentService.listDocuments({
      userId: req.adminId,
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
      q: req.query.q,
      sort: req.query.sort,
    });

    return res.status(200).json({
      data: result.items,
      meta: {
        requestId: req.id,
        pagination: result.pagination,
      },
    });
  }

  async function getById(req, res) {
    const doc = await documentService.getDocument({
      userId: req.adminId,
      documentId: req.params.id,
    });

    return res.status(200).json({
      data: doc,
      meta: {
        requestId: req.id,
      },
    });
  }

  async function getStatus(req, res) {
    const status = await documentService.getDocumentStatus({
      userId: req.adminId,
      documentId: req.params.id,
    });

    return res.status(200).json({
      data: status,
      meta: {
        requestId: req.id,
      },
    });
  }

  async function reprocess(req, res) {
    const doc = await documentService.reprocessDocument({
      userId: req.adminId,
      documentId: req.params.id,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'document.reprocess',
      targetType: 'Document',
      targetId: doc.id,
      ip: req.ip,
    });

    return res.status(202).json({
      data: doc,
      meta: {
        requestId: req.id,
      },
    });
  }

  async function download(req, res) {
    const info = await documentService.getDownloadInfo({
      userId: req.adminId,
      documentId: req.params.id,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'document.download',
      targetType: 'Document',
      targetId: req.params.id,
      ip: req.ip,
      meta: { provider: info.provider },
    });

    if (info.provider === 'cloudinary') {
      return res.status(200).json({
        data: {
          url: info.url,
          expiresAt: info.expiresAt,
          expiresInSeconds: info.expiresInSeconds,
          fileName: info.fileName,
          mimeType: info.mimeType,
        },
        meta: {
          requestId: req.id,
        },
      });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${String(info.fileName || 'document').replace(/"/g, '')}"`
    );
    return res.sendFile(info.filePath);
  }

  async function remove(req, res) {
    await documentService.deleteDocument({
      userId: req.adminId,
      documentId: req.params.id,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'document.delete',
      targetType: 'Document',
      targetId: req.params.id,
      ip: req.ip,
    });

    return res.status(204).end();
  }

  async function uploadSignature(req, res) {
    const data = await documentService.createUploadSignature({
      userId: req.adminId,
      originalName: req.body.originalName,
      mimeType: req.body.mimeType,
      sizeBytes: req.body.sizeBytes,
    });

    return res.status(200).json({
      data,
      meta: {
        requestId: req.id,
      },
    });
  }

  async function completeUpload(req, res) {
    const doc = await documentService.completeDirectUpload({
      userId: req.adminId,
      uploadToken: req.body.uploadToken,
      storageKey: req.body.storageKey,
      originalName: req.body.originalName,
      mimeType: req.body.mimeType,
      sizeBytes: req.body.sizeBytes,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'document.upload',
      targetType: 'Document',
      targetId: doc.id,
      ip: req.ip,
      meta: { mimeType: doc.mimeType, sizeBytes: doc.sizeBytes, mode: 'direct' },
    });

    return res.status(202).json({
      data: doc,
      meta: {
        requestId: req.id,
      },
    });
  }

  return {
    upload,
    uploadSignature,
    completeUpload,
    list,
    getById,
    download,
    getStatus,
    reprocess,
    remove,
  };
}

module.exports = createDocumentController;
