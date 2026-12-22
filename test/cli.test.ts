import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { main, readPrinter } from '../src/cli.ts';
import { rosette } from '../src/core/presets.ts';
import { DEFAULTS } from '../src/core/print.ts';
import { PALETTE, PLACE, TILE, touched } from './jobs.ts';

const dir = mkdtempSync(join(tmpdir(), 'printonto-')), at = (f: string) => join(dir, f);
writeFileSync(at('job.json'), JSON.stringify({ version: 1, object: TILE, place: PLACE, design: rosette(12, PALETTE), settings: DEFAULTS }));

it('goes from a job, through a printer, to a print file', async () => {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const lines = touched(TILE).split('\n').map((message) => ({ message, type: 'response', time: 0 }));
    res.end(JSON.stringify({ result: { gcode_store: [{ message: 'PrintOnto x begin', type: 'command' }, ...lines] } }));
  }).listen(0);
  const out: string[] = [], log = (t: string) => void out.push(t);
  try {
    expect(await main(['find', at('job.json'), '--out', at('find.gcode')], log)).toBe(0);
    expect(await main(['console', `http://localhost:${(server.address() as AddressInfo).port}`, '--out', at('console.txt')], log)).toBe(0);
    expect(await main(['print', at('job.json'), at('console.txt'), '--out', at('print.gcode')], log)).toBe(0);
  } finally { server.close(); }
  expect(asked).toEqual(['GET /server/gcode_store?count=1000']);
  expect(readFileSync(at('find.gcode'), 'utf8')).toContain('PROBE'); expect(readFileSync(at('print.gcode'), 'utf8')).toContain('PRINT_END');
  expect(out.join()).toContain('Safety check passed');
});
it('explains itself and a wrong address', async () => {
  const out: string[] = [];
  expect(await main([], (t: string) => void out.push(t))).toBe(1); expect(out[0]).toContain('job.json');
  await expect(readPrinter('printer', async () => new Response('no', { status: 404 }))).rejects.toThrow('404');
});
