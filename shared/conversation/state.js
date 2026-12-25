'use strict';

const MAX_HISTORY_TURNS = 12;

const END_REASONS = Object.freeze([
  'user',
  'agent',
  'idle',
  'max_duration',
  'disconnect',
  'error',
  'expired',
]);

const VALID_LANGUAGES = Object.freeze(['en-IN', 'hi-IN', 'mr-IN']);

function recordLanguageUsed(existing, language) {
  const list = Array.isArray(existing) ? existing : [];
  if (!VALID_LANGUAGES.includes(language) || list.includes(language)) {
    return list;
  }
  return [...list, language];
}

function createInitialState(options = {}) {
  const requested = options.language || 'auto';
  const defaultLanguage = VALID_LANGUAGES.includes(options.defaultLanguage)
    ? options.defaultLanguage
    : 'en-IN';
  const isFixed = VALID_LANGUAGES.includes(requested);
  const currentLanguage = isFixed ? requested : defaultLanguage;

  return Object.freeze({
    status: 'pending', // pending | active | ended
    speaking: false,
    language: requested,
    defaultLanguage,
    currentLanguage,
    languageLocked: Boolean(options.languageLocked ?? isFixed),
    languagesUsed: recordLanguageUsed([], currentLanguage),
    idleTimeoutSeconds: options.idleTimeoutSeconds || 120,
    maxSessionSeconds: options.maxSessionSeconds || 900,
    history: [],
    lastAssistantReply: null,
    silencePrompted: false,
    unclearCount: 0,
    maxDurationWarned: false,
    endReason: null,
    interruptedReply: null,
  });
}

function appendHistory(history, entry) {
  const next = [...(Array.isArray(history) ? history : []), entry];
  if (next.length > MAX_HISTORY_TURNS) {
    return next.slice(next.length - MAX_HISTORY_TURNS);
  }
  return next;
}

module.exports = {
  createInitialState,
  appendHistory,
  recordLanguageUsed,
  MAX_HISTORY_TURNS,
  END_REASONS,
  VALID_LANGUAGES,
};
