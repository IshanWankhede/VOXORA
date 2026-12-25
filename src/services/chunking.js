'use strict';

const DEFAULT_TARGET_CHARS = 1600;
const DEFAULT_OVERLAP_CHARS = 200;
const HARD_MAX_CHARS = 4000;
const MAX_CHUNKS = 2000;

function estimateTokens(text) {
  return Math.max(1, Math.ceil(text.length / 4));
}

function isHeadingLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 100) {
    return false;
  }
  if (/^#{1,6}\s+/.test(trimmed)) {
    return true;
  }
  if (/^\d+(\.\d+)*\s+\S/.test(trimmed) && !/[.!?।]$/.test(trimmed)) {
    return true;
  }
  if (/^[A-Z0-9\s\-:&/]{4,}$/.test(trimmed) && /[A-Z]/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Split a long paragraph into sentences (including Devanagari danda `।`).
 */
function splitSentences(text) {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  const parts = trimmed.split(/(?<=[.!?।])\s+/u);
  const out = [];
  for (const part of parts) {
    const p = part.trim();
    if (!p) {
      continue;
    }
    if (p.length <= HARD_MAX_CHARS) {
      out.push(p);
    } else {
      for (let i = 0; i < p.length; i += HARD_MAX_CHARS) {
        out.push(p.slice(i, i + HARD_MAX_CHARS).trim());
      }
    }
  }
  return out;
}

/**
 * Split normalized text into overlapping chunks without crossing document boundaries.
 * Follows DOCUMENT_PROCESSING.md: target 1600 chars, overlap 200, hard max 4000, max 2000 chunks.
 * @param {string} text
 * @param {{ targetChars?: number, overlapChars?: number, maxChars?: number, maxChunks?: number, page?: number }} [options]
 */
function chunkText(text, options = {}) {
  const targetChars = Math.min(options.targetChars || DEFAULT_TARGET_CHARS, HARD_MAX_CHARS);
  const overlapChars = Math.max(0, Math.min(options.overlapChars ?? DEFAULT_OVERLAP_CHARS, targetChars - 1));
  const maxChars = Math.min(options.maxChars || HARD_MAX_CHARS, HARD_MAX_CHARS);
  const maxChunks = options.maxChunks || MAX_CHUNKS;
  const page = Number.isInteger(options.page) && options.page > 0 ? options.page : 1;

  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return [];
  }

  const rawBlocks = cleaned
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const units = [];
  let currentHeading = null;

  for (const block of rawBlocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1 && isHeadingLine(lines[0])) {
      currentHeading = lines[0].replace(/^#{1,6}\s+/, '').trim();
      continue;
    }

    let headingForBlock = currentHeading;
    let bodyLines = lines;
    if (lines.length > 1 && isHeadingLine(lines[0])) {
      currentHeading = lines[0].replace(/^#{1,6}\s+/, '').trim();
      headingForBlock = currentHeading;
      bodyLines = lines.slice(1);
    }

    const bodyText = bodyLines.join(' ').trim();
    if (!bodyText) {
      continue;
    }

    if (bodyText.length <= targetChars) {
      units.push({ text: bodyText, heading: headingForBlock, page });
    } else {
      const sentences = splitSentences(bodyText);
      for (const sentence of sentences) {
        if (sentence.length <= maxChars) {
          units.push({ text: sentence, heading: headingForBlock, page });
        } else {
          for (let i = 0; i < sentence.length; i += maxChars) {
            units.push({
              text: sentence.slice(i, i + maxChars).trim(),
              heading: headingForBlock,
              page,
            });
          }
        }
      }
    }
  }

  if (units.length === 0 && currentHeading) {
    units.push({ text: currentHeading, heading: currentHeading, page });
  }

  const chunks = [];
  let currentText = '';
  let chunkHeading = null;
  let chunkPage = page;

  function pushChunk() {
    const finalText = currentText.trim().slice(0, maxChars);
    if (!finalText) {
      return;
    }
    chunks.push({
      index: chunks.length,
      text: finalText,
      page: chunkPage,
      heading: chunkHeading || undefined,
      tokenEstimate: estimateTokens(finalText),
    });
  }

  for (const unit of units) {
    if (!currentText) {
      currentText = unit.text;
      chunkHeading = unit.heading;
      chunkPage = unit.page;
      continue;
    }

    const candidate = `${currentText}\n\n${unit.text}`;
    if (candidate.length <= targetChars) {
      currentText = candidate;
      if (!chunkHeading && unit.heading) {
        chunkHeading = unit.heading;
      }
      continue;
    }

    pushChunk();

    const tail =
      overlapChars > 0 ? currentText.slice(Math.max(0, currentText.length - overlapChars)).trim() : '';
    const overlapped = tail ? `${tail} ${unit.text}` : unit.text;

    if (overlapped.length <= maxChars) {
      currentText = overlapped;
    } else {
      currentText = unit.text.slice(0, maxChars);
    }
    chunkHeading = unit.heading;
    chunkPage = unit.page;
  }

  if (currentText) {
    pushChunk();
  }

  if (chunks.length > maxChunks) {
    const err = new Error(`Document exceeds maximum of ${maxChunks} chunks`);
    err.code = 'TOO_LARGE_TEXT';
    throw err;
  }

  return chunks;
}

module.exports = {
  chunkText,
  splitSentences,
  estimateTokens,
  DEFAULT_TARGET_CHARS,
  DEFAULT_OVERLAP_CHARS,
  HARD_MAX_CHARS,
  MAX_CHUNKS,
};
