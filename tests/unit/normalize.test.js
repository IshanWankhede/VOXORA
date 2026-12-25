'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeText, normalizePages } = require('../../src/services/extraction/normalize');

test('normalizeText applies Unicode NFC, joins hyphens, strips controls, and keeps currency/dates', () => {
  const decomposedDevanagari = 'कि'.normalize('NFD');
  const input = `\uFEFF${decomposedDevanagari}\r\nadmis-\nsions   open\x00 on 2026-12-25 for ₹5,000.\r\n\r\n\r\nNext line.`;
  const result = normalizeText(input);

  assert.equal(result.includes('\uFEFF'), false);
  assert.equal(result.includes('\x00'), false);
  assert.equal(result.includes('\r'), false);
  assert.ok(result.startsWith(decomposedDevanagari.normalize('NFC')));
  assert.ok(result.includes('admissions open on 2026-12-25 for ₹5,000.'));
  assert.equal(result.includes('\n\n\n'), false);
});

test('normalizePages drops repeated headers and footers across pages', () => {
  const pages = [
    { page: 1, text: 'Header Line\nUnique content one.\nFooter Page' },
    { page: 2, text: 'Header Line\nUnique content two.\nFooter Page' },
    { page: 3, text: 'Header Line\nUnique content three.\nFooter Page' },
    { page: 4, text: 'Header Line\nUnique content four.\nFooter Page' },
  ];

  const out = normalizePages(pages);
  assert.equal(out.text.includes('Header Line'), false);
  assert.equal(out.text.includes('Footer Page'), false);
  assert.ok(out.text.includes('Unique content one.'));
  assert.ok(out.text.includes('Unique content four.'));
  assert.equal(out.charCount, out.text.length);
});
