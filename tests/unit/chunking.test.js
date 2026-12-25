'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { chunkText, splitSentences, HARD_MAX_CHARS } = require('../../src/services/chunking');
const { createMockEmbedder } = require('../../src/adapters/embedding/mock');
const { createGeminiEmbedder } = require('../../src/adapters/embedding/gemini');

test('chunkText respects target size, overlap, and hard maximum', () => {
  const sentence = 'DocuCall AI answers questions using uploaded documents with citations. ';
  const longText = sentence.repeat(70); // ~4900 chars
  const chunks = chunkText(longText, { targetChars: 1600, overlapChars: 200 });

  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.text.length > 0);
    assert.ok(chunk.text.length <= HARD_MAX_CHARS);
    assert.ok(chunk.tokenEstimate > 0);
  }
  // Overlap check: tail of chunk 0 should appear at start of chunk 1
  const tailSlice = chunks[0].text.slice(-100);
  assert.ok(chunks[1].text.includes(tailSlice));
});

test('splitSentences handles Devanagari danda (।) delimiter', () => {
  const text = 'प्रवेश प्रक्रिया सुरू आहे। अंतिम तारीख ३१ डिसेंबर आहे। शुल्क ₹५०० आहे।';
  const sentences = splitSentences(text);

  assert.equal(sentences.length, 3);
  assert.equal(sentences[0], 'प्रवेश प्रक्रिया सुरू आहे।');
  assert.equal(sentences[1], 'अंतिम तारीख ३१ डिसेंबर आहे।');
  assert.equal(sentences[2], 'शुल्क ₹५०० आहे।');
});

test('mock embedder is deterministic, normalized, and ranks similar text higher', async () => {
  const embedder = createMockEmbedder({ dims: 768 });
  const a = await embedder.embedDocument({ title: 'fees.pdf', text: 'tuition fee deadline December' });
  const b = await embedder.embedDocument({ title: 'fees.pdf', text: 'tuition fee deadline December' });
  const c = await embedder.embedDocument({ title: 'sports.pdf', text: 'football tournament schedule' });
  const q = await embedder.embedQuery('tuition fee deadline');

  assert.equal(a.length, 768);
  assert.deepEqual(a, b);

  const norm = Math.sqrt(a.reduce((sum, x) => sum + x * x, 0));
  assert.ok(Math.abs(norm - 1) < 1e-6);

  const dot = (u, v) => u.reduce((sum, x, i) => sum + x * v[i], 0);
  assert.ok(dot(q, a) > dot(q, c));
});

test('gemini embedder retries on 429 and verifies vector length', async () => {
  let calls = 0;
  const fakeClient = {
    models: {
      async embedContent(params) {
        calls += 1;
        assert.match(params.contents, /^title: test\.pdf \| text: /);
        if (calls < 3) {
          const err = new Error('Rate limited');
          err.status = 429;
          throw err;
        }
        return { embeddings: [{ values: [0.1, 0.2, 0.3, 0.4] }] };
      },
    },
  };

  const embedder = createGeminiEmbedder({
    client: fakeClient,
    dims: 4,
    retries: 3,
    baseDelayMs: 1,
    sleepFn: async () => {},
  });

  const vec = await embedder.embedDocument({ title: 'test.pdf', text: 'hello world' });
  assert.equal(calls, 3);
  assert.deepEqual(vec, [0.1, 0.2, 0.3, 0.4]);

  const badEmbedder = createGeminiEmbedder({
    client: {
      models: {
        async embedContent() {
          return { embeddings: [{ values: [0.1, 0.2] }] };
        },
      },
    },
    dims: 4,
  });
  await assert.rejects(() => badEmbedder.embedQuery('hello'), /dimension mismatch/i);
});
