'use strict';

const STOP_PATTERNS = [
  /^\s*stop\s*[.!?।]*\s*$/i,
  /^\s*wait\s*[.!?।]*\s*$/i,
  /^\s*hold on\s*[.!?।]*\s*$/i,
  /^\s*रुको\s*[.!?।]*\s*$/u,
  /^\s*रुकिए\s*[.!?।]*\s*$/u,
  /^\s*थांबा\s*[.!?।]*\s*$/u,
];

const GOODBYE_PATTERNS = [
  /\b(bye|goodbye|end the session|end session|quit|exit|stop the session)\b/i,
  /(अलविदा|सत्र समाप्त|बाय)/u,
  /(सत्र बंद|निरोप)/u,
];

const REPEAT_PATTERNS = [
  /\b(repeat|say that again|pardon|come again)\b/i,
  /(दोहरा|फिर से बता|वापस बता)/u,
  /(पुन्हा सांगा|परत सांगा)/u,
];

const IDENTITY_PATTERNS = [
  /\b(are you (a )?human|are you (a )?real person|who are you|are you an ai)\b/i,
  /(क्या आप इंसान हैं|तुम इंसान हो|आप कौन हैं)/u,
  /(तुम्ही माणूस आहात का|तुम्ही कोण आहात)/u,
];

function classifyIntent(text) {
  const normalized = String(text || '').trim().normalize('NFC');
  if (!normalized) {
    return 'unclear';
  }
  if (GOODBYE_PATTERNS.some((re) => re.test(normalized))) {
    return 'goodbye';
  }
  if (STOP_PATTERNS.some((re) => re.test(normalized))) {
    return 'stop';
  }
  if (IDENTITY_PATTERNS.some((re) => re.test(normalized))) {
    return 'identity';
  }
  if (REPEAT_PATTERNS.some((re) => re.test(normalized))) {
    return 'repeat';
  }
  return 'question';
}

module.exports = { classifyIntent };
