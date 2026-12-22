import { check, type Report } from './check.ts';
import type { Design } from './design.ts';
import { locateFile, readConsole, spotFile } from './locate.ts';
import { CHOICE } from './machine.ts';
import { DEG, toObject, type ObjectSpec, type Placement } from './object.ts';
import { DEFAULTS, printFile, type Print, type Settings } from './print.ts';
import { locate, type Answers, type Found } from './solve.ts';
import { fitSurface, heightAt, type Surface } from './surface.ts';

export type Measured = { answers: Answers; found: Found; surface: Surface };

/** Step 0. Returns the file that shows where the object goes, and its safety report. */
export function makeSpotFile(object: ObjectSpec, place: Placement): { gcode: string; report: Report } {
  const gcode = spotFile(object, place);
  return { gcode, report: check(gcode, object, place, 'spot') };
}

/** Step 1. Returns the touch file and its safety report. */
export function makeLocateFile(object: ObjectSpec, place: Placement): { gcode: string; report: Report } {
  const gcode = locateFile(object, place);
  return { gcode, report: check(gcode, object, place) };
}

/**
 * A side is touched a fixed depth below a spot a little further in. On a tilted top the edge itself is higher or lower
 * than that spot, so the cone of the nozzle meets it earlier or later. The tilt is known, so this takes the effect out.
 */
function levelEdges(rough: Found, top: Surface, edges: Answers['edges']): Answers['edges'] {
  const { pose } = rough;
  return edges.map((e) => {
    const axis = Math.abs(e.x - e.over.x) > Math.abs(e.y - e.over.y) ? 'x' : 'y';
    const higher = heightAt(top, toObject(pose, e)) - heightAt(top, toObject(pose, e.over));
    return { ...e, [axis]: e[axis] - Math.sign(e[axis] - e.over[axis]) * higher * Math.tan(CHOICE.coneDeg * DEG) };
  });
}

/** Between the steps. Turns the console text into a position, an angle and a surface, or refuses. */
export function measure(object: ObjectSpec, place: Placement, consoleText: string): Measured {
  const answers = readConsole(object, place, consoleText);
  const rough = locate(object, place, answers);
  const top = fitSurface(rough.pose, answers.tops);
  const found = locate(object, place, { ...answers, edges: levelEdges(rough, top, answers.edges) });
  return { answers, found, surface: fitSurface(found.pose, answers.tops) };
}

/** Step 2. Returns the print file and its safety report. */
export function makePrintFile(object: ObjectSpec, place: Placement, m: Measured, design: Design, settings: Settings = DEFAULTS): Print & { report: Report } {
  const print = printFile(object, place, m.found, m.surface, design, settings);
  return { ...print, report: check(print.gcode, object, place, { found: m.found, surface: m.surface, edge: settings.edge }) };
}
