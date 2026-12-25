'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createEmbedder } = require('../src/adapters/embedding');
const { cosineSimilarity } = require('../src/adapters/vector/memory');
const logger = require('../src/utils/logger');

async function main() {
  const evalPath = path.resolve(__dirname, '../tests/eval/retrieval.json');
  const raw = await fs.readFile(evalPath, 'utf8');
  const dataset = JSON.parse(raw);

  const embedder = createEmbedder();
  const docVectors = new Map();
  for (const doc of dataset.documents) {
    docVectors.set(doc.id, await embedder.embedDocument({ title: doc.title, text: doc.text }));
  }

  let hits = 0;
  let answerable = 0;
  const positiveScores = [];
  const negativeScores = [];

  for (const item of dataset.queries) {
    const qVec = await embedder.embedQuery(item.query);
    const ranked = dataset.documents
      .map((doc) => ({ id: doc.id, score: cosineSimilarity(qVec, docVectors.get(doc.id)) }))
      .sort((a, b) => b.score - a.score);

    const topScore = ranked[0] ? ranked[0].score : 0;
    if (item.expectedDocId) {
      answerable += 1;
      const top5 = ranked.slice(0, 5).map((r) => r.id);
      if (top5.includes(item.expectedDocId)) {
        hits += 1;
      }
      const match = ranked.find((r) => r.id === item.expectedDocId);
      if (match) {
        positiveScores.push(match.score);
      }
    } else {
      negativeScores.push(topScore);
    }
  }

  const hitAt5 = answerable > 0 ? hits / answerable : 0;
  const avgPos =
    positiveScores.length > 0
      ? positiveScores.reduce((a, b) => a + b, 0) / positiveScores.length
      : 0;
  const avgNeg =
    negativeScores.length > 0
      ? negativeScores.reduce((a, b) => a + b, 0) / negativeScores.length
      : 0;

  logger.info(
    {
      provider: embedder.provider,
      model: embedder.model,
      answerable,
      hits,
      hitAt5: Math.round(hitAt5 * 1000) / 1000,
      avgPositiveScore: Math.round(avgPos * 1000) / 1000,
      avgNegativeScore: Math.round(avgNeg * 1000) / 1000,
      suggestedMinScore: Math.round(((avgPos + avgNeg) / 2) * 100) / 100,
    },
    'Retrieval calibration report'
  );
}

main().catch((err) => {
  logger.error(
    { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Unknown error' } },
    'Calibration failed'
  );
  process.exit(1);
});
