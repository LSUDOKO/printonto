/**
 * Runs the two pictures from public/art through Snapmaker's firmware, with all three layers, and writes docs/evidence/art.json.
 * Run: npx tsx scripts/art.ts   (needs the Docker image and ffmpeg). Not part of the 24 jobs in docs/EVAL.md.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { traceImage } from '../src/core/design.ts';
import { makeLocateFile, makePrintFile, measure } from '../src/core/index.ts';
import type { ObjectSpec } from '../src/core/object.ts';
import { DEFAULTS } from '../src/core/print.ts';
import { USUAL, seeded } from '../src/core/virtual.ts';
import { PLACE } from '../test/jobs.ts';
import { job, runFirmware, type FirmwareTruth } from './firmware.ts';
import { landed, unlocated } from './landed.ts';

const round = (v: number, d = 3) => Number(v.toFixed(d));
const ART = [
  { name: 'portrait', tile: [110, 140], pixels: [373, 480], size: 104, seed: 201 },
  { name: 'wave', tile: [140, 100], pixels: [480, 337], size: 134, seed: 202 },
] as const;

const results = await Promise.all(ART.map(async ({ name, tile, pixels, size, seed }) => {
  const data = execFileSync('ffmpeg', ['-v', 'error', '-i', `public/art/${name}.png`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e8 });
  const design = traceImage(name, { width: pixels[0], height: pixels[1], data }, 4, size, false);
  const object: ObjectSpec = { shape: { kind: 'rectangle', width: tile[0], depth: tile[1], corner: 3 }, height: 8, holes: [], heatproof: true };
  const r = seeded(seed), span = (a: number) => (r() * 2 - 1) * a, a = r() * 2 * Math.PI, d = Math.sqrt(r()) * PLACE.within;
  const t: FirmwareTruth = {
    truth: {
      ...USUAL, pose: { x: PLACE.x + d * Math.cos(a), y: PLACE.y + d * Math.sin(a), deg: PLACE.deg + span(PLACE.withinDeg) },
      sizeError: span(0.5), heightError: span(0.5), top: { dome: r() * 0.4, tiltX: span(0.2), tiltY: span(0.2) },
      nozzle: { tipRadius: 0.4 + r() * 0.3, coneDeg: 25 + r() * 20 }, press: 0.02 + r() * 0.06, head: [span(1), span(1), span(0.2)],
    },
    heads: [0, 1, 2, 3].map(() => [span(1.5), span(1.5), span(0.2)]) as FirmwareTruth['heads'], homeNoise: 0.02, startZ: r() * 200, seed,
  };
  const [first] = await runFirmware([job(name, makeLocateFile(object, PLACE).gcode, object, t)], 1);
  if (!first!.finished) throw new Error(`${name}: ${first!.error}`);
  const print = makePrintFile(object, PLACE, measure(object, PLACE, first!.console), design, DEFAULTS);
  if (!print.report.ok) throw new Error(`${name}: ${JSON.stringify(print.report.problems[0])}`);
  const [second] = await runFirmware([job(name, print.gcode, object, { ...t, seed: seed + 5000 })], 1);
  const l = landed(object, t.truth, print.laid, DEFAULTS.layerHeight, second!.moves, PLACE.deg), u = unlocated(object, t.truth, PLACE, print.laid);
  return {
    name, layers: DEFAULTS.layers, finished: second!.finished, crashes: first!.crashes.length + second!.crashes.length, printingMoves: l.points,
    meanMm: round(l.mean), worstMm: round(l.worst), heightWorstMm: round(l.heightWorst), withoutTouch: { meanMm: round(u.mean, 2), worstMm: round(u.worst, 2) },
    headChanges: print.toolChanges, minutes: Math.round(print.minutes), grams: round(print.grams, 1),
  };
}));
writeFileSync('docs/evidence/art.json', JSON.stringify(results, null, 1) + '\n');
console.log(results);
