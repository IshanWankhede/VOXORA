# RAG Pipeline & Vector Search

VOXORA grounds every assistant answer in the user's selected documents using **Google Gemini embeddings** and **MongoDB Atlas Vector Search**.

## Key Files

- **Embedding Adapters:** [src/adapters/embedding/gemini.js](file:///d:/Codes/Projects/VOXORA/src/adapters/embedding/gemini.js), [src/adapters/embedding/mock.js](file:///d:/Codes/Projects/VOXORA/src/adapters/embedding/mock.js)
- **Vector Store Adapters:** [src/adapters/vector/atlas.js](file:///d:/Codes/Projects/VOXORA/src/adapters/vector/atlas.js), [src/adapters/vector/memory.js](file:///d:/Codes/Projects/VOXORA/src/adapters/vector/memory.js)
- **Retrieval Service:** [src/services/retrievalService.js](file:///d:/Codes/Projects/VOXORA/src/services/retrievalService.js)
- **Agent Tool & Prompt:** [agent/tools/searchDocuments.js](file:///d:/Codes/Projects/VOXORA/agent/tools/searchDocuments.js), [shared/prompts/system.js](file:///d:/Codes/Projects/VOXORA/shared/prompts/system.js)
- **Index Setup Script:** [scripts/create-vector-index.js](file:///d:/Codes/Projects/VOXORA/scripts/create-vector-index.js)

## Configuration

| Setting | Production Value | Notes |
|---|---|---|
| `EMBEDDING_PROVIDER` | `gemini` | `mock` allowed only in dev/test |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-2` | Used for both document chunks and search queries |
| `EMBEDDING_DIMS` | `768` | Must match `chunk_vector_index` |
| `VECTOR_STORE` | `atlas` | `memory` performs exact cosine scan in dev/test |
| `RETRIEVAL_MIN_SCORE` | `0.65` | Minimum similarity threshold |

## Atlas Vector Search Index (`chunk_vector_index`)

Created on `voxora.documentchunks` via `npm run db:vector-index`:
- **Vector field:** `embedding` (`numDimensions: 768`, `similarity: 'cosine'`)
- **Filter fields:** `userId`, `documentId`, `version`

## Retrieval & Grounding Flow

1. During a voice turn, the Gemini LLM invokes `search_documents({ query, topK? })`.
2. The agent calls `POST /internal/v1/sessions/:sessionId/search` with `Authorization: Bearer <INTERNAL_API_TOKEN>`. The schema is `.strict()` — the agent **cannot** pass `userId` or `documentIds`.
3. [voiceSessionService.js](file:///d:/Codes/Projects/VOXORA/src/services/voiceSessionService.js) loads the `VoiceSession`, verifies it is open (`pending` or `active`), and scopes retrieval strictly to `session.userId` and `session.selectedDocumentIds`.
4. [retrievalService.js](file:///d:/Codes/Projects/VOXORA/src/services/retrievalService.js) resolves each selected document's `activeVersion`, embeds the query, and runs `$vectorSearch` as the **first** aggregation stage on `DocumentChunk` with pre-filtering on `{ userId, documentId, version }`.
5. Results below `RETRIEVAL_MIN_SCORE` are discarded. Surviving chunks are formatted inside `<untrusted_document_context found="true">` with `[S1 documentName p.page]` labels (sanitizing closing tags to resist prompt injection).
6. If `found === false`, the system prompt instructs the model to reply with the localized unavailable message rather than guessing from general knowledge.
