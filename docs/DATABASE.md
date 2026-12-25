# Database Design

Collections: `admins`, `documents`, `documentchunks`, `voicesessions`, `conversationmessages`, `sessionevents`, `auditlogs`, plus library-managed `sessions` (web login cookies, not voice sessions).

| Entity considered | Decision |
|---|---|
| User | `admins` collection; referenced as `userId` everywhere |
| Document, DocumentChunk, VoiceSession, ConversationMessage | collections |
| Transcript | not separate: the ordered messages of a session are the transcript |
| Feedback | not in v1; add when there is a UI that collects it |

```mermaid
erDiagram
  ADMIN ||--o{ DOCUMENT : owns
  DOCUMENT ||--o{ CHUNK : contains
  ADMIN ||--o{ VOICESESSION : starts
  VOICESESSION }o--o{ DOCUMENT : reads
  VOICESESSION ||--o{ MESSAGE : has
  VOICESESSION ||--o{ EVENT : has
  ADMIN ||--o{ AUDITLOG : acts
```

All schemas: `{ timestamps: true, strict: 'throw' }`; `mongoose.set('sanitizeFilter', true)`; wrap intentional operators in `mongoose.trusted()`.

```js
const { Schema, model } = require('mongoose');
const opts = { timestamps: true, strict: 'throw' };
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true });
```

## admins
User & admin login identities. Unique `email`.
```js
new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  name: { type: String, required: true, maxlength: 80 },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  acceptedTermsAt: Date,
  active: { type: Boolean, default: true },
  failedLogins: { type: Number, default: 0 },
  lockedUntil: Date, lastLoginAt: Date
}, opts);
```
Example: `{"email":"user@example.com","name":"Alice","role":"user","active":true}`

## documents
File metadata and processing job.
```js
const s = new Schema({
  userId: ref('Admin'),
  originalName: { type: String, required: true, maxlength: 200 },
  storageKey: { type: String, required: true },
  mimeType: { type: String, required: true, enum: ['application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain'] },
  sizeBytes: { type: Number, required: true, min: 1 },
  sha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  status: { type: String, enum: ['queued','processing','ready','failed','deleting'], default: 'queued' },
  stage: String, error: { code: String, message: String }, warnings: [String],
  charCount: { type: Number, default: 0 }, chunkCount: { type: Number, default: 0 },
  activeVersion: { type: Number, default: 0 },
  embeddingModel: String, embeddingDims: Number,
  attempts: { type: Number, default: 0 }, leaseUntil: Date
}, opts);
s.index({ userId: 1, sha256: 1 }, { unique: true });
s.index({ status: 1, leaseUntil: 1 });
s.index({ userId: 1, createdAt: -1 });
```
Example: `{"originalName":"admissions.pdf","status":"ready","activeVersion":1,"chunkCount":42}`

## documentchunks
```js
const s = new Schema({
  userId: ref('Admin'), documentId: ref('Document'),
  version: { type: Number, required: true }, index: { type: Number, required: true },
  text: { type: String, required: true, maxlength: 4000 },
  page: Number, heading: String, tokenEstimate: Number,
  embedding: { type: [Number], required: true }
}, opts);
s.index({ documentId: 1, version: 1, index: 1 }, { unique: true });
```
Vector index `chunk_vector_index`:
```json
{"fields":[
 {"type":"vector","path":"embedding","numDimensions":768,"similarity":"cosine"},
 {"type":"filter","path":"userId"},
 {"type":"filter","path":"documentId"},
 {"type":"filter","path":"version"}]}
```

## voicesessions
`sessionId` is a random UUID used in URLs, metadata and the room name.
```js
const s = new Schema({
  sessionId: { type: String, required: true, unique: true },
  userId: ref('Admin'),
  roomName: { type: String, required: true, unique: true },
  participantIdentity: { type: String, required: true },
  selectedDocumentIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Document' }],
    validate: v => v.length >= 1 && v.length <= 5 },
  documentSnapshot: [{ documentId: Schema.Types.ObjectId, name: String, version: Number, _id: false }],
  status: { type: String, enum: ['pending','active','completed','failed','expired'], default: 'pending' },
  isOpen: { type: Boolean },            // true while pending/active, unset otherwise
  language: { type: String, enum: ['auto','en-IN','hi-IN','mr-IN'], default: 'auto' },
  languagesUsed: [{ type: String, enum: ['en-IN','hi-IN','mr-IN'] }],
  startedAt: Date, endedAt: Date, duration: Number,   // seconds
  endReason: { type: String, enum: ['user','agent','idle','max_duration','disconnect','error','expired'] },
  error: { code: String, message: String },
  metadata: { agentJobId: String, sttModel: String, ttsModel: String, llmModel: String,
    avgFirstAudioMs: Number, userTurns: Number },
  expiresAt: { type: Date, required: true }           // retention
}, opts);
s.index({ userId: 1, isOpen: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
s.index({ userId: 1, createdAt: -1 });
s.index({ status: 1, updatedAt: 1 });
```
`startedAt` is set on transition to active; `duration` = endedAt − startedAt (0 if never active). Never store API secrets or access tokens.
Example: `{"sessionId":"7b0c…","roomName":"vs_7b0c…","status":"completed","language":"auto","duration":184,"endReason":"user"}`

## conversationmessages
```js
const s = new Schema({
  voiceSessionId: ref('VoiceSession'), userId: ref('Admin'),
  messageId: { type: String, required: true },   // idempotency
  seq: { type: Number, required: true },
  role: { type: String, enum: ['user','assistant'], required: true },
  text: { type: String, required: true, maxlength: 4000 },
  language: { type: String, enum: ['en-IN','hi-IN','mr-IN'] },
  interrupted: { type: Boolean, default: false },
  grounded: Boolean,
  sources: [{ documentId: Schema.Types.ObjectId, chunkIndex: Number, page: Number, _id: false }],
  expiresAt: { type: Date, required: true }
}, opts);
s.index({ voiceSessionId: 1, messageId: 1 }, { unique: true });
s.index({ voiceSessionId: 1, seq: 1 });
s.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
```
Example: `{"seq":2,"role":"assistant","text":"अर्ज करण्याची शेवटची तारीख …","language":"mr-IN","grounded":true}`

## sessionevents
```js
const s = new Schema({
  voiceSessionId: ref('VoiceSession'),
  eventId: { type: String, required: true },
  source: { type: String, enum: ['web','agent','livekit'], required: true },
  type: { type: String, required: true }, data: Schema.Types.Mixed,  // allow-listed keys
  occurredAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true }
}, opts);
s.index({ source: 1, eventId: 1 }, { unique: true });
s.index({ voiceSessionId: 1, occurredAt: 1 });
s.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
```
Example: `{"source":"livekit","eventId":"EV_1","type":"participant_joined"}`

## auditlogs
```js
new Schema({ actorId: Schema.Types.ObjectId, action: { type: String, required: true },
  targetType: String, targetId: String, ip: String, meta: Schema.Types.Mixed,
  expiresAt: { type: Date, required: true } }, opts);   // TTL index, 180 days
```
Example: `{"action":"voiceSession.create","targetType":"VoiceSession"}`

## Lifecycle and retention
| Data | Rule |
|---|---|
| Messages, sessions, events | TRANSCRIPT_RETENTION_DAYS (30); sessions removed by cleanup job together with their messages |
| Pending sessions | expired after 120 s |
| Active sessions past max duration + 60 s | closed by cleanup job |
| Session delete | messages, events, then session; only when not open |
| Document delete | 409 if in an open session; chunks, file, record. History keeps `documentSnapshot` names |
| Reprocess | write version n+1, switch, delete old; 409 if in an open session |

Embedded: document snapshot (bounded). Referenced: messages and events (unbounded).

## Migration from the previous design
No data exists, so no migration script is needed. Removed: `calls`, `consentrecords`, all phone fields, dialing fields. `transcriptsegments` → `conversationmessages`; `callevents` → `sessionevents`; `ownerId` → `userId`.
