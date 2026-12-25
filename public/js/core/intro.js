'use strict';

(function initVoxoraIntro() {
  const STORAGE_KEY = 'voxora-intro-seen';

  document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.getElementById('voxora-intro');
    if (!overlay) {
      return;
    }

    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      return;
    }

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      alreadySeen = false;
    }

    if (alreadySeen) {
      return;
    }

    try {
      window.sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }

    overlay.hidden = false;

    const glow = overlay.querySelector('.voxora-intro-glow');
    const point = overlay.querySelector('.voxora-intro-point');
    const strokes = overlay.querySelectorAll('.voxora-stroke');
    const apex = overlay.querySelector('.voxora-intro-apex');
    const letters = overlay.querySelectorAll('.voxora-letter');
    const tagline = overlay.querySelector('.voxora-intro-tagline');

    strokes.forEach((path) => {
      if (typeof path.getTotalLength === 'function') {
        const len = Math.ceil(path.getTotalLength());
        path.style.strokeDasharray = String(len);
        path.style.strokeDashoffset = String(len);
      }
    });

    if (!window.gsap) {
      window.setTimeout(() => {
        overlay.hidden = true;
      }, 600);
      return;
    }

    const tl = window.gsap.timeline({
      onComplete: () => {
        overlay.hidden = true;
      },
    });

    // Scene 1: The void -> luminous point + subtle ambient glow
    tl.to(point, { opacity: 1, scale: 1, duration: 0.35, ease: 'power2.out' })
      .to(glow, { opacity: 0.85, scale: 1, duration: 0.9, ease: 'power2.out' }, '<')
      // Scene 2: Custom V symbol strokes draw themselves
      .to(point, { opacity: 0, scale: 2.2, duration: 0.3, ease: 'power2.in' }, '+=0.08')
      .to(
        strokes,
        {
          strokeDashoffset: 0,
          duration: 0.85,
          stagger: 0.08,
          ease: 'power3.inOut',
        },
        '-=0.22'
      )
      .to(apex, { opacity: 1, duration: 0.3, ease: 'power2.out' }, '-=0.2')
      // Scene 3: VOXORA display wordmark reveal
      .to(
        letters,
        {
          opacity: 1,
          y: 0,
          duration: 0.6,
          stagger: 0.045,
          ease: 'power4.out',
        },
        '-=0.15'
      )
      // Scene 4: Brand statement
      .to(
        tagline,
        {
          opacity: 1,
          y: 0,
          duration: 0.5,
          ease: 'power3.out',
        },
        '-=0.2'
      )
      // Scene 5: Hold briefly, expand glow, dissolve smoothly into the app
      .to(glow, { scale: 1.5, opacity: 0.25, duration: 0.55, ease: 'power2.inOut' }, '+=0.38')
      .to(
        overlay,
        {
          opacity: 0,
          duration: 0.5,
          ease: 'power2.inOut',
        },
        '-=0.4'
      );
  });
})();
