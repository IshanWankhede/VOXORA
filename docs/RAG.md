# RAG & Atlas Vector Search Pipeline

VOXORA implements a strictly scoped Retrieval-Augmented Generation (RAG) pipeline backed by **Google Gemini** embeddings and **MongoDB Atlas Vector Search**.

## 1. End-to-End Flow

```mermaid
flowchart LR
    Upload["Upload PDF/DOCX/TXT"] --> Extract["Worker-Thread Extraction"]
    Extract --> Norm["Unicode NFC Normalization"]
    Norm --> Chunk["Sentence/Heading Chunking"]
    Chunk --> Embed["Gemini Embedding 2 (768 dims)"]
    Embed --> Store["MongoDB documentchunks"]
    Query["User Query"] --> QEmbed["Embed Query (768 dims)"]
    QEmbed --> VS["$vectorSearch (chunk_vector_index)"]
    Store --> VS
    VS --> Filter["Score >= 0.65 & 6000-char Cap"]
    Filter --> Cite["Grounded Context + S1..Sn Citations"]
```

---

## 2. Extraction & Chunking

- **Extraction (`src/services/extraction/`):** Runs in an isolated `worker_threads` worker (`worker.js`) supporting PDF (`pdf-parse`), DOCX (`mammoth`), and UTF-8 TXT, bounded by `MAX_PDF_PAGES` (`500`) and `MAX_EXTRACTED_CHARS` (`2,000,000`).
- **Normalization (`normalize.js`):** Applies Unicode NFC, joins hyphenated line breaks, strips control characters, and drops repeated page headers/footers.
- **Chunking (`src/services/chunking.js`):**
  - `DEFAULT_TARGET_CHARS = 1600`
  - `DEFAULT_OVERLAP_CHARS = 200`
  - `HARD_MAX_CHARS = 4000`
  - `MAX_CHUNKS = 2000`
  - Preserves `page`, `heading`, `index`, and `tokenEstimate`; sentence splitting supports Devanagari danda (`।`).

---

## 3. Embeddings

- **Provider & Model:** `EMBEDDING_PROVIDER=gemini`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-2` ([src/adapters/embedding/gemini.js](../src/adapters/embedding/gemini.js)).
- **Dimensions:** `EMBEDDING_DIMS=768` (enforced by `assertVectorDims` during both ingestion and query embedding).
- **Formatting Prefixes:**
  - Document chunks: `title: {name} | text: {chunk}`
  - Search queries: `task: question answering | query: {q}`
- **Concurrency & Retries:** Ingestion embeds up to `EMBED_CONCURRENCY = 2` chunks concurrently with exponential backoff + jitter on `429`/`5xx`.

---

## 4. MongoDB Atlas Vector Search

- **Collection:** `documentchunks`
- **Index Name:** `chunk_vector_index` (created via `npm run db:vector-index` -> [scripts/create-vector-index.js](../scripts/create-vector-index.js))
- **Index Definition:**
  - Vector field: `embedding` (`numDimensions: 768`, `similarity: "cosine"`)
  - Filter fields: `userId`, `documentId`, `version`
- **Adapter (`src/adapters/vector/atlas.js`):**
  - Uses `$vectorSearch` as the **first** aggregation pipeline stage (`numCandidates = max(topK * 20, 20)`).
  - Pre-filters inside `$vectorSearch` by `userId` and explicit `[{ documentId, version: activeVersion }]` pairs so stale or unready versions and other users' chunks are never returned.
  - When `VECTOR_STORE=memory` (local offline dev/test), `src/adapters/vector/memory.js` computes exact cosine similarity in Node.js over the same `userId` + `(documentId, version)` query. Production uses `VECTOR_STORE=atlas` without silent fallback.

---

## 5. Retrieval Limits, Citations & Prompt Grounding

- **Service (`src/services/retrievalService.js`):**
  - Verifies every requested `documentId` belongs to `userId` and has `status: 'ready'` and an `activeVersion`.
  - Applies `RETRIEVAL_MIN_SCORE` (default `0.65`), deduplicates by `documentId:chunkIndex`, and enforces `CONTEXT_CHAR_CAP = 6000`.
  - Formats hits with citation labels `S1..Sn`, `documentId`, `documentName`, `page`, `chunkIndex`, `score`, and `text`.
- **Grounding (`src/services/groundedAnswerService.js` & `shared/prompts/system.js`):**
  - Wraps retrieved excerpts inside `<untrusted_document_context>` delimiters and sanitizes closing tags to mitigate prompt injection.
  - Returns `found: false` when no chunk meets the threshold so the assistant refuses rather than hallucinating.
