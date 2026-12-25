'use strict';

/**
 * Normalize extracted document text while keeping digits, currency symbols, and dates intact.
 * Applies Unicode NFC normalization (important for Devanagari).
 */
function normalizeText(input) {
  if (typeof input !== 'string') {
    return '';
  }

  let text = input.replace(/^\uFEFF/, '').normalize('NFC');
  // Unify line endings
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Remove non-whitespace ASCII control characters (keep \n and \t)
  // eslint-disable-next-line no-control-regex
  text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  // Join hyphenated word breaks across lines
  text = text.replace(/(\p{L})-\n(\p{L})/gu, '$1$2');
  // Collapse horizontal whitespace on each line and trim line ends
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n');
  // Collapse 3+ consecutive newlines to a single blank line
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  return text;
}

/**
 * Remove header/footer lines that repeat on most pages (>= 60% of pages when >= 3 pages),
 * then normalize each page and return combined normalized text and pages.
 * @param {Array<{ page: number, text: string }>} rawPages
 */
function normalizePages(rawPages) {
  const pages = Array.isArray(rawPages)
    ? rawPages.map((p, idx) => ({
        page: Number.isInteger(p.page) && p.page > 0 ? p.page : idx + 1,
        text: normalizeText(p.text || ''),
      }))
    : [];

  if (pages.length >= 3) {
    const lineCounts = new Map();
    for (const p of pages) {
      const uniqueLines = new Set(
        p.text
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && line.length <= 120)
      );
      for (const line of uniqueLines) {
        lineCounts.set(line, (lineCounts.get(line) || 0) + 1);
      }
    }

    const threshold = Math.ceil(pages.length * 0.6);
    const repeated = new Set();
    for (const [line, count] of lineCounts.entries()) {
      if (count >= threshold) {
        repeated.add(line);
      }
    }

    if (repeated.size > 0) {
      for (const p of pages) {
        p.text = p.text
          .split('\n')
          .filter((line) => !repeated.has(line.trim()))
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
    }
  }

  const nonEmptyPages = pages.filter((p) => p.text.length > 0);
  const combined = nonEmptyPages.map((p) => p.text).join('\n\n').trim();

  return {
    pages: nonEmptyPages,
    text: combined,
    charCount: combined.length,
  };
}

module.exports = {
  normalizeText,
  normalizePages,
};
