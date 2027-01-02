'use strict';

const { env } = require('../config/env');
const logger = require('../utils/logger');

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_COOLDOWN_MS = 5000;

/**
 * Dispatches the GitHub Actions one-shot ingestion workflow when documents are queued.
 * Coalesces bursts, never throws, and never logs credentials.
 */
function createIngestionDispatchService(options = {}) {
  const token = options.token !== undefined ? options.token : env.GITHUB_ACTIONS_TOKEN;
  const repository = options.repository !== undefined ? options.repository : env.GITHUB_REPOSITORY;
  const workflow = options.workflow !== undefined ? options.workflow : env.GITHUB_INGEST_WORKFLOW;
  const ref = options.ref !== undefined ? options.ref : env.GITHUB_INGEST_REF;
  const fetchFn = options.fetchFn || globalThis.fetch;
  const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const cooldownMs = typeof options.cooldownMs === 'number' ? options.cooldownMs : DEFAULT_COOLDOWN_MS;
  const log = options.logger || logger;

  let inFlightPromise = null;
  let lastDispatchedAt = 0;

  function isConfigured() {
    return Boolean(token && repository && workflow && ref && typeof fetchFn === 'function');
  }

  function sanitizeErrorMessage(err) {
    const raw = err && err.message ? String(err.message) : 'Dispatch request failed';
    return token ? raw.split(token).join('[REDACTED]') : raw;
  }

  async function executeDispatch({ documentId, reason }) {
    const url = `https://api.github.com/repos/${repository}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`;
    const controller = new AbortController();
    let timer = null;
    let onAbort = null;

    const abortPromise = new Promise((_, reject) => {
      onAbort = () => {
        const err = new Error('GitHub Actions dispatch timed out');
        err.name = 'AbortError';
        reject(err);
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });

    timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const fetchPromise = Promise.resolve(
        fetchFn(url, {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json',
            'User-Agent': 'voxora-ingest-dispatcher',
          },
          body: JSON.stringify({ ref }),
          signal: controller.signal,
        })
      );
      // Prevent late rejection from becoming unhandled if abortPromise wins the race.
      fetchPromise.catch(() => {});

      const res = await Promise.race([fetchPromise, abortPromise]);

      if (res.ok) {
        lastDispatchedAt = Date.now();
        log.info(
          { repository, workflow, ref, documentId, reason, status: res.status },
          'Triggered GitHub Actions ingestion workflow'
        );
        return { dispatched: true, status: res.status };
      }

      const rateLimitRemaining = res.headers?.get?.('x-ratelimit-remaining') ?? undefined;
      log.warn(
        {
          repository,
          workflow,
          ref,
          documentId,
          reason,
          status: res.status,
          rateLimitRemaining,
        },
        'GitHub Actions ingestion dispatch failed'
      );
      return { dispatched: false, reason: 'http_error', status: res.status };
    } catch (err) {
      const failureReason = err && err.name === 'AbortError' ? 'timeout' : 'network_error';
      log.warn(
        {
          repository,
          workflow,
          ref,
          documentId,
          reason,
          failureReason,
          err: {
            name: err && err.name ? err.name : 'Error',
            code: err && err.code ? err.code : undefined,
            message: sanitizeErrorMessage(err),
          },
        },
        'GitHub Actions ingestion dispatch error'
      );
      return { dispatched: false, reason: failureReason };
    } finally {
      clearTimeout(timer);
      if (onAbort) {
        controller.signal.removeEventListener('abort', onAbort);
      }
    }
  }

  async function dispatchIngest({ documentId, reason = 'upload' } = {}) {
    if (!isConfigured()) {
      log.debug({ documentId, reason }, 'GitHub Actions ingestion dispatch skipped: not configured');
      return { dispatched: false, reason: 'not_configured' };
    }

    if (inFlightPromise) {
      log.debug({ documentId, reason }, 'GitHub Actions ingestion dispatch coalesced: in flight');
      return { dispatched: false, reason: 'in_flight' };
    }

    if (cooldownMs > 0 && lastDispatchedAt > 0 && Date.now() - lastDispatchedAt < cooldownMs) {
      log.debug({ documentId, reason }, 'GitHub Actions ingestion dispatch coalesced: cooldown');
      return { dispatched: false, reason: 'coalesced' };
    }

    const run = executeDispatch({ documentId, reason }).finally(() => {
      if (inFlightPromise === run) {
        inFlightPromise = null;
      }
    });
    inFlightPromise = run;
    return run;
  }

  function triggerInBackground(context = {}) {
    const promise = dispatchIngest(context).catch(() => ({
      dispatched: false,
      reason: 'unexpected_error',
    }));
    return promise;
  }

  async function whenIdle() {
    if (inFlightPromise) {
      await inFlightPromise;
    }
  }

  return {
    isConfigured,
    dispatchIngest,
    triggerInBackground,
    whenIdle,
  };
}

module.exports = {
  createIngestionDispatchService,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_COOLDOWN_MS,
};
