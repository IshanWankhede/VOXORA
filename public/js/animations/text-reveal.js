'use strict';

(function initTextReveal() {
  document.addEventListener('DOMContentLoaded', () => {
    if (!window.gsap) {
      return;
    }

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      return;
    }

    if (window.ScrollTrigger) {
      window.gsap.registerPlugin(window.ScrollTrigger);
    }

    // 1. Masked editorial line reveal (hero & primary headings)
    const lineGroups = document.querySelectorAll('[data-reveal="lines"]');
    lineGroups.forEach((group) => {
      const lines = window.DocuCallSplitText
        ? window.DocuCallSplitText.splitLines(group)
        : Array.from(group.querySelectorAll('.editorial-line-inner'));
      if (lines.length === 0) {
        return;
      }
      window.gsap.from(lines, {
        yPercent: 112,
        opacity: 0,
        duration: 0.9,
        stagger: 0.085,
        ease: 'power4.out',
        clearProps: 'transform,opacity',
      });
    });

    // 2. Word-by-word masked reveal for selected headings (never body paragraphs)
    const wordTargets = document.querySelectorAll('[data-reveal="words"]');
    wordTargets.forEach((el) => {
      if (!window.DocuCallSplitText) {
        return;
      }
      const words = window.DocuCallSplitText.splitWords(el);
      if (words.length === 0) {
        return;
      }
      const config = {
        yPercent: 105,
        opacity: 0,
        duration: 0.65,
        stagger: 0.045,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      };
      if (window.ScrollTrigger) {
        config.scrollTrigger = {
          trigger: el,
          start: 'top 88%',
          once: true,
        };
      }
      window.gsap.from(words, config);
    });

    // 3. Subtle scroll-linked parallax on oversized display statements
    if (window.ScrollTrigger) {
      document.querySelectorAll('[data-parallax="display"]').forEach((el) => {
        window.gsap.to(el, {
          xPercent: -3,
          ease: 'none',
          scrollTrigger: {
            trigger: el,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.6,
          },
        });
      });
    }
  });
})();
