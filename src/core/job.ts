import type { Design } from './design.ts';
import { Refusal, checkObject, type ObjectSpec, type Placement } from './object.ts';
import { DEFAULTS, checkSettings, type Settings } from './print.ts';

/** Everything needed to make both files again. The website saves it and the command line reads it. */
export type Job = { version: 1; object: ObjectSpec; place: Placement; design: Design; settings: Settings };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a job someone else may have written. Copies only known fields, so nothing unexpected gets through. */
export function parseJob(text: string): Job {
  const bad = (what: string): never => { throw new Refusal('job file', `This job file cannot be used: ${what}.`); };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return bad('it is not valid JSON'); }
  if (!isRecord(raw) || raw.version !== 1) return bad('it is not a PrintOnto job of version 1');
  const { object: o, place: p, design: d, settings: s } = raw;
  if (!isRecord(o) || !isRecord(o.shape) || !isRecord(p) || !isRecord(d)) return bad('a part is missing');
  const num = (v: unknown, what: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : bad(`${what} is not a number`));
  const list = (v: unknown, what: string, most: number): unknown[] => (Array.isArray(v) && v.length <= most ? v : bad(`${what} is not a list of at most ${most}`));

  const shape = o.shape.kind === 'circle' ? { kind: 'circle' as const, diameter: num(o.shape.diameter, 'the diameter') }
    : o.shape.kind === 'rectangle' ? { kind: 'rectangle' as const, width: num(o.shape.width, 'the width'), depth: num(o.shape.depth, 'the depth'), corner: num(o.shape.corner, 'the corner radius') }
    : bad('the shape is unknown');
  const object: ObjectSpec = {
    shape, height: num(o.height, 'the height'), heatproof: o.heatproof === true,
    holes: list(o.holes ?? [], 'holes', 50).map((h) => (isRecord(h) ? { x: num(h.x, 'a hole'), y: num(h.y, 'a hole'), r: num(h.r, 'a hole') } : bad('a hole is broken'))),
  };
  const place: Placement = { x: num(p.x, 'X'), y: num(p.y, 'Y'), deg: num(p.deg, 'the angle'), within: num(p.within, 'the placement'), withinDeg: num(p.withinDeg, 'the placement') };
  checkObject(object, place);

  const regions = list(d.regions, 'colours', 4).map((r) => {
    if (!isRecord(r) || typeof r.colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(r.colour)) return bad('a colour is broken');
    return { colour: r.colour, paths: list(r.paths, 'outlines', 20000).map((path) => list(path, 'an outline', 100000).map((q) => (isRecord(q) ? { x: num(q.x, 'a point'), y: num(q.y, 'a point') } : bad('a point is broken')))) };
  });
  const settings = { ...DEFAULTS };
  if (isRecord(s)) for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) if (k in s) settings[k] = num(s[k], k);
  checkSettings(settings);
  return { version: 1, object, place, design: { name: typeof d.name === 'string' ? d.name.replace(/[^\w .-]/g, '').slice(0, 60) : 'Design', regions }, settings };
}
