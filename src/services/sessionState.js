'use strict';

const mongoose = require('mongoose');
const VoiceSession = require('../models/VoiceSession');

function computeDurationSeconds(startedAt, endedAt) {
  if (!startedAt || !endedAt) {
    return 0;
  }
  const diffMs = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  return Math.max(0, Math.round(diffMs / 1000));
}

async function claimAgent({ sessionId, roomName, jobId }) {
  const existing = await VoiceSession.findOne({ sessionId });
  if (!existing) {
    return { ok: false, code: 'NOT_FOUND', status: 404, message: 'Session not found' };
  }
  if (!existing.isOpen || !['pending', 'active'].includes(existing.status)) {
    return { ok: false, code: 'SESSION_CLOSED', status: 409, message: 'Session is closed' };
  }
  if (existing.roomName !== roomName) {
    return { ok: false, code: 'ROOM_MISMATCH', status: 409, message: 'Room name mismatch' };
  }

  const updated = await VoiceSession.findOneAndUpdate(
    {
      sessionId,
      isOpen: true,
      roomName,
      $or: [
        { 'metadata.agentJobId': mongoose.trusted({ $exists: false }) },
        { 'metadata.agentJobId': null },
        { 'metadata.agentJobId': '' },
      ],
    },
    {
      $set: { 'metadata.agentJobId': jobId },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    return { ok: false, code: 'ALREADY_CLAIMED', status: 409, message: 'Session already claimed by another agent job' };
  }

  return { ok: true, session: updated };
}

async function activateSession({ sessionId, participantIdentity }) {
  const existing = await VoiceSession.findOne({ sessionId });
  if (!existing) {
    return { ok: false, code: 'NOT_FOUND', status: 404, message: 'Session not found' };
  }
  if (existing.participantIdentity !== participantIdentity) {
    return { ok: false, code: 'IDENTITY_MISMATCH', status: 409, message: 'Participant identity mismatch' };
  }
  if (existing.status === 'active') {
    return { ok: true, session: existing };
  }

  const now = new Date();
  const updated = await VoiceSession.findOneAndUpdate(
    { sessionId, status: 'pending', isOpen: true, participantIdentity },
    {
      $set: {
        status: 'active',
        startedAt: now,
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    return { ok: false, code: 'SESSION_CLOSED', status: 409, message: 'Session cannot be activated' };
  }

  return { ok: true, session: updated };
}

async function closeSession({ sessionId, userId, status = 'completed', endReason = 'user', error }) {
  const filter = {
    sessionId,
    isOpen: true,
    status: mongoose.trusted({ $in: ['pending', 'active'] }),
  };
  if (userId) {
    filter.userId = new mongoose.Types.ObjectId(String(userId));
  }

  const existing = await VoiceSession.findOne(userId ? { sessionId, userId } : { sessionId });
  if (!existing) {
    return { ok: false, code: 'NOT_FOUND', status: 404, message: 'Session not found' };
  }
  if (!existing.isOpen) {
    return { ok: true, session: existing, alreadyClosed: true };
  }

  const endedAt = new Date();
  const duration = computeDurationSeconds(existing.startedAt, endedAt);

  const update = {
    $set: {
      status,
      endReason,
      endedAt,
      duration,
    },
    $unset: { isOpen: 1 },
  };
  if (error && error.code) {
    update.$set.error = { code: error.code, message: error.message || error.code };
  }

  const updated = await VoiceSession.findOneAndUpdate(filter, update, {
    returnDocument: 'after',
  });

  if (!updated) {
    const latest = await VoiceSession.findOne({ sessionId });
    return { ok: true, session: latest, alreadyClosed: true };
  }

  return { ok: true, session: updated, alreadyClosed: false };
}

module.exports = {
  claimAgent,
  activateSession,
  closeSession,
  computeDurationSeconds,
};
