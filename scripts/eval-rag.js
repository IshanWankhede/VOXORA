'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createEmbedder } = require('../src/adapters/embedding');
const { createLlm } = require('../src/adapters/llm');
const { cosineSimilarity } = require('../src/adapters/vector/memory');
const { findUnverifiedNumbers, getUnavailableMessage } = require('../shared/prompts/system');
const logger = require('../src/utils/logger');

async function main() {
  const evalPath = path.resolve(__dirname, '../tests/eval/rag.json');
  const dataset = JSON.parse(await fs.readFile(evalPath, 'utf8'));

  const embedder = createEmbedder();
  const llm = createLlm();
  const minScore = embedder.provider === 'mock' ? 0.25 : 0.65;

  const docVectors = new Map();
  for (const doc of dataset.documents) {
    docVectors.set(doc.id, await embedder.embedDocument({ title: doc.title, text: doc.text }));
  }

  let answerable = 0;
  let hits = 0;
  let unanswerable = 0;
  let correctRefusals = 0;
  let numberViolations = 0;

  for (const item of dataset.cases) {
    const qVec = await embedder.embedQuery(item.query);
    const ranked = dataset.documents
      .map((doc) => ({
        documentId: doc.id,
        documentName: doc.title,
        page: 1,
        chunkIndex: 0,
        text: doc.text,
        score: cosineSimilarity(qVec, docVectors.get(doc.id)),
      }))
      .filter((r) => r.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((r, i) => ({ ...r, label: `S${i + 1}` }));

    const result = await llm.generateWithSearch({
      query: item.query,
      language: item.language || 'en-IN',
      documentNames: dataset.documents.map((d) => d.title),
      searchFn: async () => ({
        found: ranked.length > 0,
        results: ranked,
      }),
    });

    const contextText = ranked.map((r) => r.text).join('\n');
    const unverified = findUnverifiedNumbers(result.text, contextText);
    if (unverified.length > 0) {
      numberViolations += 1;
    }

    if (item.expectedFound) {
      answerable += 1;
      const topIds = ranked.map((r) => r.documentId);
      if (result.found && item.expectedDocId && topIds.includes(item.expectedDocId)) {
        hits += 1;
      }
    } else {
      unanswerable += 1;
      const unavailable = getUnavailableMessage(item.language || 'en-IN');
      if (!result.found || result.text === unavailable) {
        correctRefusals += 1;
      }
    }
  }

  logger.info(
    {
      embeddingProvider: embedder.provider,
      llmProvider: llm.provider,
      totalCases: dataset.cases.length,
      answerable,
      hitAt5: answerable > 0 ? Math.round((hits / answerable) * 1000) / 1000 : 0,
      unanswerable,
      refusalAccuracy:
        unanswerable > 0 ? Math.round((correctRefusals / unanswerable) * 1000) / 1000 : 0,
      numberViolations,
    },
    'RAG evaluation report'
  );
}

main().catch((err) => {
  logger.error(
    { err: { name: err && err.name ? err.name : 'Error', message: err && err.message ? err.message : 'Unknown error' } },
    'RAG evaluation failed'
  );
  process.exit(1);
});
