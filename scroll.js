// Idea Machine — the scroll journey from the sky into the app (GSAP ScrollTrigger).
//
// It measures how far you've scrolled between the top of the sky and the
// start of the app (0 → 1) and shares it as the "descent" progress:
//   • sky.js uses it to move the camera down through the clouds and shift colours
//   • CSS uses --descent and --mist for the fallback sky and the cloud haze
// It also fades the title away and gently reveals the app.
// If GSAP can't load, a plain scroll listener does the same job.

(function () {
  'use strict';

  const root = document.documentElement;
  const hero = document.getElementById('top');
  const app = document.getElementById('app');
  if (!hero || !app) return;

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function setProgress(p) {
    p = Math.min(1, Math.max(0, p));
    window.__descent = p;
    root.style.setProperty('--descent', p.toFixed(4));
    // Cloud haze peaks while passing through the cloud deck
    const mist = reduce ? 0 : Math.max(0, 1 - Math.abs(p - 0.5) / 0.28);
    root.style.setProperty('--mist', mist.toFixed(3));
    window.dispatchEvent(new CustomEvent('descent', { detail: p }));
  }

  // Plain fallback (no GSAP)
  function fallback() {
    const update = () => {
      const start = hero.offsetTop;
      const end = app.offsetTop;
      setProgress((window.scrollY - start) / Math.max(1, end - start));
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  if (!window.gsap || !window.ScrollTrigger) {
    fallback();
    return;
  }

  const { gsap, ScrollTrigger } = window;
  gsap.registerPlugin(ScrollTrigger);

  // 1) Descent progress, smoothed so the camera glides instead of jumping
  const state = { p: 0 };
  gsap.to(state, {
    p: 1,
    ease: 'none',
    onUpdate: () => setProgress(state.p),
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      endTrigger: app,
      end: 'top top',
      scrub: reduce ? true : 1.2,
    },
  });

  // 2) Title, tagline and scroll cue drift away as you leave the sky
  gsap
    .timeline({ scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: reduce ? true : 0.8 } })
    .to('.hero-cue', { autoAlpha: 0, duration: 0.15 }, 0)
    .to('.hero-tagline', { autoAlpha: 0, y: reduce ? 0 : -30, duration: 0.45 }, 0.05)
    .to('.hero-title', reduce
      ? { autoAlpha: 0, duration: 0.8 }
      : { autoAlpha: 0, y: -90, letterSpacing: '0.32em', duration: 0.8 }, 0.1);

  // 3) The app arrives: panels rise gently into place
  if (!reduce) {
    gsap.from('.machine .topbar, .machine .input-panel, .machine .results', {
      autoAlpha: 0,
      y: 48,
      duration: 1.1,
      ease: 'power3.out',
      stagger: 0.12,
      scrollTrigger: { trigger: app, start: 'top 80%', once: true },
    });
  }

  setProgress(0);
})();
