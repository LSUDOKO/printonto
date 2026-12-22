/**
 * Makes every measured number in docs/EVAL.md. Run: npm run evidence   (needs the Docker image, about a minute and a half)
 * Results are the same on every run, because all random choices start from fixed seeds.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { measure, makeLocateFile, makePrintFile, type Measured } from '../src/core/index.ts';
import { DEG, Refusal, reach, type ObjectSpec, type Placement } from '../src/core/object.ts';
import { DEFAULTS, type Print } from '../src/core/print.ts';
import { USUAL, seeded, virtualConsole, type Truth } from '../src/core/virtual.ts';
import { JOBS, PLACE, TILE } from '../test/jobs.ts';
import { job, runFirmware, type FirmwareTruth } from './firmware.ts';
import { landed, unlocated } from './landed.ts';

const OUT = new URL('../docs/evidence/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const save = (name: string, data: unknown) => writeFileSync(`${OUT}${name}.json`, JSON.stringify(data, null, 1) + '\n');
const round = (v: number, d = 3) => Number(v.toFixed(d));
const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(q * v.length))]!;

/** Everything we do not know about a real set-up, drawn at random. */
function world(seed: number, place: Placement, change: Partial<Truth> = {}): FirmwareTruth {
  const r = seeded(seed), span = (a: number) => (r() * 2 - 1) * a;
  const a = r() * 2 * Math.PI, d = Math.sqrt(r()) * place.within;
  return {
    truth: {
      ...USUAL, pose: { x: place.x + d * Math.cos(a), y: place.y + d * Math.sin(a), deg: place.deg + span(place.withinDeg) },
      sizeError: span(0.5), heightError: span(0.5), top: { dome: r() * 0.4, tiltX: span(0.2), tiltY: span(0.2) },
      nozzle: { tipRadius: 0.4 + r() * 0.3, coneDeg: 25 + r() * 20 }, press: 0.02 + r() * 0.06, head: [span(1), span(1), span(0.2)], ...change,
    },
    heads: [0, 1, 2, 3].map(() => [span(1.5), span(1.5), span(0.2)]) as FirmwareTruth['heads'],
    homeNoise: 0.02, startZ: r() * 200, seed,
  };
}
const refusal = (e: unknown) => { if (e instanceof Refusal) return e.code; throw e; };

// --- 1. Whole jobs through Snapmaker's firmware ----------------------------------------------------------------------
async function wholeJobs() {
  const plans = Array.from({ length: 24 }, (_, i) => ({ ...JOBS[i % 3]!, seed: 100 + i, t: world(100 + i, PLACE), layers: i < 3 ? 3 : 1 }));
  const first = await runFirmware(plans.map((p) => job(`${p.name}-${p.seed}`, makeLocateFile(p.object, PLACE).gcode, p.object, p.t)));
  const ready = plans.map((p, i) => {
    const r = first[i]!;
    if (!r.finished) throw new Error(`${r.name}: ${r.error}`);
    const m = measure(p.object, PLACE, r.console);
    const settings = { ...DEFAULTS, layers: p.layers };
    const print = makePrintFile(p.object, PLACE, m, p.design, settings);
    if (!print.report.ok) throw new Error(`${r.name}: ${JSON.stringify(print.report.problems[0])}`);
    return { p, m, print, first: r, settings };
  });
  const second = await runFirmware(ready.map(({ p, print, first }) => job(first.name, print.gcode, p.object, { ...p.t, seed: p.seed + 5000 })));
  return ready.map(({ p, m, print, first, settings }, i) => {
    const r = second[i]!;
    if (!r.finished) throw new Error(`${r.name}: ${r.error}`);
    const l = landed(p.object, p.t.truth, print.laid, settings.layerHeight, r.moves, PLACE.deg), u = unlocated(p.object, p.t.truth, PLACE, print.laid);
    return {
      name: r.name, layers: p.layers, placedOff: { mm: round(Math.hypot(p.t.truth.pose.x - PLACE.x, p.t.truth.pose.y - PLACE.y), 2), deg: round(p.t.truth.pose.deg - PLACE.deg, 2) },
      printingMoves: l.points, meanMm: round(l.mean), worstMm: round(l.worst), heightWorstMm: round(l.heightWorst),
      withoutTouch: { meanMm: round(u.mean, 2), worstMm: round(u.worst, 2) }, headChanges: print.toolChanges,
      crashes: first.crashes.length + r.crashes.length, leastHeadRoomMm: Math.min(first.leastHeadRoom ?? 9, r.leastHeadRoom ?? 9), fitErrorMm: round(m.found.fitError),
    };
  });
}

// --- 2. Things that go wrong between or during the two files -----------------------------------------------------------
async function mishaps() {
  const t = world(7, PLACE), text = virtualConsole(TILE, PLACE, t.truth, seeded(7));
  const prints: [ObjectSpec, Print][] = [[TILE, makePrintFile(TILE, PLACE, measure(TILE, PLACE, text), JOBS[0]!.design, { ...DEFAULTS, layers: 1 })]];
  const print = prints[0]![1], touch = makeLocateFile(TILE, PLACE).gcode;
  const moved = (x: number, y: number, deg: number): FirmwareTruth => ({ ...t, truth: { ...t.truth, pose: { x: t.truth.pose.x + x, y: t.truth.pose.y + y, deg: t.truth.pose.deg + deg } } });
  const cases = [
    ...[0, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 3].map((d) => ({ what: `moved ${d} mm to the right`, gcode: print.gcode, t: moved(d, 0, 0) })),
    ...[0.3, 1].flatMap((d) => [{ what: `moved ${d} mm to the left`, gcode: print.gcode, t: moved(-d, 0, 0) }, { what: `moved ${d} mm to the back`, gcode: print.gcode, t: moved(0, d, 0) }]),
    ...[0.2, 0.5, 1, 3, -0.5, -1].map((d) => ({ what: `turned ${d} degrees`, gcode: print.gcode, t: moved(0, 0, d) })),
    { what: 'taken off the bed before the print', gcode: print.gcode, t: moved(0, 0, 0), gone: true },
    { what: 'never put on the bed', gcode: touch, t: moved(0, 0, 0), gone: true },
    { what: 'placed 30 mm from the mark', gcode: touch, t: moved(30, 0, 0) },
    { what: '6 mm taller than typed', gcode: touch, t: { ...t, truth: { ...t.truth, heightError: 6 } } },
    { what: '3 mm lower than typed', gcode: touch, t: { ...t, truth: { ...t.truth, heightError: -3 } } },
    { what: 'domed by 3 mm', gcode: touch, t: { ...t, truth: { ...t.truth, top: { dome: 3, tiltX: 0, tiltY: 0 } } } },
    { what: 'sliding 0.05 mm at every touch', gcode: touch, t: { ...t, truth: { ...t.truth, slide: 0.05 } } },
    { what: 'bed left high, nozzle 1 mm above it', gcode: touch, t: { ...t, startZ: 1, truth: { ...t.truth } } },
  ];
  const results = await runFirmware(cases.map((c) => {
    const j = job(c.what, c.gcode, TILE, c.t);
    if ('gone' in c) j.truth.pose = { x: 1000, y: 1000, deg: 0 };
    return j;
  }));
  return cases.map((c, i) => {
    const r = results[i]!, isPrint = c.gcode === print.gcode;
    let outcome = r.finished ? 'finished' : `stopped by the firmware: ${r.error.slice(3, 60)}`;
    if (r.finished && !isPrint) try { measure(TILE, PLACE, r.console); outcome = 'accepted'; } catch (e) { outcome = `refused by the app: ${refusal(e)}`; }
    const plastic = r.moves.some((m, k) => k > 0 && m[3] > 0 && m[1] < 250 && Math.hypot(m[0] - r.moves[k - 1]![0], m[1] - r.moves[k - 1]![1]) > 1e-4);
    return { what: c.what, file: isPrint ? 'print' : 'touch', outcome, plasticOnObject: plastic, crashes: r.crashes.length };
  });
}

// --- 3. Accuracy study without the firmware, for numbers that need thousands of tries ------------------------------------
function study(runs: number, name: string, object: ObjectSpec, change: (t: Truth) => Truth = (t) => t, place = PLACE) {
  const errors: number[] = [], blind: number[] = [], refused: Record<string, number> = {};
  for (let i = 0; i < runs; i++) {
    const t = change(world(10_000 + i, place).truth);
    const lever = object.shape.kind === 'circle' ? 0 : reach(object.shape) * DEG;
    const miss = (p: { x: number; y: number; deg: number }) => Math.hypot(p.x - t.pose.x, p.y - t.pose.y) + lever * Math.abs(p.deg - t.pose.deg);
    blind.push(miss(place));
    let m: Measured;
    try { m = measure(object, place, virtualConsole(object, place, t, seeded(i))); } catch (e) { const c = refusal(e); refused[c] = (refused[c] ?? 0) + 1; continue; }
    errors.push(miss(m.found.pose));
  }
  const n = errors.length || 1;
  return {
    name, runs, refused, meanMm: round(errors.reduce((a, b) => a + b, 0) / n), p95Mm: round(errors.length ? quantile(errors, 0.95) : NaN), worstMm: round(errors.reduce((a, b) => Math.max(a, b), 0)),
    withoutTouch: { meanMm: round(blind.reduce((a, b) => a + b, 0) / runs, 2), p95Mm: round(quantile(blind, 0.95), 2) },
  };
}

const started = Date.now();
const [jobs, wrong] = await Promise.all([wholeJobs(), mishaps()]);
save('firmware-jobs', jobs);
save('mishaps', wrong);
const accuracy = JOBS.map((j) => study(3000, j.name, j.object));
const sweep = [0.005, 0.01, 0.02, 0.03, 0.05, 0.1].map((side) => ({ sideNoiseMm: side, ...study(400, 'tile', TILE, (t) => ({ ...t, noise: { side, top: side / 2 } })) }));
const slides = [0, 0.005, 0.01, 0.02, 0.03, 0.05].map((slide) => ({ slidePerTouchMm: slide, ...study(400, 'tile', TILE, (t) => ({ ...t, slide })) }));
const tilts = [0, 0.2, 0.4, 0.6, 0.8].map((tiltX) => ({ tiltMm: tiltX, ...study(400, 'tile', TILE, (t) => ({ ...t, top: { dome: 0, tiltX, tiltY: 0 } })) }));
save('accuracy', { accuracy, sweep, slides, tilts });
console.table(jobs.map(({ withoutTouch, placedOff, ...j }) => ({ ...j, off: placedOff.mm, blind: withoutTouch.meanMm })));
console.table(wrong);
console.table(accuracy.map(({ withoutTouch, refused, ...a }) => ({ ...a, blind: withoutTouch.meanMm, refused: JSON.stringify(refused) })));
for (const s of [sweep, slides, tilts]) console.table(s.map(({ withoutTouch, refused, name, ...a }) => ({ ...a, refused: JSON.stringify(refused) })));
console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`);
