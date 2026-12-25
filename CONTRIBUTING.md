# Contributing to VOXORA

Thank you for your interest in contributing to **VOXORA**!

## Development Workflow

1. Fork or branch from `main`.
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Copy `.env.example` to `.env` and configure local values (never commit `.env` or real credentials).
4. Make your changes following the repository conventions:
   - CommonJS (`'use strict';`) in `src/`, `agent/`, and `shared/`.
   - Read environment variables only in `src/config/env.js` (enforced by ESLint).
   - Keep Express routes thin and business logic inside `src/services/`.
   - Update relevant documentation in `docs/` when changing APIs, schemas, or UI behavior.
5. Run checks before submitting:
   ```bash
   npm run lint
   npm test
   ```

## Pull Requests

- Keep pull requests focused and well-scoped.
- Include tests for new features or bug fixes.
- Do not include `storage/` uploads, `.env`, logs, or internal prompt files in commits.
