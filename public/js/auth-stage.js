'use strict';

(function initAuthStage() {
  document.addEventListener('DOMContentLoaded', () => {
    const viewport = document.querySelector('.auth-viewport');
    if (!viewport) {
      return;
    }

    function emitAuthState(state, extra = {}) {
      window.dispatchEvent(
        new CustomEvent('voxora:auth-state', {
          detail: { state, ...extra },
        })
      );
    }

    window.VoxoraAuthStage = { emitAuthState };

    const panel = viewport.querySelector('.auth-panel');
    if (panel) {
      panel.addEventListener('focusin', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
          emitAuthState('focus', { field: e.target.name || e.target.id });
        }
      });

      panel.addEventListener('focusout', () => {
        window.setTimeout(() => {
          const active = document.activeElement;
          if (!active || !panel.contains(active) || active.tagName !== 'INPUT') {
            emitAuthState('blur');
          }
        }, 20);
      });

      panel.addEventListener('input', (e) => {
        if (e.target && e.target.tagName === 'INPUT') {
          emitAuthState('typing', { field: e.target.name || e.target.id });
        }
      });
    }

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!window.gsap || reduced) {
      return;
    }

    const tl = window.gsap.timeline({ defaults: { ease: 'power3.out' } });
    const showcase = viewport.querySelector('.auth-showcase');
    const steps = viewport.querySelectorAll('.auth-step');
    const panelEl = viewport.querySelector('.auth-panel');

    if (showcase) {
      tl.from(showcase, { scale: 0.97, opacity: 0, duration: 0.65, clearProps: 'transform,opacity' });
    }
    if (steps.length > 0) {
      tl.from(
        steps,
        { y: 10, opacity: 0, duration: 0.4, stagger: 0.06, clearProps: 'transform,opacity' },
        '-=0.35'
      );
    }
    if (panelEl) {
      tl.from(
        panelEl,
        { y: 16, opacity: 0, duration: 0.55, clearProps: 'transform,opacity' },
        '-=0.45'
      );
    }
  });
})();
