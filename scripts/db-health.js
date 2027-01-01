'use strict';

const { env } = require('../src/config/env');
const { connectDb, disconnectDb, checkDbHealth } = require('../src/config/db');
const logger = require('../src/utils/logger');

async function main() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to check database health');
  }

  await connectDb(env.MONGODB_URI);
  try {
    const health = await checkDbHealth();
    logger.info({ status: health.status, database: health.database }, 'MongoDB health check passed');
  } finally {
    await disconnectDb();
  }
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(
      {
        err: {
          name: err && err.name ? err.name : 'Error',
          message: err && err.message ? err.message : 'Unknown error',
        },
      },
      'MongoDB health check failed'
    );
    process.exit(1);
  });
}

module.exports = { main };
