import { CHOICE } from './machine.ts';
import { DEG, Refusal, checkObject, clearOfHoles, edgeDistance, reach, toBed, type ObjectSpec, type Placement, type Point } from './object.ts';

export type Axis = 'x' | 'y';

/** One question to the printer. `top` asks for a height. `side` asks where an edge is. */
export type Touch =
  | { id: string; kind: 'top'; at: Point }
  | {
      id: string;
      kind: 'side';
      /** Spot on the top just inside the edge. It is touched first, so the side touch is measured down from there. */
      over: Point;
      /** Start of the sideways move, outside the object. */
      from: Point;
      axis: Axis;
      /** Direction of travel along the axis. */
      dir: 1 | -1;
      /** Longest sideways move before the printer gives up. */
      distance: number;
      /** Which edge this is, in object coordinates. */
      face: Face;
      /** Set when this repeats an earlier touch, to see whether the object slid. */
      repeats?: string;
    };
export type Face = 'right' | 'left' | 'back' | 'front' | 'rim';

const FACES = [
  { face: 'right', nx: 1, ny: 0 }, { face: 'back', nx: 0, ny: 1 },
  { face: 'left', nx: -1, ny: 0 }, { face: 'front', nx: 0, ny: -1 },
] as const;

/** Chooses where to touch. All points stay valid for any position and angle the placement allows. */
export function planTouches(object: ObjectSpec, place: Placement): Touch[] {
  checkObject(object, place);
  const { shape, holes } = object;
  const slack = (lever: number) => place.within + CHOICE.sizeTolerance + lever * Math.sin(place.withinDeg * DEG);
  const sides: Extract<Touch, { kind: 'side' }>[] = [];

  const add = (edge: Point, nx: number, ny: number, face: Face) => {
    const margin = slack(Math.hypot(edge.x, edge.y));
    const inset = margin + 1.5;
    const over = { x: edge.x - nx * inset, y: edge.y - ny * inset };
    if (edgeDistance(shape, over) > -margin || !clearOfHoles(holes, over, margin + 1)) return false;
    const n = toBed({ x: 0, y: 0, deg: place.deg }, { x: nx, y: ny });
    const axis: Axis = Math.abs(n.x) >= Math.abs(n.y) ? 'x' : 'y';
    const out = Math.sign(n[axis]) as 1 | -1;
    const e = toBed(place, edge);
    const start = margin * 1.2 + CHOICE.nozzleRoom + 1;
    const from = { ...e, [axis]: e[axis] + out * start };
    sides.push({ id: '', kind: 'side', over: toBed(place, over), from, axis, dir: -out as 1 | -1, distance: 2 * start, face });
    return true;
  };

  if (shape.kind === 'rectangle') {
    for (const { face, nx, ny } of FACES) {
      const out = nx ? shape.width / 2 : shape.depth / 2;
      const along = (nx ? shape.depth : shape.width) / 2 - shape.corner;
      for (const sign of [1, -1]) {
        const ok = [0.65, 0.5, 0.8, 0.35].some((f) =>
          along * f + slack(along) < along + shape.corner && add({ x: nx * out - ny * sign * along * f, y: ny * out + nx * sign * along * f }, nx, ny, face));
        if (!ok) throw new Refusal('touch', `There is no clear place to touch the ${face} side twice. Use a larger object, or place it more carefully and lower the placement numbers.`);
      }
    }
  } else {
    const r = shape.diameter / 2;
    for (let k = 0; k < 4; k++) for (const turn of [-22, 22]) {
      const a = (k * 90 + turn) * DEG;
      if (!add({ x: r * Math.cos(a), y: r * Math.sin(a) }, Math.cos(a), Math.sin(a), 'rim'))
        throw new Refusal('touch', 'There is no clear place to touch the rim eight times. A hole may be in the way.');
    }
  }

  const tops: Touch[] = [];
  const margin = slack(reach(shape)) + 1.5;
  const [halfX, halfY] = shape.kind === 'circle' ? [shape.diameter / 2, shape.diameter / 2] : [shape.width / 2, shape.depth / 2];
  const n = 5;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const row = j % 2 ? n - 1 - i : i;   // back and forth, so the head does not run home after each row
    const p = { x: (halfX - margin) * (row / (n - 1) * 2 - 1), y: (halfY - margin) * (j / (n - 1) * 2 - 1) };
    if (edgeDistance(shape, p) <= -margin + 1e-9 && clearOfHoles(holes, p, margin)) tops.push({ id: '', kind: 'top', at: toBed(place, p) });
  }
  // The first touch sets the working height for all others, so it goes nearest the middle.
  const gap = (t: Touch) => (t.kind === 'top' ? Math.hypot(t.at.x - place.x, t.at.y - place.y) : Infinity);
  const middle = tops.reduce((a, b) => (gap(b) < gap(a) ? b : a), tops[0]!);
  tops.sort((a, b) => Number(b === middle) - Number(a === middle));
  if (tops.length < 5) throw new Refusal('touch', 'Too little of the top is free to measure it.');

  // Every touch pushes a little. Pushes from opposite sides would cancel out, so the first touch along each axis is
  // repeated right after its neighbour, while all pushes were in one direction, and the very first again at the end.
  const all: Touch[] = [];
  const name = (t: Touch) => { t = { ...t, id: `${t.kind === 'top' ? 'T' : 'S'}${all.length + 1}` }; all.push(t); return t.id; };
  tops.forEach(name);
  sides.forEach((t, i) => { t.id = name(t); if (i === 1 || i === 3) name({ ...sides[i - 1]!, repeats: sides[i - 1]!.id }); });
  name({ ...sides[0]!, repeats: sides[0]!.id });
  return all;
}
