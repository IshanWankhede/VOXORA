'use strict';

(function initCharacterStateManager() {
  const STATES = Object.freeze({
    INITIALIZING: 'initializing',
    CONNECTING: 'connecting',
    IDLE: 'idle',
    LISTENING: 'listening',
    USER_SPEAKING: 'user_speaking',
    THINKING: 'thinking',
    SPEAKING: 'speaking',
    INTERRUPTED: 'interrupted',
    RECONNECTING: 'reconnecting',
    ERROR: 'error',
    ENDED: 'ended',
  });

  const STATE_LABELS = Object.freeze({
    initializing: 'Initializing',
    connecting: 'Connecting',
    idle: 'Ready',
    listening: 'Listening',
    user_speaking: 'Listening to you',
    thinking: 'Thinking',
    speaking: 'Speaking',
    interrupted: 'Listening',
    reconnecting: 'Reconnecting',
    error: 'Connection issue',
    ended: 'Session ended',
  });

  const VALID_STATES = new Set(Object.values(STATES));

  function createCharacterStateManager(initialState = STATES.IDLE) {
    let current = VALID_STATES.has(initialState) ? initialState : STATES.IDLE;
    let previous = current;
    let changedAt = performance.now();
    const listeners = new Set();

    function notify() {
      const payload = {
        state: current,
        previous,
        label: STATE_LABELS[current] || current,
        changedAt,
      };
      listeners.forEach((fn) => {
        try {
          fn(payload);
        } catch {
          // Listener errors must not break state transitions
        }
      });
    }

    function setState(nextState) {
      const normalized = VALID_STATES.has(nextState) ? nextState : STATES.IDLE;
      if (normalized === current) {
        return false;
      }
      previous = current;
      current = normalized;
      changedAt = performance.now();
      notify();
      return true;
    }

    return {
      STATES,
      STATE_LABELS,
      getState: () => current,
      getPreviousState: () => previous,
      getLabel: () => STATE_LABELS[current] || current,
      getElapsedMs: () => performance.now() - changedAt,
      setState,
      subscribe(fn) {
        if (typeof fn === 'function') {
          listeners.add(fn);
        }
        return () => listeners.delete(fn);
      },
    };
  }

  window.DocuCallCharacterStateManager = {
    STATES,
    STATE_LABELS,
    createCharacterStateManager,
  };
})();
