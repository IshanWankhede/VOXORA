'use strict';

const readline = require('node:readline');
const { createInitialState } = require('../shared/conversation/state');
const { reduce } = require('../shared/conversation/policy');

function runScriptedLines(lines, options = {}) {
  let state = createInitialState({
    language: options.language || 'en-IN',
    defaultLanguage: options.defaultLanguage || 'en-IN',
  });
  const transcript = [];

  const started = reduce(state, { type: 'SESSION_START' });
  state = started.state;
  for (const action of started.actions) {
    if (action.type === 'SPEAK') {
      transcript.push({ role: 'assistant', text: action.text, kind: action.kind });
    }
  }
  state = reduce(state, { type: 'SPEAKING_FINISHED' }).state;

  for (const raw of lines) {
    if (state.status === 'ended') {
      break;
    }
    const line = String(raw || '').trim();
    if (line === '/silence15') {
      const res = reduce(state, { type: 'SILENCE_TICK', silentSeconds: 15 });
      state = res.state;
      res.actions.forEach((a) => {
        if (a.type === 'SPEAK') {
          transcript.push({ role: 'assistant', text: a.text, kind: a.kind });
        }
      });
      continue;
    }
    if (line === '/idle') {
      const res = reduce(state, { type: 'SILENCE_TICK', silentSeconds: state.idleTimeoutSeconds });
      state = res.state;
      res.actions.forEach((a) => {
        if (a.type === 'SPEAK') {
          transcript.push({ role: 'assistant', text: a.text, kind: a.kind });
        }
      });
      continue;
    }

    transcript.push({ role: 'user', text: line });
    const res = reduce(state, { type: 'USER_UTTERANCE', text: line });
    state = res.state;

    for (const action of res.actions) {
      if (action.type === 'SPEAK') {
        transcript.push({ role: 'assistant', text: action.text, kind: action.kind });
      } else if (action.type === 'QUERY_RAG') {
        const reply = `[simulated RAG reply for: ${action.query}]`;
        const ans = reduce(state, { type: 'ASSISTANT_REPLY', text: reply });
        state = ans.state;
        transcript.push({ role: 'assistant', text: reply, kind: 'answer' });
      } else if (action.type === 'REPHRASE') {
        transcript.push({ role: 'assistant', text: action.text, kind: 'rephrase' });
      } else if (action.type === 'LISTEN') {
        transcript.push({ role: 'system', text: '[stopped speaking; listening]' });
      }
    }
  }

  return { state, transcript };
}

async function runInteractive() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let state = createInitialState({ language: process.argv[2] || 'en-IN' });

  const started = reduce(state, { type: 'SESSION_START' });
  state = started.state;
  process.stdout.write(`AI: ${started.actions[0].text}\n`);
  state = reduce(state, { type: 'SPEAKING_FINISHED' }).state;

  for await (const line of rl) {
    const trimmed = line.trim();
    const res = reduce(state, { type: 'USER_UTTERANCE', text: trimmed });
    state = res.state;
    for (const action of res.actions) {
      if (action.type === 'SPEAK') {
        process.stdout.write(`AI: ${action.text}\n`);
      } else if (action.type === 'QUERY_RAG') {
        const reply = `[simulated RAG reply for: ${action.query}]`;
        state = reduce(state, { type: 'ASSISTANT_REPLY', text: reply }).state;
        process.stdout.write(`AI: ${reply}\n`);
      } else if (action.type === 'REPHRASE') {
        process.stdout.write(`AI (repeat): ${action.text}\n`);
      } else if (action.type === 'LISTEN') {
        process.stdout.write('[stopped speaking; still in session]\n');
      }
    }
    if (state.status === 'ended') {
      process.stdout.write(`[session ended: ${state.endReason}]\n`);
      rl.close();
      break;
    }
  }
}

if (require.main === module) {
  if (process.argv.includes('--demo')) {
    const demo = runScriptedLines([
      'What is the fee?',
      'stop',
      'repeat',
      'Are you human?',
      'bye',
    ]);
    for (const entry of demo.transcript) {
      process.stdout.write(`${entry.role.toUpperCase()}: ${entry.text}\n`);
    }
    process.stdout.write(`END_REASON: ${demo.state.endReason}\n`);
  } else {
    runInteractive().catch(() => process.exit(1));
  }
}

module.exports = { runScriptedLines };
