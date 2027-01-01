# Database Schema (MongoDB Atlas)

VOXORA uses **MongoDB Atlas** (database `voxora`) with **Mongoose `9.14.2`** (`strict: 'throw'` on schemas).

## Entity Relationship Diagram

```mermaid
erDiagram
  User ||--o{ RefreshToken : owns
  User ||--o{ Document : uploads
  User ||--o{ VoiceSession : starts
  User ||--o{ ConversationMessage : authors
  Document ||--o{ DocumentChunk : splits_into
  VoiceSession ||--o{ ConversationMessage : contains
  VoiceSession ||--o{ SessionEvent : emits
```

## Collections & Models ([src/models/](file:///d:/Codes/Projects/VOXORA/src/models/User.js))

| Model | Collection | Purpose | Key Fields | Indexes & TTL |
|---|---|---|---|---|
| `User` | `users` | Unified accounts (`user` & `admin`) | `email`, `passwordHash` (`select: false`), `name`, `role`, `isEmailVerified`, `failedLogins`, `lockedUntil` | `email` (unique) |
| `RefreshToken` | `refreshtokens` | Rotating hashed refresh tokens | `userId`, `tokenHash`, `familyId`, `expiresAt`, `revokedAt`, `replacedByTokenId` | `tokenHash` (unique), `{ userId, revokedAt }`, `{ familyId }`, **TTL on `expiresAt`** |
| `EmailOtp` | `emailotps` | Registration & password-reset OTPs | `email`, `purpose` (`registration` \| `password_reset`), `otpHash`, `attempts`, `verified`, `recordExpiresAt` | `{ email, purpose }` (unique), **TTL on `recordExpiresAt`** |
| `Document` | `documents` | Uploaded file metadata & ingestion state | `userId`, `originalName`, `storageKey`, `storageProvider`, `cloudinary`, `mimeType`, `sizeBytes`, `sha256`, `status`, `stage`, `activeVersion`, `chunkCount`, `attempts`, `leaseUntil` | `{ userId, sha256 }` (unique), `{ status, leaseUntil }` |
| `DocumentChunk` | `documentchunks` | Extracted text chunks + 768-dim vectors | `userId`, `documentId`, `version`, `index`, `text`, `page`, `heading`, `embedding` | `{ documentId, version, index }` (unique), **Atlas Vector Search `chunk_vector_index`** |
| `VoiceSession` | `voicesessions` | Active & historical voice sessions | `sessionId`, `userId`, `roomName`, `participantIdentity`, `selectedDocumentIds`, `status`, `isOpen`, `language`, `languagesUsed`, `duration`, `endReason`, `expiresAt` | `sessionId` (unique), `roomName` (unique), `{ userId, isOpen }` (partial unique `isOpen: true`), `{ userId, createdAt: -1 }` |
| `ConversationMessage` | `conversationmessages` | Persisted voice turns & citations | `voiceSessionId`, `userId`, `messageId`, `seq`, `role`, `text`, `language`, `interrupted`, `grounded`, `sources`, `expiresAt` | `{ voiceSessionId, seq }`, `messageId`, **TTL** |
| `SessionEvent` | `sessionevents` | Lifecycle & `turn_telemetry` events | `voiceSessionId`, `eventId`, `source` (`web`\|`agent`\|`livekit`), `type`, `data`, `occurredAt`, `expiresAt` | `{ source, eventId }` (unique), `{ voiceSessionId, occurredAt }`, **TTL on `expiresAt`** |
| `AuditLog` | `auditlogs` | Security & document audit trail | `actorId`, `action`, `targetType`, `targetId`, `ip`, `meta`, `expiresAt` | `{ actorId, createdAt: -1 }`, **TTL on `expiresAt`** |

> **Ownership & Isolation:** Every user-facing query scopes by `userId: req.adminId`. `RefreshToken` and `EmailOtp` never store plaintext tokens or OTPs (SHA-256 hashes only).
