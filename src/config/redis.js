'use strict';

const { Redis } = require('@upstash/redis');
const { env } = require('./env');
const logger = require('../utils/logger');

let singletonClient = null;

function isRedisConfigured() {
  return Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
}

/**
 * Return the shared Upstash Redis REST client (reused across requests).
 * Returns null if UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not configured.
 */
function getRedisClient() {
  if (!isRedisConfigured()) {
    return null;
  }
  if (!singletonClient) {
    singletonClient = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
    });
  }
  return singletonClient;
}

function safeErrorInfo(err) {
  return {
    name: err && err.name ? err.name : 'Error',
    message: err && err.message ? err.message : 'Redis error',
  };
}

/**
 * Verify Redis connectivity without exposing credentials.
 * @param {import('@upstash/redis').Redis | null} [client]
 */
async function checkRedisHealth(client = getRedisClient()) {
  if (!client) {
    return { status: 'disabled' };
  }
  try {
    const reply = await client.ping();
    return reply === 'PONG' ? { status: 'up' } : { status: 'down' };
  } catch (err) {
    logger.warn({ err: safeErrorInfo(err) }, 'Upstash Redis health check failed');
    return { status: 'down' };
  }
}

async function safeGet(key, client = getRedisClient()) {
  if (!client) {
    return null;
  }
  try {
    return await client.get(key);
  } catch (err) {
    logger.warn({ err: safeErrorInfo(err) }, 'Redis GET failed; continuing without cache');
    return null;
  }
}

async function safeSet(key, value, ttlSeconds, client = getRedisClient()) {
  if (!client) {
    return false;
  }
  try {
    if (typeof ttlSeconds === 'number' && ttlSeconds > 0) {
      await client.set(key, value, { ex: ttlSeconds });
    } else {
      await client.set(key, value);
    }
    return true;
  } catch (err) {
    logger.warn({ err: safeErrorInfo(err) }, 'Redis SET failed; continuing without cache');
    return false;
  }
}

async function safeDel(key, client = getRedisClient()) {
  if (!client) {
    return false;
  }
  try {
    await client.del(key);
    return true;
  } catch (err) {
    logger.warn({ err: safeErrorInfo(err) }, 'Redis DEL failed; continuing');
    return false;
  }
}

module.exports = {
  isRedisConfigured,
  getRedisClient,
  checkRedisHealth,
  safeGet,
  safeSet,
  safeDel,
  safeErrorInfo,
};
