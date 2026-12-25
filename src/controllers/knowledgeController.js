'use strict';

function createKnowledgeController({ documentService, retrievalService }) {
  async function listChunks(req, res) {
    const result = await documentService.listDocumentChunks({
      userId: req.adminId,
      documentId: req.params.id,
      page: req.query.page,
      limit: req.query.limit,
    });

    return res.status(200).json({
      data: result.items,
      meta: {
        requestId: req.id,
        pagination: result.pagination,
      },
    });
  }

  async function search(req, res) {
    const result = await retrievalService.search({
      userId: req.adminId,
      documentIds: req.body.documentIds,
      query: req.body.query,
      topK: req.body.topK,
    });

    return res.status(200).json({
      data: result,
      meta: {
        requestId: req.id,
      },
    });
  }

  return {
    listChunks,
    search,
  };
}

module.exports = createKnowledgeController;
