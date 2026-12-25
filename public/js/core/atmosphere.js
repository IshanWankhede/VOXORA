'use strict';

(function initAtmosphere() {
  document.addEventListener('DOMContentLoaded', () => {
    const finePointer =
      window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!finePointer || reduced) {
      return;
    }

    const root = document.documentElement;
    let rafId = null;
    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.25;
    let currentX = targetX;
    let currentY = targetY;
    let active = false;

    function tick() {
      currentX += (targetX - currentX) * 0.1;
      currentY += (targetY - currentY) * 0.1;
      root.style.setProperty('--cursor-x', `${currentX.toFixed(1)}px`);
      root.style.setProperty('--cursor-y', `${currentY.toFixed(1)}px`);

      if (Math.abs(targetX - currentX) > 0.4 || Math.abs(targetY - currentY) > 0.4) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    }

    document.addEventListener('pointermove', (e) => {
      targetX = e.clientX;
      targetY = e.clientY;
      if (!active) {
        active = true;
        document.body.classList.add('has-cursor-light');
      }
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      active = false;
      document.body.classList.remove('has-cursor-light');
    });
  });
})();
