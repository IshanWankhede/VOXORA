'use strict';

const crypto = require('node:crypto');

const SAFE_REQUEST_ID = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Attach a validated or newly generated request ID to req.id and X-Request-Id header.
 */
function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  const id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
}

module.exports = requestId;
