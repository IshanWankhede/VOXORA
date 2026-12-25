'use strict';

const sarvam = require('@livekit/agents-plugin-sarvam');
const { env } = require('../../src/config/env');

const SARVAM_TTS_MODEL = 'bulbul:v3';

/**
 * Create Sarvam AI TTS (`bulbul:v3`) with targetLanguageCode.
 */
function createSarvamTts(options = {}) {
  const apiKey = options.apiKey || env.SARVAM_API_KEY;
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is required when TTS_PROVIDER is sarvam');
  }

  const targetLanguageCode =
    options.targetLanguageCode ||
    (options.language && options.language !== 'auto' ? options.language : env.DEFAULT_LANGUAGE);

  return new sarvam.TTS({
    apiKey,
    model: SARVAM_TTS_MODEL,
    targetLanguageCode,
    speaker: options.speaker || 'shubh',
    streaming: typeof options.streaming === 'boolean' ? options.streaming : true,
  });
}

module.exports = {
  createSarvamTts,
  SARVAM_TTS_MODEL,
};
