import { describe, expect, it } from 'vitest';
import { measure } from '../src/core/index.ts';
import { jobName } from '../src/core/locate.ts';
import { DEG, reach, toBed, toObject, type ObjectSpec } from '../src/core/object.ts';
import { heightAt } from '../src/core/surface.ts';
import { planTouches } from '../src/core/touches.ts';
import { realTop, seeded } from '../src/core/virtual.ts';
import { COASTER, FACEPLATE, JOBS, PLACE, TILE, TRUTH, measured, touched } from './jobs.ts';

const STILL = { noise: { side: 0, top: 0 }, top: { dome: 0, tiltX: 0, tiltY: 0 } };

/** Furthest any point of the design can land from where it belongs. */
function miss(object: ObjectSpec, seed: number, truth = {}) {
  const t = { ...TRUTH, ...truth }, { pose } = measured(object, t, seed).found;
  const lever = object.shape.kind === 'circle' ? 0 : reach(object.shape) * Math.abs(pose.deg - t.pose.deg) * DEG;
  return Math.hypot(pose.x - t.pose.x, pose.y - t.pose.y) + lever;
}

describe('finding the object', () => {
  it.each(JOBS)('finds a $name exactly when nothing is noisy', ({ object }) => {
    expect(miss(object, 1, STILL)).toBeLessThan(0.004);
  });

  it.each(JOBS)('finds a $name within 0.1 mm in 200 random placements', ({ object }) => {
    const random = seeded(7);
    for (let i = 0; i < 200; i++) {
      const a = random() * 7, d = random() * PLACE.within;
      const pose = { x: PLACE.x + d * Math.cos(a), y: PLACE.y + d * Math.sin(a), deg: (random() * 2 - 1) * PLACE.withinDeg };
      expect(miss(object, i, { pose, sizeError: random() - 0.5, heightError: random() - 0.5 }), `placement ${i}`).toBeLessThan(0.1);
    }
  });

  it('is not fooled by a wrong typed size, a wide nozzle, or an offset head', () => {
    expect(miss(TILE, 1, { ...STILL, sizeError: 0.8 })).toBeLessThan(0.004);
    expect(miss(TILE, 1, { ...STILL, nozzle: { tipRadius: 0.9, coneDeg: 45 } })).toBeLessThan(0.004);
    expect(miss(TILE, 1, { ...STILL, head: [1.4, -2.2, 0.6], press: 0.2 })).toBeLessThan(0.004);
  });

  it('is not pulled sideways by a tilted top', () => {
    expect(miss(TILE, 1, { ...STILL, top: { dome: 0, tiltX: 0.8, tiltY: 0 }, nozzle: { tipRadius: 0.5, coneDeg: 35 } })).toBeLessThan(0.01);
    expect(miss(TILE, 1, { ...STILL, top: { dome: 0, tiltX: 0.8, tiltY: 0 }, nozzle: { tipRadius: 0.5, coneDeg: 25 } })).toBeLessThan(0.06);
  });

  it('measures the top, including tilt and dome', () => {
    const { surface } = measured(TILE);
    for (const p of [{ x: 0, y: 0 }, { x: 40, y: 40 }, { x: -44, y: 10 }]) expect(Math.abs(heightAt(surface, p) - realTop(TILE, TRUTH, p))).toBeLessThan(0.03);
  });

  it('never places a touch where a hole or an edge could be', () => {
    const touches = planTouches(FACEPLATE, PLACE), random = seeded(3);
    for (let i = 0; i < 300; i++) {
      const pose = { x: PLACE.x + (random() * 2 - 1) * 2.1, y: PLACE.y + (random() * 2 - 1) * 2.1, deg: (random() * 2 - 1) * 3 };
      for (const t of touches) {
        const p = toObject(pose, t.kind === 'top' ? t.at : t.over);
        expect(Math.abs(p.x) < 60 && Math.abs(p.y) < 35).toBe(true);
        for (const h of FACEPLATE.holes) expect(Math.hypot(p.x - h.x, p.y - h.y)).toBeGreaterThan(h.r + 0.5);
      }
    }
  });

  it('turns points to the bed and back', () => {
    const pose = { x: 10, y: 20, deg: 33 }, p = toObject(pose, toBed(pose, { x: 3, y: -4 }));
    expect(p.x).toBeCloseTo(3); expect(p.y).toBeCloseTo(-4);
  });
});

describe('refusing bad measurements', () => {
  const code = (f: () => unknown) => { try { f(); } catch (e) { return (e as { code?: string }).code ?? String(e); } return 'accepted'; };
  const read = (text: string, object = TILE) => code(() => measure(object, PLACE, text));

  it('accepts a good console text, in either order, with noise around it', () => {
    const text = touched(TILE);
    expect(read(text)).toBe('accepted');
    expect(read(text.split('\n').reverse().join('\n'))).toBe('accepted');
    expect(read(`ok\n// probe at x: 1, y: 2 is z=3\n${text}\n${'12:30:11 // done'}`)).toBe('accepted');
    expect(read(text.split('\n').map((l) => `12:30:11  ${l}`).join('\n'))).toBe('accepted');
    expect(read(`${text}\npark extruder !!!\n12:30:11 // pick extruder1 !!!\n// wait_moves 1.2s!!!`)).toBe('accepted');
  });
  it('does not fall back to an older run when the newest one failed', () => {
    const good = touched(TILE), half = good.split('\n').slice(0, 30);
    for (const text of [[good, '!! Homing failed'], [good, half[0]!, '!! Homing failed'], [good, ...half, '!! stopped'], [good, ...half, '21:04:11 !! stopped'], [good, ...half], [good, half[0]!]].map((l) => l.join('\n'))) {
      expect(read(text)).toBe('stopped'); expect(read(text.split('\n').reverse().join('\n'))).toBe('stopped');
    }
  });
  it('refuses an object that is turned further than the plan allows', () => {
    expect(read(touched(TILE, { pose: { ...TRUTH.pose, deg: 6 } }))).toBe('far');
  });
  it('uses the last complete run', () => {
    const old = touched(TILE, { pose: { x: 163, y: 151, deg: -2 } }), now = touched(TILE);
    expect(measure(TILE, PLACE, `${old}\n${now}`).found.pose.x).toBeCloseTo(TRUTH.pose.x, 0);
    expect(measure(TILE, PLACE, `${old}\n${now}`.split('\n').reverse().join('\n')).found.pose.x).toBeCloseTo(TRUTH.pose.x, 0);
  });
  it.each([
    ['nothing useful', () => read('hello'), 'missing'],
    ['text from another object', () => read(touched(COASTER)), 'job'],
    ['a run that stopped early', () => read(touched(TILE).split('\n').slice(0, 30).join('\n')), 'stopped'],
    ['a printer error', () => read(touched(TILE).replace(/(echo: PrintOnto \w+ T9)/, '!! No trigger on probe after full movement\n$1')), 'stopped'],
    ['a missing answer', () => read(touched(TILE).replace(/(echo: PrintOnto \w+ T9)\n.*\n/, '$1\n')), 'missing'],
    ['an object that slides', () => code(() => measured(TILE, { slide: 0.06 })), 'moved'],
    ['the wrong width', () => code(() => measured(TILE, { sizeError: 3 })), 'size'],
    ['the wrong height', () => code(() => measured(TILE, { heightError: 2 })), 'height'],
    ['a steep top', () => code(() => measured(TILE, { top: { dome: 0, tiltX: 2, tiltY: 0 } })), 'relief'],
  ])('refuses %s', (_, run, want) => expect(run()).toBe(want));

  it('refuses one bad side touch and one bad top touch', () => {
    const nudge = (id: string, axis: string, by: number) => {
      const lines = touched(TILE).split('\n'), at = lines.findIndex((l) => l.endsWith(` ${id}`));
      const k = lines.findIndex((l, i) => i > at && l.includes(`Result is ${axis}=`));
      lines[k] = lines[k]!.replace(/=(.*)/, (_, v) => `=${Number(v) + by}`);
      return lines.join('\n');
    };
    expect(read(nudge('S27', 'x', 0.5))).toBe('fit');
    expect(read(nudge('T7', 'z', 0.4))).toBe('rough');
  });

  it.each([
    ['tiny', { ...TILE, shape: { kind: 'circle', diameter: 20 } }, PLACE, 'small'],
    ['thin', { ...TILE, height: 1 }, PLACE, 'height'],
    ['too tall', { ...TILE, height: 90 }, PLACE, 'height'],
    ['not a number', { ...TILE, height: NaN }, PLACE, 'number'],
    ['off the plate', TILE, { ...PLACE, x: 40 }, 'bounds'],
    ['too big to leave bare plate', { ...TILE, shape: { kind: 'rectangle', width: 150, depth: 150, corner: 2 } }, { ...PLACE, x: 135, y: 130 }, 'plate'],
    ['round with a hole off centre', { ...COASTER, holes: [{ x: 20, y: 0, r: 3 }] }, PLACE, 'round'],
    ['turned too far', TILE, { ...PLACE, deg: 40 }, 'angle'],
  ] as [string, ObjectSpec, typeof PLACE, string][])('refuses an object that is %s', (_, object, place, want) => expect(code(() => planTouches(object, place))).toBe(want));

  it('names every job differently', () => {
    expect(new Set([jobName(TILE, PLACE), jobName(COASTER, PLACE), jobName(TILE, { ...PLACE, x: 166 }), jobName({ ...TILE, height: 8.1 }, PLACE)]).size).toBe(4);
  });
});
