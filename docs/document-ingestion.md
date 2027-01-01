# Document Ingestion Pipeline

VOXORA supports **PDF**, **DOCX**, and **TXT** uploads with two upload paths (signed direct-to-Cloudinary for production Vercel Hobby, and local Multer for development/tests) feeding a single MongoDB-backed ingestion worker.

## Key Files

- **Routes & Multer:** [src/routes/api/documents.js](file:///d:/Codes/Projects/VOXORA/src/routes/api/documents.js)
- **Service & Validation:** [src/services/documentService.js](file:///d:/Codes/Projects/VOXORA/src/services/documentService.js), [src/utils/fileSignature.js](file:///d:/Codes/Projects/VOXORA/src/utils/fileSignature.js)
- **Storage Adapters:** [src/adapters/storage/cloudinaryStorage.js](file:///d:/Codes/Projects/VOXORA/src/adapters/storage/cloudinaryStorage.js), [src/adapters/storage/localStorage.js](file:///d:/Codes/Projects/VOXORA/src/adapters/storage/localStorage.js)
- **Worker & Processing:** [scripts/worker.js](file:///d:/Codes/Projects/VOXORA/scripts/worker.js), [src/jobs/ingestionWorker.js](file:///d:/Codes/Projects/VOXORA/src/jobs/ingestionWorker.js), [src/services/extraction/index.js](file:///d:/Codes/Projects/VOXORA/src/services/extraction/index.js), [src/services/chunking.js](file:///d:/Codes/Projects/VOXORA/src/services/chunking.js)

## Upload Flow

```mermaid
flowchart LR
  Browser["Browser (public/js/documents.js)"] --> Sig["POST /api/v1/documents/upload-signature"]
  Sig -->|mode: direct (Cloudinary)| Cloud["Browser POST -> Cloudinary Private Raw"]
  Cloud --> Complete["POST /api/v1/documents/complete-upload"]
  Sig -->|mode: proxy (Local)| Multer["POST /api/v1/documents (Multer)"]
  Complete --> Verify["Server Verifies Token, Cloudinary Asset, Magic Bytes & SHA-256"]
  Multer --> VerifyLocal["Server Verifies Magic Bytes & SHA-256"]
  Verify --> Queue["Document Created (status: queued)"]
  VerifyLocal --> Queue
```

### Signed Direct-to-Cloudinary Security
- `POST /api/v1/documents/upload-signature` generates a user-scoped key (`<CLOUDINARY_FOLDER>/<userId>/<uuid>.<ext>`), signs Cloudinary parameters (`type: 'private'`, `overwrite: 'false'`) without exposing `CLOUDINARY_API_SECRET`, and returns an HMAC-SHA256 `uploadToken` (15-min TTL) binding `userId`, `storageKey`, `originalName`, `mimeType`, and `sizeBytes`.
- `POST /api/v1/documents/complete-upload` validates the `uploadToken` (timing-safe), verifies ownership prefix, checks Cloudinary's `client.api.resource(...)`, downloads to `/tmp` for magic-byte/DOCX ZIP-bomb validation and SHA-256 hashing, deduplicates (`409`), and creates the `Document` with `status: 'queued'`.

## Background Worker Lifecycle ([src/jobs/ingestionWorker.js](file:///d:/Codes/Projects/VOXORA/src/jobs/ingestionWorker.js))

- **Polling & Locking:** Polls MongoDB every `2000 ms` (`DEFAULT_POLL_INTERVAL_MS`). Claims jobs atomically via `Document.findOneAndUpdate` setting `status: 'processing'`, `stage: 'extract'`, `leaseUntil: now + 5m`, and `$inc: { attempts: 1 }` (`MAX_ATTEMPTS = 3`).
- **Extraction:** Runs in Node `worker_threads` (`extractInWorker`) using `pdf-parse` (PDF), `mammoth` (DOCX), or UTF-8 validation (TXT).
- **Normalization & Chunking:** Applies Unicode NFC, rejoins hyphenated line breaks, strips repeated headers/footers across pages, and chunks at `1600` target chars / `200` overlap (`4000` max, Devanagari `।` boundary support).
- **Embedding & Activation:** Generates `768`-dim vectors via `gemini-embedding-2` (concurrency `2`, lease renewed during embedding), inserts `DocumentChunk` records under `nextVersion`, switches `activeVersion` and `status: 'ready'` atomically, deletes older version chunks, and invalidates Upstash Redis user analytics cache.
- **Retries & Failures:** Exhausted leases (`attempts >= 3`) are reaped to `status: 'failed'` (`PROCESSING_TIMEOUT`).
