'use strict';

(function initFloatingDock() {
  document.addEventListener('DOMContentLoaded', () => {
    const dock = document.querySelector('[data-dock]');
    if (!dock) {
      return;
    }

    const items = Array.from(dock.querySelectorAll('.dock-item'));
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer =
      window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    // Subtle entrance animation
    if (window.gsap && !reduced) {
      window.gsap.from(dock, {
        y: 18,
        opacity: 0,
        duration: 0.55,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }

    if (!finePointer || reduced) {
      return;
    }

    function resetScales() {
      items.forEach((item) => {
        item.style.transform = '';
      });
    }

    function updateMagnification(clientX) {
      items.forEach((item) => {
        const rect = item.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const dist = Math.abs(clientX - centerX);
        const radius = 110;
        const proximity = Math.max(0, 1 - dist / radius);
        const scale = 1 + proximity * proximity * 0.19;
        const lift = -(proximity * proximity * 6);
        item.style.transform = `translate3d(0, ${lift.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
      });
    }

    dock.addEventListener('pointermove', (e) => {
      updateMagnification(e.clientX);
    });

    dock.addEventListener('pointerleave', resetScales);
  });
})();
