'use strict';

const http = require('node:http');
const { env } = require('./config/env');
const { connectDb, disconnectDb } = require('./config/db');
const { createApp } = require('./app');
const { createIngestionWorker } = require('./jobs/ingestionWorker');
const { createSessionCleanupJob } = require('./jobs/sessionCleanup');
const logger = require('./utils/logger');

const SHUTDOWN_TIMEOUT_MS = 10000;

async function startServer() {
  await connectDb(env.MONGODB_URI);

  const shouldRunEmbeddedWorkers = env.ENABLE_EMBEDDED_WORKERS;
  let worker = null;
  let cleanupJob = null;

  if (shouldRunEmbeddedWorkers) {
    worker = createIngestionWorker();
    worker.start();

    cleanupJob = createSessionCleanupJob({
      maxSessionSeconds: env.MAX_SESSION_SECONDS,
    });
    cleanupJob.start();
  }

  const app = createApp();
  const server = http.createServer(app);
  let shuttingDown = false;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.PORT, '0.0.0.0', () => {
      server.removeListener('error', reject);
      logger.info({ port: env.PORT, host: '0.0.0.0' }, 'VOXORA web server listening');
      resolve();
    });
  });

  function shutdown(signal) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    logger.info({ signal }, 'Shutdown signal received, closing HTTP server');

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close(async (err) => {
      if (cleanupJob) {
        await cleanupJob.stop();
      }

      if (worker) {
        try {
          await worker.stop();
        } catch (workerErr) {
          logger.error(
            { err: { name: workerErr && workerErr.name ? workerErr.name : 'Error' } },
            'Error stopping ingestion worker during shutdown'
          );
        }
      }

      try {
        await disconnectDb();
      } catch (dbErr) {
        logger.error(
          { err: { name: dbErr && dbErr.name ? dbErr.name : 'Error' } },
          'Error disconnecting MongoDB during shutdown'
        );
      }

      clearTimeout(forceTimer);
      if (err) {
        logger.error({ err: { name: err.name, message: err.message } }, 'Error closing HTTP server');
        process.exit(1);
      }
      logger.info('HTTP server closed cleanly');
      process.exit(0);
    });

    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    logger.fatal(
      { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Startup error' } },
      'Failed to start VOXORA web server'
    );
    process.exit(1);
  });
}

module.exports = { startServer };
