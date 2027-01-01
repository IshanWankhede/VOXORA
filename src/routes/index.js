'use strict';

const express = require('express');
const { getDbStatus, isDbConnected } = require('../config/db');
const { checkRedisHealth } = require('../config/redis');
const createAuthRouter = require('./api/auth');
const createDocumentsRouter = require('./api/documents');
const createKnowledgeRouter = require('./api/knowledge');
const createSessionsRouter = require('./api/sessions');
const createInternalRouter = require('./internal');
const pagesRouter = require('./pages');

function createRoutes(options = {}) {
  const router = express.Router();

  router.get('/healthz', (req, res) => {
    res.status(200).json({
      data: {
        status: 'ok',
      },
      meta: {
        requestId: req.id,
      },
    });
  });

  router.get('/readyz', (req, res) => {
    const mongo = getDbStatus();

    if (isDbConnected()) {
      return res.status(200).json({
        data: {
          status: 'ok',
          checks: {
            mongo,
          },
        },
        meta: {
          requestId: req.id,
        },
      });
    }

    return res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database unavailable',
        details: [{ mongo }],
      },
      meta: {
        requestId: req.id,
      },
    });
  });

  router.get('/health/redis', async (req, res) => {
    const redis = await checkRedisHealth();
    const statusCode = redis.status === 'down' ? 503 : 200;

    if (statusCode === 503) {
      return res.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Redis unavailable',
          details: [{ redis: redis.status }],
        },
        meta: {
          requestId: req.id,
        },
      });
    }

    return res.status(200).json({
      data: {
        status: 'ok',
        checks: {
          redis: redis.status,
        },
      },
      meta: {
        requestId: req.id,
      },
    });
  });

  router.use('/api/v1/auth', createAuthRouter(options.auth));
  router.use('/api/v1/documents', createDocumentsRouter(options.documents));
  router.use('/api/v1/knowledge', createKnowledgeRouter(options.knowledge));
  router.use('/api/v1/sessions', createSessionsRouter(options.sessions));
  router.use('/internal/v1', createInternalRouter(options.internal));
  router.use(pagesRouter);

  return router;
}

module.exports = createRoutes;
