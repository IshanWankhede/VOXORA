'use strict';

const mongoose = require('mongoose');
const VoiceSession = require('../models/VoiceSession');
const SessionEvent = require('../models/SessionEvent');
const ConversationMessage = require('../models/ConversationMessage');
const AppError = require('../utils/AppError');

const CLOSE_GRACE_MS = 60 * 1000;

function sanitizeSources(sources) {
  if (!Array.isArray(sources)) {
    return [];
  }
  return sources
    .filter((s) => s && s.documentId && mongoose.isValidObjectId(String(s.documentId)))
    .map((s) => ({
      documentId: new mongoose.Types.ObjectId(String(s.documentId)),
      chunkIndex: Number.isFinite(Number(s.chunkIndex)) ? Number(s.chunkIndex) : 0,
      page: Number.isFinite(Number(s.page)) ? Number(s.page) : 1,
    }));
}

/**
 * Idempotently save a batch of conversation messages for a session.
 * Accepted while open or up to 60 s after close. Never logs message text.
 */
async function saveMessageBatch({ sessionId, messages }) {
  const session = await VoiceSession.findOne({ sessionId });
  if (!session) {
    throw new AppError('NOT_FOUND', 404, 'Session not found');
  }

  if (!session.isOpen && session.endedAt) {
    const elapsedSinceClose = Date.now() - new Date(session.endedAt).getTime();
    if (elapsedSinceClose > CLOSE_GRACE_MS) {
      throw new AppError('SESSION_CLOSED', 409, 'Session transcript window has closed');
    }
  }

  let saved = 0;
  let duplicates = 0;

  for (const msg of messages) {
    try {
      await ConversationMessage.create({
        voiceSessionId: session._id,
        userId: session.userId,
        messageId: msg.messageId,
        seq: msg.seq,
        role: msg.role,
        text: String(msg.text || '').slice(0, 4000),
        language: ['en-IN', 'hi-IN', 'mr-IN'].includes(msg.language) ? msg.language : undefined,
        interrupted: Boolean(msg.interrupted),
        grounded: typeof msg.grounded === 'boolean' ? msg.grounded : undefined,
        sources: sanitizeSources(msg.sources),
        expiresAt: session.expiresAt,
      });
      saved += 1;
    } catch (err) {
      if (err && err.code === 11000) {
        duplicates += 1;
      } else {
        throw err;
      }
    }
  }

  return { saved, duplicates };
}

async function listMessages({ userId, sessionId, page = 1, limit = 50 }) {
  const session = await VoiceSession.findOne({ sessionId, userId }).select('_id');
  if (!session) {
    throw new AppError('NOT_FOUND', 404, 'Session not found');
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));

  const filter = { voiceSessionId: session._id, userId };
  const [items, total] = await Promise.all([
    ConversationMessage.find(filter)
      .sort({ seq: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .select('seq role text language interrupted grounded sources -_id')
      .lean(),
    ConversationMessage.countDocuments(filter),
  ]);

  return {
    items: items.map((m) => ({
      seq: m.seq,
      role: m.role,
      text: m.text,
      language: m.language || null,
      interrupted: Boolean(m.interrupted),
      grounded: typeof m.grounded === 'boolean' ? m.grounded : null,
      sources: (m.sources || []).map((s) => ({
        documentId: String(s.documentId),
        chunkIndex: s.chunkIndex,
        page: s.page,
      })),
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

/**
 * Delete messages, events, then session. Only allowed when session is closed.
 */
async function deleteSessionCascade({ userId, sessionId }) {
  const session = await VoiceSession.findOne({ sessionId, userId });
  if (!session) {
    throw new AppError('NOT_FOUND', 404, 'Session not found');
  }
  if (session.isOpen) {
    throw new AppError('SESSION_OPEN', 409, 'Close the session before deleting its history');
  }

  await ConversationMessage.deleteMany({ voiceSessionId: session._id, userId });
  await SessionEvent.deleteMany({ voiceSessionId: session._id });
  await VoiceSession.deleteOne({ _id: session._id, userId });
}

module.exports = {
  saveMessageBatch,
  listMessages,
  deleteSessionCascade,
  CLOSE_GRACE_MS,
};
