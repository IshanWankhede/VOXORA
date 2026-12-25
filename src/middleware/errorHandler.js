'use strict';

const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * Normalize an arbitrary thrown error into an HTTP status, code, safe message, and details.
 * @param {unknown} err
 */
function normalizeError(err) {
  if (err instanceof AppError) {
    return {
      status: err.status,
      code: err.code,
      message: err.safeMessage,
      details: err.details,
      isOperational: true,
    };
  }

  if (err && typeof err === 'object') {
    if (err.type === 'entity.parse.failed') {
      return {
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Invalid JSON payload',
        details: [],
        isOperational: true,
      };
    }

    if (err.type === 'entity.too.large') {
      return {
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body too large',
        details: [],
        isOperational: true,
      };
    }
  }

  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred',
    details: [],
    isOperational: false,
  };
}

/**
 * Centralized Express error handler returning the API.md error envelope.
 * Stack traces are logged only and never sent to clients.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const normalized = normalizeError(err);
  const requestId = req.id || null;

  const logMeta = {
    requestId,
    method: req.method,
    path: req.path,
    status: normalized.status,
    code: normalized.code,
    err: {
      name: err && err.name ? err.name : 'Error',
      message: err && err.message ? err.message : 'Unknown error',
      stack: err && err.stack ? err.stack : undefined,
    },
  };

  if (normalized.status >= 500) {
    logger.error(logMeta, 'Unhandled server error');
  } else {
    logger.warn(logMeta, 'Handled request error');
  }

  return res.status(normalized.status).json({
    error: {
      code: normalized.code,
      message: normalized.message,
      details: normalized.details,
    },
    meta: {
      requestId,
    },
  });
}

module.exports = errorHandler;
