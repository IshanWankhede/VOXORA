# Document Processing

## Acceptance checks
| Type | Check |
|---|---|
| PDF | extension, MIME, starts `%PDF-` |
| DOCX | ZIP signature `PK\x03\x04`, contains `word/document.xml`, uncompressed total ≤ 50 MB |
| TXT | valid UTF-8, no NUL bytes |

`MAX_UPLOAD_BYTES` 10 MB, one file per request, Multer disk storage into a temp folder, then move to `storage/<uuid>`. SHA-256 per user detects duplicates. Never use the original name as a path. Temp files are removed on every failure.

## Extraction
- PDF: `pdf-parse` v2 (`const { PDFParse } = require('pdf-parse')`), page by page; call `destroy()`. Confirm method signatures in the installed types. Pin the exact version.
- DOCX: `mammoth.extractRawText`.
- TXT: read UTF-8, strip BOM.
- Run extraction in a `worker_threads` worker with a 60 s timeout and memory limit.

## Normalization
Unicode NFC (important for Devanagari), unify newlines, remove control characters, join hyphenated line breaks, collapse spaces, drop lines repeated on most pages (headers/footers). Keep digits, currency and dates unchanged.

## Outcomes
| Condition | Result |
|---|---|
| 0 characters (often scanned) | failed `EMPTY_DOCUMENT`; say OCR is unsupported |
| under 200 characters | ready, warning `LOW_TEXT` |
| parser throws | failed `CORRUPT_FILE` |
| password protected | failed `ENCRYPTED_FILE` |
| over 2000 chunks | failed `TOO_LARGE_TEXT` |

Legacy (non-Unicode) Devanagari fonts in PDFs extract as garbage; flag `SUSPECT_ENCODING` when the admin preview is unreadable, and ask for a DOCX or Unicode source.

## Chunking
Split by headings and paragraphs, then sentences (including `।`). Target 1600 characters, overlap 200, hard max 4000, never across documents. Store page and heading.

## Embedding
Model `gemini-embedding-2`, 768 dimensions. This model has no task-type parameter; put instructions in the text: documents `title: {name} | text: {chunk}`, queries `task: question answering | query: {q}`. Send one text per embedding (verify batching semantics in the SDK: multiple parts can be aggregated into one vector). Concurrency 2, retry 429/5xx three times with backoff and jitter.

## Job handling
Claim: `findOneAndUpdate` on `status:queued` or expired lease, lease 5 min, renewed per batch, max 3 attempts. Mark `ready` only after all chunks are inserted and counted. Atlas indexing is asynchronous, so a brief delay before searchability is expected.
