'use strict';

const google = require('@livekit/agents-plugin-google');
const { env } = require('../../src/config/env');

/**
 * Create Google Gemini LLM adapter for LiveKit AgentSession.
 */
function createGeminiAgentLlm(options = {}) {
  const apiKey = options.apiKey || env.GEMINI_API_KEY;
  const model = options.model || env.GEMINI_LLM_MODEL;

  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required when LLM_PROVIDER is gemini');
  }
  if (!model) {
    throw new Error('GEMINI_LLM_MODEL is required when LLM_PROVIDER is gemini');
  }

  return new google.LLM({
    apiKey,
    model,
    temperature: typeof options.temperature === 'number' ? options.temperature : 0.2,
  });
}

module.exports = {
  createGeminiAgentLlm,
};
