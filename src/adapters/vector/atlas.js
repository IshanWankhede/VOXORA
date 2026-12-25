'use strict';

const mongoose = require('mongoose');
const DocumentChunk = require('../../models/DocumentChunk');

const VECTOR_INDEX_NAME = 'chunk_vector_index';

/**
 * MongoDB Atlas Vector Search adapter.
 * Applies userId + explicit [{ documentId, version }] filters INSIDE $vectorSearch.
 */
function createAtlasVectorStore(options = {}) {
  const indexName = options.indexName || VECTOR_INDEX_NAME;

  async function search({ userId, documents, vector, topK = 5 }) {
    if (!userId || !Array.isArray(documents) || documents.length === 0) {
      throw new Error('Explicit non-empty document scope and userId are required');
    }

    const userObjectId = new mongoose.Types.ObjectId(String(userId));
    const docVersionFilters = documents.map((d) => ({
      documentId: new mongoose.Types.ObjectId(String(d.id)),
      version: Number(d.version),
    }));

    const pipeline = [
      {
        $vectorSearch: {
          index: indexName,
          path: 'embedding',
          queryVector: vector,
          numCandidates: Math.max(topK * 20, 20),
          limit: topK,
          filter: {
            $and: [
              { userId: { $eq: userObjectId } },
              {
                $or: docVersionFilters.map((pair) => ({
                  $and: [
                    { documentId: { $eq: pair.documentId } },
                    { version: { $eq: pair.version } },
                  ],
                })),
              },
            ],
          },
        },
      },
      {
        $project: {
          _id: 0,
          documentId: 1,
          chunkIndex: '$index',
          page: 1,
          heading: 1,
          text: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ];

    const results = await DocumentChunk.aggregate(pipeline);
    return results.map((r) => ({
      documentId: String(r.documentId),
      chunkIndex: r.chunkIndex,
      page: r.page || 1,
      heading: r.heading || null,
      text: r.text,
      score: r.score,
    }));
  }

  return {
    provider: 'atlas',
    indexName,
    search,
  };
}

module.exports = {
  createAtlasVectorStore,
  VECTOR_INDEX_NAME,
};
