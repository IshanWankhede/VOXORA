'use strict';

const { csrfSync } = require('csrf-sync');
const AppError = require('../utils/AppError');

const { csrfSynchronisedProtection, generateToken } = csrfSync({
  getTokenFromRequest(req) {
    if (req.body && typeof req.body._csrf === 'string' && req.body._csrf.length > 0) {
      return req.body._csrf;
    }
    const header = req.get('x-csrf-token');
    return typeof header === 'string' && header.length > 0 ? header : undefined;
  },
});

function csrfProtection(req, res, next) {
  if (!req.session) {
    return next(new AppError('CSRF_INVALID', 403, 'Invalid or missing CSRF token'));
  }

  return csrfSynchronisedProtection(req, res, (err) => {
    if (err) {
      return next(new AppError('CSRF_INVALID', 403, 'Invalid or missing CSRF token'));
    }
    return next();
  });
}

function attachCsrfToken(req, res, next) {
  if (req.session) {
    res.locals.csrfToken = generateToken(req);
  } else {
    res.locals.csrfToken = '';
  }
  return next();
}

module.exports = {
  csrfProtection,
  attachCsrfToken,
  generateToken,
};
