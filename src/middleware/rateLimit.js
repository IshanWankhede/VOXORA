'use strict';

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { env } = require('../config/env');
const { getRedisClient, safeErrorInfo } = require('../config/redis');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;
const UPLOAD_MAX_ATTEMPTS = 20;
const AI_SEARCH_WINDOW_MS = 15 * 60 * 1000;
const AI_SEARCH_MAX_ATTEMPTS = 30;

const INCREMENT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

/**
 * Create an express-rate-limit Store backed by Upstash Redis REST API.
 * Falls back to undefined (express-rate-limit MemoryStore) when Redis is unconfigured.
 * @param {{ prefix: string, windowMs: number, client?: import('@upstash/redis').Redis | null }} options
 */
function createRedisRateLimitStore(options) {
  const client = options.client !== undefined ? options.client : getRedisClient();
  if (!client) {
    return undefined;
  }

  const prefix = `voxora:rl:${options.prefix}:`;
  const windowMs = options.windowMs;

  return {
    localKeys: false,
    prefix,
    async increment(key) {
      const redisKey = `${prefix}${key}`;
      try {
        const result = await client.eval(INCREMENT_LUA, [redisKey], [String(windowMs)]);
        const hits = Array.isArray(result) ? Number(result[0]) : 1;
        const ttlMs = Array.isArray(result) && Number(result[1]) > 0 ? Number(result[1]) : windowMs;
        return {
          totalHits: Number.isFinite(hits) ? hits : 1,
          resetTime: new Date(Date.now() + ttlMs),
        };
      } catch (err) {
        logger.warn(
          { err: safeErrorInfo(err), prefix: options.prefix },
          'Redis rate-limit increment failed; failing open'
        );
        return {
          totalHits: 1,
          resetTime: new Date(Date.now() + windowMs),
        };
      }
    },
    async decrement(key) {
      try {
        await client.decr(`${prefix}${key}`);
      } catch (err) {
        logger.warn({ err: safeErrorInfo(err) }, 'Redis rate-limit decrement failed');
      }
    },
    async resetKey(key) {
      try {
        await client.del(`${prefix}${key}`);
      } catch (err) {
        logger.warn({ err: safeErrorInfo(err) }, 'Redis rate-limit resetKey failed');
      }
    },
  };
}

function getIpKey(req) {
  return ipKeyGenerator(req.ip || '127.0.0.1');
}

function getEmailOrIpKey(req) {
  const ip = getIpKey(req);
  const rawEmail =
    (req.body && typeof req.body.email === 'string' && req.body.email) ||
    (req.session && typeof req.session.adminEmail === 'string' && req.session.adminEmail) ||
    '';
  const email = rawEmail.trim().toLowerCase();
  if (email) {
    return `${ip}:${email}`;
  }
  if (req.adminId) {
    return `${ip}:user:${req.adminId}`;
  }
  return ip;
}

function getUserOrIpKey(req) {
  if (req.adminId) {
    return `user:${req.adminId}`;
  }
  if (req.session && req.session.adminId) {
    return `user:${req.session.adminId}`;
  }
  return getIpKey(req);
}

function createDistributedRateLimiter(options) {
  const windowMs = options.windowMs;
  const inNodeTestRunner = env.IS_TEST_RUNNER;
  const useMemoryInTest = inNodeTestRunner && !options.useRedisInTest;
  const store =
    options.store !== undefined
      ? options.store
      : options.useMemory || useMemoryInTest
        ? undefined
        : createRedisRateLimitStore({
            prefix: options.prefix,
            windowMs,
            client: options.redisClient,
          });

  return rateLimit({
    windowMs,
    limit: options.limit,
    store,
    keyGenerator: options.keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_req, _res, next) {
      next(new AppError('RATE_LIMITED', 429, options.message));
    },
  });
}

function createLoginRateLimiter(options = {}) {
  return createDistributedRateLimiter({
    prefix: options.prefix || 'login',
    windowMs: options.windowMs || LOGIN_WINDOW_MS,
    limit: options.limit || LOGIN_MAX_ATTEMPTS,
    message: 'Too many login attempts. Please try again later.',
    keyGenerator: options.keyGenerator || getIpKey,
    store: options.store,
    useMemory: options.useMemory,
    useRedisInTest: options.useRedisInTest,
    redisClient: options.redisClient,
  });
}

function createUploadRateLimiter(options = {}) {
  return createDistributedRateLimiter({
    prefix: options.prefix || 'upload',
    windowMs: options.windowMs || UPLOAD_WINDOW_MS,
    limit: options.limit || UPLOAD_MAX_ATTEMPTS,
    message: 'Too many uploads. Please try again later.',
    keyGenerator: options.keyGenerator || getUserOrIpKey,
    store: options.store,
    useMemory: options.useMemory,
    useRedisInTest: options.useRedisInTest,
    redisClient: options.redisClient,
  });
}

function createEmailActionRateLimiter(options = {}) {
  return createDistributedRateLimiter({
    prefix: options.prefix || 'email',
    windowMs: options.windowMs || LOGIN_WINDOW_MS,
    limit: options.limit || 5,
    message: 'Too many email requests. Please wait before trying again.',
    keyGenerator: options.keyGenerator || getEmailOrIpKey,
    store: options.store,
    useMemory: options.useMemory,
    useRedisInTest: options.useRedisInTest,
    redisClient: options.redisClient,
  });
}

function createOtpVerifyRateLimiter(options = {}) {
  return createDistributedRateLimiter({
    prefix: options.prefix || 'otp_verify',
    windowMs: options.windowMs || LOGIN_WINDOW_MS,
    limit: options.limit || LOGIN_MAX_ATTEMPTS,
    message: 'Too many verification attempts. Please try again later.',
    keyGenerator: options.keyGenerator || getEmailOrIpKey,
    store: options.store,
    useMemory: options.useMemory,
    useRedisInTest: options.useRedisInTest,
    redisClient: options.redisClient,
  });
}

function createAiSearchRateLimiter(options = {}) {
  return createDistributedRateLimiter({
    prefix: options.prefix || 'ai_search',
    windowMs: options.windowMs || AI_SEARCH_WINDOW_MS,
    limit: options.limit || AI_SEARCH_MAX_ATTEMPTS,
    message: 'Too many AI search requests. Please try again later.',
    keyGenerator: options.keyGenerator || getUserOrIpKey,
    store: options.store,
    useMemory: options.useMemory,
    useRedisInTest: options.useRedisInTest,
    redisClient: options.redisClient,
  });
}

module.exports = {
  createRedisRateLimitStore,
  createDistributedRateLimiter,
  createLoginRateLimiter,
  createUploadRateLimiter,
  createEmailActionRateLimiter,
  createOtpVerifyRateLimiter,
  createAiSearchRateLimiter,
  getUserOrIpKey,
  getEmailOrIpKey,
  LOGIN_WINDOW_MS,
  LOGIN_MAX_ATTEMPTS,
  UPLOAD_WINDOW_MS,
  UPLOAD_MAX_ATTEMPTS,
  AI_SEARCH_WINDOW_MS,
  AI_SEARCH_MAX_ATTEMPTS,
};
