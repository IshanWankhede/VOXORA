'use strict';

const mongoose = require('mongoose');
const DocumentChunk = require('../../models/DocumentChunk');

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * In-process exact cosine similarity fallback store (development / test).
 * Strictly filters by userId and explicit [{ id, version }] pairs BEFORE scoring.
 */
function createMemoryVectorStore() {
  async function search({ userId, documents, vector, topK = 5 }) {
    if (!userId || !Array.isArray(documents) || documents.length === 0) {
      throw new Error('Explicit non-empty document scope and userId are required');
    }

    const userObjectId = new mongoose.Types.ObjectId(String(userId));
    const docVersionPairs = documents.map((d) => ({
      documentId: new mongoose.Types.ObjectId(String(d.id)),
      version: Number(d.version),
    }));

    const candidates = await DocumentChunk.find({
      userId: userObjectId,
      $or: docVersionPairs,
    })
      .select('documentId index page heading text embedding -_id')
      .lean();

    const scored = candidates.map((chunk) => ({
      documentId: String(chunk.documentId),
      chunkIndex: chunk.index,
      page: chunk.page || 1,
      heading: chunk.heading || null,
      text: chunk.text,
      score: cosineSimilarity(vector, chunk.embedding),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  return {
    provider: 'memory',
    search,
  };
}

module.exports = {
  createMemoryVectorStore,
  cosineSimilarity,
};
