import { useEffect, useRef, useState, type RefObject } from 'react';

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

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

/**
 * The signature scene. `.panel` children stick, and each next panel slides over the last.
 * CSS does the sticking; this only measures heights and decorates with transform/opacity:
 * - the covered panel's `.panel__inner` shrinks and its `.panel__dim` darkens,
 * - `[data-arrive="x,y,scale,rotate"]` objects travel from that offset to rest as their panel enters.
 * - each `[data-rule]` row gets `--rule`, 0 to 1, as it rises into view, so its line draws across.
 * Without JS, or with reduced motion, the panels are ordinary sections.
 */
export function useStack(ref: RefObject<HTMLElement | null>) {
  const [enabled] = useState(() => !prefersReducedMotion());

  useEffect(() => {
    const stack = ref.current;
    if (!stack || !enabled || !('ResizeObserver' in window)) return;
    const panels = [...stack.querySelectorAll<HTMLElement>('.panel')];
    // A panel taller than the screen must scroll to its end before it sticks (see `.is-stacked .panel`).
    const ro = new ResizeObserver(() => {
      const heights = panels.map((p) => p.offsetHeight);
      panels.forEach((p, i) => p.style.setProperty('--h', `${heights[i]}px`));
      stack.classList.add('is-stacked');
    });
    panels.forEach((p) => ro.observe(p));
    return () => ro.disconnect();
  }, [ref, enabled]);

  useScrollFrame(() => {
    const stack = ref.current;
    if (!stack) return;
    const vh = window.innerHeight;
    const travel = window.innerWidth < 768 ? 0.8 : 1;
    const panels = [...stack.querySelectorAll<HTMLElement>('.panel')];
    // Read everything first, then write, so a frame never lays out twice.
    const tops = panels.map((p) => p.getBoundingClientRect().top);
    const arrivals = panels.map((panel, i) =>
      [...panel.querySelectorAll<HTMLElement>('[data-arrive]')].map((el) => {
        const offset = offsetWithin(el, panel);
        const entered = vh - (tops[i] + offset); // how far the object's resting place is above the fold
        const distance = Math.max(0.25 * vh, Math.min(0.7 * vh, vh - offset));
        return { el, left: 1 - clamp01(entered / distance) }; // distance still to travel, 1 to 0
      }),
    );
    const rules = panels.map((panel, i) => {
      const stickTop = Math.min(0, vh - panel.offsetHeight);
      return [...panel.querySelectorAll<HTMLElement>('[data-rule]')].map((el) => {
        const offset = offsetWithin(el, panel);
        // Low rows stop early when the panel sticks: finish before that. 64px allows for the mobile URL bar.
        const distance = Math.max(1, Math.min(0.3 * vh, vh - stickTop - offset - 64));
        return { el, drawn: clamp01((vh - tops[i] - offset) / distance) };
      });
    });
    panels.forEach((panel, i) => {
      rules[i].forEach(({ el, drawn }) => el.style.setProperty('--rule', drawn.toFixed(3)));
      if (i + 1 < panels.length) {
        const covered = clamp01(1 - tops[i + 1] / vh);
        const inner = panel.querySelector<HTMLElement>('.panel__inner');
        const dim = panel.querySelector<HTMLElement>('.panel__dim');
        if (inner) {
          inner.style.transform = covered ? `scale(${(1 - 0.06 * covered).toFixed(4)})` : '';
          promote(inner, covered);
        }
        if (dim) dim.style.opacity = (Number(dim.dataset.dim) * covered).toFixed(3);
      }
      arrivals[i].forEach(({ el, left }) => {
        const [x, y, scale, rotate] = el.dataset.arrive!.split(',').map(Number);
        const k = left * travel;
        el.style.transform = `translate3d(${(x * k).toFixed(1)}px, ${(y * k).toFixed(1)}px, 0) rotate(${(rotate * k).toFixed(2)}deg) scale(${(1 - (1 - scale) * k).toFixed(4)})`;
        promote(el, left);
      });
    });
  }, enabled);
}

/** Layout distance from the top of `ancestor`, ignoring transforms. */
function offsetWithin(el: HTMLElement, ancestor: HTMLElement) {
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== ancestor) {
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return y;
}

/** A GPU layer only while the element is part-way: large idle layers are costly on cheap phones. */
function promote(el: HTMLElement, progress: number) {
  el.style.willChange = progress > 0 && progress < 1 ? 'transform' : '';
}

/** Moves an element by `from` to `to` (percent of its height) while its parent crosses the viewport. */
export function useScrub<T extends HTMLElement>(from: number, to: number) {
  const ref = useRef<T>(null);
  const [enabled] = useState(() => !prefersReducedMotion());
  useScrollFrame(() => {
    const el = ref.current;
    const box = el?.parentElement?.getBoundingClientRect();
    if (!el || !box) return;
    // 0 when the parent's top is at the bottom of the screen, 1 once it has passed through
    const p = clamp01((window.innerHeight - box.top) / box.height);
    el.style.transform = `translate3d(0, ${(from + (to - from) * p).toFixed(2)}%, 0)`;
  }, enabled);
  return ref;
}

/** The camera pulls back: a cropped image opens out to its full frame as the frame nears mid-screen. */
export function usePullBack<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [enabled] = useState(() => !prefersReducedMotion());
  useScrollFrame(() => {
    const el = ref.current;
    const box = el?.parentElement?.getBoundingClientRect();
    if (!el || !box) return;
    const vh = window.innerHeight;
    const p = clamp01((vh - box.top) / (0.55 * vh + box.height / 2));
    const zoom = window.innerWidth < 960 ? 0.3 : 0.2;
    el.style.transform = `scale(${(1 + zoom * (1 - p)).toFixed(4)})`;
    promote(el, p);
  }, enabled);
  return ref;
}
