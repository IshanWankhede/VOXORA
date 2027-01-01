'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { env } = require('../src/config/env');
const { connectDb, disconnectDb, syncModelIndexes } = require('../src/config/db');
const logger = require('../src/utils/logger');

function loadAllModels() {
  const modelsDir = path.resolve(__dirname, '../src/models');
  for (const file of fs.readdirSync(modelsDir)) {
    if (file.endsWith('.js')) {
      require(path.join(modelsDir, file));
    }
  }
}

async function main() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to sync indexes');
  }

  loadAllModels();
  await connectDb(env.MONGODB_URI, { autoIndex: false });
  try {
    const synced = await syncModelIndexes();
    logger.info({ models: synced, count: synced.length }, 'Database indexes synchronized');
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  logger.error(
    { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Unknown error' } },
    'Failed to synchronize database indexes'
  );
  process.exit(1);
});
