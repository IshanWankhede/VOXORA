'use strict';

const crypto = require('node:crypto');
const { env } = require('../config/env');
const { parseCookies } = require('../utils/cookies');
const AppError = require('../utils/AppError');

const CSRF_COOKIE_NAME = 'voxora.csrf';

function getCsrfCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  };
}

/**
 * Generate or reuse a double-submit CSRF token stored in an HttpOnly cookie.
 * Supports both generateToken(req, forceNew) and generateToken(req, res, forceNew).
 */
function generateToken(req, resOrForceNew, maybeForceNew) {
  let res = req && req.res ? req.res : null;
  let forceNew = false;

  if (typeof resOrForceNew === 'boolean') {
    forceNew = resOrForceNew;
  } else if (resOrForceNew && typeof resOrForceNew.cookie === 'function') {
    res = resOrForceNew;
    forceNew = Boolean(maybeForceNew);
  }

  if (!forceNew && req && req._csrfToken) {
    return req._csrfToken;
  }

  const cookies = parseCookies(req);
  const existing = cookies[CSRF_COOKIE_NAME];

  if (!forceNew && typeof existing === 'string' && existing.length >= 32) {
    if (req) {
      req._csrfToken = existing;
    }
    return existing;
  }

  const token = crypto.randomBytes(32).toString('hex');
  if (req) {
    req._csrfToken = token;
  }
  if (res && typeof res.cookie === 'function') {
    res.cookie(CSRF_COOKIE_NAME, token, getCsrfCookieOptions());
  }
  return token;
}

function tokensMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false;
  }
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function csrfProtection(req, _res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }

  const cookies = parseCookies(req);
  const cookieToken = cookies[CSRF_COOKIE_NAME];
  const submitted =
    (req.body && typeof req.body._csrf === 'string' && req.body._csrf) ||
    req.get('x-csrf-token');

  if (!tokensMatch(cookieToken, submitted)) {
    return next(new AppError('CSRF_INVALID', 403, 'Invalid or missing CSRF token'));
  }

  return next();
}

function attachCsrfToken(req, res, next) {
  res.locals.csrfToken = generateToken(req, res, false);
  return next();
}

module.exports = {
  CSRF_COOKIE_NAME,
  csrfProtection,
  attachCsrfToken,
  generateToken,
};
