'use strict';

const {
  SUPPORTED_LANGUAGES,
  MARATHI_DEVANAGARI_MARKERS,
  HINDI_DEVANAGARI_MARKERS,
  MARATHI_ROMAN_MARKERS,
  HINDI_ROMAN_MARKERS,
  MARATHI_UNIQUE_ROMAN,
  HINDI_UNIQUE_ROMAN,
  EXPLICIT_SWITCH_PATTERNS,
  SHORT_ACKS,
} = require('./markers');

const DEVANAGARI_RE = /[\u0900-\u097F]/g;
const LATIN_RE = /[A-Za-z]/g;

const mrDevSet = new Set(MARATHI_DEVANAGARI_MARKERS);
const hiDevSet = new Set(HINDI_DEVANAGARI_MARKERS);
const mrRomanSet = new Set(MARATHI_ROMAN_MARKERS);
const hiRomanSet = new Set(HINDI_ROMAN_MARKERS);
const mrUniqueRomanSet = new Set(MARATHI_UNIQUE_ROMAN);
const hiUniqueRomanSet = new Set(HINDI_UNIQUE_ROMAN);

function isSupportedLanguage(lang) {
  return typeof lang === 'string' && SUPPORTED_LANGUAGES.includes(lang);
}

function normalizeText(text) {
  return String(text || '').trim().normalize('NFC');
}

function tokenizeWords(text) {
  const cleaned = normalizeText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, ' ');
  return cleaned
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter(Boolean);
}

function detectExplicitSwitch(text) {
  const normalized = normalizeText(text);
  for (const entry of EXPLICIT_SWITCH_PATTERNS) {
    if (entry.patterns.some((re) => re.test(normalized))) {
      return entry.language;
    }
  }
  return null;
}

function countScriptChars(text) {
  const devMatches = text.match(DEVANAGARI_RE);
  const latinMatches = text.match(LATIN_RE);
  return {
    devanagari: devMatches ? devMatches.length : 0,
    latin: latinMatches ? latinMatches.length : 0,
  };
}

function scoreDevanagari(tokens) {
  let marathi = 0;
  let hindi = 0;
  for (const token of tokens) {
    if (mrDevSet.has(token)) {
      marathi += 1;
    }
    if (hiDevSet.has(token)) {
      hindi += 1;
    }
  }
  return { marathi, hindi };
}

function scoreRoman(tokens) {
  let marathi = 0;
  let hindi = 0;
  let marathiUnique = 0;
  let hindiUnique = 0;
  for (const token of tokens) {
    if (mrRomanSet.has(token)) {
      marathi += 1;
    }
    if (hiRomanSet.has(token)) {
      hindi += 1;
    }
    if (mrUniqueRomanSet.has(token)) {
      marathiUnique += 1;
    }
    if (hiUniqueRomanSet.has(token)) {
      hindiUnique += 1;
    }
  }
  return { marathi, hindi, marathiUnique, hindiUnique };
}

function isShortOrAck(tokens) {
  if (tokens.length === 0) {
    return true;
  }
  if (tokens.length < 3) {
    return true;
  }
  return tokens.every((t) => SHORT_ACKS.has(t));
}

/**
 * Pure language detector following docs/MULTILINGUAL_VOICE.md rules in order.
 * Never logs raw utterances.
 *
 * @param {{
 *   text?: string,
 *   providerLang?: string | null,
 *   current?: string,
 *   locked?: boolean,
 *   defaultLanguage?: string
 * }} input
 * @returns {{ language: string, confidence: number, reason: string }}
 */
function detect(input = {}) {
  const defaultLanguage = isSupportedLanguage(input.defaultLanguage)
    ? input.defaultLanguage
    : 'en-IN';
  const current = isSupportedLanguage(input.current) ? input.current : defaultLanguage;
  const locked = Boolean(input.locked);
  const providerLang = isSupportedLanguage(input.providerLang) ? input.providerLang : null;
  const normalized = normalizeText(input.text);
  const tokens = tokenizeWords(normalized);

  // Rule 4 (highest priority): explicit switch request wins and locks until another request
  const explicit = detectExplicitSwitch(normalized);
  if (explicit) {
    return {
      language: explicit,
      confidence: 1,
      reason: 'explicit_request',
    };
  }

  // If language is locked and there was no explicit switch request, keep current
  if (locked) {
    return {
      language: current,
      confidence: 1,
      reason: 'locked',
    };
  }

  // Rule 5: short utterances (< 3 words) or acknowledgements never switch
  if (isShortOrAck(tokens)) {
    return {
      language: current,
      confidence: 0.4,
      reason: tokens.length === 0 ? 'empty_utterance' : 'short_utterance',
    };
  }

  const scripts = countScriptChars(normalized);
  const devScores = scripts.devanagari > 0 ? scoreDevanagari(tokens) : { marathi: 0, hindi: 0 };
  const romanScores = scoreRoman(tokens);

  // Script & marker candidate (handles code-mix and corrects wrong provider codes)
  let scriptLang = null;
  let scriptConfidence = 0;
  let scriptReason = 'ambiguous';

  if (scripts.devanagari > 0) {
    if (devScores.marathi > devScores.hindi) {
      scriptLang = 'mr-IN';
      scriptConfidence = Math.min(0.95, 0.72 + (devScores.marathi - devScores.hindi) * 0.08);
      scriptReason = 'devanagari_marathi_markers';
    } else if (devScores.hindi > devScores.marathi) {
      scriptLang = 'hi-IN';
      scriptConfidence = Math.min(0.95, 0.72 + (devScores.hindi - devScores.marathi) * 0.08);
      scriptReason = 'devanagari_hindi_markers';
    } else if (devScores.marathi === 0 && devScores.hindi === 0) {
      // Devanagari without decisive markers — do NOT equate Devanagari with Hindi blindly
      scriptLang = null;
      scriptReason = 'devanagari_ambiguous';
    }
  } else if (scripts.latin > 0) {
    // Check Romanized Marathi / Hindi markers before defaulting Latin to English
    if (romanScores.marathi > romanScores.hindi && (romanScores.marathiUnique >= 1 || romanScores.marathi >= 2)) {
      scriptLang = 'mr-IN';
      scriptConfidence = Math.min(0.92, 0.7 + (romanScores.marathi - romanScores.hindi) * 0.07);
      scriptReason = 'romanized_marathi_markers';
    } else if (romanScores.hindi > romanScores.marathi && (romanScores.hindiUnique >= 1 || romanScores.hindi >= 2)) {
      scriptLang = 'hi-IN';
      scriptConfidence = Math.min(0.92, 0.7 + (romanScores.hindi - romanScores.marathi) * 0.07);
      scriptReason = 'romanized_hindi_markers';
    } else if (romanScores.marathi === 0 && romanScores.hindi === 0) {
      scriptLang = 'en-IN';
      scriptConfidence = 0.8;
      scriptReason = 'latin_script';
    }
  }

  // Rule 1: Valid provider language code is the first signal,
  // unless strong script/marker evidence directly contradicts it.
  if (providerLang) {
    const contradictsDevanagari =
      scripts.devanagari > 0 &&
      scriptLang &&
      (providerLang === 'en-IN' ||
        (scriptLang !== providerLang && Math.abs(devScores.marathi - devScores.hindi) >= 1));
    const contradictsRoman =
      scripts.devanagari === 0 &&
      scriptLang &&
      scriptLang !== providerLang &&
      (scriptLang === 'mr-IN' || scriptLang === 'hi-IN') &&
      (romanScores.marathiUnique >= 1 || romanScores.hindiUnique >= 1);

    if (contradictsDevanagari || contradictsRoman) {
      return {
        language: scriptLang,
        confidence: scriptConfidence,
        reason: `${scriptReason}_override`,
      };
    }

    return {
      language: providerLang,
      confidence: 0.9,
      reason: 'provider_lang',
    };
  }

  // Rule 2 & 3: Missing or unsupported provider code -> use script/marker signal
  if (scriptLang) {
    return {
      language: scriptLang,
      confidence: scriptConfidence,
      reason: scriptReason,
    };
  }

  // Rule 6: Still ambiguous -> keep current language
  return {
    language: current,
    confidence: 0.5,
    reason: scriptReason === 'devanagari_ambiguous' ? 'devanagari_ambiguous' : 'ambiguous_keep_current',
  };
}

module.exports = {
  detect,
  detectExplicitSwitch,
  isSupportedLanguage,
};
