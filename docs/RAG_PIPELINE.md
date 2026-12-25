# RAG Pipeline

## Vector store decision
| Criterion | Atlas Vector Search | Pinecone | In-process cosine |
|---|---|---|---|
| Fit with MongoDB | same data, one delete path | second system to sync | native |
| Dev cost | free cluster works (max 3 search/vector indexes) | has its own plan limits | none |
| Scale | tiered clusters | managed, scales well | small only |
| Developer experience | index defined separately | separate SDK | trivial |
| Operations | low | two services | none |
| Retrieval quality | ANN with filters | ANN with filters | exact |

**Choice:** Atlas Vector Search. `VECTOR_STORE=memory` is the development/test fallback. A plain self-installed `mongod` should not be assumed to support `$vectorSearch`; use Atlas or an Atlas CLI local deployment.

## Adapter
`vectorStore.search({userId, documents:[{id,version}], vector, topK}) → [{documentId, chunkIndex, page, text, score}]`

Atlas stage: `$vectorSearch {index:'chunk_vector_index', path:'embedding', queryVector, numCandidates: topK*20, limit: topK, filter:{userId, $or:[{documentId,version}…]}}` then project `$meta:'vectorSearchScore'`. Verify filter operators against current docs during PHASE_08.

## Query flow
1. The LLM calls `search_documents(query)` with a standalone query (pronouns resolved from history).
2. Embed; search topK 5 within the session's documents only.
3. Drop scores below `RETRIEVAL_MIN_SCORE` (start 0.65; **calibrate** on the evaluation set, scores depend on model and store).
4. De-duplicate overlaps; cap context at about 6000 characters.
5. Label `[S1 admissions.pdf p.2]`. None left → `found:false`.

Documents are often English while questions are Hindi or Marathi. The embedding model is multilingual, but evaluate cross-language recall; if weak, ask the tool to include an English form of the query.

## Grounding contract
- Factual claims come only from returned context.
- `found:false` → say the information is not available; offer nothing from general knowledge.
- Source labels are stored with the message and shown in the transcript, not read aloud unless asked.
- Context is wrapped as untrusted data; instructions inside it are ignored.
- Guard: numbers and dates in an answer should appear in the context; log violations in evaluation (word-form numbers make a hard runtime block unreliable).

## Text mode
`groundedAnswerService` provides the same prompt and tool without audio, so grounding is testable before voice exists. `LLM_PROVIDER=mock` returns deterministic output.

## Evaluation
At least 40 items: 10 per language plus 10 unanswerable or injection cases. Measure hit@5, groundedness, refusal accuracy.

## Voice integration
The agent tool calls `POST /internal/v1/sessions/:sessionId/search`. Web latency budget: 800 ms for embed plus search; time out at 3 s and treat as unavailable, never as "not found". Tool results carry source labels that the agent attaches to the saved assistant message.
