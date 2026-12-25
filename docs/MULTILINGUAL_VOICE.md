# Multilingual Voice

## Provider evaluation
| Provider | en / hi / mr | Node plugin | Notes |
|---|---|---|---|
| Sarvam STT+TTS (chosen) | all three, per plugin README | `@livekit/agents-plugin-sarvam` 1.12.1 | STT `saaras:v3`, auto with `languageCode:'unknown'`; TTS `bulbul:v3` |
| Others (Deepgram, Google, ElevenLabs, OpenAI) | **not verified for all three in both directions** | some exist | check official language lists before writing an adapter |

Verified from docs: the Node plugin uses Sarvam's legacy STT API; the newer realtime WebSocket class and saaras:v4 are Python-only. Audio quality, code-mix accuracy and latency are **unverified** until PHASE_13 testing. The plugin does not itself provide the LLM.

Adapters: `createStt()`, `createTts()`, `createLlm()` in `agent/providers/`, chosen by env.

## Language detection policy
Input: transcript plus provider language code (may be missing or wrong).
1. `en-IN`, `hi-IN`, `mr-IN` from STT is the first signal.
2. Missing/other: script check. Latin → English candidate. Devanagari → score Marathi markers (आहे, काय, आणि, नाही, मला, पाहिजे, ची, चा) against Hindi markers (है, क्या, और, नहीं, मुझे, चाहिए, की).
3. Romanized text (for text tests): kay/aahe/chi/pahije → Marathi; hai/kya/ki/chahiye → Hindi.
4. Explicit request ("speak in Marathi") wins and locks until another request.
5. Switch when the new language has a clear signal in an utterance of 3+ words. Short words ("ok", "yes", "haan") never switch.
6. Still ambiguous → keep current language; initial is DEFAULT_LANGUAGE.

Code-mixing: English nouns inside Hindi/Marathi sentences do not make it English. Reply in the base language and keep those terms.

| Caller | Reply |
|---|---|
| What is the admission deadline? | English |
| Admission chi last date kay aahe? | Marathi, natural mix |
| Admission ki last date kya hai? | Hindi |

History is one conversation regardless of language. Don't translate proper nouns.

## Speech output
Set TTS `targetLanguageCode` with `updateOptions` before each reply; prefer Devanagari for Hindi/Marathi text. Test amounts, dates, phone-like numbers and acronyms in each voice.

## User language choice
| Choice | STT | Reply |
|---|---|---|
| auto | `languageCode:'unknown'` | detection policy above |
| en-IN, hi-IN, mr-IN | that code | locked to it; an explicit spoken request can change it |

**Hinglish** is not a separate STT language. It is handled as Hindi-English mix: reply in Hindi base keeping English terms. Marathi-English is treated the same with a Marathi base.

## Limitations
- Provider language codes can be wrong on short or mixed utterances.
- Automatic detection is a property of the configured provider, not of STT in general; a replacement adapter must document what it returns.
- The voice reads the script it is given; Latin-script Hindi may be mispronounced, so prompt for Devanagari.
- Source documents are not translated in advance; the LLM answers from them in the reply language.
