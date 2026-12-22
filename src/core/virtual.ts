import { DEG, edgeDistance, toObject, type ObjectSpec, type Placement, type Point, type Pose } from './object.ts';
import { jobName } from './locate.ts';
import { planTouches } from './touches.ts';

/** What is really on the virtual bed. The solver never sees this. */
export type Truth = {
  pose: Pose;
  /** Real size minus typed size, in mm. */
  sizeError: number;
  heightError: number;
  /** Shape of the top: height lost at the rim of a dome, and height gained at the +x and +y ends. */
  top: { dome: number; tiltX: number; tiltY: number };
  nozzle: { tipRadius: number; coneDeg: number };
  /** Offset of the first head, as the firmware stores it. */
  head: [number, number, number];
  /** The sensor answers after pressing in this far. */
  press: number;
  /** Spread of one answer in mm, one sigma. The firmware repeats a touch until three agree within 0.02. */
  noise: { side: number; top: number };
  /** How far the object slides with each sideways touch. */
  slide: number;
};

export const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const bell = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export const USUAL: Omit<Truth, 'pose'> = {
  sizeError: 0, heightError: 0, top: { dome: 0, tiltX: 0, tiltY: 0 }, nozzle: { tipRadius: 0.5, coneDeg: 30 },
  head: [0.12, -0.31, 0.04], press: 0.05, noise: { side: 0.01, top: 0.005 }, slide: 0,
};

/** The real object, which may differ from the one described. */
export function realShape(object: ObjectSpec, truth: Truth) {
  const s = object.shape, e = truth.sizeError;
  return s.kind === 'circle' ? { ...s, diameter: s.diameter + e } : { ...s, width: s.width + e, depth: s.depth + e };
}

export function realTop(object: ObjectSpec, truth: Truth, p: Point): number {
  const s = realShape(object, truth);
  const reach = s.kind === 'circle' ? s.diameter / 2 : Math.max(s.width, s.depth) / 2;
  const { dome, tiltX, tiltY } = truth.top;
  return object.height + truth.heightError + (tiltX * p.x + tiltY * p.y) / reach - (dome * (p.x ** 2 + p.y ** 2)) / reach ** 2;
}

/**
 * Plays the first file against a virtual object and writes the console text the printer would. Used by the website and
 * the accuracy study. firmware-check/ does the same with Snapmaker's real firmware.
 */
export function virtualConsole(object: ObjectSpec, place: Placement, truth: Truth, random: () => number): string {
  const job = jobName(object, place), shape = realShape(object, truth);
  const pose = { ...truth.pose };
  const { tipRadius, coneDeg } = truth.nozzle, cone = Math.tan(coneDeg * DEG);
  const topAt = (p: Point) => realTop(object, truth, toObject(pose, p));
  const [hx, hy, hz] = truth.head;
  const say = (axis: string, v: number) => `// Result is ${axis}=${v.toFixed(6)}`;
  const down = (p: Point) => topAt(p) - truth.press + hz + bell(random) * truth.noise.top;
  const mark = (w: string) => `echo: PrintOnto ${job} ${w}`;

  const out = [mark('begin'), `// gcode base: X:${hx.toFixed(6)} Y:${hy.toFixed(6)} Z:${hz.toFixed(6)} E:0.000000`,
    mark('plate'), say('z', -truth.press + hz)];
  for (const t of planTouches(object, place)) {
    out.push(mark(t.id));
    if (t.kind === 'top') { out.push(say('z', down(t.at))); continue; }
    const measured = down(t.over);
    out.push(say('z', measured));
    const tip = measured - hz - 1;
    const touching = (v: number) => {
      const p = { ...t.from, [t.axis]: v };
      const d = edgeDistance(shape, toObject(pose, p));
      return d <= tipRadius + Math.max(0, topAt(p) - tip) * cone;
    };
    // Coarse steps to the first contact, then halving.
    let v = t.from[t.axis], gone = 0;
    while (!touching(v) && gone < t.distance) { v += t.dir * 0.05; gone += 0.05; }
    if (gone >= t.distance) { out.push('!! No trigger on probe after full movement'); return out.join('\n'); }
    let a = v - t.dir * 0.05, b = v;
    for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (touching(m)) b = m; else a = m; }
    const stop = b + t.dir * truth.press + bell(random) * truth.noise.side;
    out.push(say(t.axis, stop + (t.axis === 'x' ? hx : hy)));
    pose[t.axis] += t.dir * truth.slide;
  }
  out.push('// park extruder !!!', mark('end'));   // the U1 really says it like this
  return out.join('\n');
}
