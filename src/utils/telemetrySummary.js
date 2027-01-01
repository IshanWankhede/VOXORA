'use strict';

function toNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function median(values) {
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function summarizeMetric(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) {
    return { available: false, count: 0, minMs: null, medianMs: null, maxMs: null };
  }
  return {
    available: true,
    count: nums.length,
    minMs: Math.min(...nums),
    medianMs: median(nums),
    maxMs: Math.max(...nums),
  };
}

/**
 * Build a per-turn and aggregate performance analysis report from SessionEvent records.
 * Unavailable metrics remain `null` (never coerced to 0).
 */
function buildTurnTelemetryReport(events = []) {
  const turnsById = new Map();

  for (const ev of events) {
    if (!ev || ev.type !== 'turn_telemetry' || !ev.data || typeof ev.data.turnId !== 'string') {
      continue;
    }
    const { turnId, stage } = ev.data;
    if (!turnsById.has(turnId)) {
      turnsById.set(turnId, {
        turnId,
        sttLatencyMs: null,
        eouDelayMs: null,
        transcriptionDelayMs: null,
        ragLatencyMs: null,
        llmTtftMs: null,
        llmCompletionMs: null,
        ttsTtfbMs: null,
        ttsDurationMs: null,
        speechEndToFirstAudioMs: null,
        totalTurnDurationMs: null,
        bargeInCancelMs: null,
        interrupted: false,
      });
    }
    const t = turnsById.get(turnId);
    const d = ev.data;

    if (stage === 'stt_final') {
      if (toNum(d.durationMs) !== null) t.sttLatencyMs = d.durationMs;
    } else if (stage === 'eou') {
      if (toNum(d.endOfUtteranceDelayMs) !== null) t.eouDelayMs = d.endOfUtteranceDelayMs;
      if (toNum(d.transcriptionDelayMs) !== null) t.transcriptionDelayMs = d.transcriptionDelayMs;
    } else if (stage === 'rag_search') {
      if (toNum(d.durationMs) !== null) t.ragLatencyMs = d.durationMs;
    } else if (stage === 'llm') {
      if (toNum(d.ttftMs) !== null) t.llmTtftMs = d.ttftMs;
      if (toNum(d.durationMs) !== null) t.llmCompletionMs = d.durationMs;
    } else if (stage === 'tts') {
      if (toNum(d.ttfbMs) !== null) t.ttsTtfbMs = d.ttfbMs;
      if (toNum(d.durationMs) !== null) t.ttsDurationMs = d.durationMs;
    } else if (stage === 'first_audio_speaking') {
      if (toNum(d.speechEndToSpeakingMs) !== null) t.speechEndToFirstAudioMs = d.speechEndToSpeakingMs;
    } else if (stage === 'turn_complete') {
      if (toNum(d.durationMs) !== null) t.totalTurnDurationMs = d.durationMs;
      if (d.interrupted === true) t.interrupted = true;
    } else if (stage === 'barge_in') {
      if (toNum(d.bargeInCancelMs) !== null) t.bargeInCancelMs = d.bargeInCancelMs;
      t.interrupted = true;
    }
  }

  const turns = Array.from(turnsById.values());
  return {
    turnCount: turns.length,
    turns,
    summary: {
      sttLatencyMs: summarizeMetric(turns.map((t) => t.sttLatencyMs)),
      eouDelayMs: summarizeMetric(turns.map((t) => t.eouDelayMs)),
      transcriptionDelayMs: summarizeMetric(turns.map((t) => t.transcriptionDelayMs)),
      ragLatencyMs: summarizeMetric(turns.map((t) => t.ragLatencyMs)),
      llmTtftMs: summarizeMetric(turns.map((t) => t.llmTtftMs)),
      llmCompletionMs: summarizeMetric(turns.map((t) => t.llmCompletionMs)),
      ttsTtfbMs: summarizeMetric(turns.map((t) => t.ttsTtfbMs)),
      ttsDurationMs: summarizeMetric(turns.map((t) => t.ttsDurationMs)),
      speechEndToFirstAudioMs: summarizeMetric(turns.map((t) => t.speechEndToFirstAudioMs)),
      totalTurnDurationMs: summarizeMetric(turns.map((t) => t.totalTurnDurationMs)),
      bargeInCancelMs: summarizeMetric(turns.map((t) => t.bargeInCancelMs)),
    },
  };
}

module.exports = {
  buildTurnTelemetryReport,
  summarizeMetric,
};
