/*
 * A delivery cyclist as a pure silhouette. The joints are 3D (x forward, y up, z towards the rider's
 * right), turned by heading and projected, so the rider makes a real turn. Every solid part is the
 * outline round a few spheres; one colour means no depth sorting. Units: a wheel is 0.65.
 */

type P = readonly [number, number, number];
type Ball = readonly [P, number];

export type Pose = {
  /** 0 rides right, -PI/2 rides at the viewer, -PI rides left. */
  heading: number;
  /** Distance covered, in units; turns the wheels. */
  rolled: number;
  crank: number;
  /** 0 riding, 1 stopped with a foot on the ground. */
  stand: number;
  lean: number;
};

const WHEEL = 0.65;
const REAR: P = [-1, WHEEL, 0];
const FRONT: P = [1.05, WHEEL, 0];
const CRANK: P = [-0.08, 0.55, 0];
export const LAMP: P = [0.86, 1.62, 0];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: P, b: P, t: number): P => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Projects a point to units right of and below the ground contact. */
export function project([x, y, z]: P, heading: number, lean = 0): [number, number] {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const yl = y * Math.cos(lean) - z * Math.sin(lean);
  const zl = y * Math.sin(lean) + z * Math.cos(lean);
  return [x * c + zl * s, -yl * 0.97 + (zl * c - x * s) * 0.24];
}

/** The middle joint of a two-bone limb, bent towards `hint`. */
function joint(a: P, b: P, l1: number, l2: number, hint: P): P {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const full = Math.hypot(v[0], v[1], v[2]);
  const u = v.map((n) => n / full);
  const d = Math.min(full, (l1 + l2) * 0.998);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const dot = hint[0] * u[0] + hint[1] * u[1] + hint[2] * u[2];
  const n = [hint[0] - dot * u[0], hint[1] - dot * u[1], hint[2] - dot * u[2]];
  const size = Math.hypot(n[0], n[1], n[2]) || 1;
  return [0, 1, 2].map((i) => a[i] + u[i] * along + (n[i] / size) * out) as unknown as P;
}

/** Convex outline round a set of points, always wound the same way. */
function hull(points: [number, number][]) {
  const p = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const q of list) {
      while (h.length > 1) {
        const [a, b] = [h[h.length - 2], h[h.length - 1]];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
}

const ROUND = Array.from({ length: 10 }, (_, i) => [Math.cos(i * 0.2 * Math.PI), Math.sin(i * 0.2 * Math.PI)]);

/** The whole silhouette at `scale` pixels per unit: solids to fill, and tyres and spokes to stroke. */
function silhouette(pose: Pose, scale: number) {
  const { heading, rolled, stand, lean } = pose;
  const at = (p: P): [number, number] => {
    const [x, y] = project(p, heading, lean);
    return [x * scale, y * scale];
  };
  const solid = new Path2D();
  const tubes = new Map<number, Path2D>(); // thin parts, by half-width: stroked, which is far cheaper than outlining
  const tyres = new Path2D();
  const spokes = new Path2D();

  const head = new Path2D();
  const outline = (path: Path2D, balls: Ball[]) => {
    const pts: [number, number][] = [];
    for (const [p, r] of balls) {
      const [x, y] = at(p);
      for (const [c, s] of ROUND) pts.push([x + c * r * scale, y + s * r * scale]);
    }
    hull(pts).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
  };
  const blob = (...balls: Ball[]) => outline(solid, balls);
  const line = (path: Path2D, pts: P[]) => pts.forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](...at(p)));
  const tube = (r: number, ...pts: P[]) => {
    if (!tubes.has(r)) tubes.set(r, new Path2D());
    line(tubes.get(r)!, pts);
  };

  // Wheels and mudguards
  for (const hub of [REAR, FRONT]) {
    const rim = (n: number, r: number): P => [hub[0] + r * Math.cos(n), hub[1] + r * Math.sin(n), 0];
    line(tyres, Array.from({ length: 29 }, (_, i) => rim((i / 28) * 2 * Math.PI, WHEEL - 0.035)));
    for (let i = 0; i < 12; i++) line(spokes, [hub, rim((i / 12) * 2 * Math.PI - rolled / WHEEL, WHEEL - 0.05)]);
    const [from, to] = hub === REAR ? [0.25, 2.9] : [0.75, 2.5];
    tube(0.018, ...Array.from({ length: 11 }, (_, i) => rim(from + ((to - from) * i) / 10, WHEEL + 0.07)));
    blob([hub, 0.06]);
  }

  // Frame
  const seat: P = [-0.35, 1.5, 0];
  const headTop: P = [0.7, 1.6, 0];
  const headLow: P = [0.76, 1.36, 0];
  tube(0.042, seat, headTop, headLow, CRANK, seat);
  tube(0.026, seat, REAR, CRANK);
  tube(0.032, headLow, [0.88, 1.05, 0], FRONT);
  tube(0.03, seat, [-0.42, 1.78, 0]);
  blob([[-0.66, 1.85, 0.07], 0.05], [[-0.66, 1.85, -0.07], 0.05], [[-0.18, 1.83, 0], 0.035]);
  tube(0.032, headTop, [0.68, 1.9, 0]);
  tube(0.028, [0.72, 1.95, -0.34], [0.68, 1.9, 0], [0.72, 1.95, 0.34]);
  tube(0.022, [0.74, 1.62, 0], LAMP);
  blob([LAMP, 0.075], [[0.78, 1.62, 0], 0.05]);
  blob(...Array.from({ length: 10 }, (_, i): Ball => [[CRANK[0] + 0.15 * Math.cos(i * 0.628), CRANK[1] + 0.15 * Math.sin(i * 0.628), 0.05], 0.015]));

  // Body: seated, or off the saddle with a foot down
  const hip = mix([-0.45, 2.02, 0], [-0.12, 1.72, 0], stand);
  const chest = mix([0.1, 2.84, 0], [0.12, 2.68, 0], stand);
  const off = (p: P, x: number, y: number, z = 0): P => [p[0] + x, p[1] + y, p[2] + z];

  for (const side of [1, -1]) {
    // Right foot (side 1, nearest when riding right) goes to the ground.
    const angle = -pose.crank + (side > 0 ? 0 : Math.PI);
    const pedal: P = [CRANK[0] + 0.33 * Math.cos(angle), CRANK[1] + 0.33 * Math.sin(angle), side * 0.17];
    tube(0.028, [CRANK[0], CRANK[1], side * 0.09], [pedal[0], pedal[1], side * 0.09]);
    blob([off(pedal, -0.07, 0), 0.03], [off(pedal, 0.09, 0), 0.03]);
    const down = side > 0 ? stand : 0;
    const lift = Math.sin(down * Math.PI) * 0.12;
    const ankle = mix(off(pedal, -0.08, 0.15), [0.02, 0.14 + lift, 0.42], down);
    const thighTop = off(hip, 0, -0.02, side * 0.12);
    const knee = joint(thighTop, ankle, 0.9, 0.88, [1, 0.25, side * 0.12]);
    blob([thighTop, 0.17], [knee, 0.105]);
    blob([knee, 0.1], [mix(knee, ankle, 0.35), 0.098], [ankle, 0.055]);
    blob([off(ankle, -0.06, -0.05), 0.06], [off(ankle, 0.1, -0.05), 0.055], [off(ankle, 0.25, -0.08), 0.035]);

    const shoulder = off(chest, 0, -0.05, side * 0.23);
    const grip: P = [0.72, 1.97, side * 0.31];
    const elbow = joint(shoulder, grip, 0.58, 0.56, [-0.35, -0.6, side * 0.55]);
    blob([shoulder, 0.115], [elbow, 0.072]);
    blob([elbow, 0.072], [grip, 0.048]);
    blob([grip, 0.06], [off(grip, 0.06, -0.03), 0.045]);
  }
  const back = off(mix(hip, chest, 0.5), -0.1, 0.05);
  blob([off(hip, -0.03, 0, 0.1), 0.19], [off(hip, -0.03, 0, -0.1), 0.19], [off(back, 0, 0, 0.08), 0.17], [off(back, 0, 0, -0.08), 0.17]);
  blob([off(back, 0, 0, 0.08), 0.17], [off(back, 0, 0, -0.08), 0.17], [off(chest, -0.04, -0.02, 0.17), 0.13], [off(chest, -0.04, -0.02, -0.17), 0.13]);
  blob([off(chest, 0, 0.04), 0.115], [off(chest, 0.12, 0.2), 0.1]);

  // Head and helmet
  const face = off(chest, 0.16, 0.35);
  outline(head, [[face, 0.165], [off(face, 0.08, -0.1), 0.085]]);
  outline(head, [[off(face, -0.02, 0.07), 0.21], [off(face, -0.13, 0.03), 0.12], [off(face, 0.14, 0.09), 0.09]]);
  outline(head, [[off(face, 0.1, 0.1), 0.05], [off(face, 0.24, 0.07, 0.05), 0.016], [off(face, 0.24, 0.07, -0.05), 0.016]]);
  solid.addPath(head);

  // Delivery bag on the back, tilted with it
  const centre = off(back, -0.42, -0.1);
  const tilt = lerp(-0.5, -0.36, stand);
  const corner = (u: number, v: number, w: number): Ball => [
    [centre[0] + u * Math.cos(tilt) - v * Math.sin(tilt), centre[1] + u * Math.sin(tilt) + v * Math.cos(tilt), w],
    0.045,
  ];
  const corners: Ball[] = [];
  for (const u of [-0.3, 0.3]) for (const v of [-0.34, 0.34]) for (const w of [-0.33, 0.33]) corners.push(corner(u, v, w));
  blob(...corners);

  return { solid, head, tubes, tyres, spokes };
}

/** Draws the silhouette with a thin edge of light on the side `rim` points to. */
export function drawCyclist(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  scale: number,
  ink: string,
  rim: { colour: string; x: number; y: number },
) {
  const { solid, head, tubes, tyres, spokes } = silhouette(pose, scale);
  const pass = (colour: string) => {
    ctx.fillStyle = colour;
    ctx.strokeStyle = colour;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.075 * scale;
    ctx.stroke(tyres);
    ctx.fill(solid);
    for (const [r, path] of tubes) {
      ctx.lineWidth = 2 * r * scale;
      ctx.stroke(path);
    }
  };
  ctx.save();
  ctx.translate(rim.x, rim.y);
  pass(rim.colour);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = Math.max(0.5, 0.012 * scale);
  ctx.globalAlpha *= 0.55;
  ctx.strokeStyle = rim.colour;
  ctx.stroke(spokes);
  ctx.restore();
  pass(ink);
  // Riding at us, the bag is right behind his head: light the edge of the head so it still reads.
  const facing = Math.max(0, -Math.sin(pose.heading)) ** 2;
  if (facing > 0.05) {
    ctx.save();
    ctx.globalAlpha *= facing;
    ctx.translate(rim.x, rim.y);
    ctx.fillStyle = rim.colour;
    ctx.fill(head);
    ctx.restore();
    ctx.fillStyle = ink;
    ctx.fill(head);
  }
}
