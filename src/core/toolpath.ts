import type { PathsD } from 'clipper2-ts';
import { grow, type Region } from './design.ts';
import type { Point } from './object.ts';

/** One unbroken line of plastic, in object coordinates. */
export type Line = Point[];

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Parallel lines that fill an area, joined into a zigzag where neighbours line up. */
function hatch(paths: PathsD, spacing: number, angle: number): Line[] {
  const c = Math.cos(angle), s = Math.sin(angle);
  const spun = paths.map((p) => p.map(({ x, y }) => ({ x: x * c + y * s, y: -x * s + y * c })));
  const rows = new Map<number, number[]>();
  for (const p of spun) p.forEach((a, i) => {
    const b = p[(i + 1) % p.length]!;
    const [lo, hi] = a.y < b.y ? [a, b] : [b, a];
    for (let row = Math.ceil(lo.y / spacing); row * spacing < hi.y; row++) {
      const x = lo.x + ((row * spacing - lo.y) / (hi.y - lo.y)) * (hi.x - lo.x);
      rows.set(row, [...(rows.get(row) ?? []), x]);
    }
  });
  const open: { row: number; line: Line }[] = [], done: Line[] = [];
  for (const row of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = rows.get(row)!.sort((a, b) => a - b), y = row * spacing;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1]! - xs[i]! < spacing * 0.6) continue;
      const ends: [Point, Point] = [{ x: xs[i]!, y }, { x: xs[i + 1]!, y }];
      const near = open.find((o) => o.row === row - 1 && Math.min(...ends.map((e) => far(e, o.line.at(-1)!))) < spacing * 1.8);
      if (near) {
        const flip = far(ends[1], near.line.at(-1)!) < far(ends[0], near.line.at(-1)!);
        near.line.push(...(flip ? [ends[1], ends[0]] : ends));
        near.row = row;
      } else { const o = { row, line: [...ends] as Line }; open.push(o); done.push(o.line); }
    }
  }
  return done.map((l) => l.map(({ x, y }) => ({ x: x * c - y * s, y: x * s + y * c })));
}

/** Two outlines and a solid fill for one colour on one layer. */
export function fillRegion(region: Region, layer: number, spacing: number, width: number): Line[] {
  const loops = [0, 1].flatMap((k) => grow(region.paths, -(width / 2 + k * spacing)))
    .filter((p) => p.length > 2)
    .map((p) => [...p.map(({ x, y }) => ({ x, y })), { x: p[0]!.x, y: p[0]!.y }]);
  const inner = grow(region.paths, -(width / 2 + 1.5 * spacing));
  return order([...loops, ...hatch(inner, spacing, ((layer % 2 ? 135 : 45) * Math.PI) / 180)]);
}

/** Shortens travel: always go to the nearest line next, from whichever end is closer. */
function order(lines: Line[]): Line[] {
  const left = [...lines], out: Line[] = [];
  let at: Point = { x: 0, y: 0 };
  while (left.length) {
    let best = 0, flip = false, d = Infinity;
    left.forEach((l, i) => {
      const a = far(l[0]!, at), b = far(l.at(-1)!, at);
      if (Math.min(a, b) < d) { d = Math.min(a, b); best = i; flip = b < a; }
    });
    const line = left.splice(best, 1)[0]!;
    if (flip) line.reverse();
    out.push(line);
    at = line.at(-1)!;
  }
  return out;
}

/** Splits long moves so the nozzle can follow a curved top. */
export function split(line: Line, longest: number): Line {
  return line.flatMap((p, i) => {
    if (!i) return [p];
    const a = line[i - 1]!, n = Math.max(1, Math.ceil(far(a, p) / longest));
    return Array.from({ length: n }, (_, k) => ({ x: a.x + ((p.x - a.x) * (k + 1)) / n, y: a.y + ((p.y - a.y) * (k + 1)) / n }));
  });
}
