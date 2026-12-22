/** Runs files through Snapmaker's firmware in Docker, with a virtual object on the bed. See firmware-check/. */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ObjectSpec, Pose } from '../src/core/object.ts';
import { realShape, type Truth } from '../src/core/virtual.ts';

export const IMAGE = 'printonto-firmware';
export const FOLDER = new URL('../firmware-check/', import.meta.url).pathname;

export type FirmwareTruth = {
  truth: Truth;
  /** Where calibration found each of the four heads. */
  heads: [number, number, number][];
  /** Spread of the X and Y zero from one homing to the next, in mm. */
  homeNoise: number;
  /** Real height of the nozzle above the plate when the file starts. */
  startZ: number;
  seed: number;
};
export type Move = [x: number, y: number, z: number, e: number, speed: number, tool: string];
export type Result = {
  name: string; finished: boolean; error: string; console: string; moves: Move[]; touches: [number, number, number, string][];
  crashes: { what: string; x: number; y: number; z: number; overlap: number }[]; leastHeadRoom: number | null; pose: Pose;
  /** Index of the first move after VIRTUAL_MARK, if the file has one. */
  mark: number | null;
};

export function job(name: string, gcode: string, object: ObjectSpec, t: FirmwareTruth) {
  const { kind, ...size } = realShape(object, t.truth);
  return {
    name, gcode,
    truth: {
      object: { shape: kind, ...size, height: object.height + t.truth.heightError, holes: object.holes },
      pose: t.truth.pose, top: t.truth.top, press: t.truth.press, pushPerTouch: t.truth.slide,
      nozzle: { ...t.truth.nozzle, bodyHeight: 2.5, bodyRadius: 72.5 },
      noise: { ...t.truth.noise, home: t.homeNoise }, heads: t.heads, startZ: t.startZ, seed: t.seed,
    },
  };
}

export function runFirmware(jobs: ReturnType<typeof job>[], workers = 3): Promise<Result[]> {
  const dir = mkdtempSync(join(tmpdir(), 'printonto-'));
  writeFileSync(join(dir, 'jobs.json'), JSON.stringify(jobs));
  return new Promise((done, fail) => execFile('docker', [
    'run', '--rm', '--network', 'none', '--memory', '3g', '-e', `WORKERS=${workers}`, '-v', `${dir}:/jobs:ro`,
    '-v', `${FOLDER}run.py:/check/run.py:ro`, '-v', `${FOLDER}overrides.cfg:/check/overrides.cfg:ro`,
    '-v', `${FOLDER}virtual_u1.py:/firmware/klippy/extras/virtual_u1.py:ro`, IMAGE, '/jobs/jobs.json',
  ], { maxBuffer: 2 ** 30 }, (error, out, err) => {
    rmSync(dir, { recursive: true });
    if (error) fail(new Error(`${error.message}\n${err}`));
    else done(out.trim().split('\n').map((l) => JSON.parse(l) as Result));
  }));
}
