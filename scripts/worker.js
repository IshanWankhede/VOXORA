'use strict';

const { env } = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const { isRedisConfigured, checkRedisHealth } = require('../src/config/redis');
const { createIngestionWorker } = require('../src/jobs/ingestionWorker');
const { createSessionCleanupJob } = require('../src/jobs/sessionCleanup');
const logger = require('../src/utils/logger');

const SHUTDOWN_TIMEOUT_MS = 10000;

/**
 * Start the standalone background worker (document ingestion + session cleanup).
 * Connects to MongoDB Atlas first and handles SIGTERM/SIGINT gracefully.
 */
async function startWorker(options = {}) {
  const connectFn = options.connectDb || connectDb;
  const disconnectFn = options.disconnectDb || disconnectDb;
  const mongoUri = options.mongoUri || env.MONGODB_URI;

  await connectFn(mongoUri);

  if (isRedisConfigured()) {
    const redisHealth = await checkRedisHealth();
    logger.info({ redis: redisHealth.status }, 'Worker Redis check completed');
  }

  const worker = options.ingestionWorker || createIngestionWorker();
  const cleanupJob =
    options.sessionCleanupJob ||
    createSessionCleanupJob({ maxSessionSeconds: env.MAX_SESSION_SECONDS });

  worker.start();
  cleanupJob.start();

  logger.info(
    { storageProvider: env.STORAGE_PROVIDER, vectorStore: env.VECTOR_STORE },
    'VOXORA background worker started'
  );

  let shuttingDown = false;

  async function shutdown(signal) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    logger.info({ signal }, 'Worker shutdown signal received');

    const forceTimer = setTimeout(() => {
      logger.error('Worker graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    try {
      await cleanupJob.stop();
    } catch (err) {
      logger.error(
        { err: { name: err && err.name ? err.name : 'Error' } },
        'Error stopping session cleanup job'
      );
    }

    try {
      await worker.stop();
    } catch (err) {
      logger.error(
        { err: { name: err && err.name ? err.name : 'Error' } },
        'Error stopping ingestion worker'
      );
    }

    try {
      await disconnectFn();
    } catch (err) {
      logger.error(
        { err: { name: err && err.name ? err.name : 'Error' } },
        'Error disconnecting MongoDB in worker'
      );
    }

    clearTimeout(forceTimer);
    logger.info('VOXORA background worker stopped cleanly');
    if (options.exitOnShutdown !== false) {
      process.exit(0);
    }
  }

  const onSigterm = () => shutdown('SIGTERM');
  const onSigint = () => shutdown('SIGINT');

  if (options.registerSignals !== false) {
    process.on('SIGTERM', onSigterm);
    process.on('SIGINT', onSigint);
  }

  return {
    worker,
    cleanupJob,
    shutdown,
  };
}

if (require.main === module) {
  startWorker().catch((err) => {
    logger.fatal(
      {
        err: {
          name: err && err.name ? err.name : 'Error',
          message: err && err.message ? err.message : 'Startup error',
        },
      },
      'Failed to start VOXORA background worker'
    );
    process.exit(1);
  });
}

module.exports = { startWorker };
