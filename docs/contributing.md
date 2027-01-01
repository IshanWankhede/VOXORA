# Contributing & Developer Setup

## Prerequisites
- **Node.js** `>=22.0.0` and `npm`
- **MongoDB Atlas** cluster (or local MongoDB for non-`$vectorSearch` dev)
- Optional for full stack: **Upstash Redis**, **Cloudinary**, **Google Gemini**, **LiveKit Cloud**, **Sarvam AI**, and **Brevo SMTP** (or use `mock` / `local` / `memory` in `.env` for offline development)

## Local Setup

1. **Clone & install**
   ```bash
   git clone https://github.com/IshanWankhede/VOXORA.git
   cd VOXORA
   npm ci
   ```
2. **Configure `.env`**
   ```bash
   cp .env.example .env
   ```
3. **Initialize Atlas indexes & admin (first-time setup)**
   ```bash
   npm run db:indexes
   npm run db:vector-index
   npm run create-admin
   ```
4. **Run the 3 processes (separate terminals)**
   ```bash
   npm run dev:web       # Web & API server (:3000)
   npm run start:worker  # Document ingestion & session cleanup worker
   npm run dev:agent     # LiveKit voice agent
   ```
5. **Run with Docker Compose**
   ```bash
   docker compose build
   docker compose up -d
   ```

## Pull Request & Code Expectations
- Keep CommonJS (`'use strict';`) — do not introduce TypeScript, React, or frontend build steps.
- Follow conventional commits (`feat(...)`, `fix(...)`, `perf(...)`, `docs(...)`).
- Never commit `.env`, secrets, or real user data.
- All PRs must pass:
  ```bash
  npm run lint
  npm test
  npm run test:e2e
  npm audit --omit=dev
  ```
