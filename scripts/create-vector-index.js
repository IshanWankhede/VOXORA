'use strict';

const { env } = require('../src/config/env');
const { connectDb, disconnectDb } = require('../src/config/db');
const DocumentChunk = require('../src/models/DocumentChunk');
const { VECTOR_INDEX_NAME } = require('../src/adapters/vector/atlas');
const logger = require('../src/utils/logger');

const POLL_INTERVAL_MS = 3000;
const MAX_WAIT_MS = 5 * 60 * 1000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to create the Atlas vector search index');
  }

  await connectDb(env.MONGODB_URI, { autoIndex: false });
  try {
    const collection = DocumentChunk.collection;
    const definition = {
      name: VECTOR_INDEX_NAME,
      type: 'vectorSearch',
      definition: {
        fields: [
          {
            type: 'vector',
            path: 'embedding',
            numDimensions: env.EMBEDDING_DIMS,
            similarity: 'cosine',
          },
          { type: 'filter', path: 'userId' },
          { type: 'filter', path: 'documentId' },
          { type: 'filter', path: 'version' },
        ],
      },
    };

    const existing = await collection.listSearchIndexes(VECTOR_INDEX_NAME).toArray();
    if (existing.length === 0) {
      await collection.createSearchIndex(definition);
      logger.info({ indexName: VECTOR_INDEX_NAME }, 'Created Atlas vector search index');
    } else {
      logger.info({ indexName: VECTOR_INDEX_NAME }, 'Atlas vector search index already exists');
    }

    const deadline = Date.now() + MAX_WAIT_MS;
    while (Date.now() < deadline) {
      const indexes = await collection.listSearchIndexes(VECTOR_INDEX_NAME).toArray();
      const idx = indexes[0];
      if (idx && idx.queryable === true) {
        logger.info({ indexName: VECTOR_INDEX_NAME }, 'Atlas vector search index is queryable');
        return;
      }
      await sleep(POLL_INTERVAL_MS);
    }

    throw new Error(`Timed out waiting for ${VECTOR_INDEX_NAME} to become queryable`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  logger.error(
    { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Unknown error' } },
    'Failed to create Atlas vector search index'
  );
  process.exit(1);
});
