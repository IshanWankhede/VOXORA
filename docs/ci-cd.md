# CI/CD Pipeline

VOXORA uses **GitHub Actions** with two decoupled workflows so unverified commits or pull requests can never reach production.

## 1. Continuous Integration ([.github/workflows/ci.yml](file:///d:/Codes/Projects/VOXORA/.github/workflows/ci.yml))

- **Triggers:** `push` and `pull_request` targeting `main`.
- **Concurrency:** `ci-${{ github.ref }}` with `cancel-in-progress: true`.
- **Runner & Environment:** `ubuntu-latest`, Node.js `22` (`actions/setup-node@v4` with `cache: npm`), using isolated `test`/`mock`/`local`/`memory` environment variables (no production secrets or paid API calls required).
- **Steps:**
  1. `npm ci`
  2. `npm run lint` (`eslint .`)
  3. `npm test` (unit, API, security, and integration tests)
  4. `npx playwright install --with-deps chromium` + `npm run test:e2e`
  5. `npm audit --omit=dev`

## 2. Production Deployment ([.github/workflows/deploy.yml](file:///d:/Codes/Projects/VOXORA/.github/workflows/deploy.yml))

- **Trigger:** `workflow_run` watching `CI` (`types: [completed]`, `branches: [main]`).
- **Safety Gate:** `build-and-push-arm64` runs **only** if `github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push'`. Pull requests and failed CI runs never trigger deployment.
- **Concurrency:** `production-deploy` with `cancel-in-progress: false` to prevent overlapping or aborted production deployments.
- **Commit Pinning:** Both jobs check out `ref: ${{ github.event.workflow_run.head_sha }}` — the exact commit verified by CI.
- **Jobs:**
  1. **`build-and-push-arm64` (`ubuntu-24.04-arm`):**
     - Uses `permissions: contents: read, packages: write` and `${{ secrets.GITHUB_TOKEN }}` to log in to `ghcr.io`.
     - Builds native `linux/arm64` image from [Dockerfile](file:///d:/Codes/Projects/VOXORA/Dockerfile) (`node:22-bookworm-slim`) and pushes `ghcr.io/ishanwankhede/voxora:sha-<12>` and `:arm64-latest`.
  2. **`deploy-vercel` (`ubuntu-latest`, `needs: [build-and-push-arm64]`):**
     - Runs `vercel pull --yes --environment=production`, `vercel build --prod`, and `vercel deploy --prebuilt --prod`.

## Required GitHub Secrets

| Secret Name | Purpose |
|---|---|
| `VERCEL_TOKEN` | Vercel CLI non-interactive authentication |
| `VERCEL_ORG_ID` | Vercel team/account identifier |
| `VERCEL_PROJECT_ID` | Target Vercel project identifier |

*(GHCR publishing uses the built-in `GITHUB_TOKEN`; no OCI SSH key is stored in GitHub.)*

## OCI Pull & Rollback Mechanics ([deploy/oci/voxora-update.sh](file:///d:/Codes/Projects/VOXORA/deploy/oci/voxora-update.sh))

> **Note:** Configured in the repository and ready for use, but **not currently active** because no OCI VM has been provisioned yet.

- Uses `flock -n 9` (`/run/voxora-update.lock`) so timer runs never overlap.
- Pulls `arm64-latest` first; if the pull fails, `set -euo pipefail` aborts without touching running containers.
- Compares the pulled image ID against `/opt/voxora/.current-image-id`; if changed, saves `.previous-image-id` + tags `:rollback`, runs `docker compose up -d`, and automatically restores the previous image if container startup fails.

### Vercel Production Event-Driven Ingestion Dispatch

When a document is persisted in MongoDB with `status: 'queued'`, the web backend triggers `.github/workflows/ingest-worker.yml` non-blockingly via `POST /repos/{owner}/{repo}/actions/workflows/{workflow}/dispatches` (retaining the `*/5 * * * *` cron schedule as a recovery fallback):

1. Create a **Fine-grained Personal Access Token** in GitHub (**Settings → Developer settings → Personal access tokens → Fine-grained tokens**):
   - **Repository access:** Only select repositories → `IshanWankhede/VOXORA`
   - **Repository permissions:** `Actions` → **Read and write** (no other write permissions required)
2. In **Vercel Dashboard → Project Settings → Environment Variables** (**Production** environment), configure:
   - `GITHUB_ACTIONS_TOKEN` = `<fine-grained PAT>` (server-only; never expose to frontend)
   - `GITHUB_REPOSITORY` = `IshanWankhede/VOXORA`
   - `GITHUB_INGEST_WORKFLOW` = `ingest-worker.yml`
   - `GITHUB_INGEST_REF` = `main`
3. Redeploy Vercel Production so the new environment variables take effect, upload a document, and verify a new `workflow_dispatch` run starts automatically under **GitHub → Actions → Ingestion Worker**.

## Releasing Safely

1. Open a PR to `main` and wait for **CI** (`lint`, `npm test`, `test:e2e`, `npm audit --omit=dev`) to pass.
2. Merge to `main`; `CI` re-runs on the merge commit and triggers `Deploy Production`.
3. Verify `https://voxora-kohl.vercel.app/healthz` and `/readyz`.
4. To roll back Vercel: `vercel rollback <previous-deployment-url>`.
