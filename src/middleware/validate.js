'use strict';

const AppError = require('../utils/AppError');

/**
 * Express middleware factory validating req[source] against a Zod schema.
 * @param {import('zod').ZodTypeAny} schema
 * @param {'body' | 'query' | 'params'} [source]
 */
function validate(schema, source = 'body') {
  return function validateMiddleware(req, _res, next) {
    const result = schema.safeParse(req[source] || {});

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message,
      }));
      return next(new AppError('VALIDATION_ERROR', 400, 'Invalid request input', details));
    }

    if (source === 'query') {
      Object.defineProperty(req, 'query', {
        value: result.data,
        enumerable: true,
        configurable: true,
      });
    } else {
      req[source] = result.data;
    }
    return next();
  };
}

module.exports = validate;
