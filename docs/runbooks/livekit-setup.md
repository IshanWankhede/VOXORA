# VOXORA LiveKit Server and Agent Setup

## 1. Environment Variables
Add these to your local `.env` (never commit `.env`):
```env
LIVEKIT_URL=ws://127.0.0.1:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
AGENT_NAME=docucall-agent
INTERNAL_API_TOKEN=<random-32+-byte-hex-token>
WEB_INTERNAL_URL=http://127.0.0.1:3000
STT_PROVIDER=mock
TTS_PROVIDER=mock
LLM_PROVIDER=mock
```

Generate a strong `INTERNAL_API_TOKEN`:
```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

> **Production:** Never use `devkey`/`secret` in production. Use LiveKit Cloud project keys or a self-hosted TLS LiveKit server.

## 2. Start LiveKit Server (Local Dev)
Using the LiveKit server binary:
```bash
livekit-server --dev
```
Default local endpoint: `ws://127.0.0.1:7880` (`devkey` / `secret`).

## 3. Start the Agent Worker
In a separate terminal:
```bash
npm run dev:agent
```
The worker connects to `LIVEKIT_URL`, registers under `AGENT_NAME` (`docucall-agent`), and waits for explicit dispatch.

## 4. Manual Explicit Dispatch Test (CLI)
Using the LiveKit CLI (`lk`):
```bash
lk dispatch create \
  --url "$LIVEKIT_URL" \
  --api-key "$LIVEKIT_API_KEY" \
  --api-secret "$LIVEKIT_API_SECRET" \
  --agent-name docucall-agent \
  --room test-room-01 \
  --metadata '{"sessionId":"manual-test"}'
```
The agent logs room join and clean disconnect lifecycle events. Press `Ctrl+C` to shut down cleanly.
