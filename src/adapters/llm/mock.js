'use strict';

const { getUnavailableMessage } = require('../../../shared/prompts/system');

/**
 * Deterministic mock LLM adapter for offline tests and eval runs.
 * Always triggers search_documents first, then returns a grounded excerpt or refusal.
 */
function createMockLlm() {
  async function generateWithSearch({ query, language = 'en-IN', searchFn }) {
    const searchResult = await searchFn(query);

    if (!searchResult || !searchResult.found || !Array.isArray(searchResult.results) || searchResult.results.length === 0) {
      return {
        text: getUnavailableMessage(language),
        found: false,
        sources: [],
        toolCalls: [{ name: 'search_documents', args: { query } }],
      };
    }

    const top = searchResult.results[0];
    const cleanText = String(top.text || '').replace(/\s+/g, ' ').trim();
    const answer = cleanText.length > 260 ? `${cleanText.slice(0, 260).trim()}...` : cleanText;

    return {
      text: answer,
      found: true,
      sources: searchResult.results.map((r) => ({
        label: r.label,
        documentId: r.documentId,
        documentName: r.documentName,
        chunkIndex: r.chunkIndex,
        page: r.page,
      })),
      toolCalls: [{ name: 'search_documents', args: { query } }],
    };
  }

  return {
    provider: 'mock',
    model: 'mock-grounded-v1',
    generateWithSearch,
  };
}

module.exports = { createMockLlm };
