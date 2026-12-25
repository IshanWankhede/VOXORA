'use strict';

const { llm } = require('@livekit/agents');
const { z } = require('zod');
const { formatUntrustedContext } = require('../../shared/prompts/system');

const SEARCH_TIMEOUT_MS = 3000;

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Search request timed out');
      err.code = 'SEARCH_TIMEOUT';
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Create the search_documents tool scoped strictly to the session via the internal API.
 * Accepts ONLY { query, topK? }; document scope is derived server-side from the session.
 * Never treats a timeout/error as found=false.
 */
function createSearchDocumentsTool({
  sessionId,
  webClient,
  onSources,
  onUnavailable,
  timeoutMs = SEARCH_TIMEOUT_MS,
}) {
  return llm.tool({
    description:
      'Search the user-selected documents for facts relevant to the question. Always call this before answering document questions.',
    parameters: z.object({
      query: z.string().trim().min(1).max(500),
      topK: z.number().int().min(1).max(20).optional(),
    }),
    execute: async ({ query, topK }) => {
      try {
        const body = topK ? { query, topK } : { query };
        const res = await withTimeout(
          webClient.request(
            'POST',
            `/internal/v1/sessions/${encodeURIComponent(sessionId)}/search`,
            body
          ),
          timeoutMs
        );
        const data = res && res.data;
        if (!data || !data.found || !Array.isArray(data.results) || data.results.length === 0) {
          if (typeof onSources === 'function') {
            onSources([]);
          }
          return {
            found: false,
            unavailable: false,
            context: formatUntrustedContext([]),
            sources: [],
          };
        }

        const sources = data.results.map((r, i) => ({
          label: r.label || `S${i + 1}`,
          documentId: r.documentId,
          documentName: r.documentName,
          chunkIndex: r.chunkIndex,
          page: r.page,
        }));

        if (typeof onSources === 'function') {
          onSources(sources);
        }

        return {
          found: true,
          unavailable: false,
          context: formatUntrustedContext(data.results),
          sources,
        };
      } catch {
        if (typeof onUnavailable === 'function') {
          onUnavailable();
        }
        return {
          found: false,
          unavailable: true,
          message: 'Document search is temporarily unavailable. Tell the user you cannot check right now.',
          sources: [],
        };
      }
    },
  });
}

module.exports = {
  createSearchDocumentsTool,
  SEARCH_TIMEOUT_MS,
};
