# Deployment

## Local
1. Node 22+, `npm ci`, `cp .env.example .env`.
2. MongoDB Atlas free cluster, or local MongoDB with `VECTOR_STORE=memory`.
3. LiveKit: Cloud project, or `livekit-server --dev`.
4. `npm run admin:create`, `npm run db:indexes`, `npm run dev:web`, `npm run dev:agent`.
5. Open `http://localhost:3000` (localhost counts as secure for the microphone; other hosts need HTTPS).

## Production
- **Vercel (Web App):** [api/index.js](../api/index.js) and [vercel.json](../vercel.json) wrap the Express app for serverless execution with cached MongoDB connection reuse (`src/config/db.js`), persistent `connect-mongo` sessions, and MongoDB-backed OTP state (`EmailOtp`). Set `NODE_ENV=production`, `APP_BASE_URL`, `MONGODB_URI`, `SESSION_SECRET`, `EMAIL_PROVIDER=brevo`, `SMTP_*`, `LIVEKIT_*`, `GEMINI_*`, and `INTERNAL_API_TOKEN` in Vercel environment settings.
- **LiveKit Agent Worker:** Must run as an always-on process (VM, systemd, or container) since serverless functions cannot hold persistent WebRTC/WebSocket agent worker connections.
- **LiveKit Cloud** (recommended): no media ports to manage.
- Web and agent on one small VM or two services; Caddy/Nginx for HTTPS; block `/internal` from the internet.
- systemd or PM2, one unit each; agent run with the production start command in current LiveKit docs; allow drain on shutdown.
- Persistent disk for `storage/`; database and file backups with a tested restore.
- LiveKit webhook → `https://<host>/webhooks/livekit`.
- Monitor readiness, failed sessions, agent registration, provider errors, latency, quota.
- Sleeping free hosts delay agent join; keep the worker always on for demos.

Containers are optional. Self-hosted LiveKit is optional and needs the ports and TURN described in LIVEKIT.md.

Production assets included in this repository:
- [deploy/docucall-web.service](../deploy/docucall-web.service)
- [deploy/docucall-agent.service](../deploy/docucall-agent.service)
- [deploy/Caddyfile](../deploy/Caddyfile)
- [scripts/backup.sh](../scripts/backup.sh) and [scripts/restore.sh](../scripts/restore.sh)
- [docs/runbooks/operations.md](runbooks/operations.md)
