'use strict';

const { createRetrievalService } = require('./retrievalService');
const { createLlm } = require('../adapters/llm');
const {
  getUnavailableMessage,
  findUnverifiedNumbers,
} = require('../../shared/prompts/system');

function createGroundedAnswerService(options = {}) {
  const retrievalService = options.retrievalService || createRetrievalService();
  const llm = options.llm || createLlm();

  /**
   * Answer a question strictly grounded in the explicitly provided document IDs.
   * Forces the unavailable message whenever retrieval returns found=false.
   */
  async function answer({
    userId,
    documentIds,
    query,
    language = 'en-IN',
    history = [],
    topK = 5,
    minScoreOverride,
  }) {
    const cappedHistory = Array.isArray(history) ? history.slice(-12) : [];
    let lastSearchResult = null;
    const documentNames = new Set();

    const llmResult = await llm.generateWithSearch({
      query,
      language,
      history: cappedHistory,
      documentNames: [],
      async searchFn(searchQuery) {
        const res = await retrievalService.search({
          userId,
          documentIds,
          query: searchQuery,
          topK,
          minScoreOverride,
        });
        lastSearchResult = res;
        if (res && Array.isArray(res.results)) {
          for (const r of res.results) {
            if (r.documentName) {
              documentNames.add(r.documentName);
            }
          }
        }
        return res;
      },
    });

    if (!lastSearchResult || !lastSearchResult.found || !Array.isArray(lastSearchResult.results) || lastSearchResult.results.length === 0) {
      return {
        answer: getUnavailableMessage(language),
        found: false,
        sources: [],
        unverifiedNumbers: [],
      };
    }

    const contextText = lastSearchResult.results.map((r) => r.text).join('\n');
    const unverifiedNumbers = findUnverifiedNumbers(llmResult.text, contextText);

    return {
      answer: llmResult.text,
      found: true,
      sources: lastSearchResult.results.map((r) => ({
        label: r.label,
        documentId: r.documentId,
        documentName: r.documentName,
        chunkIndex: r.chunkIndex,
        page: r.page,
      })),
      unverifiedNumbers,
    };
  }

  return {
    answer,
    retrievalService,
    llm,
  };
}

module.exports = { createGroundedAnswerService };
