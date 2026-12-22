import { CHOICE } from './machine.ts';
import { DEG, Refusal, toObject, type Point, type Pose } from './object.ts';
import { solveLinear, type Answers } from './solve.ts';

/** Height of the top above the plate at a point in object coordinates. */
export type Surface = { terms: number[]; worst: number; scale: number };

const basis = (p: Point, s: number) => { const x = p.x / s, y = p.y / s; return [1, x, y, x * x, x * y, y * y]; };

export const heightAt = (s: Surface, p: Point) => basis(p, s.scale).reduce((sum, b, i) => sum + b * s.terms[i]!, 0);

/**
 * Fits one smooth shape through all top touches: flat, tilted, domed or dished.
 * ponytail: six terms. Embossed or wavy tops are refused; use a spline if those are ever wanted.
 */
export function fitSurface(pose: Pose, tops: Answers['tops']): Surface {
  const pts = tops.map((t) => ({ p: toObject(pose, t), z: t.z }));
  const scale = Math.max(...pts.map(({ p }) => Math.hypot(p.x, p.y)));
  const rows = pts.map(({ p }) => basis(p, scale));
  const A = [...Array(6).keys()].map((i) => [...Array(6).keys()].map((j) => rows.reduce((s, r) => s + r[i]! * r[j]!, 0)));
  const b = [...Array(6).keys()].map((i) => rows.reduce((s, r, k) => s + r[i]! * pts[k]!.z, 0));
  const surface: Surface = { terms: solveLinear(A, b), worst: 0, scale };
  surface.worst = Math.max(...pts.map(({ p, z }) => Math.abs(heightAt(surface, p) - z)));
  if (surface.worst > CHOICE.maxTopError)
    throw new Refusal('rough', `The top is ${surface.worst.toFixed(2)} mm away from a smooth shape at one touch. PrintOnto needs a flat or gently curved top.`);
  return surface;
}

/** Checks the part of the surface the design will cover. */
export function checkRelief(s: Surface, points: Point[]): { relief: number; slope: number } {
  let low = Infinity, high = -Infinity, slope = 0;
  for (const p of points) {
    const z = heightAt(s, p), h = 0.5;
    low = Math.min(low, z); high = Math.max(high, z);
    slope = Math.max(slope, Math.hypot(heightAt(s, { x: p.x + h, y: p.y }) - z, heightAt(s, { x: p.x, y: p.y + h }) - z) / h);
  }
  const relief = high - low, deg = Math.atan(slope) / DEG;
  if (relief > CHOICE.maxRelief) throw new Refusal('relief', `The top rises ${relief.toFixed(1)} mm under the design. The head has room for ${CHOICE.maxRelief} mm. Make the design smaller.`);
  if (deg > CHOICE.maxSlope) throw new Refusal('steep', `The top slopes ${deg.toFixed(1)} degrees under the design. The limit is ${CHOICE.maxSlope}. Make the design smaller.`);
  return { relief, slope: deg };
}
