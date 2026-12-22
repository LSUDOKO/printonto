import { CHOICE, U1 } from './machine.ts';

export type Point = { x: number; y: number };
export type Hole = Point & { r: number };
export type Shape =
  | { kind: 'rectangle'; width: number; depth: number; corner: number }
  | { kind: 'circle'; diameter: number };

/** The thing on the bed. Its own coordinates start at its centre. */
export type ObjectSpec = {
  shape: Shape;
  height: number;
  holes: Hole[];
  /** Wood, stone, ceramic and metal can take a warm nozzle touching them. Plastic cannot. */
  heatproof: boolean;
};

/** Where an object is on the bed, in mm and degrees. */
export type Pose = Point & { deg: number };
/** Roughly where you put it, and how wrong that may be. */
export type Placement = Pose & { within: number; withinDeg: number };

export class Refusal extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
  }
}

export const DEG = Math.PI / 180;

export function toBed(pose: Pose, p: Point): Point {
  const c = Math.cos(pose.deg * DEG), s = Math.sin(pose.deg * DEG);
  return { x: pose.x + p.x * c - p.y * s, y: pose.y + p.x * s + p.y * c };
}

export function toObject(pose: Pose, p: Point): Point {
  const c = Math.cos(pose.deg * DEG), s = Math.sin(pose.deg * DEG);
  const dx = p.x - pose.x, dy = p.y - pose.y;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

/** Distance from a point to the outline, in object coordinates. Negative inside. */
export function edgeDistance(shape: Shape, p: Point): number {
  if (shape.kind === 'circle') return Math.hypot(p.x, p.y) - shape.diameter / 2;
  const r = shape.corner;
  const qx = Math.abs(p.x) - shape.width / 2 + r, qy = Math.abs(p.y) - shape.depth / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Distance from the centre to the furthest point of the outline. */
export function reach(shape: Shape): number {
  if (shape.kind === 'circle') return shape.diameter / 2;
  return Math.hypot(shape.width / 2 - shape.corner, shape.depth / 2 - shape.corner) + shape.corner;
}

export function clearOfHoles(holes: Hole[], p: Point, margin: number): boolean {
  return holes.every((h) => Math.hypot(p.x - h.x, p.y - h.y) >= h.r + margin);
}

const finite = (...v: number[]) => v.every(Number.isFinite);

/** Turns away objects and placements the printer cannot work with. Everything after this can trust them. */
export function checkObject(object: ObjectSpec, place: Placement): void {
  const { shape, height, holes } = object;
  const size = shape.kind === 'circle' ? [shape.diameter] : [shape.width, shape.depth, shape.corner];
  if (!finite(...size, height, place.x, place.y, place.deg, place.within, place.withinDeg) || holes.some((h) => !finite(h.x, h.y, h.r) || h.r <= 0))
    throw new Refusal('number', 'Every size and position must be a number.');
  if (height < CHOICE.minHeight || height > CHOICE.maxHeight)
    throw new Refusal('height', `The object must be ${CHOICE.minHeight} to ${CHOICE.maxHeight} mm tall.`);
  const smallest = shape.kind === 'circle' ? shape.diameter : Math.min(shape.width, shape.depth);
  if (smallest < 30) throw new Refusal('small', 'The object must be at least 30 mm across, so every touch lands on it.');
  if (shape.kind === 'rectangle' && (shape.corner < 0 || shape.corner > smallest / 4))
    throw new Refusal('corner', 'The corner radius must be between 0 and a quarter of the shorter side.');
  if (shape.kind === 'circle' && holes.some((h) => Math.hypot(h.x, h.y) > 0.5))
    throw new Refusal('round', 'Touching a round object cannot tell how far it is turned, so only a hole in the middle can be found. Leave the other holes out only if nothing has to line up with them.');
  if (Math.abs(place.deg) > 15) throw new Refusal('angle', 'Turn the object to within 15 degrees of straight.');
  if (place.within <= 0 || place.within > 5 || place.withinDeg < 0 || place.withinDeg > 5)
    throw new Refusal('placement', 'Place the object within 5 mm and 5 degrees of the marked spot.');
  platePoint(object, place);
}

/**
 * Where the nozzle touches the bare plate to set height zero. The nozzle is at plate level there, so the head body
 * must stay clear of the object.
 */
export function platePoint(object: ObjectSpec, place: Placement): Point {
  const room = reach(object.shape) + place.within;
  const { min, max } = U1.plate;
  if (place.x - room < min || place.x + room > max || place.y - room < min || place.y + room > U1.dockY - 5)
    throw new Refusal('bounds', 'The object reaches past the area where the U1 can print. Move it or use a smaller one.');
  const spots = [15, 255].flatMap((x) => [15, 240].map((y) => ({ x, y })));
  const best = spots
    .map((p) => ({ p, gap: Math.hypot(p.x - place.x, p.y - place.y) - room }))
    .sort((a, b) => b.gap - a.gap)[0]!;
  if (best.gap < U1.bodyRadius)
    throw new Refusal('plate', `No bare spot of plate is ${U1.bodyRadius} mm away from the object. Move it towards a corner or use a smaller one.`);
  return best.p;
}
