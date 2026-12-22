/** Command line for people who script their printer. Same code and same checks as the website. */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { makeLocateFile, makePrintFile, makeSpotFile, measure } from './core/index.ts';
import { parseJob } from './core/job.ts';
import { jobName } from './core/locate.ts';
import { Refusal } from './core/object.ts';

const HELP = `PrintOnto: print on an object that is already on the bed of a Snapmaker U1.

  spot    job.json                       write the file that shows where the object goes
  find    job.json                       write the file that touches the object
  console http://printer                 print the U1's console text, read-only, through Moonraker
  print   job.json console.txt           write the file that prints on it

Save job.json with "Save this job" on the website.   Option: --out FILE`;

/** Reads the recent console lines. It sends nothing to the printer. */
export async function readPrinter(address: string, get: typeof fetch = fetch): Promise<string> {
  const url = new URL('/server/gcode_store?count=1000', address.includes('://') ? address : `http://${address}`);
  const r = await get(url, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Refusal('printer', `The printer answered ${r.status}. Is this the right address?`);
  const body = (await r.json()) as { result?: { gcode_store?: { message?: unknown; type?: unknown }[] } };
  const store = body.result?.gcode_store;
  if (!Array.isArray(store)) throw new Refusal('printer', 'The printer sent no console text.');
  return store.filter((l) => l.type === 'response').map((l) => String(l.message)).join('\n');
}

export async function main(args: string[], log = console.log): Promise<number> {
  const { values, positionals: [command, first, second] } = parseArgs({ args, allowPositionals: true, options: { out: { type: 'string' }, help: { type: 'boolean' } } });
  if (values.help || !command || !first) { log(HELP); return values.help ? 0 : 1; }
  if (command === 'console') { const text = await readPrinter(first); if (values.out) writeFileSync(values.out, text); else log(text); return 0; }

  const job = parseJob(readFileSync(first, 'utf8')), name = jobName(job.object, job.place);
  const write = (step: string, gcode: string) => { const file = values.out ?? `printonto-${step}-${name}.gcode`; writeFileSync(file, gcode); log(`Wrote ${file}`); };
  const passed = (r: { ok: boolean; problems: { line: number; text: string }[] }) => { if (!r.ok) throw new Refusal('check', `Safety check failed on line ${r.problems[0]!.line}: ${r.problems[0]!.text}`); };
  if (command === 'spot') { const f = makeSpotFile(job.object, job.place); passed(f.report); write('0-spot', f.gcode); return 0; }
  if (command === 'find') { const f = makeLocateFile(job.object, job.place); passed(f.report); write('1-find', f.gcode); return 0; }
  if (command === 'print' && second) {
    const m = measure(job.object, job.place, readFileSync(second, 'utf8')), p = makePrintFile(job.object, job.place, m, job.design, job.settings);
    passed(p.report);
    const { pose, fitError } = m.found;
    log(`Found at X${pose.x.toFixed(2)} Y${pose.y.toFixed(2)}, turned ${pose.deg.toFixed(2)} degrees. Touches fit within ${fitError.toFixed(3)} mm.`);
    log(`About ${Math.round(p.minutes)} minutes, ${p.grams.toFixed(1)} g, ${p.toolChanges} head changes. Safety check passed.`);
    write('2-print', p.gcode);
    return 0;
  }
  log(HELP); return 1;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href)
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e: Error) => { console.error(e.message); process.exitCode = 1; });
