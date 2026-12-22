import { measure, type Measured } from '../src/core/index.ts';
import type { ObjectSpec, Placement } from '../src/core/object.ts';
import { compass, dials, rosette, type Palette } from '../src/core/presets.ts';
import { USUAL, seeded, virtualConsole, type Truth } from '../src/core/virtual.ts';

export const PALETTE: Palette = ['#1d3557', '#e63946', '#f4a261', '#f1faee'];
export const PLACE: Placement = { x: 165, y: 150, deg: 0, within: 3, withinDeg: 3 };
export const TILE: ObjectSpec = { shape: { kind: 'rectangle', width: 98, depth: 98, corner: 4 }, height: 8, holes: [], heatproof: true };
export const COASTER: ObjectSpec = { shape: { kind: 'circle', diameter: 100 }, height: 6, holes: [], heatproof: true };
export const FACEPLATE: ObjectSpec = {
  shape: { kind: 'rectangle', width: 120, depth: 70, corner: 3 }, height: 4, heatproof: false,
  holes: [{ x: -35, y: 0, r: 4 }, { x: 0, y: 0, r: 4 }, { x: 35, y: 0, r: 4 }],
};
export const JOBS = [
  { name: 'tile', object: TILE, design: rosette(44, PALETTE) },
  { name: 'coaster', object: COASTER, design: compass(46, PALETTE) },
  { name: 'faceplate', object: FACEPLATE, design: dials(FACEPLATE, PALETTE) },
];
export const TRUTH: Truth = { ...USUAL, pose: { x: 166.7, y: 148.6, deg: 2.1 }, top: { dome: 0.3, tiltX: 0.1, tiltY: -0.1 } };

export const touched = (object: ObjectSpec, truth: Partial<Truth> = {}, seed = 1): string =>
  virtualConsole(object, PLACE, { ...TRUTH, ...truth }, seeded(seed));
export const measured = (object: ObjectSpec, truth: Partial<Truth> = {}, seed = 1): Measured => measure(object, PLACE, touched(object, truth, seed));
