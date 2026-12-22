/**
 * Reads a finished file line by line and looks for anything that could hurt a printer. It shares the limits in
 * machine.ts and the measured surface with the generators, and nothing else: it follows the G-code, not our intentions.
 */
import { CHOICE, U1 } from './machine.ts';
import { DEG, edgeDistance, reach, toObject, type ObjectSpec, type Placement, type Point } from './object.ts';
import { gridPoints, jobName } from './locate.ts';
import type { Found } from './solve.ts';
import { heightAt, type Surface } from './surface.ts';

export type Problem = { line: number; rule: string; text: string };
export type Report = { ok: boolean; problems: Problem[]; facts: { lines: number; touches: number; headChanges: number; extrusions: number; highestTemperature: number; closestHeadRoom: number } };

const NUMBER = '-?\\d+(?:\\.\\d+)?';
/** Every command the files may use, and the exact form of its settings. Anything else is refused. */
const ALLOWED: Record<string, RegExp> = Object.fromEntries(Object.entries({
  G1: `(?: [XYZEF]${NUMBER})+`, G28: `(?: X Y Z_HOP${NUMBER}| Z I${NUMBER} J${NUMBER})`, G90: '', G91: '', M83: '', G92: ` Z${NUMBER}`,
  M84: '', M107: '', M400: '', M106: ' S\\d+', M104: '(?: S\\d+| S\\d+ T[0-3])', M109: ' S\\d+', M140: ' S\\d+', M204: ' S\\d+', M220: ' S100',
  T0: '(?: A0)?', T1: '', T2: '', T3: '', BED_MESH_CLEAR: '', GET_POSITION: '', PARK_EXTRUDER: '', TURN_OFF_HEATERS: '', PRINT_END: '',
  MOVE_TO_DISCARD_FILAMENT_POSITION: '', ROUGHLY_CLEAN_NOZZLE_WITH_DISCARD: '', MOVE_TO_XY_IDLE_POSITION_EXTRUDER: '',
  SM_PRINT_PREEXTRUDE_FILAMENT: ' INDEX=[0-3] FORCE=1 TEMP=\\d+', SET_PRINT_STATS_INFO: '(?: TOTAL_LAYER=\\d+)? CURRENT_LAYER=\\d+',
  G4: ' P\\d+', TEMPERATURE_WAIT: ' SENSOR=extruder MAXIMUM=\\d+',
  RESPOND: ' TYPE=echo MSG="PrintOnto [\\w ]+"',
  PROBE: ` SAMPLES_AXIS=[012](?: SAMPLE_DIR=-?1)? SAMPLE_DIST(?:_Z)?=${NUMBER}(?: [A-Z_]+=${NUMBER})+`,
}).map(([k, v]) => [k, new RegExp(`^${v}$`)]));

/** `file` is what the print file was made from. Leave it out for the touch file. 'spot' is the file for an empty bed. */
export function check(text: string, object: ObjectSpec, place: Placement, file?: { found: Found; surface: Surface; edge: number } | 'spot'): Report {
  const spot = file === 'spot', print = spot ? undefined : file;
  const problems: Problem[] = [];
  const facts = { lines: 0, touches: 0, headChanges: 0, extrusions: 0, highestTemperature: 0, closestHeadRoom: Infinity };
  let line = 0;
  const bad = (rule: string, why: string) => { if (problems.length < 50) problems.push({ line, rule, text: why }); };

  // Before the object is found it can be anywhere the placement allows, so its outline grows by that much.
  const spread = place.within + reach(object.shape) * Math.sin(place.withinDeg * DEG) + CHOICE.sizeTolerance;
  const pose = print?.found.pose ?? place, slack = print ? 0 : spread;
  const outside = (p: Point) => edgeDistance(object.shape, toObject(pose, p)) - slack;
  const top = (p: Point) => (print ? heightAt(print.surface, toObject(pose, p)) : 0);
  // The nozzle is wider than a point. How wide was measured when it met the sides.
  const radius = print ? Math.max(...print.found.offsets) : 0;
  const peak = print ? Math.max(...[...gridPoints(object)].map((p) => heightAt(print.surface, p))) : 0;

  // Machine state. `z` is measured from the plate, or from the top of the object once a touch file has set Z0 there.
  let absolute = true, relativeE = false, z: number | undefined, xy: Point | undefined, homedXY = false, head = -1;
  let onTop = false, meshCleared = false, nozzle = 0, extruded = 0, ended = false, touchedAt: number | undefined, retracted = 0, sides = 0, hottest = 0;
  const tops: Point[] = [];
  const target = [0, 0, 0, 0];
  let cool = false, zeroed = false;
  const highEnough = () => (spot ? (z === undefined ? homedXY : z >= 10) : z === undefined ? homedXY : onTop ? z >= CHOICE.travelClearance - 1e-6 : z >= (print ? peak : object.height + CHOICE.heightTolerance) + CHOICE.travelClearance - 0.51);

  /** An object that slid or turned towards this spot has left its opposite edge. Was the top touched just inside that edge? */
  const lookedAcross = (from: Point, axis: number, dir: number) => {
    const deg = object.shape.kind === 'circle' ? 0 : pose.deg;
    const local = (p: Point) => toObject({ ...pose, deg }, p);
    const way = toObject({ x: 0, y: 0, deg }, axis === 0 ? { x: dir, y: 0 } : { x: 0, y: dir });
    const k = Math.abs(way.x) > Math.abs(way.y) ? 'x' : 'y', other = k === 'x' ? 'y' : 'x';
    return tops.some((t) => {
      const inside = -edgeDistance(object.shape, toObject(pose, t));
      return Math.abs(local(t)[other] - local(from)[other]) < 1 && local(t)[k] * way[k] > 0 && inside > 1 && inside < CHOICE.guardInset + 0.6;
    });
  };

  for (const raw of text.split('\n')) {
    line++;
    if (raw.startsWith(';') || !raw) {
      const job = /^; job (\w+)/.exec(raw);
      if (job && job[1] !== jobName(object, place)) bad('job', 'This file was made for another object or placement.');
      continue;
    }
    facts.lines++;
    if (ended) bad('end', 'There are commands after the end of the job.');
    const name = raw.split(' ')[0]!, rest = raw.slice(name.length);
    if (!ALLOWED[name]?.test(rest)) { bad('command', `This command is not on the allowed list: ${raw.slice(0, 80)}`); continue; }
    if (touchedAt !== undefined && !zeroed && name !== 'G92') bad('zero', 'The height must be set right after the first touch of the object.');
    const word = (k: string) => { const m = new RegExp(` ${k}=?(${NUMBER})`).exec(rest); return m ? Number(m[1]) : undefined; };

    if (name === 'G90') absolute = true;
    else if (name === 'G91') absolute = false;
    else if (name === 'M83') relativeE = true;
    else if (name === 'M84') { homedXY = false; z = undefined; }
    else if (name === 'BED_MESH_CLEAR') meshCleared = true;
    else if (name === 'G92') {
      const value = word('Z')!, wanted = print && xy ? top(xy) - U1.touchPress : 0;
      if (touchedAt === undefined || zeroed) bad('zero', 'The height may only be set once, right after the first touch of the object.');
      if (Math.abs(value - wanted) > 0.01) bad('zero', `The height is set to ${value} and should be ${wanted.toFixed(2)}.`);
      zeroed = true; onTop = !print; z = value;
    } else if (name === 'G28') {
      if (rest.startsWith(' X')) {
        homedXY = true; z = undefined; xy = undefined;
        if (word('Z_HOP')! < object.height + CHOICE.heightTolerance + 2) bad('clearance', 'The bed is not lowered far enough before the head moves sideways.');
      } else {
        xy = { x: Number(/ I([\d.-]+)/.exec(rest)![1]), y: Number(/ J([\d.-]+)/.exec(rest)![1]) };
        if (!homedXY) bad('home', 'Height is homed before X and Y.');
        if (head !== 0) bad('home', 'Height must be homed with head 1, the one that touched the object.');
        const gap = Math.hypot(xy.x - place.x, xy.y - place.y) - reach(object.shape) - place.within;
        if (gap < U1.bodyRadius) bad('plate', `The plate is touched ${gap.toFixed(0)} mm from the object. The head needs ${U1.bodyRadius} mm.`);
        z = 10; meshCleared = false; onTop = false;   // the firmware lifts to 10 and loads the stored mesh
      }
    } else if (/^T\d/.test(name)) {
      if (!homedXY) bad('home', 'A head is picked up before X and Y are homed.');
      if (!highEnough()) bad('change height', 'Heads are changed while the nozzle is still low over the object.');
      if (head >= 0 && head !== Number(name[1])) facts.headChanges++;
      head = Number(name[1]); nozzle = hottest = target[head]!; xy = undefined; retracted = 0;
    } else if (name === 'M104' || name === 'M109') {
      const s = word('S')!, t = word('T') ?? head;
      cool = false;
      facts.highestTemperature = Math.max(facts.highestTemperature, s);
      if (s > 260 || s > U1.maxNozzle) bad('temperature', `${s} degrees is above the 260 degree limit.`);
      if (t < 0) bad('temperature', 'A temperature is set before any head is chosen.'); else target[t] = s;
      if (name === 'M109') nozzle = hottest = s; else if (t === head) hottest = Math.max(hottest, s);   // it may heat up while the file goes on
    } else if (name === 'M140') { if (word('S')! > 70) bad('temperature', 'The bed is hotter than 70 degrees.');
    } else if (/DISCARD|IDLE|PARK|PREEXTRUDE/.test(name)) {
      if (!homedXY) bad('home', 'A stock macro moves the head before homing.');
      if (!highEnough()) bad('change height', 'A stock macro moves the head while the nozzle is low over the object.');
      if (name.startsWith('SM_') && !print) bad('extrusion', 'The touch file must not push filament.');
      if (name.startsWith('SM_')) {
        const s = word('TEMP')!;
        facts.highestTemperature = Math.max(facts.highestTemperature, s);
        if (s > 260) bad('temperature', `${s} degrees is above the 260 degree limit.`);
        if (word('INDEX') !== head) bad('head', 'The wrong head is primed.');
      }
      xy = undefined; retracted = 0;
    } else if (name === 'PROBE') {
      facts.touches++;
      if (spot) bad('empty bed', 'The spot file must not touch anything.');
      const axis = word('SAMPLES_AXIS')!, far = axis === 2 ? word('SAMPLE_DIST_Z') : word('SAMPLE_DIST');
      if (z === undefined || !xy) { bad('home', 'A touch happens at an unknown position.'); continue; }
      if (!meshCleared) bad('mesh', 'A stored bed mesh is still active, so heights would be bent.');
      if (hottest > (object.heatproof ? 130 : 50) || nozzle === 0) bad('touch temperature', `The nozzle can be at ${hottest} degrees while it touches the object.`);
      if (word('PROBE_SPEED') !== U1.touchSpeed || word('PROBE_FAST_SPEED') !== U1.touchSpeed) bad('touch speed', `Touches must run at ${U1.touchSpeed} mm/s.`);
      if (far === undefined || !(far > 0)) { bad('touch limit', 'A touch has no travel limit, so a miss would drive on.'); continue; }
      if (axis === 2) {
        const overPlate = outside(xy) > U1.bodyRadius;
        const lowest = z - far;
        if (onTop ? lowest < -CHOICE.maxRelief - 1e-6 : overPlate ? lowest < -3 : lowest < 0.99) bad('touch limit', `A missed touch would end at Z${lowest.toFixed(1)}.`);
        if (print && !overPlate && lowest < top(xy) - (zeroed ? CHOICE.guardGate : CHOICE.gate) - 0.01) bad('touch limit', `A touch of the top may go ${(top(xy) - lowest).toFixed(2)} mm too deep.`);
        if (!overPlate) tops.push(xy);
        if (!overPlate) touchedAt = onTop ? 0 : object.height;
        z = onTop ? 0 : overPlate ? 0 : print ? top(xy) : object.height;   // the answer is unknown here, so later rules use the expected height
      } else {
        sides++;
        if (print && !lookedAcross(xy, axis, Math.sign(word('SAMPLE_DIR') ?? 0))) bad('gate', 'The nozzle goes down beside the object before the top was touched straight across from there.');
        const down = onTop ? -z : top(xy) - z;
        if (down > CHOICE.sideDepth + 0.6) bad('side depth', `A side is touched ${down.toFixed(1)} mm below the top. The head has room for ${U1.bodyHeight}.`);
        if (down < 0.3) bad('side depth', 'A side touch passes over the top of the object.');
        if (far > 40) bad('touch limit', 'A side touch may travel more than 40 mm.');
        const k = axis === 0 ? 'x' : 'y', dir = Math.sign(word('SAMPLE_DIR') ?? 0);
        // Contact comes while the middle of the nozzle is still a nozzle radius away from the side.
        if (outside({ ...xy, [k]: xy[k] + dir * far }) > radius) bad('side aim', 'A side touch is not aimed at the object.');
        xy = { ...xy, [k]: xy[k] + dir * Math.min(far, Math.max(0, outside(xy) - radius)) };
      }
    } else if (name === 'G1') {
      if (!homedXY || z === undefined) { bad('home', 'The head moves before homing.'); continue; }
      const [x, y, dz, e, f] = ['X', 'Y', 'Z', 'E', 'F'].map(word);
      if (f !== undefined && (f <= 0 || f > 12000)) bad('speed', `${f} mm/min is outside 0 to 12000.`);
      if ((dz !== undefined && x === undefined && y === undefined) && f !== undefined && f > 1800) bad('speed', 'The bed moves faster than its 30 mm/s limit.');
      const from = xy, fromZ: number = z;
      if (x !== undefined || y !== undefined) {
        if (absolute) {
          if (!xy && (x === undefined || y === undefined)) bad('home', 'A move starts from an unknown position.');
          xy = { x: x ?? xy?.x ?? 0, y: y ?? xy?.y ?? 0 };
        } else if (xy) xy = { x: xy.x + (x ?? 0), y: xy.y + (y ?? 0) };
        if (xy && (xy.x < U1.axis.x[0] || xy.x > U1.axis.x[1] || xy.y < 0 || xy.y > U1.dockY - 1)) bad('bounds', `X${xy.x} Y${xy.y} is outside the print area.`);
      }
      if (dz !== undefined) z = absolute ? dz : fromZ + dz;
      // A touch file counts from the top of the object, which may be lower than typed.
      if (z < (onTop ? CHOICE.heightTolerance - object.height : 0) + 0.3) bad('plate', 'The nozzle would hit the plate.');
      if (spot && z < 15 && !cool) bad('hot', 'The nozzle comes down to the hands of a person before it is cold.');
      if (z > U1.axis.z[1]) bad('bounds', `Z${z} is higher than the printer can go.`);

      // Follow the move in 0.5 mm steps and look at what is under the nozzle and under the head body.
      if (xy && !spot) {
        const start = from ?? xy, steps = Math.max(1, Math.ceil(Math.hypot(xy.x - start.x, xy.y - start.y) / 0.5));
        for (let i = 0; i <= steps; i++) {
          const p = { x: start.x + ((xy.x - start.x) * i) / steps, y: start.y + ((xy.y - start.y) * i) / steps };
          const h = fromZ + ((z - fromZ) * i) / steps, d = outside(p);
          if (onTop || !print) {
            const known = onTop || touchedAt !== undefined;
            if (known && d < -2 * slack && h < -1e-6) { bad('crash', 'The nozzle would hit the object.'); break; }
            if (onTop && x !== undefined && y !== undefined && h < CHOICE.travelClearance - 1e-6) { bad('crash', 'The head travels lower than its travel height.'); break; }
            if (!known && d < 0 && h < object.height + CHOICE.heightTolerance + 2) { bad('crash', 'The head is too low before the object has been touched.'); break; }
            continue;
          }
          const gap = h - top(p);
          const rising = z > fromZ && x === undefined && y === undefined;   // straight up out of a touch
          if (!rising && d < Math.min(...print.found.offsets, 1) - 0.1 && gap < 0.1) { bad('crash', `The nozzle would be ${(-gap).toFixed(2)} mm inside the object.`); break; }
          if (d < U1.bodyRadius) {
            const room = h + U1.bodyHeight - peak;
            facts.closestHeadRoom = Math.min(facts.closestHeadRoom, room);
            if (room < 0.4) { bad('head room', `The head body would pass ${room.toFixed(2)} mm above the object.`); break; }
          }
        }
      }
      if (e !== undefined) {
        if (!print) bad('extrusion', 'The touch file must not push filament.');
        if (!relativeE) bad('extrusion', 'Filament moves are not in relative mode.');
        if (nozzle < Math.max(U1.minExtrude, 190)) bad('cold', `Filament moves while the nozzle is at ${nozzle} degrees.`);
        if (x === undefined && y === undefined) {
          retracted -= e;
          if (Math.abs(e) > 10) bad('extrusion', 'Too much filament is pushed in one place.');
          if (xy && e > 0 && retracted < -1e-6 && outside(xy) < U1.bodyRadius) bad('extrusion', 'Filament is pushed out while standing still over the object.');
        } else if (print && from && xy) {
          facts.extrusions++; extruded += e;
          if (sides < 4) bad('gate', 'Printing starts before all four sides were checked again.');
          if (retracted > 1e-6) bad('extrusion', 'A line starts while the filament is still pulled back.');
          const length = Math.hypot(xy.x - from.x, xy.y - from.y);
          const section = length > 0.005 ? (e * Math.PI * (U1.filamentDiameter / 2) ** 2) / length : 0;
          if (e <= 0 || section > 0.2) bad('extrusion', `A line has a cross section of ${section.toFixed(2)} mm2.`);
          const margin = print.edge - 0.05;
          for (const p of [from, xy]) {
            const o = toObject(pose, p);
            if (edgeDistance(object.shape, o) > -margin || object.holes.some((q) => Math.hypot(o.x - q.x, o.y - q.y) < q.r + margin)) { bad('off object', 'Plastic would land outside the allowed part of the object.'); break; }
            const gap = z - top(p);
            if (gap > 1.5 || gap < 0.1) { bad('layer height', `Plastic would be laid ${gap.toFixed(2)} mm above the surface.`); break; }
          }
        }
      }
    } else if (name === 'TEMPERATURE_WAIT') {
      cool = target.every((t) => t === 0) && word('MAXIMUM')! <= 45;
    } else if (name === 'PRINT_END' || name === 'TURN_OFF_HEATERS') {
      if (!highEnough()) bad('change height', 'The job ends while the nozzle is low over the object.');
      if (name === 'PRINT_END') ended = true;
      target.fill(0);
    }
  }
  if (target.some((t) => t > 0)) bad('end', 'Heaters are still on at the end.');
  if (!spot && (print ? !ended : sides < 7)) bad('end', print ? 'The file has no PRINT_END.' : 'The file touches fewer than seven sides.');
  if (print && extruded <= 0) bad('empty', 'The file prints nothing.');
  return { ok: problems.length === 0, problems, facts };
}
