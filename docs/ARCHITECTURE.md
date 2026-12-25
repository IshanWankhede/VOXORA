# Architecture

Two runtime services plus managed dependencies.

| Service | Responsibilities | Never |
|---|---|---|
| **A: Express web** | auth, dashboard, uploads, ingestion worker, MongoDB, retrieval API, voice session authorization, LiveKit tokens, history, transcripts | handles audio |
| **B: LiveKit agent** | joins rooms, STT, language policy, conversation, retrieval calls, LLM, TTS, barge-in, session events | touches MongoDB, or trusts document IDs from the browser |

## System context
```mermaid
flowchart LR
  U[User browser] -->|HTTPS| W[Express web]
  U <-->|WSS signaling + WebRTC media| L[LiveKit server]
  A[AI agent] <-->|WebSocket + WebRTC| L
  A -->|HTTP internal API| W
  W --> DB[(MongoDB)]
  W -->|HTTPS| G[Gemini]
  A -->|HTTPS| G
  A -->|HTTPS/WSS| S[Sarvam]
  W -->|HTTPS server API| L
```
Audio flows browser ⇄ LiveKit ⇄ agent. It never passes through Express.

## Components
```mermaid
flowchart TB
  subgraph Browser
    UI[EJS pages + GSAP/Lenis + Three.js character + voice.js] --> LC[livekit-client]
  end
  subgraph Web
    R[routes] --> C[controllers] --> S[services]
    S --> M[models]
    S --> AD[adapters: llm, embedding, vector, storage, livekit]
    IW[ingestion worker] --> S
    CL[session cleanup job] --> S
  end
  subgraph Agent
    SS[AgentSession] --> P[VAD, STT, LLM, TTS]
    SS --> T[search_documents, end_session]
    SS --> SH[shared: language, conversation, prompts]
  end
```

## Communication contract (web ⇄ agent)
1. Web puts an agent dispatch, with metadata `{"sessionId":"…"}` only, into the user's token.
2. LiveKit starts an agent job when the room is first created.
3. Agent calls `GET /internal/v1/sessions/:id` with its service token and receives room name, expected participant identity, language, document names and limits.
4. Agent verifies the job's room and the joined participant match; otherwise it leaves.
5. Searches send only `{query}`. Web derives document scope from the stored session.

## Ingestion
```mermaid
flowchart LR
  U[Upload] --> V{validate} --> F[private file] --> Q[queued] --> E[extract] --> N[normalize] --> K[chunk] --> B[embed] --> I[index] --> R[ready]
  E & B & I --> Z[failed]
```

## Retrieval
```mermaid
sequenceDiagram
  participant A as Agent
  participant W as Web
  participant V as Vector store
  A->>W: POST /internal/v1/sessions/:id/search {query}
  W->>W: load userId and documentIds from session
  W->>V: filtered vector search
  W-->>A: labelled chunks or found=false
```

## Session sequence
```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Web
  participant L as LiveKit
  participant A as Agent
  B->>B: request microphone
  B->>W: POST /api/v1/sessions
  W-->>B: 201 session, url, token
  B->>L: connect (room created)
  L->>A: dispatch job {sessionId}
  A->>W: GET context, POST agent-joined
  A->>L: join, publish audio
  loop turns
    B->>L: microphone audio
    L->>A: audio
    A->>W: search
    A->>L: speech + transcription stream
    L->>B: audio, text, agent state
    A->>W: POST messages
  end
  B->>W: POST end
  W->>L: delete room
  A->>W: event ended
```

## Voice turn
```mermaid
flowchart LR
  M[mic] --> VAD --> STT --> LP[language policy] --> LLM <--> ST[search tool]
  LLM --> TTS --> OUT[agent track]
  M -. barge-in stops playback .-> OUT
```

## Session status
```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> active: agent joined and user present
  pending --> expired: nobody joined in time
  pending --> failed: agent or setup error
  pending --> completed: user ended early
  active --> completed
  active --> failed
```

## Error handling
```mermaid
flowchart TD
  E[error] --> W{where}
  W -->|browser| UI[notice + recovery action]
  W -->|web| H[error envelope + redacted log]
  W -->|agent| F{recoverable}
  F -->|yes| R[bounded retry, spoken apology]
  F -->|no| X[event failed, leave room]
```
