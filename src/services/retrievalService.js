'use strict';

const mongoose = require('mongoose');
const Document = require('../models/Document');
const { createEmbedder } = require('../adapters/embedding');
const { createVectorStore } = require('../adapters/vector');
const { env } = require('../config/env');
const { getCachedRetrieval, setCachedRetrieval } = require('./cacheService');
const AppError = require('../utils/AppError');

const DEFAULT_TOP_K = 5;
const MAX_TOP_K = 20;
const CONTEXT_CHAR_CAP = 6000;

function createRetrievalService(options = {}) {
  const embedder = options.embedder || createEmbedder();
  const vectorStore = options.vectorStore || createVectorStore();
  const minScore =
    typeof options.minScore === 'number' ? options.minScore : env.RETRIEVAL_MIN_SCORE;
  const contextCharCap =
    typeof options.contextCharCap === 'number' ? options.contextCharCap : CONTEXT_CHAR_CAP;

  /**
   * Perform strictly scoped semantic search over an explicit non-empty list of ready documents.
   */
  async function search({ userId, documentIds, query, topK = DEFAULT_TOP_K, minScoreOverride }) {
    if (!Array.isArray(documentIds) || documentIds.length === 0) {
      throw new AppError('VALIDATION_ERROR', 400, 'At least one document ID is required');
    }

    const uniqueIds = [...new Set(documentIds.map((id) => String(id)))];
    for (const id of uniqueIds) {
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError('NOT_FOUND', 404, 'One or more documents were not found');
      }
    }

    const docs = await Document.find({
      _id: mongoose.trusted({ $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) }),
      userId: new mongoose.Types.ObjectId(String(userId)),
    }).select('_id originalName status activeVersion');

    if (docs.length !== uniqueIds.length) {
      throw new AppError('NOT_FOUND', 404, 'One or more documents were not found');
    }

    const notReady = docs.find((d) => d.status !== 'ready' || !d.activeVersion);
    if (notReady) {
      throw new AppError('DOCUMENT_NOT_READY', 409, 'One or more documents are not ready for search');
    }

    const docMap = new Map();
    const scopedDocs = docs.map((d) => {
      const id = String(d._id);
      docMap.set(id, d.originalName);
      return { id, version: d.activeVersion };
    });

    const safeTopK = Math.min(MAX_TOP_K, Math.max(1, Number(topK) || DEFAULT_TOP_K));
    const threshold =
      typeof minScoreOverride === 'number' ? minScoreOverride : minScore;

    const useCache = options.useCache !== false && typeof minScoreOverride !== 'number';
    if (useCache) {
      const cached = await getCachedRetrieval({
        userId,
        scopedDocs,
        query,
        topK: safeTopK,
      });
      if (cached) {
        return cached;
      }
    }

    const queryVector = await embedder.embedQuery(query);
    const rawHits = await vectorStore.search({
      userId,
      documents: scopedDocs,
      vector: queryVector,
      topK: safeTopK,
    });

    const seenKeys = new Set();
    const results = [];
    let totalChars = 0;

    for (const hit of rawHits) {
      if (typeof hit.score !== 'number' || hit.score < threshold) {
        continue;
      }
      const dedupeKey = `${hit.documentId}:${hit.chunkIndex}`;
      if (seenKeys.has(dedupeKey)) {
        continue;
      }
      seenKeys.add(dedupeKey);

      if (totalChars + hit.text.length > contextCharCap && results.length > 0) {
        break;
      }

      const label = `S${results.length + 1}`;
      totalChars += hit.text.length;

      results.push({
        label,
        documentId: hit.documentId,
        documentName: docMap.get(hit.documentId) || 'document',
        page: hit.page || 1,
        chunkIndex: hit.chunkIndex,
        score: Math.round(hit.score * 10000) / 10000,
        text: hit.text,
      });
    }

    const payload = {
      found: results.length > 0,
      results,
    };

    if (useCache) {
      await setCachedRetrieval(
        { userId, scopedDocs, query, topK: safeTopK },
        payload
      );
    }

    return payload;
  }

  return {
    search,
    embedder,
    vectorStore,
  };
}

module.exports = {
  createRetrievalService,
  DEFAULT_TOP_K,
  CONTEXT_CHAR_CAP,
};
