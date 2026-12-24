import { useEffect, useRef } from 'react';
import { drawCyclist, LAMP, project, type Pose } from './cyclist';
import { clamp01, prefersReducedMotion } from './motion';

/*
 * The last delivery. In the dark, a headlight passes behind the wordmark; the rider rounds the F,
 * his light switches the letters on one by one, and he stops with a foot down. It plays once each
 * time the scene comes into view. With reduced motion only the finished frame is drawn.
 */

const WORD = [...'Fleet24'];
const INK = '#07130d';
const LIME = '217, 240, 120';
const GLOW = '246, 255, 208';

const FAR = 0.7; // size behind the word, compared with in front of it
const FPS = 120; // steps per second in the planned ride
const BEHIND = 2;
const TURN = 1.3;
const BRAKE = 1.2;
const STAND = 0.6;
const REACH = 2.2; // how far ahead of the lamp a letter switches on, in rider units

type Step = { x: number; y: number; scale: number; pose: Pose; front: boolean };

type Stage = { width: number; wordLeft: number; baseline: number; ground: number; rest: number; unit: number };

/** The whole ride, one entry per 1/120 s, so any frame can be drawn on its own. */
function plan({ width, wordLeft, baseline, ground, rest, unit }: Stage): Step[] {
  const start = width + 1.4 * unit;
  const facing = wordLeft * 0.5; // where he looks straight at us, clear of the F
  const speed = (start - facing) / (BEHIND + TURN / Math.PI);
  const radius = (speed * TURN) / Math.PI;
  const left = facing + radius;
  const cruise = speed * 1.15;
  const distance = rest - left;
  const brake = Math.min(BRAKE, (2 * distance) / cruise);
  const steady = distance / cruise - brake / 2;
  const stop = BEHIND + TURN + steady + brake;

  const steps: Step[] = [];
  let rolled = 0;
  let coasting = 0;
  for (let i = 0; i <= Math.ceil((stop + STAND) * FPS); i++) {
    const t = i / FPS;
    let x: number;
    let y = baseline;
    let scale = unit * FAR;
    let heading = -Math.PI;
    let lean = 0;
    if (t < BEHIND) {
      x = start - speed * t;
    } else if (t < BEHIND + TURN) {
      const a = ((t - BEHIND) / TURN) * Math.PI;
      const near = (1 - Math.cos(a)) / 2;
      x = left - radius * Math.sin(a);
      y = baseline + (ground - baseline) * near;
      scale = unit * (FAR + (1 - FAR) * near);
      heading = -Math.PI + a;
      lean = -0.1 * Math.sin(a);
    } else {
      const f = t - BEHIND - TURN;
      const b = Math.min(brake, Math.max(0, f - steady));
      x = left + cruise * Math.min(f, steady) + cruise * (b - (b * b) / (2 * brake));
      y = ground;
      scale = unit;
      heading = 0;
    }
    const last = steps[i - 1];
    if (last) rolled += Math.hypot(x - last.x, y - last.y) / scale;
    if (t < stop - brake) coasting = rolled; // he stops pedalling before he brakes
    const s = clamp01((t - stop + 0.15) / 0.5);
    steps.push({
      x, y, scale,
      front: heading > -Math.PI / 2,
      pose: { heading, lean, rolled, crank: Math.min(rolled, coasting), stand: s * s * (3 - 2 * s) },
    });
  }
  // Pedalling ends with the right pedal back, ready for that foot to come down.
  steps.forEach(({ pose }) => { pose.crank = Math.PI + (pose.crank - coasting) * 0.95; });
  return steps;
}

/** A soft round light, drawn once and then only stretched: building gradients every frame is slow. */
const HOT = [[0, 1], [0.12, 0.37], [0.4, 0.085], [1, 0]]; // a small hot point
const SOFT = [[0, 1], [0.28, 0.72], [0.55, 0.32], [0.8, 0.07], [1, 0]];
const sprites = new Map<string, HTMLCanvasElement>();
function sprite(rgb: string) {
  let c = sprites.get(rgb);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    // close to an inverse-square fall-off, so there is no visible edge
    for (const [stop, a] of (rgb === GLOW ? HOT : SOFT)) g.addColorStop(stop, `rgba(${rgb}, ${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    sprites.set(rgb, c);
  }
  return c;
}
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, alpha: number) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(sprite(rgb), x - rx, y - ry, 2 * rx, 2 * ry);
  ctx.globalAlpha = 1;
}

function paint(ctx: CanvasRenderingContext2D, { x, y, scale, pose }: Step) {
  const { heading } = pose;
  const point = (px: number, py: number): [number, number] => {
    const [a, b] = project([px, py, 0], heading, pose.lean);
    return [a * scale, b * scale];
  };
  const side = Math.abs(Math.cos(heading));
  const towards = Math.max(0, -Math.sin(heading));
  const lamp = point(LAMP[0], LAMP[1]);
  ctx.save();
  ctx.translate(x, y);

  // The beam: three nested wedges make a soft edge. Then the light it leaves on the ground.
  const far = LAMP[0] + 5.2;
  const tip = point(far, 0.9);
  for (const [top, bottom, alpha] of [[1.95, -0.1, 0.1], [1.7, 0.1, 0.12], [1.45, 0.4, 0.14]]) {
    const beam = ctx.createLinearGradient(lamp[0], lamp[1], tip[0], tip[1]);
    beam.addColorStop(0, `rgba(${GLOW}, ${alpha * side})`);
    beam.addColorStop(1, `rgba(${GLOW}, 0)`);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(...lamp);
    ctx.lineTo(...point(far, top));
    ctx.lineTo(...point(far, bottom));
    ctx.closePath();
    ctx.fill();
  }
  const pool = point(LAMP[0] + 2.4, 0);
  glow(ctx, pool[0], pool[1], (0.9 + 1.7 * side) * scale, 0.2 * scale, GLOW, 0.2 * side);

  // Tyres touch the ground
  for (const wheel of [-1, 1.05]) {
    const [cx, cy] = point(wheel, 0);
    glow(ctx, cx, cy, 0.55 * scale, 0.09 * scale, '0, 0, 0', 0.8);
  }

  const edge = Math.max(1, scale * 0.02);
  drawCyclist(ctx, pose, scale, INK, { colour: `rgb(${LIME})`, x: edge * (Math.cos(heading) >= 0 ? 1 : -1) * Math.max(0.35, side), y: -edge });

  // The lamp itself, and the flare as it swings past us
  const flare = (0.5 + 1.2 * towards ** 4) * scale;
  glow(ctx, lamp[0], lamp[1], flare, flare, GLOW, 0.95);
  ctx.fillStyle = `rgb(${GLOW})`;
  ctx.beginPath();
  ctx.arc(lamp[0], lamp[1], (0.06 + 0.07 * towards) * scale, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
}

export function Ride() {
  const sceneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const [back, front] = [...scene.querySelectorAll('canvas')].map((c) => c.getContext('2d')!);
    const letters = [...scene.querySelectorAll<HTMLElement>('.ride__lit > span')];
    const still = prefersReducedMotion();
    let steps: Step[] = [];
    let middles: number[] = [];
    let size = { w: 0, h: 0, dpr: 1 };
    let at = 0;
    let raf = 0;
    let began = 0;
    let playing = false;
    let wasFront = false;

    const draw = () => {
      const step = steps[at];
      if (!step) return;
      const ctx = step.front ? front : back;
      const clear = (c: CanvasRenderingContext2D) => {
        c.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
        c.clearRect(0, 0, size.w, size.h);
      };
      clear(back);
      if (step.front || wasFront) clear(front);
      wasFront = step.front;
      // Light around him, so the silhouette never sinks into the dark. Always behind the word: it must not dim lit letters.
      glow(back, step.x, step.y - 1.8 * step.scale, 2.8 * step.scale, 2.4 * step.scale, '45, 110, 80', 0.55);
      paint(ctx, step);
      // The light decides which letters are on, never a clock of their own.
      const reach = step.x + Math.cos(step.pose.heading) * (LAMP[0] + REACH) * step.scale;
      letters.forEach((l, i) => { if (step.front && reach > middles[i]) l.classList.add('is-lit'); });
      scene.classList.toggle('is-done', at === steps.length - 1);
    };

    const tick = (now: number) => {
      began ||= now;
      at = Math.min(steps.length - 1, Math.round(((now - began) / 1000) * FPS));
      draw();
      raf = at < steps.length - 1 ? requestAnimationFrame(tick) : 0;
    };
    const reset = () => {
      cancelAnimationFrame(raf);
      playing = false;
      began = 0;
      at = 0;
      letters.forEach((l) => l.classList.remove('is-lit'));
      draw();
    };

    const measure = () => {
      const box = scene.getBoundingClientRect();
      size = { w: box.width, h: box.height, dpr: Math.min(2, window.devicePixelRatio || 1) };
      for (const { canvas } of [back, front]) {
        canvas.width = Math.round(size.w * size.dpr);
        canvas.height = Math.round(size.h * size.dpr);
      }
      const spans = letters.map((l) => l.getBoundingClientRect());
      middles = spans.map((r) => r.left - box.left + r.width / 2);
      const mark = scene.querySelector('.ride__mark')!.getBoundingClientRect();
      const wasDone = at > 0 && at === steps.length - 1;
      steps = plan({
        width: size.w,
        wordLeft: spans[0].left - box.left,
        baseline: mark.top - box.top,
        ground: mark.bottom - box.top,
        rest: mark.left - box.left,
        unit: mark.width,
      });
      if (still || wasDone) at = steps.length - 1;
      at = Math.min(at, steps.length - 1);
      draw();
    };

    const ro = new ResizeObserver(measure);
    ro.observe(scene);
    document.fonts?.ready.then(measure);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (still) return;
        if (!entry.isIntersecting) reset();
        else if (entry.intersectionRatio >= 0.55 && !playing) {
          playing = true;
          raf = requestAnimationFrame(tick);
        }
      },
      { threshold: [0, 0.55] },
    );
    io.observe(scene);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <div className="ride" ref={sceneRef} aria-hidden="true">
      <canvas />
      <div className="ride__word">
        <span className="ride__unlit">{WORD.map((l, i) => <span key={i}>{l}</span>)}</span>
        <span className="ride__lit">{WORD.map((l, i) => <span key={i}>{l}</span>)}</span>
      </div>
      <canvas />
      {/* Sizes the ride in CSS: left = where he stops, top = the letters' baseline, bottom = the ground, width = one unit. */}
      <span className="ride__mark" />
    </div>
  );
}
