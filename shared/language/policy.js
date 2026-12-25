'use strict';

const { detect, isSupportedLanguage } = require('./detect');
const { recordLanguageUsed } = require('../conversation/state');

/**
 * Resolve the effective reply language and updated lock/history metadata for a turn.
 * Pure function; never logs raw text.
 */
function resolveTurnLanguage(state, { text, providerLang } = {}) {
  const defaultLanguage = isSupportedLanguage(state.defaultLanguage)
    ? state.defaultLanguage
    : 'en-IN';
  const current = isSupportedLanguage(state.currentLanguage)
    ? state.currentLanguage
    : isSupportedLanguage(state.language)
      ? state.language
      : defaultLanguage;
  const locked = Boolean(state.languageLocked);

  const detection = detect({
    text,
    providerLang,
    current,
    locked,
    defaultLanguage,
  });

  const nextLocked = detection.reason === 'explicit_request' ? true : locked;
  const languagesUsed = recordLanguageUsed(state.languagesUsed, detection.language);

  return {
    detection,
    statePatch: {
      currentLanguage: detection.language,
      languageLocked: nextLocked,
      languagesUsed,
    },
  };
}

module.exports = { resolveTurnLanguage };
