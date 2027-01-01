'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTurnTelemetryReport } = require('../../src/utils/telemetrySummary');

test('buildTurnTelemetryReport distinguishes unavailable (null) metrics from zero-duration measurements', () => {
  const report = buildTurnTelemetryReport([
    {
      type: 'turn_telemetry',
      data: { turnId: 't1', stage: 'rag_search', durationMs: 0, found: true, resultCount: 1 },
    },
    {
      type: 'turn_telemetry',
      data: { turnId: 't1', stage: 'llm', ttftMs: 420, durationMs: 910 },
    },
    {
      type: 'turn_telemetry',
      data: { turnId: 't2', stage: 'rag_search', durationMs: 120, found: true, resultCount: 2 },
    },
    {
      type: 'turn_telemetry',
      data: { turnId: 't2', stage: 'llm', ttftMs: 380, durationMs: 850 },
    },
  ]);

  assert.equal(report.turnCount, 2);
  assert.equal(report.turns[0].ragLatencyMs, 0);
  assert.equal(report.turns[0].bargeInCancelMs, null);
  assert.equal(report.summary.ragLatencyMs.available, true);
  assert.equal(report.summary.ragLatencyMs.minMs, 0);
  assert.equal(report.summary.ragLatencyMs.medianMs, 60);
  assert.equal(report.summary.llmTtftMs.medianMs, 400);
  assert.equal(report.summary.bargeInCancelMs.available, false);
  assert.equal(report.summary.bargeInCancelMs.medianMs, null);
});
