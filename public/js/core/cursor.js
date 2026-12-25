'use strict';

(function initCustomCursor() {
  document.addEventListener('DOMContentLoaded', () => {
    const finePointer =
      window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!finePointer || reduced) {
      return;
    }

    const dot = document.createElement('div');
    dot.className = 'dc-cursor-dot';
    dot.setAttribute('aria-hidden', 'true');

    const ring = document.createElement('div');
    ring.className = 'dc-cursor-ring';
    ring.setAttribute('aria-hidden', 'true');

    const labelEl = document.createElement('span');
    labelEl.className = 'dc-cursor-label';
    ring.appendChild(labelEl);

    document.body.appendChild(dot);
    document.body.appendChild(ring);

    let mouseX = -100;
    let mouseY = -100;
    let ringX = -100;
    let ringY = -100;
    let visible = false;
    let rafId = null;

    const STATE_CLASSES = [
      'cursor-interactive',
      'cursor-text',
      'cursor-drag',
      'cursor-disabled',
      'cursor-labeled',
    ];

    function setState(state, labelText) {
      STATE_CLASSES.forEach((cls) => document.body.classList.remove(cls));
      if (state) {
        document.body.classList.add(state);
      }
      if (labelText) {
        labelEl.textContent = labelText;
        document.body.classList.add('cursor-labeled');
      } else {
        labelEl.textContent = '';
      }
    }

    function detectTarget(el) {
      if (!el || typeof el.closest !== 'function') {
        setState('', '');
        return;
      }

      const disabledEl = el.closest('[disabled], [aria-disabled="true"]');
      if (disabledEl) {
        setState('cursor-disabled', '');
        return;
      }

      const explicit = el.closest('[data-cursor]');
      if (explicit) {
        const mode = explicit.getAttribute('data-cursor');
        const label = explicit.getAttribute('data-cursor-label') || '';
        if (mode === 'drag') {
          setState('cursor-drag', label);
          return;
        }
        if (mode === 'text') {
          setState('cursor-text', '');
          return;
        }
        setState('cursor-interactive', label);
        return;
      }

      if (el.closest('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="submit"]), textarea, [contenteditable="true"]')) {
        setState('cursor-text', '');
        return;
      }

      if (el.closest('a, button, select, summary, label.upload-zone, label.voice-doc-item, .card-interactive, .dock-item, .cmd-item')) {
        setState('cursor-interactive', '');
        return;
      }

      setState('', '');
    }

    function render() {
      ringX += (mouseX - ringX) * 0.16;
      ringY += (mouseY - ringY) * 0.16;

      dot.style.transform = `translate3d(${mouseX.toFixed(1)}px, ${mouseY.toFixed(1)}px, 0) translate(-50%, -50%)`;
      ring.style.transform = `translate3d(${ringX.toFixed(1)}px, ${ringY.toFixed(1)}px, 0) translate(-50%, -50%)`;

      if (Math.abs(mouseX - ringX) > 0.25 || Math.abs(mouseY - ringY) > 0.25) {
        rafId = window.requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    }

    document.addEventListener('pointermove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      if (!visible) {
        visible = true;
        ringX = mouseX;
        ringY = mouseY;
        document.body.classList.add('has-custom-cursor');
      }
      if (!rafId) {
        rafId = window.requestAnimationFrame(render);
      }
    }, { passive: true });

    document.addEventListener('pointerover', (e) => {
      detectTarget(e.target);
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      visible = false;
      document.body.classList.remove('has-custom-cursor');
      setState('', '');
    });

    document.addEventListener('dragover', () => {
      setState('cursor-drag', 'DROP');
    }, { passive: true });

    document.addEventListener('drop', () => {
      setState('', '');
    }, { passive: true });

    document.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) {
        setState('', '');
      }
    }, { passive: true });
  });
})();
