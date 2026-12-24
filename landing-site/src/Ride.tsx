import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from './motion';

/*
 * The closing scene: a delivery cyclist circles the wordmark on a ring road, passing in front of
 * the letters and then behind them. Original drawing; the only words on it are our own.
 */

const LAP_MS = 9000;
const PARKED = 2.05; // where the rider stands (radians) when motion is reduced: front right

// The road, in percent of its box. The near side is wider than the far side.
const OUTER = { cx: 50, cy: 50, rx: 50, ry: 50 };
const INNER = { cx: 50, cy: 46, rx: 41.5, ry: 34 };
const LANE = {
  cx: 50,
  rx: (OUTER.rx + INNER.rx) / 2,
  cy: (OUTER.cy + INNER.cy) / 2,
  ry: (OUTER.ry + INNER.ry) / 2,
};

// Bicycle and body joints, in the drawing's own units.
const HIP = { x: 83, y: 92 };
const CRANK = { x: 95, y: 152, r: 13 };
const THIGH = 39;
const SHIN = 40;

/** Hip to knee to pedal for a crank angle; the knee always bends forwards. */
function leg(angle: number) {
  const foot = { x: CRANK.x + CRANK.r * Math.cos(angle), y: CRANK.y + CRANK.r * Math.sin(angle) };
  const dx = foot.x - HIP.x;
  const dy = foot.y - HIP.y;
  const d = Math.min(Math.hypot(dx, dy), THIGH + SHIN - 0.5);
  const along = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, THIGH * THIGH - along * along));
  const knee = { x: HIP.x + (along * dx + out * dy) / d, y: HIP.y + (along * dy - out * dx) / d };
  const p = (n: number) => n.toFixed(1);
  return {
    limb: `M${HIP.x} ${HIP.y}L${p(knee.x)} ${p(knee.y)}L${p(foot.x)} ${p(foot.y - 5)}`,
    shoe: `M${p(foot.x - 5)} ${p(foot.y - 2)}h13`,
    crank: `M${CRANK.x} ${CRANK.y}L${p(foot.x)} ${p(foot.y)}`,
  };
}

const START = { near: leg(0.6), far: leg(0.6 + Math.PI) };

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 152)`}>
      <circle r="33" className="bike__tyre" />
      <g data-wheel>
        {[0, 30, 60, 90, 120, 150].map((a) => (
          <path key={a} d="M-31 0H31" transform={`rotate(${a})`} className="bike__spoke" />
        ))}
      </g>
      <circle r="4" className="bike__hub" />
    </g>
  );
}

function Cyclist() {
  return (
    <svg className="cyclist" viewBox="0 0 200 190" aria-hidden="true">
      <g data-leg="far" className="cyclist__far">
        <path data-part="crank" d={START.far.crank} className="bike__crank" />
        <path data-part="limb" d={START.far.limb} className="cyclist__leg" />
        <path data-part="shoe" d={START.far.shoe} className="cyclist__shoe" />
      </g>
      <Wheel x={45} />
      <Wheel x={155} />
      <path className="bike__frame" d="M45 152L80 108L95 152ZM80 108L133 103M95 152L135 112M130 93L155 152" />
      <path className="bike__bar" d="M130 93L128 86L142 84" />
      <path className="bike__bar" d="M80 108L77 98" />
      <path className="bike__saddle" d="M66 97H89" />
      <circle cx={CRANK.x} cy={CRANK.y} r="8" className="bike__ring" />
      <g data-body>
        <path className="cyclist__torso" d="M84 86L108 53" />
        <g transform="translate(74 48) rotate(-9)">
          <rect x="-29" y="-29" width="55" height="55" rx="6" className="cyclist__box" />
          <path d="M-29 -15H26" className="cyclist__lid" />
          <text data-label x="-1.5" y="16" className="cyclist__label">24</text>
        </g>
        <path className="cyclist__neck" d="M111 48L117 36" />
        <circle cx="120" cy="28" r="11.5" className="cyclist__skin" />
        <path className="cyclist__helmet" d="M105 26C105 11 117 6 126 9C134 12 138 19 138 24Z" />
        <path className="cyclist__sleeve" d="M108 54L119 70" />
        <path className="cyclist__arm" d="M119 70L125 78L140 83" />
      </g>
      <g data-leg="near">
        <path data-part="crank" d={START.near.crank} className="bike__crank" />
        <path data-part="limb" d={START.near.limb} className="cyclist__leg" />
        <path data-part="shoe" d={START.near.shoe} className="cyclist__shoe" />
      </g>
    </svg>
  );
}

const ellipse = (e: typeof OUTER) => ({ cx: e.cx, cy: e.cy, rx: e.rx, ry: e.ry });

export function Ride() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const riderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    const rider = riderRef.current;
    if (!scene || !rider) return;
    const road = scene.querySelector<SVGElement>('.ride__road')!;
    const turn = rider.querySelector<HTMLElement>('.ride__turn')!;
    const label = rider.querySelector<SVGElement>('[data-label]')!;
    const body = rider.querySelector<SVGElement>('[data-body]')!;
    const wheels = [...rider.querySelectorAll<SVGElement>('[data-wheel]')];
    const legs = (['near', 'far'] as const).map((side) => ({
      phase: side === 'near' ? 0 : Math.PI,
      parts: (['limb', 'shoe', 'crank'] as const).map(
        (part) => [part, rider.querySelector(`[data-leg="${side}"] [data-part="${part}"]`)!] as const,
      ),
    }));
    let box = { x: 0, y: 0, w: 0, h: 0 };

    const draw = (theta: number, pedal: number) => {
      const near = Math.sin(theta); // 1 in front of the word, -1 behind it
      const x = box.x + (box.w * (LANE.cx - LANE.rx * Math.cos(theta))) / 100;
      const y = box.y + (box.h * (LANE.cy + LANE.ry * near)) / 100;
      const facing = Math.max(-1, Math.min(1, near * 4)); // swings round at each end of the loop
      rider.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${(0.8 + 0.2 * near).toFixed(3)})`;
      rider.style.zIndex = near >= 0 ? '3' : '1';
      turn.style.transform = `scaleX(${facing.toFixed(3)})`;
      label.setAttribute('transform', facing < 0 ? 'translate(-3 0) scale(-1 1)' : ''); // keep "24" readable
      body.setAttribute('transform', `translate(0 ${(Math.sin(pedal * 2) * 0.9).toFixed(2)})`);
      wheels.forEach((w) => w.setAttribute('transform', `rotate(${((pedal * 2.2 * 180) / Math.PI % 360).toFixed(1)})`));
      legs.forEach(({ phase, parts }) => {
        const pose = leg(pedal + phase);
        parts.forEach(([part, el]) => el.setAttribute('d', pose[part]));
      });
    };

    const still = prefersReducedMotion();
    let theta = still ? PARKED : 0.35;
    let pedal = 0.6;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = Math.min(64, last ? now - last : 16);
      last = now;
      theta = (theta + (dt / LAP_MS) * 2 * Math.PI) % (2 * Math.PI);
      pedal += dt * 0.0062;
      draw(theta, pedal);
      raf = requestAnimationFrame(tick);
    };

    const ro = new ResizeObserver(() => {
      const from = scene.getBoundingClientRect();
      const to = road.getBoundingClientRect();
      box = { x: to.left - from.left, y: to.top - from.top, w: to.width, h: to.height };
      draw(theta, pedal);
    });
    ro.observe(scene);
    // Ride only while the scene is on screen.
    const io = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      last = 0;
      if (entry.isIntersecting && !still) raf = requestAnimationFrame(tick);
    });
    io.observe(scene);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <div className="ride" ref={sceneRef} aria-hidden="true">
      <svg className="ride__road" viewBox="0 0 100 100" preserveAspectRatio="none">
        <ellipse {...ellipse(OUTER)} className="ride__tarmac" />
        <ellipse {...ellipse(INNER)} className="ride__island" />
        <ellipse {...ellipse(LANE)} className="ride__line" />
      </svg>
      <span className="ride__word">Fleet24</span>
      <div className="ride__rider" ref={riderRef}>
        <div className="ride__turn">
          <span className="ride__shadow" />
          <Cyclist />
        </div>
      </div>
    </div>
  );
}
