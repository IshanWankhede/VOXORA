'use strict';

const fs = require('node:fs/promises');
const { PDFParse, PasswordException } = require('pdf-parse');

async function extractPdf(filePath) {
  const data = await fs.readFile(filePath);
  const parser = new PDFParse({ data });

  try {
    const result = await parser.getText();
    const pages = Array.isArray(result.pages)
      ? result.pages.map((p) => ({
          page: Number(p.num) || 1,
          text: typeof p.text === 'string' ? p.text : '',
        }))
      : [];
    const text = typeof result.text === 'string' ? result.text : pages.map((p) => p.text).join('\n\n');

    return { pages, text };
  } catch (err) {
    if (
      err instanceof PasswordException ||
      (err && err.name === 'PasswordException') ||
      (err && /password/i.test(String(err.message || '')))
    ) {
      const encrypted = new Error('PDF is password protected');
      encrypted.code = 'ENCRYPTED_FILE';
      throw encrypted;
    }
    throw err;
  } finally {
    await parser.destroy().catch(() => {});
  }
}

module.exports = { extractPdf };
