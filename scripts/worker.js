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

/**
 * Run a finite one-shot batch (document ingestion + single session cleanup) and disconnect cleanly.
 * Never abandons an in-progress job if MAX_RUN_DURATION_MS elapses mid-job; stops claiming new jobs.
 */
async function runWorkerOneshot(options = {}) {
  const connectFn = options.connectDb || connectDb;
  const disconnectFn = options.disconnectDb || disconnectDb;
  const mongoUri = options.mongoUri || env.MONGODB_URI;
  const maxJobs =
    Number.isFinite(Number(options.maxJobs)) && Number(options.maxJobs) > 0
      ? Number(options.maxJobs)
      : env.MAX_JOBS_PER_RUN;
  const maxDurationMs =
    Number.isFinite(Number(options.maxDurationMs)) && Number(options.maxDurationMs) > 0
      ? Number(options.maxDurationMs)
      : env.MAX_RUN_DURATION_MS;

  const startedAt = Date.now();
  let claimed = 0;
  let ready = 0;
  let failed = 0;

  await connectFn(mongoUri);

  try {
    if (isRedisConfigured()) {
      const redisHealth = await checkRedisHealth();
      logger.info({ redis: redisHealth.status }, 'Worker Redis check completed');
    }

    const worker = options.ingestionWorker || createIngestionWorker();
    const cleanupJob =
      options.sessionCleanupJob ||
      createSessionCleanupJob({ maxSessionSeconds: env.MAX_SESSION_SECONDS });

    await cleanupJob.runOnce();

    while (claimed < maxJobs && Date.now() - startedAt < maxDurationMs) {
      const result = await worker.processOne();
      if (!result) {
        break;
      }
      claimed += 1;
      if (result.status === 'ready') {
        ready += 1;
      } else {
        failed += 1;
      }
    }

    const summary = {
      claimed,
      ready,
      failed,
      durationMs: Date.now() - startedAt,
    };
    logger.info(summary, 'VOXORA one-shot worker batch completed');
    return summary;
  } finally {
    try {
      await disconnectFn();
    } catch (err) {
      logger.error(
        { err: { name: err && err.name ? err.name : 'Error' } },
        'Error disconnecting MongoDB in one-shot worker'
      );
    }
  }
}

if (require.main === module) {
  const isOneshot =
    process.argv.includes('--oneshot') || process.env.WORKER_MODE === 'oneshot';

  const runner = isOneshot
    ? runWorkerOneshot().then(() => process.exit(0))
    : startWorker();

  runner.catch((err) => {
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

module.exports = { startWorker, runWorkerOneshot };
