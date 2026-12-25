'use strict';

const crypto = require('node:crypto');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const mongoose = require('mongoose');
const { env } = require('../config/env');
const { IDLE_TIMEOUT_MS, ABSOLUTE_TIMEOUT_MS } = require('./requireAuth');

const SESSION_COOKIE_NAME = 'dc.sid';

/**
 * Create the express-session middleware backed by MongoDB (never MemoryStore).
 * @param {{ store?: import('express-session').Store, secret?: string }} [options]
 */
function createSessionMiddleware(options = {}) {
  let store = options.store;

  if (!store) {
    if (mongoose.connection.readyState === 1) {
      store = MongoStore.create({
        client: mongoose.connection.getClient(),
        collectionName: 'sessions',
        ttl: Math.floor(ABSOLUTE_TIMEOUT_MS / 1000),
        stringify: false,
      });
    } else if (env.MONGODB_URI) {
      store = MongoStore.create({
        mongoUrl: env.MONGODB_URI,
        collectionName: 'sessions',
        ttl: Math.floor(ABSOLUTE_TIMEOUT_MS / 1000),
        stringify: false,
      });
    } else {
      throw new Error('MongoDB connection or MONGODB_URI is required for session store');
    }
  }

  const secret =
    options.secret ||
    env.SESSION_SECRET ||
    (env.NODE_ENV !== 'production' ? crypto.randomBytes(32).toString('hex') : '');

  if (!secret) {
    throw new Error('SESSION_SECRET is required in production');
  }

  return session({
    name: SESSION_COOKIE_NAME,
    secret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      maxAge: IDLE_TIMEOUT_MS,
    },
  });
}

module.exports = {
  createSessionMiddleware,
  SESSION_COOKIE_NAME,
};
