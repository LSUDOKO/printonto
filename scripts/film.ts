/**
 * Records the demo film, the GIFs and the pictures from the real website, frame by frame.
 * Run: npm run build && npx tsx scripts/film.ts film|cover|gifs|pictures out-folder   (needs Chrome and ffmpeg)
 */
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const what = process.argv[2], out = process.argv[3] ?? 'out';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--hide-scrollbars'] });

async function open(width: number, height: number, options: Parameters<typeof browser.newPage>[0] = {}): Promise<Page> {
  const p = await browser.newPage({ viewport: { width, height }, ...options });
  await p.goto(server.resolvedUrls!.local[0]!);
  await p.waitForFunction(() => document.querySelector('#status')!.textContent!.trim() !== '');
  await p.waitForTimeout(1500);
  return p;
}
const press = (p: Page, id: string) => p.evaluate((x) => document.querySelector<HTMLElement>(x)!.click(), id);
const says = (p: Page, t: string) => p.waitForFunction((x) => document.querySelector('#status')!.textContent!.trim().startsWith(x), t);

/** The page's clock stands still between pictures, so the result is smooth however busy the computer is. */
async function record(p: Page, file: string, fps: number, act: (r: { wait(ms: number): Promise<void>; says(t: string): Promise<void>; step(): Promise<void>; drag(x: number, y: number, by: number): Promise<void> }) => Promise<void>) {
  await p.clock.install();
  await p.reload();
  await p.waitForFunction(() => document.querySelector('#status')!.textContent!.trim() !== '');
  await p.waitForTimeout(1500);
  await p.clock.pauseAt(new Date(Date.now() + 5000));
  const film = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  let pictures = 0;
  const step = async () => {
    await p.clock.runFor(1000 / fps);
    await p.evaluate((ms) => { for (const a of document.getAnimations()) { a.pause(); const end = Number(a.effect!.getComputedTiming().endTime); a.currentTime = Math.min(Number(a.currentTime ?? 0) + ms, end); if (a.currentTime === end) a.finish(); } }, 1000 / fps);
    if (!film.stdin.write(await p.screenshot({ type: 'jpeg', quality: 94 }))) await once(film.stdin, 'drain');
    pictures++;
  };
  await act({
    step,
    async wait(ms) { for (let i = 0; i < (ms / 1000) * fps; i++) await step(); },
    async says(t) {
      for (let i = 0; i < 40 * fps; i++) { await step(); if ((await p.textContent('#status'))!.trim().startsWith(t)) return; }
      throw new Error(`The page never said "${t}"`);
    },
    async drag(x, y, by) {
      await p.mouse.move(x, y); await p.mouse.down();
      for (let i = 1; i <= 24; i++) { await p.mouse.move(x + (i * by) / 24, y); await step(); }
      await p.mouse.up(); await p.mouse.move(5, 5);
    },
  });
  film.stdin.end(); await once(film, 'close');
  console.log(`${file}: ${pictures} pictures, ${(pictures / fps).toFixed(0)} s`);
}

if (what === 'pictures') {
  const picture = async (name: string, act: (p: Page) => Promise<void>, size: [number, number] = [1440, 860], options = {}) => {
    const p = await open(...size, { deviceScaleFactor: 1, reducedMotion: 'reduce', ...options });
    await act(p); await p.mouse.move(5, 5); await p.waitForTimeout(700);
    await p.screenshot({ path: join(out, `${name}.png`) }); await p.close();
  };
  const print = async (p: Page) => { await press(p, '#find'); await p.locator('.heads').waitFor(); await press(p, '#lay'); await says(p, 'Done'); };
  await Promise.all([
    picture('printed', print),
    picture('blind', async (p) => { await press(p, '#blind'); await says(p, 'Printed where'); }),
    picture('dials', async (p) => { await p.click('#examples >> text=Control panel'); await print(p); }),
    picture('coaster', async (p) => { await p.click('#examples >> text=Coaster'); await print(p); }),
    picture('phone', print, [390, 844], { deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
  ]);
}

if (what === 'gifs') {
  const gif = async (name: string, act: Parameters<typeof record>[3] extends (r: infer R) => unknown ? (p: Page, r: R) => Promise<void> : never) => {
    const p = await open(1280, 760), video = join(out, `${name}.mp4`);
    await record(p, video, 15, (r) => act(p, r)); await p.close();
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', 'scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', join(out, `${name}.gif`)]);
  };
  await Promise.all([
    gif('find-and-print', async (p, r) => {
      await r.wait(1000); await press(p, '#find'); await r.says('Found it'); await r.wait(1800);
      await press(p, '#lay'); await r.says('Done'); await r.wait(2800);
    }),
    gif('stopped', async (p, r) => {
      await press(p, '#find'); while (!(await p.textContent('#status'))!.trim().startsWith('Found it')) await p.clock.runFor(200);
      await r.wait(1200); await r.drag(500, 430, 42); await r.wait(1400);
      await press(p, '#lay'); await r.says('Stopped before'); await r.wait(3200);
    }),
  ]);
}

const jobs = JSON.parse(readFileSync('docs/evidence/firmware-jobs.json', 'utf8')) as { worstMm: number; crashes: number }[];
/** The film shows only the bed: no panel and no buttons, a caption instead. The wider canvas moves the object to the right of it. */
async function dress(p: Page) {
  await p.addStyleTag({ content: `
    .stage { grid-template-columns: 1fr !important; } .bench, .nav, .deck, .title p:not(.honest) { display: none !important; }
    .mat canvas { width: 2560px !important; } .dimensions { overflow: visible; } .dimensions text { font-size: 17px !important; }
    .title { left: 80px !important; top: 64px !important; max-width: none !important; } .honest { font-size: 24px !important; }
    #cap { position: absolute; z-index: 6; left: 80px; top: 330px; width: 520px; font: 500 46px/1.16 "Outfit Variable"; letter-spacing: -.02em; color: #f3f5f4; text-wrap: balance; transition: opacity .3s; }
    #cap, #end { pointer-events: none; }
    #end { position: absolute; z-index: 5; inset: 0; background: #000 url(./brand/filament.webp) right top / 62% no-repeat; color: #f3f5f4; opacity: 0; transition: opacity .5s; padding: 400px 80px 0; font: 500 52px/1.25 "Outfit Variable"; letter-spacing: -.02em; }
    #end small { display: block; margin-top: 34px; font-size: 32px; font-weight: 400; letter-spacing: 0; } .title { z-index: 7; }` });
  await p.evaluate((end) => {
    const mat = document.querySelector('.mat')!;
    for (const id of ['cap', 'end']) { const d = document.createElement('div'); d.id = id; mat.append(d); }
    document.querySelector('#end')!.innerHTML = end;
  }, `${jobs.length} of ${jobs.length} test jobs finished<br>in Snapmaker's own U1 firmware.<br>${jobs.reduce((s, j) => s + j.crashes, 0)} crashes. Worst error ${Math.max(...jobs.map((j) => j.worstMm)).toFixed(2)} mm.<small>github.com/LSUDOKO/printonto</small>`);
  await p.waitForTimeout(800);
}

if (what === 'cover') {
  const p = await open(1920, 1080, { reducedMotion: 'reduce' });
  await dress(p);
  await press(p, '#find'); await p.waitForSelector('.heads', { state: 'attached' }); await press(p, '#lay'); await says(p, 'Done');
  await p.evaluate(() => { document.querySelector('#cap')!.textContent = 'Four colours, lined up with something you already own.'; });
  await p.waitForTimeout(700); await p.screenshot({ path: join(out, 'cover.png') });
  await p.evaluate(() => { document.querySelector<HTMLElement>('#end')!.style.opacity = '1'; document.querySelector<HTMLElement>('#cap')!.style.opacity = '0'; });
  await p.waitForTimeout(700); await p.screenshot({ path: join(out, 'end-card.png') });
}

if (what === 'film') {
  const p = await open(1920, 1080);
  await record(p, join(out, 'printonto-demo.mp4'), 30, async (r) => {
    await dress(p);
    await p.waitForTimeout(800);
    const caption = (t: string) => p.evaluate((x) => { const c = document.querySelector<HTMLElement>('#cap')!; c.style.opacity = '0'; setTimeout(() => { c.textContent = x; c.style.opacity = '1'; }, 280); }, t);

    await caption('You put a tile on the bed. It never lies exactly where you wanted.'); await r.wait(4200);
    await caption('A slicer cannot know that. The print misses.'); await press(p, '#blind'); await r.wait(4600);
    await press(p, '#blind'); await caption('PrintOnto touches the tile with the nozzle first.'); await r.wait(900);
    await press(p, '#find'); await r.says('Found it'); await caption('Now it knows the position, the angle and the shape of the top.'); await r.wait(4300);
    await caption('Then it prints four colours lined up with the tile.'); await press(p, '#lay'); await r.says('Done'); await r.wait(2600);
    await caption('Four colours, lined up with something you already own.'); await r.wait(900);
    await caption('And if the tile moves before the print starts?'); await r.wait(1200);
    await r.drag(1130, 640, 42); await r.wait(1700);
    await press(p, '#lay'); await r.says('Stopped before'); await caption('One touch meets nothing. The job stops before any plastic comes out.'); await r.wait(4600);
    await p.evaluate(() => { document.querySelector<HTMLElement>('#end')!.style.opacity = '1'; document.querySelector<HTMLElement>('#cap')!.style.opacity = '0'; }); await r.wait(5500);
  });
}
await browser.close(); await server.close();
process.exit(0);
