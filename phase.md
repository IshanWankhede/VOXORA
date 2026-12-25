# Development Roadmap

| Phase | Title | Depends on | Prompt |
|---|---|---|---|
| [01](docs/phases/PHASE_01.md) | Project Initialization and Express Setup | - | [prompt](docs/prompts/PHASE_01_PROMPT.md) |
| [02](docs/phases/PHASE_02.md) | EJS Dashboard and UI Foundation | 01 | [prompt](docs/prompts/PHASE_02_PROMPT.md) |
| [03](docs/phases/PHASE_03.md) | MongoDB and Mongoose Integration | 01 | [prompt](docs/prompts/PHASE_03_PROMPT.md) |
| [04](docs/phases/PHASE_04.md) | Authentication and Admin Management | 02, 03 | [prompt](docs/prompts/PHASE_04_PROMPT.md) |
| [05](docs/phases/PHASE_05.md) | Document Upload and Validation | 04 | [prompt](docs/prompts/PHASE_05_PROMPT.md) |
| [06](docs/phases/PHASE_06.md) | PDF, DOCX and TXT Extraction | 05 | [prompt](docs/prompts/PHASE_06_PROMPT.md) |
| [07](docs/phases/PHASE_07.md) | Document Chunking and Embeddings | 06 | [prompt](docs/prompts/PHASE_07_PROMPT.md) |
| [08](docs/phases/PHASE_08.md) | Vector Database and Semantic Retrieval | 07 | [prompt](docs/prompts/PHASE_08_PROMPT.md) |
| [09](docs/phases/PHASE_09.md) | RAG Pipeline and Grounded Responses | 08 | [prompt](docs/prompts/PHASE_09_PROMPT.md) |
| [10](docs/phases/PHASE_10.md) | AI Agent Core and Conversation Logic | 09 | [prompt](docs/prompts/PHASE_10_PROMPT.md) |
| [11](docs/phases/PHASE_11.md) | Multilingual Language Detection | 10 | [prompt](docs/prompts/PHASE_11_PROMPT.md) |
| [12](docs/phases/PHASE_12.md) | LiveKit Server and Agent Setup | 11 | [prompt](docs/prompts/PHASE_12_PROMPT.md) |
| [13](docs/phases/PHASE_13.md) | Secure Room and Token Management | 12 | [prompt](docs/prompts/PHASE_13_PROMPT.md) |
| [14](docs/phases/PHASE_14.md) | Browser WebRTC Integration | 13 | [prompt](docs/prompts/PHASE_14_PROMPT.md) |
| [15](docs/phases/PHASE_15.md) | Speech-to-Text and Text-to-Speech Integration | 14 | [prompt](docs/prompts/PHASE_15_PROMPT.md) |
| [16](docs/phases/PHASE_16.md) | Real-Time Voice Conversation | 15 | [prompt](docs/prompts/PHASE_16_PROMPT.md) |
| [17](docs/phases/PHASE_17.md) | RAG Integration with the Voice Agent | 16 | [prompt](docs/prompts/PHASE_17_PROMPT.md) |
| [18](docs/phases/PHASE_18.md) | Session Monitoring and Transcripts | 17 | [prompt](docs/prompts/PHASE_18_PROMPT.md) |
| [19](docs/phases/PHASE_19.md) | Security and Comprehensive Testing | 18 | [prompt](docs/prompts/PHASE_19_PROMPT.md) |
| [20](docs/phases/PHASE_20.md) | Deployment and Production Readiness | 19 | [prompt](docs/prompts/PHASE_20_PROMPT.md) |

```mermaid
flowchart LR
  P01 --> P02
  P01 --> P03
  P02 --> P04
  P03 --> P04
  P04 --> P05
  P05 --> P06
  P06 --> P07
  P07 --> P08
  P08 --> P09
  P09 --> P10
  P10 --> P11
  P11 --> P12
  P12 --> P13
  P13 --> P14
  P14 --> P15
  P15 --> P16
  P16 --> P17
  P17 --> P18
  P18 --> P19
  P19 --> P20
```

## Order changes from the suggested list
Secure rooms and tokens (13) come before the browser connects (14), so no unauthenticated join path is ever built. Speech providers (15) follow, so they can be tested from the real browser page.

## Milestones
A (01-08) searchable documents. B (09-11) grounded multilingual text. C (12-16) browser voice conversation. D (17-18) document-aware voice with history. E (19-20) release.
