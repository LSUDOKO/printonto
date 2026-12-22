import { describe, expect, it } from 'vitest';
import { check } from '../src/core/check.ts';
import { area, disc, flatten, printable, traceImage } from '../src/core/design.ts';
import { makeLocateFile, makePrintFile, makeSpotFile } from '../src/core/index.ts';
import { parseJob } from '../src/core/job.ts';
import { spotFile } from '../src/core/locate.ts';
import { Refusal } from '../src/core/object.ts';
import { DEFAULTS } from '../src/core/print.ts';
import { heightAt } from '../src/core/surface.ts';
import { COASTER, FACEPLATE, JOBS, PALETTE, PLACE, TILE, measured } from './jobs.ts';
import { rosette } from '../src/core/presets.ts';

const m = measured(TILE), print = makePrintFile(TILE, PLACE, m, rosette(44, PALETTE)), locate = makeLocateFile(TILE, PLACE);

describe('files', () => {
  it.each(JOBS)('makes two $name files that pass the safety check', ({ object, design }) => {
    expect(makeLocateFile(object, PLACE).report.problems).toEqual([]);
    const p = makePrintFile(object, PLACE, measured(object), design);
    expect(p.report.problems).toEqual([]);
    expect(p.report.facts.headChanges).toBe(p.toolChanges);
    expect(new Set(p.laid.map((l) => l.layer)).size).toBe(DEFAULTS.layers);
  });

  it('prints colour n with head n, and leaves a hidden colour out', () => {
    const d = flatten('two', ['#111111', '#222222', '#333333'], [{ colour: '#222222', paths: [disc(8)] }, { colour: '#333333', paths: [disc(20)] }, { colour: '#111111', paths: [disc(5)] }]);
    const p = makePrintFile(TILE, PLACE, m, d, { ...DEFAULTS, layers: 1 });
    expect(p.colours).toEqual(['#111111', null, '#333333']);
    expect(new Set(p.laid.map((l) => l.tool))).toEqual(new Set([0, 2]));
    expect(p.report.problems).toEqual([]);
  });

  it('never prints two colours in one place, even if a job file asks for it', () => {
    const d = { name: 'same spot', regions: ['#111111', '#222222'].map((colour) => ({ colour, paths: [disc(8)] })) };
    expect(new Set(makePrintFile(TILE, PLACE, m, d, { ...DEFAULTS, layers: 1 }).laid.map((l) => l.tool))).toEqual(new Set([0]));
  });

  it('shows the spot without coming near the plate', () => {
    const z = [...spotFile(COASTER, PLACE).matchAll(/^G1 .*Z(\S+)/gm)].map((x) => Number(x[1]));
    expect(Math.min(...z)).toBe(1); expect(spotFile(COASTER, PLACE)).not.toMatch(/ E|PROBE/);
  });

  it('reads its own job files and refuses broken ones', () => {
    const job = { version: 1, object: FACEPLATE, place: PLACE, design: rosette(20, PALETTE), settings: DEFAULTS };
    // The clipping library adds an unused z to every point. The job file reader drops it.
    const plain = JSON.parse(JSON.stringify(job, (k, v) => (k === 'z' ? undefined : v)));
    expect(parseJob(JSON.stringify(job))).toEqual(plain);
    const broken: [string, unknown][] = [['text', 'x'], ['version', { ...job, version: 2 }], ['shape', { ...job, object: { ...FACEPLATE, shape: { kind: 'blob' } } }],
      ['height', { ...job, object: { ...FACEPLATE, height: '4' } }], ['colour', { ...job, design: { name: 'x', regions: [{ colour: 'red;G28', paths: [] }] } }], ['settings', { ...job, settings: { layers: 40 } }]];
    for (const [what, j] of broken) expect(() => parseJob(typeof j === 'string' ? j : JSON.stringify(j)), what).toThrow(Refusal);
  });

  it('covers each colour with the right amount of plastic', () => {
    const design = rosette(44, PALETTE);
    const wanted = design.regions.reduce((s, r) => s + area(r.paths), 0) * DEFAULTS.layers * DEFAULTS.layerHeight;
    const laid = print.grams / 1.24 * 1000;
    expect(laid / wanted).toBeGreaterThan(0.93);
    expect(laid / wanted).toBeLessThan(1.05);
  });

  it('follows the curve of the top', () => {
    const z = [...print.gcode.matchAll(/^G1 X\S+ Y\S+ Z(\S+) E/gm)].map((l) => Number(l[1]));
    expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(0.6);
    expect(heightAt(m.surface, { x: 0, y: 0 })).toBeCloseTo(8, 1);
  });

  it('keeps plastic out of holes', () => {
    for (const { line } of makePrintFile(FACEPLATE, PLACE, measured(FACEPLATE), rosette(30, PALETTE)).laid)
      for (const p of line) for (const h of FACEPLATE.holes) expect(Math.hypot(p.x - h.x, p.y - h.y)).toBeGreaterThan(h.r + DEFAULTS.edge - 0.01);
    expect(area(printable(FACEPLATE, 3))).toBeLessThan(114 * 64 - 3 * Math.PI * 49 + 20);
  });

  it('traces a picture into flat colours', () => {
    const w = 40, data = new Uint8ClampedArray(w * w * 4).fill(255);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) data.set(x < 20 ? [200, 20, 20, 255] : [20, 20, 200, 255], (y * w + x) * 4);
    const d = traceImage('squares', { width: w, height: w, data }, 2, 80, true);
    expect(d.regions).toHaveLength(2);
    for (const r of d.regions) expect(area(r.paths)).toBeCloseTo(20 * 40, -1);
    expect(d.regions.find((r) => r.colour.startsWith('#c8'))!.paths[0]!.every((p) => p.x <= 0.01)).toBe(true);
  });

  it.each([
    [{ temperature: 290 }, 'settings'], [{ layers: 9 }, 'settings'], [{ speed: NaN }, 'settings'], [{ layerHeight: 0.4 }, 'settings'],
  ])('refuses settings %o', (change, want) => {
    expect(() => makePrintFile(TILE, PLACE, m, rosette(44, PALETTE), { ...DEFAULTS, ...change })).toThrow(expect.objectContaining({ code: want }));
  });
});

type Edit = (lines: string[]) => void;
const first = (l: string[], r: RegExp, from = 0) => { const i = l.findIndex((x, k) => k >= from && r.test(x)); if (i < 0) throw new Error(`no line matches ${r}`); return i; };
const swap = (r: RegExp, to: string, nth = 0): Edit => (l) => { let i = first(l, r); for (; nth > 0; nth--) i = first(l, r, i + 1); l[i] = l[i]!.replace(r, to); };
const drop = (r: RegExp): Edit => (l) => { l.splice(first(l, r), 1); };
const dropAll = (r: RegExp): Edit => (l) => { l.splice(0, l.length, ...l.filter((x) => !r.test(x))); };
const add = (after: RegExp, ...text: string[]): Edit => (l) => { l.splice(first(l, after) + 1, 0, ...text); };
const FILL = /^G1 X\S+ Y\S+ Z\S+ E\S+$/;

/** Each entry breaks a good file in one way. The checker has to notice, and for the right reason. */
export const BROKEN: Record<'print' | 'locate' | 'spot', [string, Edit, string][]> = {
  print: [
    ['is for another object', swap(/^; job .*/, '; job abcdefg'), 'job'],
    ['has an unknown command', add(/^M83/, 'SET_KINEMATIC_POSITION Z=0'), 'command'],
    ['has a hidden second command', swap(/^M400$/, 'M400 G1 Z0'), 'command'],
    ['has a broken number', swap(FILL, 'G1 XNaN Y100 Z8 E0.1'), 'command'],
    ['is never homed', dropAll(/^G28/), 'home'],
    ['homes height before X and Y', drop(/^G28 X/), 'home'],
    ['homes with another head', swap(/^T0 A0/, 'T1'), 'home'],
    ['touches the plate beside the object', swap(/^G28 Z I\S+ J\S+/, 'G28 Z I140 J70'), 'plate'],
    ['keeps the stored bed mesh', drop(/^BED_MESH_CLEAR/), 'mesh'],
    ['does not lower the bed first', swap(/Z_HOP\S+/, 'Z_HOP2'), 'clearance'],
    ['skips the moved-object check', dropAll(/^PROBE/), 'gate'],
    ['skips one side of that check', drop(/^PROBE SAMPLES_AXIS=0/), 'gate'],
    ['goes down beside the object without looking first', (l) => { const i = first(l, /^PROBE SAMPLES_AXIS=2/); l.splice(first(l, /^PROBE SAMPLES_AXIS=2/, i + 1), 1); }, 'gate'],
    ['presses too deep when the object is gone', swap(/^(PROBE SAMPLES_AXIS=2 SAMPLE_DIST_Z=)\S+/, '$19.5', 2), 'touch limit'],
    ['sets a wrong height after the first touch', swap(/^G92 Z\S+/, 'G92 Z7.2'), 'zero'],
    ['touches the top five times in one spot', (l) => { const at = first(l, /^G1 X165 Y150/); l.forEach((x, i) => { if (/^PROBE SAMPLES_AXIS=2/.test(x) && i > at + 2) l[i - 1] = l[at]!; }); }, 'gate'],
    ['does not set the height again', drop(/^G92/), 'zero'],
    ['primes far too hot', swap(/TEMP=220/, 'TEMP=290'), 'temperature'],
    ['touches with a hot nozzle', swap(/^M109 S130/, 'M109 S220'), 'touch temperature'],
    ['touches too fast', swap(/PROBE_SPEED=2/, 'PROBE_SPEED=20'), 'touch speed'],
    ['prints 0.5 mm too low', (l) => l.forEach((x, i) => { if (/ E0/.test(x)) l[i] = x.replace(/Z(\S+)/, (_, z) => `Z${Number(z) - 0.5}`); }), 'crash'],
    ['prints 2 mm too high', (l) => l.forEach((x, i) => { if (/ E0/.test(x)) l[i] = x.replace(/Z(\S+)/, (_, z) => `Z${Number(z) + 2}`); }), 'layer height'],
    ['dives into the object once', add(FILL, 'G1 Z6 F600'), 'crash'],
    ['changes heads low', (l) => { const i = first(l, /^T1$/); l.splice(i, 0, 'G1 Z8.4 F600'); }, 'change height'],
    ['leaves the print area', add(FILL, 'G1 X300 Y100 F9000'), 'bounds'],
    ['drives into the docks', add(FILL, 'G1 X100 Y300 F9000'), 'bounds'],
    ['prints beside the object', (l) => l.forEach((x, i) => { if (/ E0/.test(x)) l[i] = x.replace(/X(\S+)/, (_, v) => `X${Number(v) + 45}`); }), 'off object'],
    ['prints cold', swap(/^M109 S220/, 'M109 S150'), 'cold'],
    ['is far too hot', swap(/^M109 S220/, 'M109 S295'), 'temperature'],
    ['overheats the bed', add(/^M83/, 'M140 S110'), 'temperature'],
    ['pushes out a blob', add(FILL, 'G1 E30 F300'), 'extrusion'],
    ['lays a line too thick', swap(/^(G1 X\S+ Y\S+ Z\S+) E\S+$/, '$1 E3'), 'extrusion'],
    ['forgets to undo a retraction', drop(/^G1 E1.5 F1800/), 'extrusion'],
    ['uses total filament mode', dropAll(/^M83/), 'extrusion'],
    ['moves impossibly fast', swap(/^(G1 X\S+ Y\S+) F9000/, '$1 F90000'), 'speed'],
    ['primes the wrong head', swap(/INDEX=1/, 'INDEX=2'), 'head'],
    ['is cut off', (l) => { l.length = Math.floor(l.length / 2); }, 'end'],
    ['goes on after the end', (l) => { l.push('G1 X10 Y10 F6000'); }, 'end'],
  ],
  spot: [
    ['comes down hot', drop(/^TEMPERATURE_WAIT/), 'hot'],
    ['keeps the heater on', drop(/^TURN_OFF_HEATERS/), 'hot'],
    ['waits for too little cooling', swap(/MAXIMUM=45/, 'MAXIMUM=130'), 'hot'],
    ['touches the plate', swap(/^G1 Z1 F1200/, 'G1 Z0.1 F1200'), 'plate'],
    ['pushes filament', add(/^G4/, 'G1 E5 F300'), 'extrusion'],
  ],
  locate: [
    ['pushes filament', add(/^GET_POSITION/, 'G1 E5 F300'), 'extrusion'],
    ['has a touch without a limit', swap(/ SAMPLE_DIST_Z=18.5/, ' SAMPLE_DIR=1 SAMPLE_DIST=5'), 'touch limit'],
    ['can dive to the plate', swap(/ SAMPLE_DIST_Z=18.5/, ' SAMPLE_DIST_Z=30'), 'touch limit'],
    ['can sink past the edge height', swap(/ SAMPLE_DIST_Z=4 /, ' SAMPLE_DIST_Z=9 '), 'touch limit'],
    ['touches a side too deep', swap(/^G1 Z-5 F600/, 'G1 Z-8 F600'), 'side depth'],
    ['touches a side from too high', swap(/^G1 Z-5 F600/, 'G1 Z-3 F600'), 'side depth'],
    ['aims a side touch away', swap(/SAMPLE_DIR=-1/, 'SAMPLE_DIR=1'), 'side aim'],
    ['travels too low', swap(/^G1 Z3 F1200/, 'G1 Z0.5 F1200', 3), 'crash'],
    ['approaches too low at first', swap(/^G1 Z19.5 F1200/, 'G1 Z6 F1200'), 'crash'],
    ['goes on down after the first touch', (l) => { const i = first(l, /^G92 Z0/); l.splice(i, 0, 'G1 Z1 F1200'); }, 'zero'],
    ['heats up while it touches', add(/^GET_POSITION/, 'M104 S220'), 'touch temperature'],
    ['drives into the bare plate', add(/^BED_MESH_CLEAR/, 'G1 Z-1 F600'), 'plate'],
    ['moves height zero twice', add(/^G92 Z0/, 'G92 Z0'), 'zero'],
    ['leaves the heater on', drop(/^TURN_OFF_HEATERS/), 'end'],
    ['is cut off', (l) => { l.length = 60; }, 'end'],
  ],
};

// A small design keeps these quick. The rules see the same kinds of line.
const small = makePrintFile(TILE, PLACE, m, rosette(14, PALETTE), { ...DEFAULTS, layers: 1 });

describe('safety check', () => {
  it('accepts the file before it is broken', () => expect(small.report.problems).toEqual([]));
  it.each(BROKEN.print)('refuses a print file that %s', (_, edit, rule) => {
    const lines = small.gcode.split('\n'); edit(lines);
    const r = check(lines.join('\n'), TILE, PLACE, { found: m.found, surface: m.surface, edge: DEFAULTS.edge });
    expect(r.ok).toBe(false); expect(r.problems.map((p) => p.rule)).toContain(rule);
  });
  it.each(BROKEN.spot)('refuses a spot file that %s', (_, edit, rule) => {
    const spot = makeSpotFile(TILE, PLACE); expect(spot.report.problems).toEqual([]);
    const lines = spot.gcode.split('\n'); edit(lines);
    expect(check(lines.join('\n'), TILE, PLACE, 'spot').problems.map((p) => p.rule)).toContain(rule);
  });
  it.each(BROKEN.locate)('refuses a touch file that %s', (_, edit, rule) => {
    const lines = locate.gcode.split('\n'); edit(lines);
    const r = check(lines.join('\n'), TILE, PLACE);
    expect(r.ok).toBe(false); expect(r.problems.map((p) => p.rule)).toContain(rule);
  });
});
