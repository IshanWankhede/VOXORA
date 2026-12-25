'use strict';

const auditService = require('../services/auditService');
const transcriptService = require('../services/transcriptService');

function createSessionController(sessionService) {
  async function create(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const result = await sessionService.createSession({
      userId: req.adminId,
      documentIds: req.body.documentIds,
      language: req.body.language,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'voiceSession.create',
      targetType: 'VoiceSession',
      targetId: result.sessionId,
      ip: req.ip,
    });

    return res.status(201).json({
      data: result,
      meta: { requestId: req.id },
    });
  }

  async function issueToken(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const result = await sessionService.issueRejoinToken({
      userId: req.adminId,
      sessionId: req.params.sessionId,
    });

    return res.status(200).json({
      data: result,
      meta: { requestId: req.id },
    });
  }

  async function end(req, res) {
    const result = await sessionService.endSession({
      userId: req.adminId,
      sessionId: req.params.sessionId,
      endReason: 'user',
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'voiceSession.end',
      targetType: 'VoiceSession',
      targetId: req.params.sessionId,
      ip: req.ip,
    });

    return res.status(200).json({
      data: result,
      meta: { requestId: req.id },
    });
  }

  async function list(req, res) {
    const result = await sessionService.listSessions({
      userId: req.adminId,
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
      from: req.query.from,
      to: req.query.to,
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
    const result = await sessionService.getSessionDetail({
      userId: req.adminId,
      sessionId: req.params.sessionId,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'voiceSession.view',
      targetType: 'VoiceSession',
      targetId: req.params.sessionId,
      ip: req.ip,
    });

    return res.status(200).json({
      data: result,
      meta: { requestId: req.id },
    });
  }

  async function listMessages(req, res) {
    const result = await transcriptService.listMessages({
      userId: req.adminId,
      sessionId: req.params.sessionId,
      page: req.query.page,
      limit: req.query.limit,
    });

    return res.status(200).json({
      data: result.items,
      meta: {
        requestId: req.id,
        pagination: result.pagination,
      },
    });
  }

  async function remove(req, res) {
    await transcriptService.deleteSessionCascade({
      userId: req.adminId,
      sessionId: req.params.sessionId,
    });

    await auditService.recordAudit({
      actorId: req.adminId,
      action: 'voiceSession.delete',
      targetType: 'VoiceSession',
      targetId: req.params.sessionId,
      ip: req.ip,
    });

    return res.status(204).end();
  }

  return {
    create,
    issueToken,
    end,
    list,
    getById,
    listMessages,
    remove,
  };
}

module.exports = createSessionController;
