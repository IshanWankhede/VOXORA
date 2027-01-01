'use strict';

const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Document = require('../models/Document');
const User = require('../models/User');
const VoiceSession = require('../models/VoiceSession');
const SessionEvent = require('../models/SessionEvent');
const { createLiveKitAdapter } = require('../adapters/livekit');
const { createTokenService } = require('./tokenService');
const { createRetrievalService } = require('./retrievalService');
const sessionState = require('./sessionState');
const { invalidateUserAnalytics } = require('./cacheService');
const { env } = require('../config/env');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const SEARCH_TIMEOUT_MS = 3000;

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Search timed out');
      err.code = 'SEARCH_TIMEOUT';
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SORT_ALLOWLIST = Object.freeze({
  createdAt: { createdAt: 1 },
  '-createdAt': { createdAt: -1 },
  status: { status: 1 },
  '-status': { status: -1 },
});

function toSessionSummary(doc) {
  return {
    sessionId: doc.sessionId,
    status: doc.status,
    language: doc.language,
    languagesUsed: Array.isArray(doc.languagesUsed) ? doc.languagesUsed : [],
    documents: (doc.documentSnapshot || []).map((d) => ({
      documentId: String(d.documentId),
      name: d.name,
      version: d.version,
    })),
    startedAt: doc.startedAt || null,
    endedAt: doc.endedAt || null,
    duration: typeof doc.duration === 'number' ? doc.duration : 0,
    endReason: doc.endReason || null,
    error: doc.error && doc.error.code ? { code: doc.error.code, message: doc.error.message } : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function createVoiceSessionService(options = {}) {
  const livekit = options.livekit || createLiveKitAdapter();
  const tokenService = options.tokenService || createTokenService({ livekit });
  const retrievalService = options.retrievalService || createRetrievalService();
  const maxSessionSeconds = options.maxSessionSeconds || env.MAX_SESSION_SECONDS;
  const idleTimeoutSeconds = options.idleTimeoutSeconds || env.IDLE_TIMEOUT_SECONDS;
  const retentionDays = options.retentionDays || env.TRANSCRIPT_RETENTION_DAYS;
  const searchTimeoutMs = typeof options.searchTimeoutMs === 'number'
    ? options.searchTimeoutMs
    : SEARCH_TIMEOUT_MS;

  function computeExpiresAt() {
    return new Date(Date.now() + retentionDays * DAY_MS);
  }

  async function recordEvent({ voiceSessionId, eventId, source, type, data, occurredAt }) {
    try {
      await SessionEvent.create({
        voiceSessionId,
        eventId,
        source,
        type,
        data: data || {},
        occurredAt: occurredAt ? new Date(occurredAt) : new Date(),
        expiresAt: computeExpiresAt(),
      });
      return { duplicate: false };
    } catch (err) {
      if (err && err.code === 11000) {
        return { duplicate: true };
      }
      throw err;
    }
  }

  async function createSession({ userId, documentIds, language = 'auto' }) {
    if (!livekit.isConfigured()) {
      throw new AppError('VOICE_UNAVAILABLE', 503, 'Voice service is currently unavailable');
    }

    const user = await User.findOne({ _id: userId, active: true }).select('isEmailVerified');
    if (!user) {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
    }
    if (!user.isEmailVerified) {
      throw new AppError(
        'EMAIL_NOT_VERIFIED',
        403,
        'Please verify your email address before starting a voice session.'
      );
    }

    const uniqueIds = [...new Set(documentIds.map((id) => String(id)))];
    if (uniqueIds.length < 1 || uniqueIds.length > 5) {
      throw new AppError('VALIDATION_ERROR', 400, 'Select between 1 and 5 documents');
    }
    for (const id of uniqueIds) {
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError('NOT_FOUND', 404, 'One or more documents were not found');
      }
    }

    const docs = await Document.find({
      _id: mongoose.trusted({ $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) }),
      userId: new mongoose.Types.ObjectId(String(userId)),
    }).select('_id originalName status activeVersion');

    if (docs.length !== uniqueIds.length) {
      throw new AppError('NOT_FOUND', 404, 'One or more documents were not found');
    }

    const notReady = docs.find((d) => d.status !== 'ready' || !d.activeVersion);
    if (notReady) {
      throw new AppError('DOCUMENT_NOT_READY', 422, 'One or more selected documents are not ready');
    }

    const existingOpen = await VoiceSession.findOne({ userId, isOpen: true }).select('sessionId');
    if (existingOpen) {
      throw new AppError(
        'SESSION_ALREADY_OPEN',
        409,
        'An active voice session is already open',
        [{ sessionId: existingOpen.sessionId }]
      );
    }

    const sessionId = crypto.randomUUID();
    const roomName = `vs_${sessionId}`;
    const participantIdentity = `u_${String(userId)}_${sessionId}`;
    const documentSnapshot = docs.map((d) => ({
      documentId: d._id,
      name: d.originalName,
      version: d.activeVersion,
    }));

    let session;
    try {
      session = await VoiceSession.create({
        sessionId,
        userId,
        roomName,
        participantIdentity,
        selectedDocumentIds: docs.map((d) => d._id),
        documentSnapshot,
        status: 'pending',
        isOpen: true,
        language,
        expiresAt: computeExpiresAt(),
      });
    } catch (err) {
      if (err && err.code === 11000) {
        const open = await VoiceSession.findOne({ userId, isOpen: true }).select('sessionId');
        throw new AppError(
          'SESSION_ALREADY_OPEN',
          409,
          'An active voice session is already open',
          open ? [{ sessionId: open.sessionId }] : []
        );
      }
      throw err;
    }

    const tokenData = await tokenService.issueSessionToken({ session, includeDispatch: true });

    await recordEvent({
      voiceSessionId: session._id,
      eventId: `${sessionId}:created`,
      source: 'web',
      type: 'session_created',
      data: { language },
    });

    await invalidateUserAnalytics(userId);

    return {
      sessionId: session.sessionId,
      status: session.status,
      livekitUrl: tokenData.livekitUrl,
      token: tokenData.token,
      expiresInSeconds: tokenData.expiresInSeconds,
    };
  }

  async function issueRejoinToken({ userId, sessionId }) {
    const session = await VoiceSession.findOne({ sessionId, userId });
    if (!session) {
      throw new AppError('NOT_FOUND', 404, 'Session not found');
    }
    if (!session.isOpen || !['pending', 'active'].includes(session.status)) {
      throw new AppError('SESSION_CLOSED', 409, 'Voice session is already closed');
    }

    if (session.status === 'pending') {
      await livekit.ensureAgentDispatched({
        roomName: session.roomName,
        sessionId: session.sessionId,
      });
    }

    return tokenService.issueSessionToken({ session, includeDispatch: false });
  }

  async function endSession({ userId, sessionId, endReason = 'user' }) {
    const result = await sessionState.closeSession({
      sessionId,
      userId,
      status: 'completed',
      endReason,
    });
    if (!result.ok) {
      throw new AppError(result.code, result.status, result.message);
    }

    const cleanupTasks = [
      livekit.deleteRoom(result.session.roomName).catch(() => {}),
      invalidateUserAnalytics(userId).catch(() => {}),
    ];

    if (!result.alreadyClosed) {
      cleanupTasks.push(
        recordEvent({
          voiceSessionId: result.session._id,
          eventId: `${sessionId}:ended:${endReason}`,
          source: 'web',
          type: 'ended',
          data: { reason: endReason },
        }).catch(() => {})
      );
    }

    await Promise.allSettled(cleanupTasks);
    return toSessionSummary(result.session);
  }

  async function listSessions({ userId, page = 1, limit = 20, status, from, to, sort = '-createdAt' }) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const sortSpec = SORT_ALLOWLIST[sort] || SORT_ALLOWLIST['-createdAt'];

    const filter = { userId };
    if (status && ['pending', 'active', 'completed', 'failed', 'expired'].includes(status)) {
      filter.status = status;
    }
    if (from || to) {
      const range = {};
      if (from) {
        range.$gte = new Date(from);
      }
      if (to) {
        range.$lte = new Date(to);
      }
      filter.createdAt = mongoose.trusted(range);
    }

    const [items, total] = await Promise.all([
      VoiceSession.find(filter)
        .sort(sortSpec)
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit),
      VoiceSession.countDocuments(filter),
    ]);

    return {
      items: items.map(toSessionSummary),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async function getSessionDetail({ userId, sessionId }) {
    const session = await VoiceSession.findOne({ sessionId, userId });
    if (!session) {
      throw new AppError('NOT_FOUND', 404, 'Session not found');
    }
    const events = await SessionEvent.find({ voiceSessionId: session._id })
      .sort({ occurredAt: 1 })
      .select('eventId source type data occurredAt -_id')
      .lean();

    return {
      ...toSessionSummary(session),
      events,
    };
  }

  // --- Internal Agent Contract ---

  async function getInternalContext(sessionId) {
    const session = await VoiceSession.findOne({ sessionId });
    if (!session) {
      throw new AppError('NOT_FOUND', 404, 'Session not found');
    }

    return {
      roomName: session.roomName,
      participantIdentity: session.participantIdentity,
      language: session.language,
      documentNames: (session.documentSnapshot || []).map((d) => d.name),
      status: session.status,
      limits: {
        maxSessionSeconds,
        idleTimeoutSeconds,
      },
    };
  }

  async function markAgentJoined({ sessionId, roomName, jobId }) {
    const result = await sessionState.claimAgent({ sessionId, roomName, jobId });
    if (!result.ok) {
      throw new AppError(result.code, result.status, result.message);
    }
    await recordEvent({
      voiceSessionId: result.session._id,
      eventId: `${sessionId}:agent_joined:${jobId}`,
      source: 'agent',
      type: 'agent_joined',
      data: { jobId },
    });
  }

  async function activate({ sessionId, participantIdentity }) {
    const result = await sessionState.activateSession({ sessionId, participantIdentity });
    if (!result.ok) {
      throw new AppError(result.code, result.status, result.message);
    }
    await recordEvent({
      voiceSessionId: result.session._id,
      eventId: `${sessionId}:activated`,
      source: 'agent',
      type: 'activated',
      data: { participantIdentity },
    });
  }

  async function searchSession({ sessionId, query, topK = 5 }) {
    const session = await VoiceSession.findOne({ sessionId });
    if (!session) {
      throw new AppError('NOT_FOUND', 404, 'Session not found');
    }
    if (!session.isOpen || !['pending', 'active'].includes(session.status)) {
      throw new AppError('SESSION_CLOSED', 409, 'Voice session is closed');
    }

    const documentIds = (session.selectedDocumentIds || []).map((id) => String(id));
    if (documentIds.length === 0) {
      return { found: false, results: [] };
    }

    try {
      return await withTimeout(
        retrievalService.search({
          userId: session.userId,
          documentIds,
          query,
          topK,
        }),
        searchTimeoutMs
      );
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError('SEARCH_UNAVAILABLE', 503, 'Document search is temporarily unavailable');
    }
  }

  async function recordInternalEvent({ sessionId, eventId, type, occurredAt, data }) {
    const session = await VoiceSession.findOne({ sessionId });
    if (!session) {
      throw new AppError('NOT_FOUND', 404, 'Session not found');
    }

    const { duplicate } = await recordEvent({
      voiceSessionId: session._id,
      eventId,
      source: 'agent',
      type,
      data,
      occurredAt,
    });

    if (type === 'turn_telemetry' && !duplicate && data) {
      logger.info(
        {
          sessionId,
          userId: String(session.userId),
          eventId,
          turnId: data.turnId,
          stage: data.stage,
          durationMs: data.durationMs,
          ttftMs: data.ttftMs,
          ttfbMs: data.ttfbMs,
          endOfUtteranceDelayMs: data.endOfUtteranceDelayMs,
          transcriptionDelayMs: data.transcriptionDelayMs,
          speechEndToSpeakingMs: data.speechEndToSpeakingMs,
          bargeInCancelMs: data.bargeInCancelMs,
          found: data.found,
          resultCount: data.resultCount,
          interrupted: data.interrupted,
        },
        'Voice turn telemetry'
      );
    }

    if (type === 'language_changed' && data && ['en-IN', 'hi-IN', 'mr-IN'].includes(data.language)) {
      await VoiceSession.updateOne(
        { _id: session._id },
        { $addToSet: { languagesUsed: data.language } }
      );
    } else if (type === 'first_audio' && data && typeof data.ms === 'number' && Number.isFinite(data.ms)) {
      const prev = (session.metadata && typeof session.metadata.avgFirstAudioMs === 'number')
        ? session.metadata.avgFirstAudioMs
        : null;
      const avgMs = prev === null ? Math.round(data.ms) : Math.round((prev + data.ms) / 2);
      const modelPatch = { 'metadata.avgFirstAudioMs': avgMs };
      if (typeof data.sttModel === 'string') {
        modelPatch['metadata.sttModel'] = data.sttModel;
      }
      if (typeof data.ttsModel === 'string') {
        modelPatch['metadata.ttsModel'] = data.ttsModel;
      }
      if (typeof data.llmModel === 'string') {
        modelPatch['metadata.llmModel'] = data.llmModel;
      }
      await VoiceSession.updateOne({ _id: session._id }, { $set: modelPatch });
    } else if (type === 'error' && data && typeof data.code === 'string') {
      await VoiceSession.updateOne(
        { _id: session._id },
        { $set: { error: { code: data.code, message: String(data.message || data.code).slice(0, 200) } } }
      );
    } else if (type === 'ended') {
      const reason = data && data.reason ? data.reason : 'agent';
      const status = reason === 'error' ? 'failed' : 'completed';
      await sessionState.closeSession({ sessionId, status, endReason: reason });
    }
  }

  async function handleLiveKitWebhook(rawBody, authHeader) {
    let event;
    try {
      event = await livekit.verifyWebhook(rawBody, authHeader);
    } catch {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid webhook signature');
    }

    const roomName = event && event.room ? event.room.name : null;
    if (!roomName) {
      return { handled: false };
    }

    const session = await VoiceSession.findOne({ roomName });
    if (!session) {
      return { handled: false };
    }

    const eventId = event.id || `${event.event}:${roomName}:${event.createdAt || Date.now()}`;
    const stored = await recordEvent({
      voiceSessionId: session._id,
      eventId,
      source: 'livekit',
      type: event.event || 'unknown',
      data: {
        roomName,
        participantIdentity: event.participant ? event.participant.identity : undefined,
      },
      occurredAt: event.createdAt ? new Date(Number(event.createdAt) * 1000) : new Date(),
    });

    if (stored.duplicate) {
      return { handled: false, duplicate: true };
    }

    if (event.event === 'room_finished' && session.isOpen) {
      await sessionState.closeSession({
        sessionId: session.sessionId,
        status: 'completed',
        endReason: 'disconnect',
      });
    }

    return { handled: true, event: event.event };
  }

  return {
    createSession,
    issueRejoinToken,
    endSession,
    listSessions,
    getSessionDetail,
    getInternalContext,
    markAgentJoined,
    activate,
    searchSession,
    recordInternalEvent,
    handleLiveKitWebhook,
    recordEvent,
    livekit,
  };
}

module.exports = {
  createVoiceSessionService,
  toSessionSummary,
};
