'use strict';

(function initGsapAnimations() {
  document.addEventListener('DOMContentLoaded', () => {
    if (!window.gsap) {
      return;
    }
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      return;
    }

    const header = document.querySelector('.page-header');
    if (header) {
      window.gsap.from(header, {
        y: 12,
        opacity: 0,
        duration: 0.55,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }

    const cards = document.querySelectorAll('.grid-auto .card, .voice-setup-grid > .card');
    if (cards.length > 0) {
      window.gsap.from(cards, {
        y: 14,
        opacity: 0,
        duration: 0.5,
        stagger: 0.06,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }
  });
})();
