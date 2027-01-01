# VOXORA Operations Runbook

## 1. Prerequisites
- Linux host with Node.js 22+, Caddy (or Nginx), `systemd`, and `mongodb-database-tools` (`mongodump` / `mongorestore`).
- MongoDB Atlas cluster (recommended for `$vectorSearch`) with a least-privilege application user.
- LiveKit Cloud project (recommended) with API key/secret and webhook configured to:
  `https://<your-domain>/webhooks/livekit`
- Valid `GEMINI_API_KEY`, `GEMINI_LLM_MODEL`, and `SARVAM_API_KEY`.

## 2. Clean Host Deployment
1. Create a non-root service user and directories:
   ```bash
   sudo useradd --system --home /opt/voxora --shell /usr/sbin/nologin VOXORA
   sudo mkdir -p /opt/voxora /etc/VOXORA /var/log/caddy
   sudo chown -R VOXORA:VOXORA /opt/voxora
   ```
2. Deploy application code to `/opt/voxora` and install exact dependencies:
   ```bash
   sudo -u VOXORA npm ci --omit=dev
   ```
3. Configure separate environment files (mode `0600`, owned by `root:VOXORA` or `VOXORA:VOXORA`):
   - `/etc/VOXORA/web.env` (include `NODE_ENV=production`, `PORT=3000`, `APP_BASE_URL=https://<domain>`, `MONGODB_URI`, `SESSION_SECRET`, `LIVEKIT_*`, `INTERNAL_API_TOKEN`, `GEMINI_*`, `VECTOR_STORE=atlas`, `EMBEDDING_PROVIDER=gemini`, `LLM_PROVIDER=gemini`, `STT_PROVIDER=sarvam`, `TTS_PROVIDER=sarvam`, `SARVAM_API_KEY`).
   - `/etc/VOXORA/agent.env` (same `LIVEKIT_*`, `AGENT_NAME`, `INTERNAL_API_TOKEN`, `WEB_INTERNAL_URL=http://127.0.0.1:3000`, `GEMINI_*`, `SARVAM_API_KEY`, `STT_PROVIDER=sarvam`, `TTS_PROVIDER=sarvam`, `LLM_PROVIDER=gemini`).
   - Production refuses `mock` providers and `devkey`/`secret` LiveKit credentials automatically.
4. Sync MongoDB indexes and create the Atlas vector search index:
   ```bash
   sudo -u VOXORA env $(grep -v '^#' /etc/VOXORA/web.env | xargs) npm run db:indexes
   sudo -u VOXORA env $(grep -v '^#' /etc/VOXORA/web.env | xargs) node scripts/create-vector-index.js
   ```
5. Provision the first admin account:
   ```bash
   sudo -u VOXORA env $(grep -v '^#' /etc/VOXORA/web.env | xargs) npm run admin:create
   ```
6. Install and start `systemd` units + Caddy:
   ```bash
   sudo cp deploy/VOXORA-web.service deploy/VOXORA-agent.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now VOXORA-web VOXORA-agent
   sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```

## 3. Health & Verification Checks
- `curl -fsS https://<domain>/healthz` → `200 {"data":{"status":"ok"},...}`
- `curl -fsS https://<domain>/readyz` → `200 {"data":{"status":"ok","checks":{"mongo":"up"}},...}`
- `curl -i https://<domain>/internal/v1/ping` → **`403`** (blocked by Caddy)
- `journalctl -u VOXORA-web -n 50` and `journalctl -u VOXORA-agent -n 50` for startup logs.

## 4. Backup & Restore Drill
Run daily via cron or systemd timer:
```bash
MONGODB_URI="..." STORAGE_DIR=/opt/voxora/storage BACKUP_DIR=/var/backups/VOXORA ./scripts/backup.sh
```
Restore drill (test into a staging database/directory):
```bash
MONGODB_URI="<staging-uri>" ./scripts/restore.sh /var/backups/VOXORA/<timestamp> /tmp/restore-test
```

## 5. Graceful Restarts & Monitoring
- `sudo systemctl restart VOXORA-web` sends `SIGTERM` and waits up to 30 s for HTTP server, ingestion worker, and MongoDB to close cleanly.
- `sudo systemctl restart VOXORA-agent` sends `SIGTERM` and waits up to 60 s for active jobs to drain and flush pending transcript messages.
- Monitor: `/readyz` uptime, `failed` session count, `error` events in `sessionevents`, `metadata.avgFirstAudioMs`, disk usage of `storage/`, and provider API quotas (LiveKit, Sarvam, Gemini).

## 6. Secret Rotation
- Rotate `INTERNAL_API_TOKEN` in both `/etc/VOXORA/web.env` and `/etc/VOXORA/agent.env`, then restart both services together.
- Rotate `SESSION_SECRET`, `GEMINI_API_KEY`, `SARVAM_API_KEY`, and LiveKit credentials on exposure.
