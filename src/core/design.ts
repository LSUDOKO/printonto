import { EndType, FillRule, JoinType, areaPathsD, differenceD, inflatePathsD, intersectD, ramerDouglasPeuckerPathsD, unionD, type PathsD } from 'clipper2-ts';
import { Refusal, type ObjectSpec, type Point } from './object.ts';

/** One colour of a design. Paths are in mm, in object coordinates. Holes run the other way round. */
export type Region = { colour: string; paths: PathsD };
export type Design = { name: string; regions: Region[] };

const PRECISION = 3;
export const grow = (paths: PathsD, by: number) => inflatePathsD(paths, by, JoinType.Round, EndType.Polygon, 2, PRECISION, 0.01);
export const area = (paths: PathsD) => Math.abs(areaPathsD(paths));

export const disc = (r: number, x = 0, y = 0, steps = 96): Point[] =>
  Array.from({ length: steps }, (_, i) => ({ x: x + r * Math.cos((2 * Math.PI * i) / steps), y: y + r * Math.sin((2 * Math.PI * i) / steps) }));

/** The part of the top a design may cover: inside the outline by `edge` and clear of holes by `edge`. */
export function printable(object: ObjectSpec, edge: number): PathsD {
  const s = object.shape;
  let outline: PathsD;
  if (s.kind === 'circle') outline = [disc(s.diameter / 2 - edge, 0, 0, 180)];
  else {
    const w = s.width / 2 - s.corner, d = s.depth / 2 - s.corner;
    const core = [[{ x: -w, y: -d }, { x: w, y: -d }, { x: w, y: d }, { x: -w, y: d }]];
    outline = grow(s.corner > 0 ? grow(core, s.corner) : core, -edge);
  }
  const holes = object.holes.map((h) => disc(h.r + edge, h.x, h.y));
  return holes.length ? differenceD(outline, holes, FillRule.NonZero, PRECISION) : outline;
}

/**
 * Paints layers over each other. Each spot keeps only its top colour, so no two colours overlap.
 * Colour number n is printed by head n, so a colour stays in the list even if nothing of it can be seen.
 */
export function flatten(name: string, palette: readonly string[], layers: Region[]): Design {
  const seen = palette.map((): PathsD => []);
  let covered: PathsD = [];
  for (const l of [...layers].reverse()) {
    const top = covered.length ? differenceD(l.paths, covered, FillRule.NonZero, PRECISION) : unionD(l.paths, [], FillRule.NonZero, PRECISION);
    const head = palette.indexOf(l.colour);
    seen[head] = unionD(seen[head]!, top, FillRule.NonZero, PRECISION);
    covered = unionD(covered, l.paths, FillRule.NonZero, PRECISION);
  }
  return { name, regions: palette.map((colour, i) => ({ colour, paths: seen[i]! })) };
}

export type Fitted = {
  design: Design;
  /** Share of the design, 0 to 1, that is thinner than one line and will be missing. */
  tooThin: number;
};

/** Cuts a design to the printable area and measures what a nozzle cannot draw. */
export function fitDesign(object: ObjectSpec, design: Design, edge: number, lineWidth: number): Fitted {
  if (design.regions.length > 4) throw new Refusal('colours', 'The U1 has four heads, so a design can have four colours at most.');
  const allowed = printable(object, edge);
  let all = 0, kept = 0, taken: PathsD = [];
  const regions = design.regions.map(({ colour, paths }) => {
    // A design from a job file may have colours on top of each other. The first one keeps the spot.
    const inside = differenceD(intersectD(paths, allowed, FillRule.NonZero, PRECISION), taken, FillRule.NonZero, PRECISION);
    taken = unionD(taken, inside, FillRule.NonZero, PRECISION);
    all += area(inside);
    const drawable = grow(grow(inside, -lineWidth / 2), lineWidth / 2);
    kept += Math.min(area(inside), area(drawable));
    return { colour, paths: area(drawable) > 0.5 ? inside : [] };
  });
  if (!regions.some((r) => r.paths.length)) throw new Refusal('empty', 'Nothing in this design is large enough to print on this object.');
  return { design: { name: design.name, regions }, tooThin: all ? 1 - kept / all : 0 };
}

export type Pixels = { width: number; height: number; data: ArrayLike<number> };

/** Turns a picture into flat colours. Clear pixels stay empty, and so does the background if asked. */
export function traceImage(name: string, image: Pixels, colours: number, widthMm: number, skipBackground: boolean): Design {
  const { width, height, data } = image;
  if (width < 2 || height < 2 || data.length < width * height * 4) throw new Refusal('image', 'This picture could not be read.');
  const pixel = (i: number) => [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!];
  const solid = (i: number) => data[i * 4 + 3]! >= 128;
  const apart = (a: number[], b: number[]) => (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2;
  const every = Array.from({ length: width * height }, (_, i) => i).filter(solid);
  if (!every.length) throw new Refusal('image', 'This picture is fully transparent.');

  // k-means, started from the colours that are furthest apart. One extra group holds the background.
  const k = Math.min(4, Math.max(1, colours)) + (skipBackground ? 1 : 0);
  const sample = every.filter((_, i) => i % Math.ceil(every.length / 4000) === 0).map(pixel);
  const centres = [skipBackground ? pixel(every[0]!) : sample[0]!];
  while (centres.length < k) {
    const far = sample.reduce((best, p) => { const d = Math.min(...centres.map((c) => apart(p, c))); return d > best.d ? { p, d } : best; }, { p: sample[0]!, d: -1 });
    if (far.d < 100) break;
    centres.push(far.p);
  }
  const nearest = (p: number[]) => centres.reduce((b, c, i) => (apart(p, c) < apart(p, centres[b]!) ? i : b), 0);
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of sample) { const s = sums[nearest(p)]!; s[0]! += p[0]!; s[1]! += p[1]!; s[2]! += p[2]!; s[3]!++; }
    sums.forEach((s, i) => { if (s[3]) centres[i] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!]; });
  }

  const label = new Int8Array(width * height).fill(-1);
  for (const i of every) label[i] = nearest(pixel(i));
  const background = skipBackground ? label[every[0]!]! : -1;
  const mm = widthMm / width;
  const regions: Region[] = [];
  centres.forEach((c, k2) => {
    if (k2 === background) return;
    const runs: PathsD = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (label[y * width + x] !== k2) continue;
      const from = x;
      while (x < width && label[y * width + x] === k2) x++;
      const [x0, x1, y0, y1] = [(from - width / 2) * mm, (x - width / 2) * mm, (height / 2 - y - 1) * mm, (height / 2 - y) * mm];
      runs.push([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
    }
    if (!runs.length) return;
    const paths = ramerDouglasPeuckerPathsD(unionD(runs, [], FillRule.NonZero, PRECISION), mm * 0.75).filter((p) => p.length > 2);
    regions.push({ colour: '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), paths });
  });
  return { name, regions };
}
