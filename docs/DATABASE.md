# Database Architecture

VOXORA uses **MongoDB Atlas** (database `voxora`) via Mongoose (`9.13.4`) as its primary database and vector store, paired with **Upstash Redis** for ephemeral rate-limiting counters and short-lived caches.

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    User ||--o{ RefreshToken : "has"
    User ||--o{ Document : "owns"
    User ||--o{ DocumentChunk : "owns"
    User ||--o{ VoiceSession : "starts"
    User ||--o{ ConversationMessage : "participates"
    Document ||--o{ DocumentChunk : "chunked into"
    VoiceSession ||--o{ ConversationMessage : "records"
    VoiceSession ||--o{ SessionEvent : "logs"
```

---

## 2. Mongoose Models & Collections

### `User` (`users`)
Defined in [src/models/User.js](../src/models/User.js):
- Fields: `email` (unique, lowercase), `passwordHash` (`select: false`), `name` (max 80), `role` (`'user' | 'admin'`, default `'user'`), `acceptedTermsAt`, `isEmailVerified`, `emailVerifiedAt`, `emailVerificationTokenHash` (`select: false`), `emailVerificationExpires` (`select: false`), `passwordResetTokenHash` (`select: false`), `passwordResetExpires` (`select: false`), `active` (default `true`), `failedLogins`, `lockedUntil`, `lastLoginAt`, `timestamps`.

### `RefreshToken` (`refreshtokens`)
Defined in [src/models/RefreshToken.js](../src/models/RefreshToken.js):
- Fields: `userId` (`ref: 'User'`), `tokenHash` (SHA-256 hex, unique), `familyId`, `expiresAt`, `revokedAt`, `replacedByTokenId` (`ref: 'RefreshToken'`), `rememberMe`, `userAgent`, `ip`, `timestamps`.
- Indexes: `{ tokenHash: 1 }` (unique), `{ userId: 1, revokedAt: 1 }`, `{ familyId: 1 }`, `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`).

### `EmailOtp` (`emailotps`)
Defined in [src/models/EmailOtp.js](../src/models/EmailOtp.js):
- Stores hashed 6-digit OTPs (`codeHash`), `purpose` (`'registration' | 'password_reset'`), `attempts`, `resendCount`, `lastSentAt`, `verifiedAt`, `resetGrantHash`, `expiresAt` (TTL index).

### `Document` (`documents`)
Defined in [src/models/Document.js](../src/models/Document.js):
- Fields: `userId` (`ref: 'User'`), `originalName`, `storageKey`, `storageProvider` (`'local' | 'cloudinary'`), `cloudinary` (`publicId`, `assetId`, `resourceType`, `deliveryType`, `format`, `version`), `previewText`, `mimeType`, `sizeBytes`, `sha256`, `status` (`'queued' | 'processing' | 'ready' | 'failed' | 'deleting'`), `stage`, `error`, `warnings`, `charCount`, `chunkCount`, `activeVersion`, `embeddingModel`, `embeddingDims`, `attempts`, `leaseUntil`, `timestamps`.
- Indexes: `{ userId: 1, sha256: 1 }` (unique), `{ status: 1, leaseUntil: 1 }`, `{ userId: 1, createdAt: -1 }`.

### `DocumentChunk` (`documentchunks`)
Defined in [src/models/DocumentChunk.js](../src/models/DocumentChunk.js):
- Fields: `userId` (`ref: 'User'`), `documentId` (`ref: 'Document'`), `version`, `index`, `text` (max 4000), `page`, `heading`, `tokenEstimate`, `embedding` (`[Number]`, 768 dims), `timestamps`.
- Indexes: `{ documentId: 1, version: 1, index: 1 }` (unique), plus Atlas Vector Search index `chunk_vector_index` on `embedding` (`768` dims, `cosine`) with filter fields `userId`, `documentId`, `version`.

### `VoiceSession` (`voicesessions`)
Defined in [src/models/VoiceSession.js](../src/models/VoiceSession.js):
- Fields: `sessionId` (unique), `userId` (`ref: 'User'`), `roomName` (unique), `participantIdentity`, `selectedDocumentIds` (1–5 `Document` refs), `documentSnapshot`, `status` (`'pending' | 'active' | 'completed' | 'failed' | 'expired'`), `isOpen`, `language` (`'auto' | 'en-IN' | 'hi-IN' | 'mr-IN'`), `languagesUsed`, `startedAt`, `endedAt`, `duration`, `endReason`, `error`, `metadata`, `expiresAt`, `timestamps`.
- Indexes: Partial unique `{ userId: 1, isOpen: 1 }` (`isOpen: true`), `{ userId: 1, createdAt: -1 }`, `{ status: 1, updatedAt: 1 }`.

### `ConversationMessage` (`conversationmessages`)
Defined in [src/models/ConversationMessage.js](../src/models/ConversationMessage.js):
- Fields: `voiceSessionId` (`ref: 'VoiceSession'`), `userId` (`ref: 'User'`), `messageId`, `seq`, `role` (`'user' | 'assistant'`), `text`, `language`, `interrupted`, `grounded`, `sources` (`documentId`, `chunkIndex`, `page`), `expiresAt` (TTL index), `timestamps`.

### `SessionEvent` (`sessionevents`) & `AuditLog` (`auditlogs`)
- `SessionEvent` ([src/models/SessionEvent.js](../src/models/SessionEvent.js)): Idempotent lifecycle events (`voiceSessionId` + `eventId` unique index) with TTL cleanup.
- `AuditLog` ([src/models/AuditLog.js](../src/models/AuditLog.js)): Security and auth audit events (`actorId`, `action`, `targetType`, `targetId`, `ip`, `meta`, `expiresAt` TTL index).

---

## 3. MongoDB vs Upstash Redis Responsibilities

| Responsibility | Store |
|---|---|
| Users, roles, hashed refresh tokens, OTPs, documents, vector chunks, voice sessions, transcripts, audit logs | **MongoDB Atlas** |
| Distributed rate-limit counters (atomic Lua) & short-lived analytics/retrieval caches | **Upstash Redis** |
