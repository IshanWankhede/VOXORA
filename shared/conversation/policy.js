'use strict';

const { getGreeting, getMessage } = require('./messages');
const { classifyIntent } = require('./intents');
const { appendHistory, END_REASONS } = require('./state');

const SILENCE_PROMPT_SECONDS = 15;
const MAX_DURATION_WARNING_SECONDS = 30;
const MAX_UNCLEAR_BEFORE_MIC_HINT = 3;

function assertValidEndReason(reason) {
  return END_REASONS.includes(reason) ? reason : 'error';
}

/**
 * Pure conversation policy transition: (state, event) -> { state, actions }.
 * Audio/transport independent.
 */
function reduce(state, event) {
  if (!event || !event.type) {
    return { state, actions: [] };
  }

  if (state.status === 'ended') {
    return { state, actions: [] };
  }

  const lang = state.language;
  const defaultLang = state.defaultLanguage;

  switch (event.type) {
    case 'SESSION_START': {
      const greeting = getGreeting(lang, defaultLang);
      const nextState = Object.freeze({
        ...state,
        status: 'active',
        speaking: true,
        lastAssistantReply: greeting,
        history: appendHistory(state.history, { role: 'assistant', text: greeting }),
      });
      return {
        state: nextState,
        actions: [{ type: 'SPEAK', text: greeting, kind: 'greeting' }],
      };
    }

    case 'SPEAKING_FINISHED': {
      return {
        state: Object.freeze({ ...state, speaking: false }),
        actions: [],
      };
    }

    case 'BARGE_IN': {
      if (!state.speaking) {
        return { state, actions: [] };
      }
      const partial = typeof event.partialText === 'string' ? event.partialText : state.lastAssistantReply;
      const nextState = Object.freeze({
        ...state,
        speaking: false,
        interruptedReply: partial || null,
      });
      return {
        state: nextState,
        actions: [
          { type: 'STOP_SPEAKING' },
          { type: 'SAVE_INTERRUPTED', text: partial || '' },
        ],
      };
    }

    case 'USER_UTTERANCE': {
      const text = String(event.text || '').trim();
      const intent = classifyIntent(text);
      const resetState = {
        ...state,
        silencePrompted: false,
      };

      if (intent === 'unclear') {
        const nextUnclear = (state.unclearCount || 0) + 1;
        const msgKey = nextUnclear >= MAX_UNCLEAR_BEFORE_MIC_HINT ? 'unclearCheckMic' : 'unclear';
        const reply = getMessage(msgKey, lang, defaultLang);
        return {
          state: Object.freeze({
            ...resetState,
            unclearCount: nextUnclear,
            speaking: true,
            lastAssistantReply: reply,
          }),
          actions: [{ type: 'SPEAK', text: reply, kind: msgKey }],
        };
      }

      if (intent === 'stop') {
        const partial = state.speaking ? state.lastAssistantReply : null;
        return {
          state: Object.freeze({
            ...resetState,
            unclearCount: 0,
            speaking: false,
            interruptedReply: partial,
          }),
          actions: [{ type: 'STOP_SPEAKING' }, { type: 'LISTEN' }],
        };
      }

      if (intent === 'goodbye') {
        const reply = getMessage('goodbye', lang, defaultLang);
        return {
          state: Object.freeze({
            ...resetState,
            unclearCount: 0,
            speaking: false,
            status: 'ended',
            endReason: 'user',
            history: appendHistory(state.history, { role: 'user', text }),
          }),
          actions: [
            { type: 'SPEAK', text: reply, kind: 'goodbye' },
            { type: 'END_SESSION', reason: 'user' },
          ],
        };
      }

      if (intent === 'identity') {
        const reply = getMessage('notHuman', lang, defaultLang);
        return {
          state: Object.freeze({
            ...resetState,
            unclearCount: 0,
            speaking: true,
            lastAssistantReply: reply,
            history: appendHistory(
              appendHistory(state.history, { role: 'user', text }),
              { role: 'assistant', text: reply }
            ),
          }),
          actions: [{ type: 'SPEAK', text: reply, kind: 'identity' }],
        };
      }

      if (intent === 'repeat') {
        if (!state.lastAssistantReply) {
          const reply = getMessage('nothingToRepeat', lang, defaultLang);
          return {
            state: Object.freeze({
              ...resetState,
              unclearCount: 0,
              speaking: true,
              lastAssistantReply: reply,
            }),
            actions: [{ type: 'SPEAK', text: reply, kind: 'repeat' }],
          };
        }
        return {
          state: Object.freeze({
            ...resetState,
            unclearCount: 0,
            speaking: true,
          }),
          actions: [{ type: 'REPHRASE', text: state.lastAssistantReply }],
        };
      }

      return {
        state: Object.freeze({
          ...resetState,
          unclearCount: 0,
          history: appendHistory(state.history, { role: 'user', text }),
        }),
        actions: [{ type: 'QUERY_RAG', query: text, history: state.history }],
      };
    }

    case 'ASSISTANT_REPLY': {
      const reply = String(event.text || '');
      return {
        state: Object.freeze({
          ...state,
          speaking: true,
          lastAssistantReply: reply,
          history: appendHistory(state.history, { role: 'assistant', text: reply }),
        }),
        actions: [{ type: 'SPEAK', text: reply, kind: 'answer' }],
      };
    }

    case 'SEARCH_UNAVAILABLE': {
      const reply = getMessage('searchUnavailable', lang, defaultLang);
      return {
        state: Object.freeze({
          ...state,
          speaking: true,
          lastAssistantReply: reply,
        }),
        actions: [{ type: 'SPEAK', text: reply, kind: 'search_unavailable' }],
      };
    }

    case 'SILENCE_TICK': {
      const silentSeconds = Number(event.silentSeconds) || 0;
      if (silentSeconds >= state.idleTimeoutSeconds) {
        const reply = getMessage('idleGoodbye', lang, defaultLang);
        return {
          state: Object.freeze({
            ...state,
            status: 'ended',
            speaking: false,
            endReason: 'idle',
          }),
          actions: [
            { type: 'SPEAK', text: reply, kind: 'idle_goodbye' },
            { type: 'END_SESSION', reason: 'idle' },
          ],
        };
      }

      if (silentSeconds >= SILENCE_PROMPT_SECONDS && !state.silencePrompted) {
        const reply = getMessage('silencePrompt', lang, defaultLang);
        return {
          state: Object.freeze({
            ...state,
            silencePrompted: true,
            speaking: true,
            lastAssistantReply: reply,
          }),
          actions: [{ type: 'SPEAK', text: reply, kind: 'silence_prompt' }],
        };
      }

      return { state, actions: [] };
    }

    case 'DURATION_TICK': {
      const elapsedSeconds = Number(event.elapsedSeconds) || 0;
      if (elapsedSeconds >= state.maxSessionSeconds) {
        const reply = getMessage('maxDurationGoodbye', lang, defaultLang);
        return {
          state: Object.freeze({
            ...state,
            status: 'ended',
            speaking: false,
            endReason: 'max_duration',
          }),
          actions: [
            { type: 'SPEAK', text: reply, kind: 'max_duration_goodbye' },
            { type: 'END_SESSION', reason: 'max_duration' },
          ],
        };
      }

      const remaining = state.maxSessionSeconds - elapsedSeconds;
      if (remaining <= MAX_DURATION_WARNING_SECONDS && !state.maxDurationWarned) {
        const reply = getMessage('maxDurationWarning', lang, defaultLang);
        return {
          state: Object.freeze({
            ...state,
            maxDurationWarned: true,
            speaking: true,
          }),
          actions: [{ type: 'SPEAK', text: reply, kind: 'max_duration_warning' }],
        };
      }

      return { state, actions: [] };
    }

    case 'FORCE_END': {
      const reason = assertValidEndReason(event.reason);
      return {
        state: Object.freeze({
          ...state,
          status: 'ended',
          speaking: false,
          endReason: reason,
        }),
        actions: [{ type: 'END_SESSION', reason }],
      };
    }

    default:
      return { state, actions: [] };
  }
}

module.exports = {
  reduce,
  SILENCE_PROMPT_SECONDS,
  MAX_DURATION_WARNING_SECONDS,
  MAX_UNCLEAR_BEFORE_MIC_HINT,
};
