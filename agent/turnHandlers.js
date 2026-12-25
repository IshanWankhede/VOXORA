'use strict';

const crypto = require('node:crypto');
const { createInitialState } = require('../shared/conversation/state');
const { reduce } = require('../shared/conversation/policy');
const { resolveTurnLanguage } = require('../shared/language/policy');
const { buildSystemPrompt } = require('../shared/prompts/system');

const DISCONNECT_GRACE_MS = 30 * 1000;

function buildPhase16Instructions({ documentNames, language, history }) {
  const base = buildSystemPrompt({ documentNames, language, history });
  return [
    base,
    'Note: Document search is not connected yet in this stage. Do not invent or state document facts; politely tell the user that document search is not connected yet.',
  ].join('\n');
}

/**
 * Coordinates conversation policy, language switching/locking, TTS language updates,
 * barge-in, idle/max duration, disconnect grace period, and internal event reporting.
 * Never logs raw utterances.
 */
function createTurnController({
  sessionId,
  sessionContext,
  tts,
  webClient,
  onSpeak,
  onStopSpeaking,
  onShutdown,
  onLanguageChanged,
  defaultLanguage = 'en-IN',
  disconnectGraceMs = DISCONNECT_GRACE_MS,
  extraInstructionsFn,
}) {
  const limits = (sessionContext && sessionContext.limits) || {};
  let state = createInitialState({
    language: (sessionContext && sessionContext.language) || 'auto',
    defaultLanguage,
    idleTimeoutSeconds: limits.idleTimeoutSeconds || 120,
    maxSessionSeconds: limits.maxSessionSeconds || 900,
  });

  let disconnectTimer = null;
  let lastActivityAt = Date.now();
  const startedAt = Date.now();
  let ending = false;

  async function reportEvent(type, data) {
    if (!webClient) {
      return;
    }
    await webClient
      .request('POST', `/internal/v1/sessions/${encodeURIComponent(sessionId)}/events`, {
        eventId: `${sessionId}:${type}:${crypto.randomUUID()}`,
        type,
        data,
      })
      .catch(() => {});
  }

  function applyTtsLanguage(lang) {
    if (tts && typeof tts.updateOptions === 'function') {
      tts.updateOptions({ targetLanguageCode: lang });
    }
  }

  async function finishSession(reason) {
    if (ending) {
      return;
    }
    ending = true;
    clearDisconnectTimer();
    const res = reduce(state, { type: 'FORCE_END', reason });
    state = res.state;
    await reportEvent('ended', { reason: state.endReason });
    if (typeof onShutdown === 'function') {
      await onShutdown(state.endReason);
    }
  }

  async function executeActions(actions) {
    for (const action of actions) {
      if (action.type === 'SPEAK') {
        applyTtsLanguage(state.currentLanguage);
        if (typeof onSpeak === 'function') {
          await onSpeak(action.text, state.currentLanguage);
        }
      } else if (action.type === 'STOP_SPEAKING') {
        if (typeof onStopSpeaking === 'function') {
          await onStopSpeaking();
        }
      } else if (action.type === 'REPHRASE') {
        applyTtsLanguage(state.currentLanguage);
        if (typeof onSpeak === 'function') {
          await onSpeak(action.text, state.currentLanguage);
        }
      } else if (action.type === 'END_SESSION') {
        await finishSession(action.reason);
      }
    }
  }

  async function start() {
    applyTtsLanguage(state.currentLanguage);
    const res = reduce(state, { type: 'SESSION_START' });
    state = res.state;
    lastActivityAt = Date.now();
    await executeActions(res.actions);
    return res;
  }

  async function handleUserUtterance({ text, providerLang } = {}) {
    lastActivityAt = Date.now();
    const prevLang = state.currentLanguage;
    const langResult = resolveTurnLanguage(state, { text, providerLang });
    state = Object.freeze({ ...state, ...langResult.statePatch });

    if (state.currentLanguage !== prevLang) {
      applyTtsLanguage(state.currentLanguage);
      if (typeof onLanguageChanged === 'function') {
        await onLanguageChanged(state.currentLanguage);
      }
      await reportEvent('language_changed', { language: state.currentLanguage });
    }

    const res = reduce(state, { type: 'USER_UTTERANCE', text });
    state = res.state;
    await executeActions(res.actions);

    return {
      detection: langResult.detection,
      state,
      actions: res.actions,
    };
  }

  async function handleBargeIn(partialText) {
    lastActivityAt = Date.now();
    const res = reduce(state, { type: 'BARGE_IN', partialText });
    state = res.state;
    await executeActions(res.actions);
    return res;
  }

  async function handleAssistantReply(text) {
    applyTtsLanguage(state.currentLanguage);
    const res = reduce(state, { type: 'ASSISTANT_REPLY', text });
    state = res.state;
    return res;
  }

  async function tickTimers(now = Date.now()) {
    if (state.status === 'ended') {
      return;
    }
    const silentSeconds = Math.floor((now - lastActivityAt) / 1000);
    const silenceRes = reduce(state, { type: 'SILENCE_TICK', silentSeconds });
    state = silenceRes.state;
    await executeActions(silenceRes.actions);
    if (state.status === 'ended') {
      return;
    }

    const elapsedSeconds = Math.floor((now - startedAt) / 1000);
    const durationRes = reduce(state, { type: 'DURATION_TICK', elapsedSeconds });
    state = durationRes.state;
    await executeActions(durationRes.actions);
  }

  function clearDisconnectTimer() {
    if (disconnectTimer) {
      clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
  }

  function handleUserDisconnected() {
    clearDisconnectTimer();
    disconnectTimer = setTimeout(() => {
      finishSession('disconnect').catch(() => {});
    }, disconnectGraceMs);
    disconnectTimer.unref?.();
  }

  function handleUserReconnected() {
    clearDisconnectTimer();
    lastActivityAt = Date.now();
  }

  function getInstructions() {
    const fn = extraInstructionsFn || buildPhase16Instructions;
    return fn({
      documentNames: (sessionContext && sessionContext.documentNames) || [],
      language: state.currentLanguage,
      history: state.history,
    });
  }

  return {
    start,
    handleUserUtterance,
    handleBargeIn,
    handleAssistantReply,
    tickTimers,
    handleUserDisconnected,
    handleUserReconnected,
    finishSession,
    getInstructions,
    getState: () => state,
    hasPendingDisconnect: () => Boolean(disconnectTimer),
  };
}

module.exports = {
  createTurnController,
  buildPhase16Instructions,
  DISCONNECT_GRACE_MS,
};
