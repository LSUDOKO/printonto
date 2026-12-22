/**
 * Makes every measured number in docs/EVAL.md. Run: npm run evidence   (all but accuracy, limits and report need the Docker image)
 * One part only: npm run evidence -- jobs | mishaps | spot | stops | accuracy | limits | report
 * Results are the same on every run, because all random choices start from fixed seeds.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { measure, makeLocateFile, makePrintFile, makeSpotFile, type Measured } from '../src/core/index.ts';
import { gridPoints } from '../src/core/locate.ts';
import { DEG, Refusal, reach, type ObjectSpec, type Placement } from '../src/core/object.ts';
import { DEFAULTS, type Print } from '../src/core/print.ts';
import { checkRelief } from '../src/core/surface.ts';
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
    ...[5, 8, 20].map((d) => ({ what: `moved ${d} mm to the right`, gcode: print.gcode, t: moved(d, 0, 0) })),
    ...[8].map((d) => ({ what: `moved ${d} mm to the front`, gcode: print.gcode, t: moved(0, -d, 0) })),
    ...[10, -10, 45, 90].map((d) => ({ what: `turned ${d} degrees`, gcode: print.gcode, t: moved(0, 0, d) })),
    ...[0.5, 5].map((d) => ({ what: `lifted ${d} mm by something under it`, gcode: print.gcode, t: { ...t, truth: { ...t.truth, heightError: t.truth.heightError + d } } })),
    ...[0.1, 0.3, 0.5].map((d) => ({ what: `lifted ${d} mm at one edge by a wedge`, gcode: print.gcode, t: { ...t, truth: { ...t.truth, heightError: t.truth.heightError + d / 2, top: { ...t.truth.top, tiltX: t.truth.top.tiltX + d / 2 } } } })),
    { what: 'swapped for one 1 mm lower', gcode: print.gcode, t: { ...t, truth: { ...t.truth, heightError: t.truth.heightError - 1 } } },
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
    // The preview knows nothing about a later move, so this compares with where the object is now.
    const l = r.finished && isPrint ? landed(TILE, c.t.truth, print.laid, DEFAULTS.layerHeight, r.moves, PLACE.deg) : undefined;
    return { what: c.what, file: isPrint ? 'print' : 'touch', outcome, plasticOnObject: plastic, crashes: r.crashes.length, ...(l && { worstMm: round(l.worst), heightWorstMm: round(l.heightWorst) }) };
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
    try { m = measure(object, place, virtualConsole(object, place, t, seeded(i))); checkRelief(m.surface, [...gridPoints(object)]); } catch (e) { const c = refusal(e); refused[c] = (refused[c] ?? 0) + 1; continue; }
    errors.push(miss(m.found.pose));
  }
  const n = errors.length || 1;
  return {
    name, runs, refused, meanMm: round(errors.reduce((a, b) => a + b, 0) / n), p95Mm: round(errors.length ? quantile(errors, 0.95) : NaN), worstMm: round(errors.reduce((a, b) => Math.max(a, b), 0)),
    withoutTouch: { meanMm: round(blind.reduce((a, b) => a + b, 0) / runs, 2), p95Mm: round(quantile(blind, 0.95), 2) },
  };
}

// --- 4. The file that shows where the object goes ------------------------------------------------------------------------
async function spot() {
  const results = await runFirmware(JOBS.map((j, i) => {
    const f = job(j.name, makeSpotFile(j.object, PLACE).gcode, j.object, world(300 + i, PLACE));
    f.truth.pose = { x: 1000, y: 1000, deg: 0 };   // nothing on the bed
    return f;
  }));
  return results.map((r) => ({ name: r.name, finished: r.finished, error: r.error, crashes: r.crashes.length, plastic: r.moves.some((m) => m[3] > 0 && m[1] < 250) }));
}

const accuracyStudy = () => ({ accuracy: JOBS.map((j) => study(3000, j.name, j.object)) });
function limits() {
  return {
    sweep: [0.005, 0.01, 0.02, 0.03, 0.05, 0.1].map((side) => ({ sideNoiseMm: side, ...study(400, 'tile', TILE, (t) => ({ ...t, noise: { side, top: side / 2 } })) })),
    slides: [0, 0.005, 0.01, 0.02, 0.03, 0.05].map((slide) => ({ slidePerTouchMm: slide, ...study(400, 'tile', TILE, (t) => ({ ...t, slide })) })),
    tilts: [0, 0.2, 0.4, 0.6, 0.8].map((tiltX) => ({ tiltMm: tiltX, ...study(400, 'tile', TILE, (t) => ({ ...t, top: { dome: 0, tiltX, tiltY: 0 } })) })),
  };
}

// --- 5. After a stop ---------------------------------------------------------------------------------------------------------
/**
 * On a real U1 a missed touch runs Snapmaker's CANCEL_PRINT (lava/fluidd.cfg, on_error_gcode). Batch mode quits instead,
 * so this puts the nozzle where a missed or interrupted side touch leaves it, and runs CANCEL_PRINT there.
 */
async function stops() {
  const cases = JOBS.flatMap(({ name, object }, j) => {
    const w = world(500 + j, PLACE), text = virtualConsole(object, PLACE, w.truth, seeded(j));
    const print = makePrintFile(object, PLACE, measure(object, PLACE, text), JOBS[j]!.design, { ...DEFAULTS, layers: 1 }).gcode;
    return ([['touch', makeLocateFile(object, PLACE).gcode], ['print', print]] as const).flatMap(([file, gcode]) => {
      const lines = gcode.split('\n');
      return lines.flatMap((l, i) => {
        const m = /^PROBE SAMPLES_AXIS=([01]) SAMPLE_DIR=(-?1) SAMPLE_DIST=(\S+)/.exec(l);
        if (!m) return [];
        const k = m[1] === '0' ? 'x' : 'y', dir = Number(m[2]);
        const before = { what: `${name}, ${file} file, beside the object`, gcode: [...lines.slice(0, i), 'VIRTUAL_MARK', 'CANCEL_PRINT'], pose: w.truth.pose };
        if (file === 'touch') return [before];
        // The object moved away by 1 mm, so the touch ends at its limit without contact.
        const miss = { what: `${name}, ${file} file, after a miss`, gcode: [...lines.slice(0, i), 'G91', `G1 ${k.toUpperCase()}${dir * Number(m[3])} F120`, 'G90', 'VIRTUAL_MARK', 'CANCEL_PRINT'], pose: { ...w.truth.pose, [k]: w.truth.pose[k] + dir } };
        return [before, miss];
      }).map((c) => ({ ...c, object, w }));
    });
  });
  // Moving the object would also move it for the touches before the stop, which is fine: they still find it within their limits.
  const results = await runFirmware(cases.map((c) => job(c.what, c.gcode.join('\n'), c.object, { ...c.w, truth: { ...c.w.truth, pose: c.pose } })));
  const by = new Map<string, { stops: number; crashes: number; straightUp: number; reached: number }>();
  results.forEach((r, n) => {
    // Every move from the stop until the nozzle is 10 mm above the object has to keep its place.
    const k = r.mark ?? NaN, from = r.moves[k - 1], up = r.moves.findIndex((m, i) => i >= k && m[2] > cases[n]!.object.height + 10);
    const straight = !!from && up >= 0 && r.moves.slice(k, up + 1).every((m) => Math.hypot(m[0] - from[0], m[1] - from[1]) < 1e-3 && m[2] >= from[2] - 1e-3);
    const row = by.get(cases[n]!.what) ?? { stops: 0, crashes: 0, straightUp: 0, reached: 0 };
    by.set(cases[n]!.what, { stops: row.stops + 1, crashes: row.crashes + r.crashes.length, straightUp: row.straightUp + Number(straight), reached: row.reached + Number(r.finished) });
  });
  return [...by].map(([what, r]) => ({ what, ...r }));
}

// --- 6. docs/EVAL.md, written from the files above --------------------------------------------------------------------------
function report() {
  const read = <T>(name: string): T => JSON.parse(readFileSync(`${OUT}${name}.json`, 'utf8')) as T;
  const jobs = read<Awaited<ReturnType<typeof wholeJobs>>>('firmware-jobs'), wrong = read<Awaited<ReturnType<typeof mishaps>>>('mishaps');
  const stopped = read<Awaited<ReturnType<typeof stops>>>('stops');
  const spots = read<Awaited<ReturnType<typeof spot>>>('spot'), { accuracy } = read<ReturnType<typeof accuracyStudy>>('accuracy'), a = read<ReturnType<typeof limits>>('limits');
  const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
  const most = (f: (j: (typeof jobs)[number]) => number) => Math.max(...jobs.map(f)), sum = (f: (j: (typeof jobs)[number]) => number) => jobs.reduce((s, j) => s + f(j), 0);
  const kept = (refused: Record<string, number>, runs: number) => runs - Object.values(refused).reduce((x, y) => x + y, 0);
  const rows = (list: ((typeof a.sweep)[number] | (typeof a.slides)[number] | (typeof a.tilts)[number])[], key: string) =>
    list.map((s) => { const k = kept(s.refused, s.runs); return [(s as unknown as Record<string, number>)[key]!, `${k} of ${s.runs}`, k ? s.meanMm : 'none', k ? s.worstMm : 'none']; });
  writeFileSync(new URL('../docs/EVAL.md', import.meta.url).pathname, `# Test results

This page is written by \`npm run evidence\` from the files in [evidence](evidence). Do not edit it by hand.

**All of this is simulation. Nothing here was printed on a real U1.** The firmware is Snapmaker's own. The object, the nozzle that touches it and the errors of both are ours. [TESTERS.md](TESTERS.md) lists what only a real printer can answer.

## Whole jobs through Snapmaker's firmware

${jobs.length} jobs. Each one runs the touch file in the firmware, solves the position from the console text the firmware wrote, makes the print file and runs that in the firmware too. Position, angle, size, height, tilt, dome, nozzle shape and head offsets are drawn at random, and the solver never sees them.

- Finished: ${jobs.length} of ${jobs.length}. Crashes of nozzle or head body: ${sum((j) => j.crashes)}.
- Worst place error of any of the ${sum((j) => j.printingMoves).toLocaleString('en')} printed moves: ${most((j) => j.worstMm)} mm.
- Worst height error: ${most((j) => j.heightWorstMm)} mm.
- Least room under the head body: ${Math.min(...jobs.map((j) => j.leastHeadRoomMm))} mm.
- The same prints without touching first would have been off by ${(sum((j) => j.withoutTouch.meanMm) / jobs.length).toFixed(1)} mm on average.

${jobs.filter((j) => j.layers === DEFAULTS.layers).length} of the jobs print ${DEFAULTS.layers} layers, the normal number. The others print one layer to save time. Position is set by the first layer.

${table(['Job', 'Layers', 'Put down off by', 'Mean error (mm)', 'Worst error (mm)', 'Worst height error (mm)', 'Mean error without touching (mm)'], jobs.map((j) => [j.name, j.layers, `${j.placedOff.mm} mm, ${j.placedOff.deg}°`, j.meanMm, j.worstMm, j.heightWorstMm, j.withoutTouch.meanMm]))}

A round object has no angle, so its design is compared after turning it to match.

## When something goes wrong

${table(['The object was', 'File', 'What happened', 'Plastic on the object', 'Worst place and height error (mm)', 'Crashes'], wrong.map((w) => [w.what === 'moved 0 mm to the right' ? 'left alone' : w.what, w.file, w.outcome, w.plasticOnObject ? 'yes' : 'no', w.worstMm === undefined ? '' : `${w.worstMm}, ${w.heightWorstMm}`, w.crashes]))}

The object here is the 98 mm tile. The check before printing allows each touched side to be 0.2 mm further away, so on a smaller object a larger angle can pass. The edge still ends up less than about 0.35 mm from its place. A square tile turned by exactly 90° looks the same to every touch, so that is not caught.

## What the printer does after a stop

A missed touch makes the U1 run its own \`CANCEL_PRINT\`. These runs start it with the nozzle beside the object and below its top, the worst place to be.

${table(['Where it stopped', 'Runs', 'Macro finished', 'Went straight up first', 'Crashes'], stopped.map((s) => [s.what, s.stops, s.reached, s.straightUp, s.crashes]))}

## The file that shows the spot

${table(['Object', 'Finished', 'Crashes', 'Plastic pushed out over the plate'], spots.map((s) => [s.name, s.finished ? 'yes' : 'no', s.crashes, s.plastic ? 'yes' : 'no']))}

## Accuracy over many placements

No firmware here, only the solver and the virtual object, because this needs thousands of tries. The error is measured at the point of the object furthest from its middle.

${table(['Object', 'Placements', 'Mean (mm)', '95% are below (mm)', 'Worst (mm)', 'Mean without touching (mm)'], accuracy.map((x) => [x.name, x.runs, x.meanMm, x.p95Mm, x.worstMm, x.withoutTouch.meanMm]))}

### Where it stops working

These start from the usual errors and make one of them larger. "Accepted" means the app found the object and was willing to print on that top. The other placements were refused.

${table(['Side touch noise (mm)', 'Accepted', 'Mean (mm)', 'Worst (mm)'], rows(a.sweep, 'sideNoiseMm'))}

${table(['Object slides per side touch (mm)', 'Accepted', 'Mean (mm)', 'Worst (mm)'], rows(a.slides, 'slidePerTouchMm'))}

${table(['Tilt of the top (mm)', 'Accepted', 'Mean (mm)', 'Worst (mm)'], rows(a.tilts, 'tiltMm'))}
`);
  return 'docs/EVAL.md';
}

const parts: Record<string, [file: string, make: () => unknown]> = { jobs: ['firmware-jobs', wholeJobs], mishaps: ['mishaps', mishaps], spot: ['spot', spot], stops: ['stops', stops], accuracy: ['accuracy', accuracyStudy], limits: ['limits', limits] };
const wanted = process.argv.slice(2);
const started = Date.now();
await Promise.all(Object.entries(parts).filter(([k]) => !wanted.length || wanted.includes(k)).map(async ([k, [file, make]]) => {
  save(file, await make());
  console.log(`${k}: ${((Date.now() - started) / 1000).toFixed(0)} s`);
}));
if (!wanted.length || wanted.includes('report')) console.log(report());
