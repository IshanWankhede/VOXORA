'use strict';

/**
 * Parse an HTTP Cookie header into a key/value map without external dependencies.
 * @param {import('express').Request} req
 * @returns {Record<string, string>}
 */
function parseCookies(req) {
  if (req && req.cookies && typeof req.cookies === 'object') {
    return req.cookies;
  }
  const header = req && req.headers ? req.headers.cookie : '';
  const out = {};
  if (typeof header !== 'string' || !header) {
    return out;
  }
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) {
      continue;
    }
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

module.exports = { parseCookies };
