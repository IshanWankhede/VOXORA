'use strict';

(function initSmoothScroll() {
  document.addEventListener('DOMContentLoaded', () => {
    if (
      typeof window.Lenis !== 'function' ||
      window.__docucallLenis ||
      document.body.getAttribute('data-page-view') === 'overview'
    ) {
      return;
    }

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse =
      window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

    // Respect reduced motion and preserve native touch scrolling on mobile/tablets
    if (reduced || coarse) {
      return;
    }

    const lenis = new window.Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.2,
    });

    window.__docucallLenis = lenis;

    // Single shared loop synced with GSAP ticker + ScrollTrigger
    if (window.gsap) {
      if (window.ScrollTrigger) {
        lenis.on('scroll', window.ScrollTrigger.update);
      }
      window.gsap.ticker.add((time) => {
        lenis.raf(time * 1000);
      });
      window.gsap.ticker.lagSmoothing(0);
    } else {
      let rafId = null;
      const raf = (time) => {
        lenis.raf(time);
        rafId = window.requestAnimationFrame(raf);
      };
      rafId = window.requestAnimationFrame(raf);
      window.addEventListener('pagehide', () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
        }
        lenis.destroy();
      }, { once: true });
    }

    // Smooth anchor navigation
    document.addEventListener('click', (e) => {
      const anchor = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!anchor) {
        return;
      }
      const id = anchor.getAttribute('href');
      if (!id || id === '#') {
        return;
      }
      const target = document.querySelector(id);
      if (target) {
        e.preventDefault();
        lenis.scrollTo(target, { offset: -72 });
      }
    });

    window.addEventListener('pagehide', () => {
      lenis.destroy();
      window.__docucallLenis = null;
    }, { once: true });
  });
})();
