import { CHOICE } from './machine.ts';
import { DEG, Refusal, reach, toObject, type ObjectSpec, type Placement, type Point, type Pose } from './object.ts';
import type { Face, Touch } from './touches.ts';

/** The printer's answers. `edge` is the nozzle centre when it met a side. */
export type Answers = { tops: (Point & { z: number })[]; edges: (Point & { face: Face; over: Point })[]; shift: number };

export type Found = {
  pose: Pose;
  /** Typical distance between a touch and the solved outline. */
  fitError: number;
  worstFit: number;
  /** How far the nozzle centre stays from the outline at contact: nozzle radius plus any error in the typed size. */
  offsets: number[];
  shift: number;
  /** 95% bound on how far the design can land from where it should, from these touches alone. */
  placementError: number;
};

/** Solves A x = b for a small symmetric system. */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length, m = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    if (Math.abs(m[p]![c]!) < 1e-12) throw new Refusal('solve', 'The touches do not pin the object down.');
    [m[c], m[p]] = [m[p]!, m[c]!];
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  return m.map((r, i) => r[n]! / r[i]!);
}

const NORMAL = { right: [1, 0], left: [-1, 0], back: [0, 1], front: [0, -1] } as const;

/**
 * Finds position and angle by least squares.
 *
 * A nozzle has a width, and your calipers have an error. Both push opposite sides outward by the same amount, so each
 * pair of sides gets one free offset and the centre does not depend on either.
 */
export function locate(object: ObjectSpec, place: Placement, answers: Answers): Found {
  const { shape } = object, { edges } = answers;
  const round = shape.kind === 'circle';
  // Unknowns: x, y, offset for a circle. x, y, angle, offset across, offset along for a rectangle.
  const v = round ? [place.x, place.y, 1] : [place.x, place.y, place.deg * DEG, 1, 1];
  const n = v.length;
  if (edges.length < n + 2) throw new Refusal('touches', 'Too few side touches to find the object and check the result.');

  const residuals = (u: number[]) => edges.map((e) => {
    if (shape.kind === 'circle') return Math.hypot(e.x - u[0]!, e.y - u[1]!) - shape.diameter / 2 - u[2]!;
    const [nx, ny] = NORMAL[e.face as keyof typeof NORMAL];
    const p = toObject({ x: u[0]!, y: u[1]!, deg: u[2]! / DEG }, e);
    return p.x * nx + p.y * ny - (nx ? shape.width / 2 + u[3]! : shape.depth / 2 + u[4]!);
  });

  let normal: number[][] = [];
  for (let step = 0; step < 20; step++) {
    const r = residuals(v);
    const J = v.map((_, k) => {
      const h = 1e-6, up = [...v], down = [...v];
      up[k]! += h; down[k]! -= h;
      const a = residuals(up), b = residuals(down);
      return a.map((x, i) => (x - b[i]!) / (2 * h));
    });
    normal = J.map((a) => J.map((b) => a.reduce((s, x, i) => s + x * b[i]!, 0)));
    const d = solveLinear(normal, J.map((a) => -a.reduce((s, x, i) => s + x * r[i]!, 0)));
    d.forEach((x, k) => { v[k]! += x; });
    if (Math.max(...d.map(Math.abs)) < 1e-9) break;
  }

  const r = residuals(v);
  const fitError = Math.sqrt(r.reduce((s, x) => s + x * x, 0) / (r.length - n));
  const worstFit = Math.max(...r.map(Math.abs));
  const pose: Pose = { x: v[0]!, y: v[1]!, deg: round ? place.deg : v[2]! / DEG };
  const offsets = v.slice(round ? 2 : 3);

  if (answers.shift > CHOICE.maxShift)
    throw new Refusal('moved', `The object slid ${answers.shift.toFixed(2)} mm while it was touched. Hold it down better and run the file again.`);
  if (worstFit > CHOICE.maxFitError)
    throw new Refusal('fit', `One touch is ${worstFit.toFixed(2)} mm off the outline you described. Check the shape and its size, and clean the edges.`);
  // Contact is 0.2 to 1.5 mm from the nozzle's middle. A size that is off by 1 mm adds or removes half of that.
  if (offsets.some((o) => o < 0.2 - CHOICE.sizeTolerance / 2 || o > 1.5 + CHOICE.sizeTolerance / 2) || Math.abs(offsets[0]! - offsets.at(-1)!) > CHOICE.sizeTolerance)
    throw new Refusal('size', 'The object is not the size you typed. Measure it again.');
  if (Math.hypot(pose.x - place.x, pose.y - place.y) > place.within * 1.5 + 0.5)
    throw new Refusal('far', 'The object is further from the marked spot than you said. Move it closer and run the file again.');

  if (!round && Math.abs(pose.deg - place.deg) > place.withinDeg * 1.5 + 0.5)
    throw new Refusal('far', 'The object is turned further than you said. Straighten it and run the file again.');

  // Spread of the unknowns, using at least 0.02 mm of touch noise so a lucky fit does not look perfect.
  const s = Math.max(fitError, 0.02);
  const unit = (k: number) => solveLinear(normal, v.map((_, i) => (i === k ? 1 : 0)))[k]!;
  const spread = unit(0) + unit(1) + (round ? 0 : unit(2) * reach(shape) ** 2);
  return { pose, fitError, worstFit, offsets, shift: answers.shift, placementError: 2 * s * Math.sqrt(spread) };
}

/** Matches answers to the touches that asked for them. */
export function readAnswers(touches: Touch[], values: Map<string, { over: number; edge?: number }>): Answers {
  const tops: Answers['tops'] = [], edges: Answers['edges'] = [];
  let shift = 0;
  for (const t of touches) {
    const v = values.get(t.id);
    if (!v || (t.kind === 'side' && v.edge === undefined))
      throw new Refusal('missing', `The console text has no answer for touch ${t.id}. Copy all of it, from the first PrintOnto line to the last.`);
    tops.push({ ...(t.kind === 'top' ? t.at : t.over), z: v.over });
    if (t.kind !== 'side') continue;
    if (t.repeats) { shift = Math.max(shift, Math.abs(v.edge! - values.get(t.repeats)!.edge!)); continue; }
    edges.push({ ...t.from, [t.axis]: v.edge!, face: t.face, over: t.over });
  }
  return { tops, edges, shift };
}
