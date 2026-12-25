'use strict';

const sarvam = require('@livekit/agents-plugin-sarvam');
const { env } = require('../../src/config/env');

const SARVAM_STT_MODEL = 'saaras:v3';

/**
 * Create Sarvam AI STT (`saaras:v3`).
 * When session language is 'auto' (or omitted), uses languageCode: 'unknown'.
 */
function createSarvamStt(options = {}) {
  const apiKey = options.apiKey || env.SARVAM_API_KEY;
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is required when STT_PROVIDER is sarvam');
  }

  const requestedLanguage = options.language;
  const languageCode =
    !requestedLanguage || requestedLanguage === 'auto' ? 'unknown' : requestedLanguage;

  return new sarvam.STT({
    apiKey,
    model: SARVAM_STT_MODEL,
    languageCode,
    streaming: typeof options.streaming === 'boolean' ? options.streaming : true,
  });
}

module.exports = {
  createSarvamStt,
  SARVAM_STT_MODEL,
};
