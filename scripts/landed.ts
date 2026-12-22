/** Compares where plastic landed on the real (virtual) object with where the design wanted it. */
import { toBed, toObject, type ObjectSpec } from '../src/core/object.ts';
import type { Laid } from '../src/core/print.ts';
import { realTop, type Truth } from '../src/core/virtual.ts';
import type { Move } from './firmware.ts';

/** A plain round object looks the same however it is turned, so its angle is not an error. */
export const fairPose = (object: ObjectSpec, truth: Truth, deg: number) => (object.shape.kind === 'circle' ? { ...truth.pose, deg } : truth.pose);

export type Landed = { points: number; mean: number; worst: number; heightMean: number; heightWorst: number };

export function landed(object: ObjectSpec, truth: Truth, laid: Laid[], layerHeight: number, moves: Move[], deg: number): Landed {
  const pose = fairPose(object, truth, deg);
  const wanted = laid.flatMap(({ layer, line }) => line.slice(1).map((p) => ({ p, layer })));
  // Only moves that push filament while travelling count. Priming and retraction happen in one spot.
  const got = moves.filter((m, i) => m[3] > 0 && i > 0 && Math.hypot(m[0] - moves[i - 1]![0], m[1] - moves[i - 1]![1]) > 1e-4 && m[1] < 250);
  if (got.length !== wanted.length) throw new Error(`The firmware made ${got.length} printing moves. The file asked for ${wanted.length}.`);
  let sum = 0, worst = 0, hSum = 0, hWorst = 0;
  got.forEach(([x, y, z], i) => {
    const { p, layer } = wanted[i]!;
    const on = toObject(pose, { x, y });
    const off = Math.hypot(on.x - p.x, on.y - p.y);
    const height = Math.abs(z - realTop(object, truth, toObject(truth.pose, { x, y })) - (layer + 1) * layerHeight);
    sum += off; worst = Math.max(worst, off); hSum += height; hWorst = Math.max(hWorst, height);
  });
  return { points: got.length, mean: sum / got.length, worst, heightMean: hSum / got.length, heightWorst: hWorst };
}

/** The same design printed where the object was meant to be, without looking for it. */
export function unlocated(object: ObjectSpec, truth: Truth, place: { x: number; y: number; deg: number }, laid: Laid[]): { mean: number; worst: number } {
  const all = laid.flatMap((l) => l.line).map((p) => {
    const on = toObject(fairPose(object, truth, place.deg), toBed(place, p));
    return Math.hypot(on.x - p.x, on.y - p.y);
  });
  return { mean: all.reduce((a, b) => a + b, 0) / all.length, worst: all.reduce((a, b) => Math.max(a, b), 0) };
}
