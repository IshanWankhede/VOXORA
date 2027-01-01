'use strict';

const crypto = require('node:crypto');
const { safeGet, safeSet, safeDel } = require('../config/redis');

const ANALYTICS_TTL_SECONDS = 60;
const RETRIEVAL_TTL_SECONDS = 120;

function analyticsCacheKey(userId) {
  return `voxora:cache:analytics:user:${String(userId)}`;
}

function retrievalCacheKey({ userId, scopedDocs, query, topK }) {
  const docsPart = [...scopedDocs]
    .map((d) => `${d.id}@v${d.version}`)
    .sort()
    .join(',');
  const queryHash = crypto
    .createHash('sha256')
    .update(String(query || '').trim())
    .digest('hex')
    .slice(0, 24);
  return `voxora:cache:retrieval:user:${String(userId)}:docs:${docsPart}:q:${queryHash}:k:${topK}`;
}

async function getCachedAnalytics(userId, client) {
  const cached = await safeGet(analyticsCacheKey(userId), client);
  if (!cached || typeof cached !== 'object') {
    return null;
  }
  return cached;
}

async function setCachedAnalytics(userId, data, ttlSeconds = ANALYTICS_TTL_SECONDS, client) {
  return safeSet(analyticsCacheKey(userId), data, ttlSeconds, client);
}

async function invalidateUserAnalytics(userId, client) {
  if (!userId) {
    return false;
  }
  return safeDel(analyticsCacheKey(userId), client);
}

async function getCachedRetrieval(params, client) {
  const cached = await safeGet(retrievalCacheKey(params), client);
  if (!cached || typeof cached !== 'object' || !Array.isArray(cached.results)) {
    return null;
  }
  return cached;
}

async function setCachedRetrieval(params, data, ttlSeconds = RETRIEVAL_TTL_SECONDS, client) {
  return safeSet(retrievalCacheKey(params), data, ttlSeconds, client);
}

module.exports = {
  ANALYTICS_TTL_SECONDS,
  RETRIEVAL_TTL_SECONDS,
  analyticsCacheKey,
  retrievalCacheKey,
  getCachedAnalytics,
  setCachedAnalytics,
  invalidateUserAnalytics,
  getCachedRetrieval,
  setCachedRetrieval,
};
