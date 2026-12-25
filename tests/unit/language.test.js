'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dataset = require('../eval/language.json');
const { detect } = require('../../shared/language/detect');
const { resolveTurnLanguage } = require('../../shared/language/policy');
const { createInitialState } = require('../../shared/conversation/state');
const { buildSystemPrompt } = require('../../shared/prompts/system');

test('dataset has at least 90 labelled utterances', () => {
  assert.ok(dataset.length >= 90, `Expected >= 90 utterances, got ${dataset.length}`);
});

test('all dataset rows pass and held-out third achieves >= 0.90 accuracy', () => {
  let totalCorrect = 0;
  let holdoutTotal = 0;
  let holdoutCorrect = 0;
  const failures = [];

  for (const row of dataset) {
    const result = detect({
      text: row.text,
      providerLang: row.providerLang,
      current: row.current,
      locked: row.locked,
    });

    assert.ok(['en-IN', 'hi-IN', 'mr-IN'].includes(result.language));
    assert.equal(typeof result.confidence, 'number');
    assert.equal(typeof result.reason, 'string');

    const ok = result.language === row.expected;
    if (ok) {
      totalCorrect += 1;
    } else {
      failures.push({ id: row.id, expected: row.expected, got: result.language, reason: result.reason });
    }

    if (row.split === 'holdout') {
      holdoutTotal += 1;
      if (ok) {
        holdoutCorrect += 1;
      }
    }
  }

  const holdoutAccuracy = holdoutCorrect / holdoutTotal;
  assert.ok(
    holdoutAccuracy >= 0.9,
    `Holdout accuracy ${holdoutAccuracy.toFixed(3)} < 0.90; failures: ${JSON.stringify(failures)}`
  );
  assert.equal(
    totalCorrect,
    dataset.length,
    `Dataset mismatches: ${JSON.stringify(failures)}`
  );
});

test('short words and acknowledgements never switch language', () => {
  for (const word of ['ok', 'yes', 'haan', 'हो', 'ठीक']) {
    const res = detect({
      text: word,
      providerLang: 'hi-IN',
      current: 'mr-IN',
      locked: false,
    });
    assert.equal(res.language, 'mr-IN');
    assert.equal(res.reason, 'short_utterance');
  }
});

test('code-mixed utterances keep base language despite English nouns', () => {
  const mr = detect({
    text: 'Admission chi last date kay aahe?',
    providerLang: 'en-IN',
    current: 'en-IN',
    locked: false,
  });
  assert.equal(mr.language, 'mr-IN');

  const hi = detect({
    text: 'Admission ki last date kya hai?',
    providerLang: 'en-IN',
    current: 'en-IN',
    locked: false,
  });
  assert.equal(hi.language, 'hi-IN');
});

test('ambiguous Devanagari without markers does not blindly switch to Hindi', () => {
  const res = detect({
    text: 'प्रवेश प्रक्रिया २०२६',
    providerLang: null,
    current: 'mr-IN',
    locked: false,
  });
  assert.equal(res.language, 'mr-IN');
  assert.equal(res.reason, 'devanagari_ambiguous');
});

test('explicit switch overrides lock and tracks languagesUsed in state', () => {
  const state = createInitialState({ language: 'auto', defaultLanguage: 'en-IN' });
  const switched = resolveTurnLanguage(state, {
    text: 'Please speak in Marathi',
    providerLang: 'en-IN',
  });
  assert.equal(switched.detection.language, 'mr-IN');
  assert.equal(switched.detection.reason, 'explicit_request');
  assert.equal(switched.statePatch.languageLocked, true);
  assert.deepEqual(switched.statePatch.languagesUsed, ['en-IN', 'mr-IN']);

  const nextState = { ...state, ...switched.statePatch };
  const stayed = resolveTurnLanguage(nextState, {
    text: 'What is the tuition fee?',
    providerLang: 'en-IN',
  });
  assert.equal(stayed.detection.language, 'mr-IN');
  assert.equal(stayed.detection.reason, 'locked');
});

test('system prompt instructs Devanagari script for Hindi and Marathi', () => {
  const hiPrompt = buildSystemPrompt({ documentNames: ['fees.pdf'], language: 'hi-IN' });
  const mrPrompt = buildSystemPrompt({ documentNames: ['fees.pdf'], language: 'mr-IN' });
  assert.match(hiPrompt, /Devanagari/);
  assert.match(mrPrompt, /Devanagari/);
});
