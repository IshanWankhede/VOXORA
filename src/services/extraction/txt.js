'use strict';

const fs = require('node:fs/promises');

async function extractTxt(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  const text = raw.replace(/^\uFEFF/, '');
  return {
    pages: [{ page: 1, text }],
    text,
  };
}

module.exports = { extractTxt };
