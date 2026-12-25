'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createInitialState, END_REASONS, MAX_HISTORY_TURNS } = require('../../shared/conversation/state');
const { GREETINGS } = require('../../shared/conversation/messages');
const { reduce } = require('../../shared/conversation/policy');
const { runScriptedLines } = require('../../scripts/simulate');

test('fixed greetings exist in en-IN, hi-IN, and mr-IN and auto falls back to defaultLanguage', () => {
  const sEn = createInitialState({ language: 'auto', defaultLanguage: 'en-IN' });
  const rEn = reduce(sEn, { type: 'SESSION_START' });
  assert.equal(rEn.actions[0].text, GREETINGS['en-IN']);

  const sHi = createInitialState({ language: 'hi-IN' });
  assert.equal(reduce(sHi, { type: 'SESSION_START' }).actions[0].text, GREETINGS['hi-IN']);

  const sMr = createInitialState({ language: 'mr-IN' });
  assert.equal(reduce(sMr, { type: 'SESSION_START' }).actions[0].text, GREETINGS['mr-IN']);
});

test('covers every row of AI_AGENT.md behaviour table', () => {
  let state = createInitialState({
    language: 'en-IN',
    idleTimeoutSeconds: 120,
    maxSessionSeconds: 900,
  });

  // Start -> fixed greeting
  let out = reduce(state, { type: 'SESSION_START' });
  state = out.state;
  assert.equal(state.status, 'active');
  assert.equal(state.speaking, true);

  // Barge-in stops speaking and saves partial reply as interrupted
  out = reduce(state, { type: 'BARGE_IN', partialText: 'Partial greeting...' });
  state = out.state;
  assert.equal(state.speaking, false);
  assert.equal(state.interruptedReply, 'Partial greeting...');
  assert.deepEqual(out.actions.map((a) => a.type), ['STOP_SPEAKING', 'SAVE_INTERRUPTED']);

  // "stop", "थांबा", "रुको" halt speaking and keep session active
  for (const word of ['stop', 'थांबा', 'रुको']) {
    out = reduce({ ...state, speaking: true }, { type: 'USER_UTTERANCE', text: word });
    state = out.state;
    assert.equal(state.status, 'active');
    assert.equal(state.speaking, false);
    assert.deepEqual(out.actions.map((a) => a.type), ['STOP_SPEAKING', 'LISTEN']);
  }

  // "Are you human?" -> AI identity disclosure
  out = reduce(state, { type: 'USER_UTTERANCE', text: 'Are you human?' });
  state = out.state;
  assert.equal(out.actions[0].kind, 'identity');
  assert.match(out.actions[0].text, /AI assistant/i);

  // Question triggers QUERY_RAG; ASSISTANT_REPLY records last reply
  out = reduce(state, { type: 'USER_UTTERANCE', text: 'What is the fee?' });
  state = out.state;
  assert.equal(out.actions[0].type, 'QUERY_RAG');
  out = reduce(state, { type: 'ASSISTANT_REPLY', text: 'The fee is 50,000.' });
  state = out.state;

  // Repeat request rephrases previous answer
  out = reduce(state, { type: 'USER_UTTERANCE', text: 'repeat' });
  state = out.state;
  assert.equal(out.actions[0].type, 'REPHRASE');
  assert.equal(out.actions[0].text, 'The fee is 50,000.');

  // Unclear speech: asks to repeat, then after 3 suggests checking microphone
  out = reduce(state, { type: 'USER_UTTERANCE', text: '   ' });
  state = out.state;
  assert.equal(out.actions[0].kind, 'unclear');
  out = reduce(state, { type: 'USER_UTTERANCE', text: '' });
  state = out.state;
  assert.equal(out.actions[0].kind, 'unclear');
  out = reduce(state, { type: 'USER_UTTERANCE', text: '' });
  state = out.state;
  assert.equal(out.actions[0].kind, 'unclearCheckMic');

  // Search unavailable message
  out = reduce(state, { type: 'SEARCH_UNAVAILABLE' });
  state = out.state;
  assert.equal(out.actions[0].kind, 'search_unavailable');

  // Silence 15s prompts once; idle timeout ends with 'idle'
  out = reduce(state, { type: 'SILENCE_TICK', silentSeconds: 15 });
  state = out.state;
  assert.equal(out.actions[0].kind, 'silence_prompt');
  out = reduce(state, { type: 'SILENCE_TICK', silentSeconds: 20 });
  assert.equal(out.actions.length, 0);
  const idleEnd = reduce(state, { type: 'SILENCE_TICK', silentSeconds: 120 });
  assert.equal(idleEnd.state.status, 'ended');
  assert.equal(idleEnd.state.endReason, 'idle');

  // Max duration warning at 30s remaining, end at maxSessionSeconds with 'max_duration'
  out = reduce(state, { type: 'DURATION_TICK', elapsedSeconds: 870 });
  state = out.state;
  assert.equal(out.actions[0].kind, 'max_duration_warning');
  const maxEnd = reduce(state, { type: 'DURATION_TICK', elapsedSeconds: 900 });
  assert.equal(maxEnd.state.status, 'ended');
  assert.equal(maxEnd.state.endReason, 'max_duration');

  // Goodbye ends session with 'user'
  const byeEnd = reduce(state, { type: 'USER_UTTERANCE', text: 'bye' });
  assert.equal(byeEnd.state.status, 'ended');
  assert.equal(byeEnd.state.endReason, 'user');
  assert.ok(END_REASONS.includes(byeEnd.state.endReason));
});

test('history is capped at 12 turns and survives across turns', () => {
  let state = createInitialState({ language: 'en-IN' });
  state = reduce(state, { type: 'SESSION_START' }).state;

  for (let i = 0; i < 10; i += 1) {
    state = reduce(state, { type: 'USER_UTTERANCE', text: `question ${i}` }).state;
    state = reduce(state, { type: 'ASSISTANT_REPLY', text: `answer ${i}` }).state;
  }

  assert.equal(state.history.length, MAX_HISTORY_TURNS);
  assert.equal(state.history[state.history.length - 1].text, 'answer 9');
});

test('simulator starts with fixed greeting and ends with user reason on bye', () => {
  const result = runScriptedLines(['What is the fee?', 'stop', 'bye']);
  assert.equal(result.transcript[0].role, 'assistant');
  assert.equal(result.transcript[0].text, GREETINGS['en-IN']);
  assert.equal(result.state.status, 'ended');
  assert.equal(result.state.endReason, 'user');
});
