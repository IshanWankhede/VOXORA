'use strict';

const mongoose = require('mongoose');
const VoiceSession = require('../models/VoiceSession');
const SessionEvent = require('../models/SessionEvent');
const ConversationMessage = require('../models/ConversationMessage');
const sessionState = require('../services/sessionState');
const { createLiveKitAdapter } = require('../adapters/livekit');
const logger = require('../utils/logger');

const DEFAULT_INTERVAL_MS = 60 * 1000;
const PENDING_EXPIRY_MS = 120 * 1000;

function createSessionCleanupJob(options = {}) {
  const livekit = options.livekit || createLiveKitAdapter();
  const intervalMs = options.intervalMs || DEFAULT_INTERVAL_MS;
  const maxSessionSeconds = options.maxSessionSeconds || 900;

  let timer = null;
  let running = false;
  let activePromise = null;

  async function runOnce() {
    const now = Date.now();
    const pendingCutoff = new Date(now - PENDING_EXPIRY_MS);
    const activeCutoff = new Date(now - (maxSessionSeconds + 60) * 1000);

    let expiredPending = 0;
    let closedOverlong = 0;

    const stalePending = await VoiceSession.find({
      status: 'pending',
      isOpen: true,
      createdAt: mongoose.trusted({ $lt: pendingCutoff }),
    }).select('sessionId roomName');

    for (const s of stalePending) {
      const closed = await sessionState.closeSession({
        sessionId: s.sessionId,
        status: 'expired',
        endReason: 'expired',
      });
      if (closed.ok && !closed.alreadyClosed) {
        expiredPending += 1;
        await livekit.deleteRoom(s.roomName).catch(() => {});
      }
    }

    const overlong = await VoiceSession.find({
      status: 'active',
      isOpen: true,
      startedAt: mongoose.trusted({ $lt: activeCutoff }),
    }).select('sessionId roomName');

    for (const s of overlong) {
      const closed = await sessionState.closeSession({
        sessionId: s.sessionId,
        status: 'completed',
        endReason: 'max_duration',
      });
      if (closed.ok && !closed.alreadyClosed) {
        closedOverlong += 1;
        await livekit.deleteRoom(s.roomName).catch(() => {});
      }
    }

    // Purge expired sessions and their events
    const expiredSessions = await VoiceSession.find({
      expiresAt: mongoose.trusted({ $lt: new Date(now) }),
    }).select('_id');

    let purgedSessions = 0;
    if (expiredSessions.length > 0) {
      const ids = expiredSessions.map((s) => s._id);
      await ConversationMessage.deleteMany({ voiceSessionId: mongoose.trusted({ $in: ids }) });
      await SessionEvent.deleteMany({ voiceSessionId: mongoose.trusted({ $in: ids }) });
      const res = await VoiceSession.deleteMany({ _id: mongoose.trusted({ $in: ids }) });
      purgedSessions = res.deletedCount || 0;
    }

    return { expiredPending, closedOverlong, purgedSessions };
  }

  function start() {
    if (running) {
      return;
    }
    running = true;
    timer = setInterval(() => {
      if (activePromise) {
        return;
      }
      activePromise = runOnce()
        .catch((err) => {
          logger.error(
            { err: { name: err && err.name ? err.name : 'Error' } },
            'Session cleanup job failed'
          );
        })
        .finally(() => {
          activePromise = null;
        });
    }, intervalMs);
    timer.unref();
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
    runOnce,
  };
}

module.exports = {
  createSessionCleanupJob,
  PENDING_EXPIRY_MS,
};
