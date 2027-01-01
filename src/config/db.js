'use strict';

const mongoose = require('mongoose');
const { env } = require('./env');
const logger = require('../utils/logger');

const SERVER_SELECTION_TIMEOUT_MS = 5000;

mongoose.set('sanitizeFilter', true);

let listenersAttached = false;

function attachListeners() {
  if (listenersAttached) {
    return;
  }
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connected');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  mongoose.connection.on('error', (err) => {
    logger.error(
      { err: { name: err && err.name ? err.name : 'Error' } },
      'MongoDB connection error'
    );
  });
}

function validateMongoUri(uri) {
  if (typeof uri !== 'string' || (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://'))) {
    throw new Error('Invalid or missing MONGODB_URI configuration');
  }
}

let connectPromise = null;

/**
 * Connect Mongoose to MongoDB with safe defaults and serverless connection reuse.
 * Never logs the connection URI.
 * @param {string | undefined} [uri]
 * @param {{ autoIndex?: boolean, serverSelectionTimeoutMS?: number }} [options]
 */
async function connectDb(uri = env.MONGODB_URI, options = {}) {
  validateMongoUri(uri);
  mongoose.set('sanitizeFilter', true);
  attachListeners();

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const autoIndex =
    typeof options.autoIndex === 'boolean' ? options.autoIndex : env.NODE_ENV !== 'production';
  const serverSelectionTimeoutMS =
    typeof options.serverSelectionTimeoutMS === 'number'
      ? options.serverSelectionTimeoutMS
      : SERVER_SELECTION_TIMEOUT_MS;

  connectPromise = mongoose
    .connect(uri, {
      autoIndex,
      serverSelectionTimeoutMS,
    })
    .then(() => mongoose.connection)
    .finally(() => {
      connectPromise = null;
    });

  return connectPromise;
}

async function disconnectDb() {
  if (mongoose.connection.readyState === 0) {
    return;
  }
  await mongoose.disconnect();
}

function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

function getDbStatus() {
  return isDbConnected() ? 'up' : 'down';
}

async function checkDbHealth() {
  if (!isDbConnected() || !mongoose.connection.db) {
    return { status: 'down', database: null };
  }

  await mongoose.connection.db.admin().ping();
  return {
    status: 'up',
    database: mongoose.connection.db.databaseName,
  };
}

async function syncModelIndexes() {
  const modelNames = mongoose.modelNames();
  const synced = [];

  for (const name of modelNames) {
    const model = mongoose.model(name);
    await model.syncIndexes();
    synced.push(name);
  }

  return synced;
}

module.exports = {
  connectDb,
  disconnectDb,
  isDbConnected,
  getDbStatus,
  checkDbHealth,
  syncModelIndexes,
  SERVER_SELECTION_TIMEOUT_MS,
};
