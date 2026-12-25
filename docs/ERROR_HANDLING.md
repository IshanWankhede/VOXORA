# Error Handling

`AppError(code,status,safeMessage,details)`, one Express handler, structured logs with requestId and sessionId.

| Failure | Timeout / retry | Behaviour |
|---|---|---|
| MongoDB down | 5 s; driver reconnect | 503, readiness fails |
| Extraction fails | 60 s; none | document failed |
| Embedding API | 30 s; 3 with backoff | job failed, reprocess |
| Vector search | 3 s; 1 | "can't check right now" |
| Mic denied / missing / busy | | no session created; UI guidance |
| Autoplay blocked | | Enable audio button |
| Token request fails | 10 s; user retries | notice |
| LiveKit unreachable | client default | error; end session server-side |
| WebRTC network blocked | | suggest another network |
| Agent not joining | 15 s | session failed |
| STT | 10 s; reconnect 2 | ask to repeat, then end |
| LLM | 8 s first token; 1 if nothing spoken | apology; end after 2 failures |
| TTS | 8 s; 1 | UI error, end session |
| Agent crash | | room empties of agent; browser notices, offers new session |
| User disconnect | 30 s grace | end with `disconnect` |
| Message save fails | 3 retries, same messageId | log; conversation continues |
| Duplicate/invalid webhook | | ignored / 401 |
