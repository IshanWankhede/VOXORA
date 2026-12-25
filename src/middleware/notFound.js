'use strict';

const AppError = require('../utils/AppError');

/**
 * Forward unmatched routes to the centralized error handler as 404 AppError.
 */
function notFound(req, _res, next) {
  next(new AppError('NOT_FOUND', 404, 'Resource not found'));
}

module.exports = notFound;
