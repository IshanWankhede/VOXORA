'use strict';

const mongoose = require('mongoose');
const Document = require('../models/Document');
const VoiceSession = require('../models/VoiceSession');
const { getCachedAnalytics, setCachedAnalytics } = require('./cacheService');

function formatDayKey(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Compute owner-scoped dashboard analytics:
 * ready/processing documents, total sessions, total minutes, and sessions/day for 14 days.
 */
async function getDashboardAnalytics(userId) {
  const cached = await getCachedAnalytics(userId);
  if (cached) {
    return cached;
  }

  const ownerId = new mongoose.Types.ObjectId(String(userId));
  const now = new Date();
  const startDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 13));

  const [
    readyDocuments,
    processingDocuments,
    totalSessions,
    durationAgg,
    dailyAgg,
    recentDocsRaw,
    recentSessionsRaw,
  ] = await Promise.all([
    Document.countDocuments({ userId: ownerId, status: 'ready' }),
    Document.countDocuments({
      userId: ownerId,
      status: mongoose.trusted({ $in: ['queued', 'processing'] }),
    }),
    VoiceSession.countDocuments({ userId: ownerId }),
    VoiceSession.aggregate([
      { $match: { userId: ownerId } },
      { $group: { _id: null, totalSeconds: { $sum: { $ifNull: ['$duration', 0] } } } },
    ]),
    VoiceSession.aggregate([
      { $match: { userId: ownerId, createdAt: { $gte: startDay } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
    ]),
    Document.find({ userId: ownerId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('_id originalName status chunkCount createdAt'),
    VoiceSession.find({ userId: ownerId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('sessionId status duration documentSnapshot createdAt'),
  ]);

  const recentDocuments = recentDocsRaw.map((doc) => ({
    id: String(doc._id),
    name: doc.originalName,
    status: doc.status,
    chunkCount: doc.chunkCount || 0,
    createdAt: doc.createdAt ? doc.createdAt.toISOString() : null,
  }));

  const recentSessions = recentSessionsRaw.map((sess) => ({
    sessionId: sess.sessionId,
    status: sess.status,
    duration: typeof sess.duration === 'number' ? sess.duration : 0,
    documents: Array.isArray(sess.documentSnapshot)
      ? sess.documentSnapshot.map((d) => d.name).filter(Boolean)
      : [],
    createdAt: sess.createdAt ? sess.createdAt.toISOString() : null,
  }));

  const totalSeconds = (durationAgg[0] && durationAgg[0].totalSeconds) || 0;
  const totalMinutes = Math.round((totalSeconds / 60) * 10) / 10;

  const countsByDay = new Map(dailyAgg.map((row) => [row._id, row.count]));
  const sessionsPerDay = [];
  for (let i = 0; i < 14; i += 1) {
    const d = new Date(startDay.getTime() + i * 86400_000);
    const key = formatDayKey(d);
    sessionsPerDay.push({
      date: key,
      count: countsByDay.get(key) || 0,
    });
  }

  const payload = {
    readyDocuments,
    processingDocuments,
    totalSessions,
    totalMinutes,
    sessionsPerDay,
    recentDocuments,
    recentSessions,
  };

  await setCachedAnalytics(userId, payload);
  return payload;
}

module.exports = { getDashboardAnalytics };
