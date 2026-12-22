import { FillRule, differenceD, type PathsD } from 'clipper2-ts';
import { disc, flatten, type Design, type Region } from './design.ts';
import type { ObjectSpec, Point } from './object.ts';

const turn = (p: Point[], a: number): Point[] => p.map(({ x, y }) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }));
const around = (n: number, shape: Point[], from = 0): PathsD => Array.from({ length: n }, (_, i) => turn(shape, from + (2 * Math.PI * i) / n));
const ring = (outer: number, inner: number): PathsD => differenceD([disc(outer)], [disc(inner)], FillRule.NonZero, 3);
const petal = (length: number, width: number, start = 0): Point[] => {
  const side = Array.from({ length: 17 }, (_, i) => { const t = i / 16; return { x: start + t * (length - start), y: width * Math.sin(Math.PI * t) ** 0.8 * (1 - 0.35 * t) }; });
  return [...side.map((p) => ({ x: p.x, y: -p.y })), ...side.slice(1, -1).reverse()];
};

export type Palette = [string, string, string, string];

/** A tile medallion. `r` is its radius in mm. */
export function rosette(r: number, [a, b, c, d]: Palette): Design {
  return flatten('Rosette', [a, b, c, d], [
    { colour: a, paths: ring(r, r * 0.9) },
    { colour: a, paths: around(8, disc(r * 0.055, r * 0.8, 0, 24)) },
    { colour: b, paths: around(8, petal(r * 0.86, r * 0.17), Math.PI / 8) },
    { colour: c, paths: around(8, petal(r * 0.72, r * 0.16)) },
    { colour: d, paths: around(8, petal(r * 0.5, r * 0.09, r * 0.12)) },
    { colour: a, paths: [disc(r * 0.17)] },
    { colour: d, paths: [disc(r * 0.09)] },
  ]);
}

/** A compass star, for round coasters. */
export function compass(r: number, [a, b, c, d]: Palette): Design {
  const ray = (len: number, w: number, side: 1 | -1): Point[] => [{ x: 0, y: 0 }, { x: w, y: side * w }, { x: len, y: 0 }];
  const star = (len: number, w: number, side: 1 | -1, from = 0) => around(4, side > 0 ? ray(len, w, 1).reverse() : ray(len, w, -1), from);
  const tick: Point[] = [{ x: r * 0.83, y: -r * 0.012 }, { x: r * 0.89, y: -r * 0.012 }, { x: r * 0.89, y: r * 0.012 }, { x: r * 0.83, y: r * 0.012 }];
  return flatten('Compass', [a, b, c, d], [
    { colour: a, paths: ring(r, r * 0.92) },
    { colour: a, paths: around(32, tick) },
    { colour: d, paths: ring(r * 0.6, r * 0.55) },
    { colour: b, paths: star(r * 0.62, r * 0.13, 1, Math.PI / 4) },
    { colour: d, paths: star(r * 0.62, r * 0.13, -1, Math.PI / 4) },
    { colour: a, paths: star(r * 0.86, r * 0.15, 1) },
    { colour: c, paths: star(r * 0.86, r * 0.15, -1) },
    { colour: d, paths: [disc(r * 0.075)] },
  ]);
}

/** Dials drawn around the holes the object already has. If the print is off, this shows it at once. */
export function dials(object: ObjectSpec, [a, b, c, d]: Palette): Design {
  const layers: Region[] = [];
  const at = (paths: PathsD, x: number, y: number) => paths.map((p) => p.map((q) => ({ x: q.x + x, y: q.y + y })));
  object.holes.forEach((h) => {
    layers.push({ colour: a, paths: at(ring(h.r + 5, h.r + 3.4), h.x, h.y) });
    for (let k = 0; k <= 10; k++) {
      const long = k % 5 === 0, from = h.r + 5.8, to = from + (long ? 4 : 2.6), w = long ? 0.95 : 0.7;
      const mark = turn([{ x: from, y: -w }, { x: to, y: -w }, { x: to, y: w }, { x: from, y: w }], ((225 - 27 * k) * Math.PI) / 180);
      layers.push({ colour: k > 7 ? c : k > 3 ? b : d, paths: at([mark], h.x, h.y) });
    }
  });
  return flatten('Dials', [a, b, c, d], layers);
}
