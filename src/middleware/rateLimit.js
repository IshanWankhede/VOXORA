'use strict';

const { rateLimit } = require('express-rate-limit');
const AppError = require('../utils/AppError');

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;
const UPLOAD_MAX_ATTEMPTS = 20;

function createLoginRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs || LOGIN_WINDOW_MS,
    limit: options.limit || LOGIN_MAX_ATTEMPTS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_req, _res, next) {
      next(new AppError('RATE_LIMITED', 429, 'Too many login attempts. Please try again later.'));
    },
  });
}

function createUploadRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs || UPLOAD_WINDOW_MS,
    limit: options.limit || UPLOAD_MAX_ATTEMPTS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_req, _res, next) {
      next(new AppError('RATE_LIMITED', 429, 'Too many uploads. Please try again later.'));
    },
  });
}

function createEmailActionRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs || LOGIN_WINDOW_MS,
    limit: options.limit || 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_req, _res, next) {
      next(
        new AppError(
          'RATE_LIMITED',
          429,
          'Too many email requests. Please wait before trying again.'
        )
      );
    },
  });
}

module.exports = {
  createLoginRateLimiter,
  createUploadRateLimiter,
  createEmailActionRateLimiter,
  LOGIN_WINDOW_MS,
  LOGIN_MAX_ATTEMPTS,
  UPLOAD_WINDOW_MS,
  UPLOAD_MAX_ATTEMPTS,
};
