import { CHOICE, U1 } from './machine.ts';
import { Refusal, checkObject, clearOfHoles, edgeDistance, platePoint, toBed, toObject, type ObjectSpec, type Placement, type Point, type Pose } from './object.ts';
import { heightAt, type Surface } from './surface.ts';
import { planTouches } from './touches.ts';
import { readAnswers, type Answers } from './solve.ts';

export const n = (v: number, digits = 3) => String(Number(v.toFixed(digits)) + 0);
const xy = (p: Point) => `X${n(p.x)} Y${n(p.y)}`;

/** Short name for one object at one spot. A console text made for another job is refused. */
export function jobName(object: ObjectSpec, place: Placement): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify([object.shape, object.height, object.holes, object.heatproof, place.x, place.y, place.deg, place.within, place.withinDeg]))
    h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36).padStart(7, '0');
}

/** Settings copied from the firmware's own nozzle calibration. lava/xyz_offset_calibration.cfg. */
const TOUCH = `SAMPLES=3 SAMPLES_TOLERANCE=0.02 SAMPLES_TOLERANCE_RETRIES=10 SAMPLE_RETRACT_DIST=1 PROBE_SPEED=${U1.touchSpeed} PROBE_FAST_SPEED=${U1.touchSpeed} SAMPLE_TRIG_FREQ=${U1.triggerFrequency}`;
const SIDE = `${TOUCH} WAIT_BEFORE_SETUP=0.1 WAIT_AFTER_SETUP=0.05`;

/** Nozzle temperature for touching. The firmware homes at 130. Plastic softens there, so it gets 50. */
export const touchTemperature = (object: ObjectSpec) => (object.heatproof ? 130 : 50);

/**
 * Homes with the same head at the same bare spot in both files, so both files share one zero.
 * Z_HOP lowers the bed before the head moves sideways. The bed may have been left high.
 */
export function homing(object: ObjectSpec, place: Placement): string[] {
  const plate = platePoint(object, place);
  const temp = touchTemperature(object);
  return [
    'M84',
    'G90',
    'M83',
    'M220 S100',
    'M107',
    `G28 X Y Z_HOP${n(object.height + CHOICE.heightTolerance + CHOICE.firstClearance)}`,
    'T0 A0',
    'M104 S180',
    'MOVE_TO_DISCARD_FILAMENT_POSITION',
    'M109 S180',
    'ROUGHLY_CLEAN_NOZZLE_WITH_DISCARD',
    'M106 S255',
    `M109 S${temp}`,
    'ROUGHLY_CLEAN_NOZZLE_WITH_DISCARD',
    'MOVE_TO_XY_IDLE_POSITION_EXTRUDER',
    'M107',
    'G90',
    `G28 Z I${n(plate.x)} J${n(plate.y)}`,
    'BED_MESH_CLEAR',
    'G90',
  ];
}

/**
 * Optional step before the first: with the bed empty, the cold nozzle hovers 1 mm over the plate at four points on the
 * outline, ten seconds each, so you can mark them with tape.
 */
export function spotFile(object: ObjectSpec, place: Placement): string {
  checkObject(object, place);
  const { shape } = object;
  const points = shape.kind === 'circle'
    ? [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, y]) => ({ x: (x! * shape.diameter) / 2, y: (y! * shape.diameter) / 2 }))
    : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: (x! * shape.width) / 2, y: (y! * shape.depth) / 2 }));
  return [
    '; PrintOnto step 0: show where the object goes. Run it with NOTHING on the bed.', `; job ${jobName(object, place)}`,
    ...homing(object, place), 'G1 Z20 F1200',
    // Hands will be near the nozzle, so it cools down first.
    'TURN_OFF_HEATERS', 'M106 S255', 'TEMPERATURE_WAIT SENSOR=extruder MAXIMUM=45', 'M107',
    ...points.flatMap((p) => [`G1 ${xy(toBed(place, p))} F9000`, 'G1 Z1 F1200', 'G4 P10000', 'G1 Z20 F1200']),
    'G1 Z100 F1200', 'PARK_EXTRUDER', 'TURN_OFF_HEATERS', 'M84', '',
  ].join('\n');
}

/** Step 1: the file that touches the object. It never extrudes. */
export function locateFile(object: ObjectSpec, place: Placement): string {
  const touches = planTouches(object, place);
  const job = jobName(object, place);
  const say = (what: string) => `RESPOND TYPE=echo MSG="PrintOnto ${job} ${what}"`;
  const over = CHOICE.travelClearance;
  const out = [
    '; PrintOnto step 1: find the object. This file only touches. It never pushes filament.',
    `; job ${job}`,
    say('begin'),   // before homing, so that a failed homing belongs to this run and not to the one before
    ...homing(object, place),
    'GET_POSITION',
    say('plate'),
    `PROBE SAMPLES_AXIS=2 SAMPLE_DIST_Z=12 ${TOUCH}`,
    `G1 Z${n(object.height + CHOICE.heightTolerance + CHOICE.firstClearance)} F1200`,
  ];
  touches.forEach((t, i) => {
    out.push(say(t.id), `G1 ${xy(t.kind === 'top' ? t.at : t.over)} F12000`);
    if (i === 0) {
      // Finds the top from well above and stops 1 mm over the plate if nothing is there.
      out.push(`PROBE SAMPLES_AXIS=2 SAMPLE_DIST_Z=${n(object.height + CHOICE.heightTolerance + CHOICE.firstClearance - 1)} ${TOUCH}`);
      out.push('G92 Z0', `G1 Z${over} F1200`);   // from here on Z0 is the top of the object
      return;
    }
    out.push(`PROBE SAMPLES_AXIS=2 SAMPLE_DIST_Z=${n(over + CHOICE.maxRelief)} ${TOUCH}`);
    if (t.kind === 'side') {
      // Down is measured from the touch just made. A wrong typed height cannot make this deeper.
      out.push('G91', `G1 Z${over + CHOICE.maxRelief} F1200`, 'G90', `G1 ${xy(t.from)} F12000`);
      out.push('G91', `G1 Z-${n(over + CHOICE.maxRelief + CHOICE.sideDepth)} F600`);
      out.push(`PROBE SAMPLES_AXIS=${t.axis === 'x' ? 0 : 1} SAMPLE_DIR=${t.dir} SAMPLE_DIST=${n(t.distance)} ${SIDE}`);
      out.push(`G1 ${t.axis.toUpperCase()}${-t.dir * 2} F1200`, `G1 Z${over + CHOICE.sideDepth} F1200`, 'G90');
    }
    out.push(`G1 Z${over} F1200`);
  });
  out.push('G1 Z40 F1200', 'PARK_EXTRUDER', 'TURN_OFF_HEATERS', 'M107', 'M84', say('end'), '');
  return out.join('\n');
}

/**
 * Errors start with exactly two marks, "!! ", perhaps with the time in front. Ordinary U1 messages can also end in marks,
 * like "// park extruder !!!", which it prints at every head change.
 */
const isError = (line: string) => /^(?:(?!\/\/|echo:).)*?(?<!\S)!!(?!!)/.test(line);

/** Reads the printer's console text. Fluidd can show the newest line first, so both orders work. */
export function readConsole(object: ObjectSpec, place: Placement, text: string): Answers {
  const job = jobName(object, place), marker = new RegExp(`PrintOnto ${job} (begin|plate|end|[TS](\\d+))`);
  let lines = text.split(/\r?\n/).filter((l) => !l.includes('RESPOND'));
  const marks = (what: string) => lines.flatMap((l, i) => (marker.exec(l)?.[1] === what ? [i] : []));
  if (!marks('begin').length) {
    throw /PrintOnto (\w+) begin/.test(text)
      ? new Refusal('job', 'This console text belongs to another object or placement. Load the settings you made that file with, or run the new file.')
      : new Refusal('missing', 'No PrintOnto lines found. Paste the console text from the printer after the first file has finished.');
  }
  // The markers count up. If they mostly count down, the newest line is on top.
  const order = lines.flatMap((l) => { const m = marker.exec(l); return m ? [m[2] ? Number(m[2]) + 1 : { begin: 0, plate: 1, end: 1e6 }[m[1]!]!] : []; });
  const steps = order.slice(1).map((v, i) => Math.sign(v - order[i]!));
  if (steps.reduce((x, y) => x + y, 0) < 0) lines = lines.reverse();
  // Several runs may be in the text. Only the newest one counts, even if it failed, because the object may have moved since.
  const start = marks('begin').at(-1)!, end = marks('end').find((i) => i > start) ?? -1;
  const run = lines.slice(start, end < 0 ? undefined : end);
  const error = run.find(isError);
  if (error) throw new Refusal('stopped', `The printer reported an error: ${error.trim().slice(0, 200)}`);
  if (end >= 0 && lines.slice(end).some(isError))
    throw new Refusal('stopped', 'The printer reported an error after the object was measured, so it may have moved. Run the touch file again.');
  if (end < 0) throw new Refusal('stopped', 'The first file did not finish. Look for a line that starts with !! in the console to see why.');

  let id = '', head: number[] | undefined;
  const got = new Map<string, Partial<Record<'x' | 'y' | 'z', number>>>();
  for (const line of run) {
    const mark = new RegExp(`PrintOnto ${job} (\\w+)`).exec(line);
    if (mark) { id = mark[1]!; continue; }
    const base = /gcode base: X:(-?[\d.]+) Y:(-?[\d.]+) Z:(-?[\d.]+)/.exec(line);
    if (base) head = base.slice(1).map(Number);
    const r = /Result is ([xyz])=(-?[\d.]+)/.exec(line);
    if (r) got.set(id, { ...got.get(id), [r[1]!]: Number(r[2]) });
  }
  const plate = got.get('plate')?.z;
  if (!head || plate === undefined) throw new Refusal('missing', 'The console text has no plate touch or head position. Copy all of it, from the first PrintOnto line to the last.');

  // The printer answers in carriage coordinates. G-code uses nozzle coordinates, which differ by the head's own offset.
  const touches = planTouches(object, place);
  const values = new Map<string, { over: number; edge?: number }>();
  for (const t of touches) {
    const v = got.get(t.id);
    if (v?.z === undefined) continue;
    const edge = t.kind === 'side' ? v[t.axis] : undefined;
    values.set(t.id, { over: v.z - plate, ...(edge !== undefined && { edge: edge - head[t.kind === 'side' && t.axis === 'y' ? 1 : 0]! }) });
  }
  const answers = readAnswers(touches, values);
  const middle = answers.tops[0]!.z;
  if (Math.abs(middle - object.height) > CHOICE.heightTolerance)
    throw new Refusal('height', `The object is ${middle.toFixed(1)} mm tall, not ${object.height}. Correct the height and run the file again.`);
  const relief = Math.max(...answers.tops.map((t) => t.z)) - Math.min(...answers.tops.map((t) => t.z));
  if (relief > 2 * CHOICE.maxRelief) throw new Refusal('relief', `The top is uneven by ${relief.toFixed(1)} mm. The limit is ${CHOICE.maxRelief} mm.`);
  return answers;
}

/**
 * The check at the start of the print file. The firmware can only say "I touched nothing", so every question is put in a
 * way that a wrong answer is a missed touch, which stops the job.
 *  1. Touch the top near the middle, coming from well above. A missing or lower object stops here. Its real height becomes
 *     the new zero, so an object that was lifted is not printed into.
 *  2. Touch the top just inside each edge. A slide or a turn moves both ends of a line across the object by the same
 *     amount, so if one side came closer to where the nozzle will go down, the spot straight across from it is now bare.
 *  3. Go down beside the object and touch each side, with only a little more travel than last time.
 */
export function gate(object: ObjectSpec, place: Placement, pose: Pose, offsets: number[], surface: Surface): string[] {
  const { shape, holes } = object;
  const { gateStart: far, guardInset } = CHOICE;
  const frame = shape.kind === 'circle' ? { ...pose, deg: 0 } : pose;   // a circle is touched along the bed axes
  const top = (p: Point) => heightAt(surface, toObject(pose, p));
  // Each side is touched away from its middle, two one way round and two the other, so a turn either way is caught.
  const faces = ([[1, 0, 1], [-1, 0, 1], [0, 1, -1], [0, -1, -1]] as const).map(([nx, ny, hand]) => {
    const round = shape.kind === 'circle';
    const half = round ? shape.diameter / 2 : (nx ? shape.width : shape.depth) / 2;
    const side = round ? 0 : (nx ? shape.depth : shape.width) / 2 - shape.corner;
    for (const f of round ? [0] : [0.65, 0.8, 0.5, 0.35]) {
      const along = hand * f * side;
      const inside = { x: -nx * (half - guardInset) - ny * along, y: -ny * (half - guardInset) + nx * along };
      const turned = toObject(pose, toBed(frame, inside));
      if (clearOfHoles(holes, turned, 1.5)) return { nx, ny, half, off: offsets[nx && !round ? 0 : offsets.length - 1]!, along, guard: toBed(frame, inside) };
    }
    throw new Refusal('touch', 'A hole is too close to an edge to check the object before printing.');
  });
  const lift = Math.max(...[...gridPoints(object)].map((p) => heightAt(surface, p))) + CHOICE.travelClearance;
  const high = object.height + CHOICE.heightTolerance + CHOICE.firstClearance;
  const single = (t: string) => t.replace('SAMPLES=3', 'SAMPLES=1');
  const middle = planTouches(object, place)[0]!;
  const at = middle.kind === 'top' ? middle.at : pose;
  return [
    `G1 Z${n(high)} F1200`, `G1 ${xy(at)} F12000`,
    `PROBE SAMPLES_AXIS=2 SAMPLE_DIST_Z=${n(high - top(at) + CHOICE.gate)} ${TOUCH}`,
    `G92 Z${n(top(at) - U1.touchPress)}`, `G1 Z${n(lift)} F1200`,
    ...faces.flatMap(({ guard }) => [
      `G1 ${xy(guard)} F12000`, `PROBE SAMPLES_AXIS=2 SAMPLE_DIST_Z=${n(lift - top(guard) + CHOICE.guardGate)} ${single(TOUCH)}`, `G1 Z${n(lift)} F1200`,
    ]),
    ...faces.flatMap((f) => {
      const edge = toBed(frame, { x: f.nx * f.half - f.ny * f.along, y: f.ny * f.half + f.nx * f.along });
      const normal = toBed({ x: 0, y: 0, deg: frame.deg }, { x: f.nx, y: f.ny });
      const axis = f.nx ? 'x' : 'y', out = Math.sign(normal[axis]);
      const contact = edge[axis] + (out * f.off) / Math.abs(normal[axis]);
      return [
        `G1 ${xy({ ...edge, [axis]: contact + out * far })} F12000`,
        `G1 Z${n(top(edge) - CHOICE.sideDepth)} F600`,
        `PROBE SAMPLES_AXIS=${axis === 'x' ? 0 : 1} SAMPLE_DIR=${-out} SAMPLE_DIST=${n(far + CHOICE.gate)} ${single(SIDE)}`,
        'G91', `G1 ${axis.toUpperCase()}${out * 2} F1200`, 'G90',
        `G1 Z${n(lift)} F1200`,
      ];
    }),
  ];
}

/** Points that cover the top, for finding its highest and lowest places. */
export function* gridPoints(object: ObjectSpec, inset = 0): Generator<Point> {
  const [hx, hy] = object.shape.kind === 'circle' ? [object.shape.diameter / 2, object.shape.diameter / 2] : [object.shape.width / 2, object.shape.depth / 2];
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
    const p = { x: hx * (i / 12 - 1), y: hy * (j / 12 - 1) };
    if (edgeDistance(object.shape, p) <= -inset) yield p;
  }
}
