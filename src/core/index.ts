import { check, type Report } from './check.ts';
import type { Design } from './design.ts';
import { locateFile, readConsole } from './locate.ts';
import type { ObjectSpec, Placement } from './object.ts';
import { DEFAULTS, printFile, type Print, type Settings } from './print.ts';
import { locate, type Answers, type Found } from './solve.ts';
import { fitSurface, type Surface } from './surface.ts';

export type Measured = { answers: Answers; found: Found; surface: Surface };

/** Step 1. Returns the touch file and its safety report. */
export function makeLocateFile(object: ObjectSpec, place: Placement): { gcode: string; report: Report } {
  const gcode = locateFile(object, place);
  return { gcode, report: check(gcode, object, place) };
}

/** Between the steps. Turns the console text into a position, an angle and a surface, or refuses. */
export function measure(object: ObjectSpec, place: Placement, consoleText: string): Measured {
  const answers = readConsole(object, place, consoleText);
  const found = locate(object, place, answers);
  return { answers, found, surface: fitSurface(found.pose, answers.tops) };
}

/** Step 2. Returns the print file and its safety report. */
export function makePrintFile(object: ObjectSpec, place: Placement, m: Measured, design: Design, settings: Settings = DEFAULTS): Print & { report: Report } {
  const print = printFile(object, place, m.found, m.surface, design, settings);
  return { ...print, report: check(print.gcode, object, place, { found: m.found, surface: m.surface, edge: settings.edge }) };
}
