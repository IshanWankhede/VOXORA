'use strict';

const crypto = require('node:crypto');
const { env } = require('../config/env');
const AppError = require('../utils/AppError');

/**
 * Constant-time bearer token check for internal agent -> web API calls.
 * @param {string} provided
 * @param {string} expected
 */
function tokensMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length === 0) {
    return false;
  }
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function createServiceAuthMiddleware(options = {}) {
  return function serviceAuth(req, _res, next) {
    const expected =
      typeof options.token === 'string' ? options.token : env.INTERNAL_API_TOKEN;

    if (!expected || expected.length < 32) {
      return next(new AppError('SERVICE_UNAVAILABLE', 503, 'Internal API authentication is not configured'));
    }

    const header = req.get('authorization') || '';
    const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
    const provided = match ? match[1] : '';

    if (!tokensMatch(provided, expected)) {
      return next(new AppError('UNAUTHENTICATED', 401, 'Invalid or missing internal service token'));
    }

    req.isInternalService = true;
    return next();
  };
}

module.exports = {
  createServiceAuthMiddleware,
  tokensMatch,
};
