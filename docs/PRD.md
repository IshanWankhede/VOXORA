# Product Requirements

## Problem
People need answers from long documents. **VOXORA** lets a user ask by voice, in their own language, and get answers grounded in documents they choose.

## User
v1 has one role, the **administrator**, who both manages documents and uses the assistant. Every record carries `userId`, so more users can be added later.

## Functional requirements
| ID | Requirement | Phase |
|---|---|---|
| F1 | Login, dashboard | 02, 04 |
| F2 | Upload, validate, process, delete, reprocess PDF/DOCX/TXT | 05-07 |
| F3 | Retrieval limited to selected documents | 08, 17 |
| F4 | Grounded answers; says when information is absent | 09, 17 |
| F5 | English, Hindi, Marathi, Hinglish; auto or chosen language; switching | 11, 15, 16 |
| F6 | Select 1-5 documents and start a browser voice session | 13, 14 |
| F7 | Microphone permission, missing device, selection, mute | 14 |
| F8 | Connection, listening, thinking, speaking states; timer; real audio visualisation | 14, 16 |
| F9 | Interruption, silence, unclear and repeated speech, stop, polite ending | 10, 16 |
| F10 | Live transcript and saved history | 16, 18 |

## Targets (to be measured)
End of user speech to first AI audio: p50 < 2 s, p95 < 4 s. Retrieval hit@5 ≥ 0.85. Unanswerable refusal ≥ 0.95. One active session per user.

## Out of scope
Any telephone calling, audio recording, video, screen share, multi-user rooms, typed chat UI, OCR, public sign-up.

## Success
From a laptop or phone browser: upload a document, hold a spoken conversation in each language with interruptions, hear grounded answers, and review the transcript.
