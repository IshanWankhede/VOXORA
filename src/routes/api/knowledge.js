'use strict';

const express = require('express');
const { z } = require('zod');
const { createDocumentService } = require('../../services/documentService');
const { createRetrievalService } = require('../../services/retrievalService');
const createKnowledgeController = require('../../controllers/knowledgeController');
const { requireAuthApi } = require('../../middleware/requireAuth');
const { csrfProtection } = require('../../middleware/csrf');
const { createAiSearchRateLimiter } = require('../../middleware/rateLimit');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');

const chunksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const searchBodySchema = z.object({
  query: z.string().trim().min(1).max(500),
  documentIds: z.array(z.string().min(1)).min(1).max(5),
  topK: z.coerce.number().int().min(1).max(20).default(5),
});

function createKnowledgeRouter(options = {}) {
  const router = express.Router();
  const documentService = options.documentService || createDocumentService();
  const retrievalService = options.retrievalService || createRetrievalService();
  const controller = createKnowledgeController({ documentService, retrievalService });
  const searchLimiter = options.searchRateLimiter || createAiSearchRateLimiter();

  router.use(requireAuthApi);

  router.post(
    '/search',
    csrfProtection,
    searchLimiter,
    validate(searchBodySchema),
    asyncHandler(controller.search)
  );

  router.get(
    '/documents/:id/chunks',
    validate(chunksQuerySchema, 'query'),
    asyncHandler(controller.listChunks)
  );

  return router;
}

module.exports = createKnowledgeRouter;
