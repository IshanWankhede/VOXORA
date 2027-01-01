'use strict';

const pino = require('pino');
const { env } = require('../config/env');

const REDACT_PATHS = [
  'authorization',
  'cookie',
  'password',
  'token',
  '*.authorization',
  '*.cookie',
  '*.password',
  '*.token',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'body.password',
  'body.token',
  'UPSTASH_REDIS_REST_TOKEN',
  '*.UPSTASH_REDIS_REST_TOKEN',
  'JWT_ACCESS_SECRET',
  '*.JWT_ACCESS_SECRET',
  'refreshToken',
  'accessToken',
];

const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]',
  },
  base: {
    env: env.NODE_ENV,
  },
});

module.exports = logger;
