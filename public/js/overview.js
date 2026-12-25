'use strict';

(function initOverviewPage() {
  const stage = document.getElementById('ov-stage');
  if (!stage) {
    return;
  }

  const reduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mount existing Three.js Scarf Character factory without modifying it
  const modelContainer = document.getElementById('ov-model-canvas');
  let character = null;

  function mountCharacter() {
    if (!modelContainer || character) {
      return;
    }
    if (!window.DocuCallCharacter || !window.DocuCallCharacter.createScarfCharacterController) {
      modelContainer.setAttribute('data-fallback', 'true');
      return;
    }
    const stateManager = window.DocuCallCharacterStateManager
      ? window.DocuCallCharacterStateManager.createCharacterStateManager('idle')
      : null;

    try {
      character = window.DocuCallCharacter.createScarfCharacterController({
        container: modelContainer,
        stateManager,
        framing: 'hero',
      });
      if (!character) {
        modelContainer.setAttribute('data-fallback', 'true');
        return;
      }
      character.initialize().catch(() => {
        modelContainer.setAttribute('data-fallback', 'true');
      });
    } catch {
      modelContainer.setAttribute('data-fallback', 'true');
    }
  }

  if (window.DocuCallCharacter) {
    mountCharacter();
  } else {
    window.addEventListener('docucall:character-ready', mountCharacter, { once: true });
    window.setTimeout(() => {
      if (!character && modelContainer && !modelContainer.querySelector('canvas')) {
        modelContainer.setAttribute('data-fallback', 'true');
      }
    }, 3500);
  }

  // Hovering "Start conversation" pulses a monochrome ring around the model
  const startVoiceBtn = document.getElementById('ov-start-voice');
  if (startVoiceBtn) {
    startVoiceBtn.addEventListener('mouseenter', () => stage.classList.add('is-voice-hover'));
    startVoiceBtn.addEventListener('mouseleave', () => stage.classList.remove('is-voice-hover'));
    startVoiceBtn.addEventListener('focus', () => stage.classList.add('is-voice-hover'));
    startVoiceBtn.addEventListener('blur', () => stage.classList.remove('is-voice-hover'));
  }

  // GSAP Orchestrated Intro (< 2s), respecting prefers-reduced-motion
  if (window.gsap && !reduced) {
    const gsap = window.gsap;
    const light = document.getElementById('ov-light');
    const wordmark = document.getElementById('ov-wordmark');
    const modelStage = document.getElementById('ov-model-stage');
    const animTexts = document.querySelectorAll('.ov-anim-text');
    const metricLines = document.querySelectorAll('.ov-metric-line');
    const countEls = document.querySelectorAll('.ov-metric-num[data-count]');

    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

    if (light) {
      tl.from(light, { scale: 0.65, opacity: 0, duration: 0.75, clearProps: 'transform,opacity' }, 0);
    }

    if (wordmark) {
      tl.fromTo(
        wordmark,
        {
          opacity: 0,
          letterSpacing: '-0.065em',
          fontVariationSettings: "'wght' 800, 'wdth' 75",
        },
        {
          opacity: 1,
          letterSpacing: '-0.025em',
          fontVariationSettings: "'wght' 800, 'wdth' 115",
          duration: 0.95,
          clearProps: 'opacity',
        },
        0.1
      );
    }

    if (modelStage) {
      tl.from(
        modelStage,
        { y: 28, opacity: 0, duration: 0.85, clearProps: 'opacity' },
        0.25
      );
    }

    if (animTexts.length > 0) {
      tl.from(
        animTexts,
        { y: 18, opacity: 0, duration: 0.6, stagger: 0.08, clearProps: 'transform,opacity' },
        0.45
      );
    }

    if (metricLines.length > 0) {
      tl.from(
        metricLines,
        { scaleX: 0, opacity: 0, duration: 0.5, stagger: 0.05, clearProps: 'transform,opacity' },
        0.65
      );
    }

    countEls.forEach((el) => {
      const target = Number(el.getAttribute('data-count')) || 0;
      const isDecimal = String(target).includes('.');
      const obj = { val: 0 };
      tl.to(
        obj,
        {
          val: target,
          duration: 0.9,
          ease: 'power2.out',
          onUpdate: () => {
            el.textContent = isDecimal ? (Math.round(obj.val * 10) / 10).toFixed(1) : String(Math.round(obj.val));
          },
        },
        0.6
      );
    });
  }

  window.addEventListener(
    'pagehide',
    () => {
      if (character && typeof character.dispose === 'function') {
        character.dispose();
        character = null;
      }
    },
    { once: true }
  );
})();
