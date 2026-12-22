import { fitDesign, type Design } from './design.ts';
import { gate, gridPoints, homing, jobName, n } from './locate.ts';
import { CHOICE, U1 } from './machine.ts';
import { Refusal, toBed, type ObjectSpec, type Placement, type Point } from './object.ts';
import type { Found } from './solve.ts';
import { checkRelief, heightAt, type Surface } from './surface.ts';
import { fillRegion, split } from './toolpath.ts';

export type Settings = {
  layers: number;
  layerHeight: number;
  lineWidth: number;
  /** Bare margin kept at the outline and around holes. */
  edge: number;
  /** Nozzle temperature for each head. */
  temperature: number;
  /** Bed temperature. The object insulates the print from the bed, so 0 is normal. */
  bed: number;
  /** Speeds in mm/s. The first layer has to stick to a strange surface, so it is slow. */
  firstSpeed: number;
  speed: number;
};
export const DEFAULTS: Settings = { layers: 3, layerHeight: 0.2, lineWidth: 0.45, edge: 3, temperature: 220, bed: 0, firstSpeed: 20, speed: 50 };

/** A stretch of plastic in object coordinates, kept for the preview and for checking where it lands. */
export type Laid = { tool: number; layer: number; line: Point[] };
export type Print = {
  gcode: string;
  laid: Laid[];
  /** Colour of each head. A head that prints nothing is null. */
  colours: (string | null)[];
  tooThin: number; grams: number; minutes: number; toolChanges: number; relief: number; slope: number;
};

export function checkSettings(s: Settings): void {
  const bad = (what: string) => { throw new Refusal('settings', what); };
  if (!Object.values(s).every(Number.isFinite)) bad('Every print setting must be a number.');
  if (!Number.isInteger(s.layers) || s.layers < 1 || s.layers > 5) bad('Use 1 to 5 layers.');
  if (s.layerHeight < 0.12 || s.layerHeight > 0.28) bad('The layer height must be 0.12 to 0.28 mm.');
  if (s.lineWidth < 0.4 || s.lineWidth > 0.6) bad('The line width must be 0.40 to 0.60 mm.');
  if (s.edge < 1 || s.edge > 20) bad('The bare margin must be 1 to 20 mm.');
  if (s.temperature < 190 || s.temperature > 260) bad('The nozzle temperature must be 190 to 260 degrees.');
  if (s.bed < 0 || s.bed > 70) bad('The bed temperature must be 0 to 70 degrees.');
  if (s.firstSpeed < 5 || s.firstSpeed > 60 || s.speed < 5 || s.speed > 150) bad('Print speeds must be 5 to 60 mm/s on the first layer and 5 to 150 mm/s after it.');
}

/** Step 2: the print file, placed on the object that was found. */
export function printFile(object: ObjectSpec, place: Placement, found: Found, surface: Surface, wanted: Design, settings: Settings): Print {
  checkSettings(settings);
  const { layers, layerHeight: h, lineWidth, firstSpeed, speed } = settings;
  const { design, tooThin } = fitDesign(object, wanted, settings.edge, lineWidth);
  const { relief, slope } = checkRelief(surface, [...gridPoints(object)]);
  const { pose } = found;
  const spacing = lineWidth - h * (1 - Math.PI / 4);          // neighbouring round-edged lines just meet
  const perMm = (h * spacing) / (Math.PI * (U1.filamentDiameter / 2) ** 2);
  const peak = Math.max(...[...gridPoints(object)].map((p) => heightAt(surface, p)));
  const lift = peak + layers * h + CHOICE.travelClearance;    // for head changes and long trips
  const hop = peak + layers * h + 0.6;                        // between lines
  const job = jobName(object, place);

  const out = [
    '; PrintOnto step 2: print on the object. Only valid while the object stays where step 1 found it.',
    `; job ${job}`,
    `; object at X${n(pose.x)} Y${n(pose.y)}, turned ${n(pose.deg)} degrees`,
    ...design.regions.flatMap((r, i) => (r.paths.length ? [`; head ${i + 1}: ${r.colour}`] : [])),
    ...homing(object, place),
    `SET_PRINT_STATS_INFO TOTAL_LAYER=${layers} CURRENT_LAYER=0`,
    `RESPOND TYPE=echo MSG="PrintOnto ${job} checking that the object has not moved"`,
    ...gate(object, place, pose, found.offsets, surface),
    ...(settings.bed ? [`M140 S${settings.bed}`] : []),
  ];
  const laid: Laid[] = [];
  const primed = new Set<number>();
  let tool = -1, filament = 0, seconds = 0, toolChanges = 0;

  const take = (t: number) => {
    out.push(`G1 Z${n(lift)} F1200`);
    if (tool >= 0) { out.push(`M104 S150 T${tool}`); toolChanges++; }   // idle heads cool down so they do not drip
    out.push('M400', `T${t}`, 'G90', 'M83', `G1 Z${n(lift)} F1200`, `M109 S${settings.temperature}`);
    if (!primed.has(t)) { out.push(`SM_PRINT_PREEXTRUDE_FILAMENT INDEX=${t} FORCE=1 TEMP=${settings.temperature}`); primed.add(t); }
    else out.push('MOVE_TO_DISCARD_FILAMENT_POSITION', 'G1 E6 F240', 'ROUGHLY_CLEAN_NOZZLE_WITH_DISCARD', 'MOVE_TO_XY_IDLE_POSITION_EXTRUDER');
    out.push('G90', 'M83', 'M204 S3000', `G1 E-${U1.retract} F1800`, `G1 Z${n(lift)} F1200`);
    tool = t;
    seconds += 35;
  };

  for (let layer = 0; layer < layers; layer++) {
    out.push(`;LAYER_CHANGE`, `;Z:${n((layer + 1) * h)}`, `SET_PRINT_STATS_INFO CURRENT_LAYER=${layer + 1}`);
    // Start with the head already in use. That saves one change on every layer.
    const heads = design.regions.map((_, i) => i).sort((a, b) => Number(b === tool) - Number(a === tool) || a - b);
    for (const t of heads) {
      const lines = fillRegion(design.regions[t]!, layer, spacing, lineWidth).map((l) => split(l, 2));
      if (!lines.length) continue;
      if (t !== tool) take(t);
      out.push(layer ? 'M106 S255' : 'M106 S0', `;TYPE:head ${t + 1}`);
      const F = (layer ? speed : firstSpeed) * 60;
      lines.forEach((line, i) => {
        laid.push({ tool: t, layer, line });
        const at = (p: Point) => { const b = toBed(pose, p); return `X${n(b.x)} Y${n(b.y)}`; };
        const z = (p: Point) => n(heightAt(surface, p) + (layer + 1) * h);
        out.push(`G1 ${at(line[0]!)} F${i ? 9000 : 12000}`, `G1 Z${z(line[0]!)} F1200`, `G1 E${U1.retract} F1800`);
        for (let k = 1; k < line.length; k++) {
          const a = line[k - 1]!, b = line[k]!, len = Math.hypot(b.x - a.x, b.y - a.y);
          out.push(`G1 ${at(b)} Z${z(b)} E${n(len * perMm, 5)}${k === 1 ? ` F${F}` : ''}`);
          filament += len * perMm;
          seconds += (len * 60) / F;
        }
        out.push(`G1 E-${U1.retract} F1800`, `G1 Z${n(hop)} F1200`);
        seconds += 0.6;
      });
    }
  }
  out.push(`G1 Z${n(lift)} F1200`, 'M107', 'PRINT_END', '');
  return {
    gcode: out.join('\n'), laid, colours: design.regions.map((r) => (r.paths.length ? r.colour : null)), tooThin, toolChanges, relief, slope,
    grams: filament * Math.PI * (U1.filamentDiameter / 20) ** 2 * 0.1 * 1.24,
    minutes: 4 + seconds / 60,
  };
}
