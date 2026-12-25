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

  return {
    upload,
    list,
    getById,
    getStatus,
    reprocess,
    remove,
  };
}

module.exports = createDocumentController;
