'use strict';

(function initSplitText() {
  /**
   * Lightweight, accessible text splitter (no premium SplitText plugin required).
   * Preserves the full string for screen readers via aria-label on the host element
   * and marks visual wrapper spans aria-hidden="true".
   */
  function splitWords(el) {
    if (!el || el.dataset.splitDone === 'true') {
      return [];
    }
    const text = (el.textContent || '').trim();
    if (!text) {
      return [];
    }
    el.setAttribute('aria-label', text);
    el.dataset.splitDone = 'true';

    const words = text.split(/\s+/);
    const fragment = document.createDocumentFragment();
    const nodes = [];

    words.forEach((word) => {
      const mask = document.createElement('span');
      mask.className = 'split-word-mask';
      mask.setAttribute('aria-hidden', 'true');

      const inner = document.createElement('span');
      inner.className = 'split-word';
      inner.textContent = word;

      mask.appendChild(inner);
      fragment.appendChild(mask);
      nodes.push(inner);
    });

    el.replaceChildren(fragment);
    return nodes;
  }

  function splitLines(el) {
    if (!el) {
      return [];
    }
    const existing = el.querySelectorAll('.editorial-line-inner');
    if (existing.length > 0) {
      return Array.from(existing);
    }
    const text = (el.textContent || '').trim();
    if (!text) {
      return [];
    }
    const mask = document.createElement('span');
    mask.className = 'editorial-line';
    const inner = document.createElement('span');
    inner.className = 'editorial-line-inner';
    inner.textContent = text;
    mask.appendChild(inner);
    el.replaceChildren(mask);
    return [inner];
  }

  window.DocuCallSplitText = {
    splitWords,
    splitLines,
  };
})();
