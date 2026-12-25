# LiveKit

## Concepts
| Term | Meaning |
|---|---|
| WebRTC | browser standard for low-latency encrypted media |
| LiveKit server | media server (SFU) and signaling; Cloud or self-hosted |
| Room | isolated session on the server |
| Participant | anything connected to a room |
| Browser participant | the user, via `livekit-client` |
| Agent participant | our worker's presence in the room |
| LiveKit Agents | framework that registers workers, receives jobs and runs the voice pipeline |

## Pinned Versions (`package.json`)
`@livekit/agents` and plugins (`@livekit/agents-plugin-google`, `@livekit/agents-plugin-sarvam`, `@livekit/agents-plugin-silero`) `1.12.0` (Node ≥22), `livekit-server-sdk` `2.20.2`, `livekit-client` `2.26.3`, `@livekit/protocol` `1.56.0`.

## Project configuration
`LIVEKIT_URL` (wss), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` from a LiveKit Cloud project (check its current quotas) or a local server: `livekit-server --dev` uses `devkey`/`secret`, port 7880, local only. A device on your network needs `--bind 0.0.0.0` and HTTPS for microphone access.

## Room and dispatch
- Room name `vs_<sessionId>`; one user and one agent; never reused.
- Explicit dispatch: worker sets `agentName = AGENT_NAME`. The token carries the dispatch. LiveKit applies token room config **only when the room is first created**.
```js
const { AccessToken, TrackSource } = require('livekit-server-sdk');
const { RoomAgentDispatch, RoomConfiguration } = require('@livekit/protocol');

const at = new AccessToken(apiKey, apiSecret, { identity, ttl: ttlSeconds });
at.addGrant({ roomJoin: true, room: roomName, canPublish: true,
  canPublishSources: [TrackSource.MICROPHONE], canSubscribe: true, canPublishData: false });
at.roomConfig = new RoomConfiguration({ agents: [
  new RoomAgentDispatch({ agentName, metadata: JSON.stringify({ sessionId }) })
]});
const token = await at.toJwt();
```
- The browser waits 18 s for the agent; if it still has not appeared, it ends the session. Keep the worker online; a stopped worker cannot accept a dispatch.
- Rejoining a pending session checks the room for an agent and explicitly dispatches one if missing; the token room configuration alone cannot dispatch into an already-created room.

## Browser client
Serve the pinned `livekit-client/dist/livekit-client.umd.js` from node_modules on one static route (CSP stays `script-src 'self'`; `connect-src` must include the LiveKit URL).
| Need | Client feature |
|---|---|
| connect | `new Room()`, `room.connect(url, token)` |
| microphone, mute | `localParticipant.setMicrophoneEnabled` |
| devices | `Room.getLocalDevices`, `switchActiveDevice`, `MediaDevicesError` |
| autoplay blocked | `AudioPlaybackStatusChanged`, `room.startAudio()` from a click |
| speaking | `ActiveSpeakersChanged` |
| agent state | participant attribute `lk.agent.state`, `ParticipantAttributesChanged` |
| transcript | `registerTextStreamHandler('lk.transcription', …)`, attributes `lk.segment_id`, `lk.transcription_final` |
| visualisation | `createAudioAnalyser` on real tracks |
| reconnect | `Reconnecting`, `Reconnected`, `Disconnected` |

Confirm signatures in the installed types during implementation.

## Participant lifecycle and termination
Join → publish → subscribe → leave. User leaving starts a 30 s grace period for reconnection, then the agent ends the session. Ending from web calls `RoomServiceClient.deleteRoom`.

## Connectivity and production
WebRTC uses UDP where possible with TCP/TURN fallback. LiveKit Cloud handles this. Self-hosting needs TLS, TCP 7881, UDP 50000-60000 (or a mux port) and TURN for restrictive networks. The agent only needs outbound connectivity to LiveKit.
