import { useEffect, useRef, useState } from 'react';

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Adds `is-in` once the element enters the viewport. Content stays visible without JS. */
export function useReveal<T extends HTMLElement>(threshold = 0.2) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { threshold, rootMargin: '0px 0px -8% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, inView] as const;
}

/** Calls `fn` at most once per frame while the page scrolls or resizes. */
export function useScrollFrame(fn: () => void, enabled = true) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      fnRef.current();
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [enabled]);
}

/** Gentle vertical drift for one large image: desktop, fine pointer, motion allowed. */
export function useDepth<T extends HTMLElement>(strength = 0.06) {
  const ref = useRef<T>(null);
  const [enabled] = useState(
    () =>
      typeof window !== 'undefined' &&
      !prefersReducedMotion() &&
      window.matchMedia('(min-width: 960px) and (pointer: fine)').matches,
  );
  useScrollFrame(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const fromCenter = r.top + r.height / 2 - window.innerHeight / 2;
    el.style.transform = `translate3d(0, ${(-fromCenter * strength).toFixed(1)}px, 0)`;
  }, enabled);
  return ref;
}
