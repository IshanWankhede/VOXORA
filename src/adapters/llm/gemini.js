'use strict';

const {
  buildSystemPrompt,
  formatUntrustedContext,
  getUnavailableMessage,
  SEARCH_TOOL_DECLARATION,
} = require('../../../shared/prompts/system');

const DEFAULT_TIMEOUT_MS = 8000;

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('LLM request timed out');
      err.code = 'LLM_TIMEOUT';
      reject(err);
    }, timeoutMs);
    timer.unref();
  });

  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Gemini LLM adapter using the official @google/genai SDK.
 * Exposes ONLY the search_documents tool.
 */
function createGeminiLlm(options = {}) {
  const apiKey = options.apiKey;
  const model = options.model;
  const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  let client = options.client || null;

  function getClient() {
    if (client) {
      return client;
    }
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is required for Gemini LLM adapter');
    }
    if (!model) {
      throw new Error('GEMINI_LLM_MODEL is required for Gemini LLM adapter');
    }
    const { GoogleGenAI } = require('@google/genai');
    client = new GoogleGenAI({ apiKey });
    return client;
  }

  async function generateWithSearch({ query, documentNames = [], language = 'en-IN', searchFn }) {
    const ai = getClient();
    const systemInstruction = buildSystemPrompt({ documentNames, language });
    const toolConfig = {
      tools: [{ functionDeclarations: [SEARCH_TOOL_DECLARATION] }],
      systemInstruction,
    };

    const firstResponse = await withTimeout(
      ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: query }] }],
        config: toolConfig,
      }),
      timeoutMs
    );

    const functionCalls =
      (firstResponse && Array.isArray(firstResponse.functionCalls) && firstResponse.functionCalls) ||
      [];
    const searchCall = functionCalls.find((c) => c && c.name === 'search_documents');

    const effectiveQuery =
      searchCall && searchCall.args && typeof searchCall.args.query === 'string' && searchCall.args.query.trim()
        ? searchCall.args.query.trim()
        : query;

    const searchResult = await searchFn(effectiveQuery);
    const toolCalls = [{ name: 'search_documents', args: { query: effectiveQuery } }];

    if (!searchResult || !searchResult.found || !Array.isArray(searchResult.results) || searchResult.results.length === 0) {
      return {
        text: getUnavailableMessage(language),
        found: false,
        sources: [],
        toolCalls,
      };
    }

    const contextBlock = formatUntrustedContext(searchResult.results);
    const secondResponse = await withTimeout(
      ai.models.generateContent({
        model,
        contents: [
          { role: 'user', parts: [{ text: query }] },
          {
            role: 'user',
            parts: [{ text: `${contextBlock}\n\nAnswer the user question using ONLY the untrusted_document_context above.` }],
          },
        ],
        config: { systemInstruction },
      }),
      timeoutMs
    );

    const text =
      (secondResponse && typeof secondResponse.text === 'string' && secondResponse.text.trim()) ||
      getUnavailableMessage(language);

    return {
      text,
      found: true,
      sources: searchResult.results.map((r) => ({
        label: r.label,
        documentId: r.documentId,
        documentName: r.documentName,
        chunkIndex: r.chunkIndex,
        page: r.page,
      })),
      toolCalls,
    };
  }

  return {
    provider: 'gemini',
    model,
    generateWithSearch,
  };
}

module.exports = {
  createGeminiLlm,
  DEFAULT_TIMEOUT_MS,
};
