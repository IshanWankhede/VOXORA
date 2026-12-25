'use strict';

const mammoth = require('mammoth');

async function extractDocx(filePath) {
  const result = await mammoth.extractRawText({ path: filePath });
  const text = typeof result.value === 'string' ? result.value : '';
  return {
    pages: [{ page: 1, text }],
    text,
  };
}

module.exports = { extractDocx };
