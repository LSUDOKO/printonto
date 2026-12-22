/** Records the demo film from the real website. Run: npm run build && npx tsx scripts/film.ts out-folder   (needs Chrome and ffmpeg) */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const out = process.argv[2] ?? 'out', FPS = 30;
mkdirSync(out, { recursive: true });
const jobs = JSON.parse(readFileSync('docs/evidence/firmware-jobs.json', 'utf8')) as { worstMm: number; crashes: number }[];
const server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--hide-scrollbars'] });
const p = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await p.clock.install();
await p.goto(server.resolvedUrls!.local[0]!);
await p.addStyleTag({ content: `
  .stage { grid-template-columns: 1fr !important; } .bench, #status, .go, .blind, .title p { display: none !important; }
  .title { left: 72px !important; top: 60px !important; max-width: none !important; } .mark { font-size: 104px !important; }
  .deck { padding: 0 72px 60px !important; background: none !important; } .honest { font-size: 24px !important; padding: 8px 18px !important; margin: 0 !important; }
  #cap { position: absolute; left: 72px; top: 210px; width: 560px; font: 640 46px/1.16 "Archivo Variable"; letter-spacing: -.012em; color: #f3f6f5; text-wrap: balance; transition: opacity .3s; }
  #cap, #end { pointer-events: none; }
  #end { position: absolute; inset: 0; background: #174a3b; color: #f3f6f5; opacity: 0; transition: opacity .5s; padding: 330px 72px 0; font: 640 52px/1.25 "Archivo Variable"; }
  #end small { display: block; margin-top: 34px; font-size: 34px; font-weight: 500; } .title, .deck { z-index: 2; }` });
await p.evaluate((end) => {
  const mat = document.querySelector('.mat')!;
  for (const id of ['cap', 'end']) { const d = document.createElement('div'); d.id = id; mat.append(d); }
  document.querySelector('#end')!.innerHTML = end;
}, `${jobs.length} of ${jobs.length} test jobs finished in Snapmaker's own U1 firmware.<br>${jobs.reduce((s, j) => s + j.crashes, 0)} crashes. Worst error ${Math.max(...jobs.map((j) => j.worstMm)).toFixed(2)} mm.<small>github.com/LSUDOKO/printonto</small>`);
const caption = async (t: string) => { await p.evaluate((x) => { const c = document.querySelector<HTMLElement>('#cap')!; c.style.opacity = '0'; setTimeout(() => { c.textContent = x; c.style.opacity = '1'; }, 280); }, t); };
const press = (id: string) => p.evaluate((x) => document.querySelector<HTMLElement>(x)!.click(), id);

await p.waitForTimeout(1500);
await p.clock.pauseAt(new Date(Date.now() + 5000));

// The page's clock stands still between pictures, so the film is smooth however busy the computer is.
const film = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-movflags', '+faststart', join(out, 'printonto-demo.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
let pictures = 0;
const step = async () => {
  await p.clock.runFor(1000 / FPS);
  await p.evaluate((ms) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = Math.min(Number(a.currentTime ?? 0) + ms, Number(a.effect!.getComputedTiming().endTime)); if (a.currentTime === a.effect!.getComputedTiming().endTime) a.finish(); } }, 1000 / FPS);
  if (!film.stdin.write(await p.screenshot({ type: 'jpeg', quality: 92 }))) await once(film.stdin, 'drain');
  pictures++;
};
const wait = async (ms: number) => { for (let i = 0; i < (ms / 1000) * FPS; i++) await step(); };
const says = async (t: string) => {
  for (let i = 0; i < 40 * FPS; i++) { await step(); if ((await p.textContent('#status'))!.startsWith(t)) return; }
  throw new Error(`The page never said "${t}"`);
};

await caption('You put a tile on the bed. It never lies exactly where you wanted.'); await wait(4200);
await caption('A slicer cannot know that. The print misses.'); await press('#blind'); await wait(4600);
await press('#blind'); await caption('PrintOnto touches the tile with the nozzle first.'); await wait(900);
await press('#find'); await says('Found it'); await caption('Now it knows the position, the angle and the shape of the top.'); await wait(4300);
await caption('Then it prints four colours lined up with the tile.'); await press('#lay'); await says('Done'); await wait(2600);
await caption('Four colours, lined up with something you already own.'); await wait(900); await p.screenshot({ path: join(out, 'cover.png') });
await caption('And if the tile moves before the print starts?'); await wait(1200);
await p.mouse.move(960, 600); await p.mouse.down(); for (let i = 1; i <= 24; i++) { await p.mouse.move(960 + i * 1.75, 600); await step(); } await p.mouse.up(); await p.mouse.move(5, 5); await wait(1700);
await press('#lay'); await says('Stopped before'); await caption('One touch meets nothing. The job stops before any plastic comes out.'); await wait(4600);
await p.evaluate(() => { document.querySelector<HTMLElement>('#end')!.style.opacity = '1'; document.querySelector<HTMLElement>('#cap')!.style.opacity = '0'; }); await wait(5500);
await browser.close(); await server.close();

film.stdin.end(); await once(film, 'close');
console.log(`${pictures} pictures, ${(pictures / FPS).toFixed(0)} s`);
process.exit(0);
