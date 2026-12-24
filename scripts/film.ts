/**
 * Records the demo film, the GIFs and the pictures from the real website, frame by frame.
 * Run: npm run build && npx tsx scripts/film.ts film|cover|gifs|pictures out-folder   (needs Chrome and ffmpeg)
 * The film leaves room for a voice: VOICE=file.json gives the length of each spoken line in seconds, and cues.json says when each one starts.
 * Add a shot's name to record only that one.
 */
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const what = process.argv[2], out = process.argv[3] ?? 'out';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--hide-scrollbars'] });

async function open(width: number, height: number, options: Parameters<typeof browser.newPage>[0] = {}): Promise<Page> {
  const p = await browser.newPage({ viewport: { width, height }, ...options });
  p.setDefaultTimeout(240_000);
  await p.goto(server.resolvedUrls!.local[0]!);
  await p.waitForFunction(() => document.querySelector('#status')!.textContent!.trim() !== '');
  await p.waitForTimeout(1500);
  return p;
}
const press = (p: Page, id: string) => p.evaluate((x) => document.querySelector<HTMLElement>(x)!.click(), id);
const says = (p: Page, t: string) => p.waitForFunction((x) => document.querySelector('#status')!.textContent!.trim().startsWith(x), t);

/** Where the camera is: a point in mm, turn and height in degrees, distance in mm, and how far the picture is moved sideways and down. */
type View = [x: number, y: number, z: number, turn: number, up: number, far: number, side?: number, drop?: number];

/** The page's clock stands still between pictures, so the result is smooth however busy the computer is. */
async function recorder(p: Page, file: string, fps: number) {
  await p.clock.install();
  await p.reload();
  await p.waitForFunction(() => document.querySelector('#status')!.textContent!.trim() !== '');
  await p.waitForTimeout(1500);
  await p.clock.pauseAt(new Date(Date.now() + 5000));
  const film = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  let pictures = 0, move: { from: View; to: View; start: number; ms: number } | undefined;
  const status = async () => (await p.textContent('#status'))!.trim();
  const r = {
    /** How fast the page's clock runs against the film. */
    rate: 1,
    /** Draws the page once for each picture. Faster, but only right while nothing on the page counts short steps, as the touches do. */
    once: false,
    seconds: () => pictures / fps,
    camera(from: View, to: View = from, ms = 1) { move = { from, to, start: pictures, ms }; },
    async aim() {
      if (!move) return;
      const t = Math.min(1, ((pictures - move.start) / fps) * 1000 / move.ms), k = t * t * (3 - 2 * t);
      const at = Array.from({ length: 8 }, (_, i) => (move!.from[i] ?? 0) + ((move!.to[i] ?? 0) - (move!.from[i] ?? 0)) * k);
      await p.evaluate((v) => (document.querySelector('#view') as unknown as { look(...v: number[]): void }).look(...v), at);
    },
    async step() {
      await r.aim();
      await (r.once ? p.clock.fastForward(Math.round((1000 / fps) * r.rate)) : p.clock.runFor((1000 / fps) * r.rate));
      await p.evaluate((ms) => { for (const a of document.getAnimations()) { a.pause(); const end = Number(a.effect!.getComputedTiming().endTime); a.currentTime = Math.min(Number(a.currentTime ?? 0) + ms, end); if (a.currentTime === end) a.finish(); } }, 1000 / fps);
      if (!film.stdin.write(await p.screenshot({ type: 'jpeg', quality: 94 }))) await once(film.stdin, 'drain');
      pictures++;
    },
    async wait(ms: number) { for (let i = 0; i < (ms / 1000) * fps; i++) await r.step(); },
    async says(t: string) {
      for (let i = 0; i < 60 * fps; i++) { await r.step(); if ((await status()).startsWith(t)) return; }
      throw new Error(`The page never said "${t}"`);
    },
    async drag(x: number, y: number, by: number, steps = 24) {
      await p.mouse.move(x, y); await p.mouse.down();
      for (let i = 1; i <= steps; i++) { await p.mouse.move(x + (i * by) / steps, y); await r.step(); }
      await p.mouse.up(); await p.mouse.move(5, 5);
    },
    async end() { film.stdin.end(); await once(film, 'close'); console.log(`${file}: ${pictures} pictures, ${(pictures / fps).toFixed(1)} s`); },
  };
  return r;
}
/** Does something without filming it: the page's clock runs as usual and nothing is animated. */
async function unseen(p: Page, act: () => Promise<unknown>) {
  await p.emulateMedia({ reducedMotion: 'reduce' }); await p.clock.resume();
  await act();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now()) + 1000)); await p.emulateMedia({ reducedMotion: 'no-preference' });
}
const found = async (p: Page) => { await press(p, '#find'); await p.waitForSelector('.heads', { state: 'attached' }); };
const pick = (p: Page, name: string) => p.evaluate((n) => { [...document.querySelectorAll<HTMLElement>('#examples button')].find((b) => b.textContent === n)!.click(); }, name);
const printed = (p: Page, name: string) => unseen(p, async () => { await pick(p, name); await found(p); await press(p, '#lay'); await says(p, 'Done'); });

/** Only the bed fills the picture: no panel and no buttons, a caption instead. */
async function dress(p: Page, scale = 1) {
  const jobs = JSON.parse(readFileSync('docs/evidence/firmware-jobs.json', 'utf8')) as { worstMm: number; crashes: number }[];
  await p.addStyleTag({ content: `
    .stage { grid-template-columns: 1fr !important; } .bench, .nav, .deck, .title p:not(.honest) { display: none !important; }
    .dimensions { overflow: visible; opacity: 0; z-index: 6 !important; transition: opacity .4s; } .measured .dimensions { opacity: 1; } .dimensions text { font-size: ${30 * scale}px !important; }
    .title { left: ${64 * scale}px !important; top: ${48 * scale}px !important; max-width: none !important; z-index: 7; } .title .mark { zoom: ${0.62 * scale}; }
    .honest { font-size: ${26 * scale}px !important; padding: ${8 * scale}px ${20 * scale}px !important; background: #000c !important; color: #fff !important; white-space: nowrap !important; max-width: none !important; }
    #shade { position: absolute; inset: 0; z-index: 5; pointer-events: none; background: linear-gradient(#0000 60%, #000c 96%), radial-gradient(ellipse 46% 40% at 0 0, #000c, #0000); }
    #cap { position: absolute; z-index: 6; left: ${64 * scale}px; bottom: ${64 * scale}px; width: ${1500 * scale}px; font: 500 ${58 * scale}px/1.14 "Outfit Variable"; letter-spacing: -.02em; color: #fff; text-wrap: balance; transition: opacity .28s; text-shadow: 0 2px 24px #000a; }
    #cap, #end, #cut { pointer-events: none; } #cut { position: absolute; inset: 0; z-index: 8; background: #000; opacity: 0; }
    #end { position: absolute; z-index: 6; inset: 0; background: #000 url(./brand/filament.webp) right top / 46% no-repeat; color: #f3f5f4; opacity: 0; transition: opacity .5s; padding: 520px 64px 0; }
    #end b { display: block; font: 600 210px/1 "Outfit Variable"; letter-spacing: -.05em; } #end span { display: block; margin: 14px 0 54px; font: 400 40px/1.25 "Outfit Variable"; color: #c9cfcd; }
    #end div { display: inline-block; margin-right: 110px; vertical-align: top; } #end small { font: 400 .42em "Outfit Variable"; letter-spacing: 0; }` });
  await p.evaluate((end) => {
    const mat = document.querySelector('.mat')!;
    for (const id of ['shade', 'cap', 'end', 'cut']) { const d = document.createElement('div'); d.id = id; mat.append(d); }
    document.querySelector('#end')!.innerHTML = end;
  }, `<div><b>${jobs.length} / ${jobs.length}</b><span>test jobs finished in<br>Snapmaker's own firmware</span></div><div><b>${jobs.reduce((s, j) => s + j.crashes, 0)}</b><span>crashes</span></div><div><b>${Math.max(...jobs.map((j) => j.worstMm)).toFixed(2)}<small> mm</small></b><span>worst error</span></div>`);
  await p.waitForTimeout(800);
}
const show = (p: Page, id: string, on: boolean) => p.evaluate(([i, o]) => { document.querySelector<HTMLElement>(i!)!.style.opacity = o!; }, [id, on ? '1' : '0']);
const measured = (p: Page, on: boolean) => p.evaluate((o) => { document.querySelector('.mat')!.classList.toggle('measured', o); }, on);
const TILE: View = [159, 148, 6, -14, 46, 330, 0.02, -0.05];
const EYES: View = [146, 158, 8, -34, 22, 105, 0.06, -0.02];

if (what === 'pictures') {
  const picture = async (name: string, size: [number, number], options = {}) => {
    const p = await open(...size, { reducedMotion: 'reduce', ...options });
    await pick(p, 'Portrait'); await found(p); await press(p, '#lay'); await says(p, 'Done');
    await p.mouse.move(5, 5); await p.waitForTimeout(700); await p.screenshot({ path: join(out, `${name}.png`) }); await p.close();
  };
  await Promise.all([picture('app', [1440, 860]), picture('phone', [390, 844], { deviceScaleFactor: 2, isMobile: true, hasTouch: true })]);
}

if (what === 'gifs') {
  const palette = (video: string, name: string, width: number) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', `scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, join(out, `${name}.gif`)]);
  const only = process.argv[4];
  if (!only || only === 'portrait') {
    const p = await open(1280, 720), video = join(out, 'portrait.mp4'), r = await recorder(p, video, 12);
    await dress(p, 0.72); await pick(p, 'Portrait'); r.camera(TILE); await r.wait(700);
    await press(p, '#find'); r.rate = 2; await r.says('Found it'); r.rate = 1; await measured(p, true); await r.wait(1500); await measured(p, false);
    await unseen(p, () => p.waitForSelector('.heads', { state: 'attached' })); await press(p, '#lay'); r.rate = 0.75; await r.wait(4000); r.rate = 4; await r.says('Done'); r.rate = 1;
    r.camera(TILE, EYES, 2600); await r.wait(4600); await r.end(); await p.close(); palette(video, 'portrait', 900);
  }
  if (!only || only === 'stopped') {
    const p = await open(1280, 720), video = join(out, 'stopped.mp4'), r = await recorder(p, video, 12);
    await dress(p, 0.72); await pick(p, 'Portrait'); r.camera(TILE); await unseen(p, () => found(p)); await measured(p, true);
    await r.wait(1200); await r.drag(640, 360, 40); await r.wait(900);
    await press(p, '#lay'); await r.says('Stopped before'); await p.evaluate(() => { document.querySelector('#cap')!.textContent = 'Stopped before any plastic.'; }); await r.wait(3000); await r.end(); await p.close(); palette(video, 'stopped', 900);
  }
}

if (what === 'cover') {
  const p = await open(1920, 1080), r = await recorder(p, join(out, 'cover.mp4'), 10);
  await dress(p); await printed(p, 'Portrait');
  await p.evaluate(() => { document.querySelector('#cap')!.innerHTML = 'Print on things you already own.'; });
  r.camera([156, 146, 6, -26, 40, 262, 0.13, -0.02]); await r.wait(1200); await p.screenshot({ path: join(out, 'cover.png') });
  await p.evaluate(() => { document.querySelector('#cap')!.innerHTML = ''; });
  const shoot = async (name: string, view: View) => { r.camera(view); await r.wait(500); await p.screenshot({ path: join(out, `${name}.png`) }); };
  const above: View = [159, 147, 6, 0, 58, 300, 0.03, 0.01];
  await shoot('portrait-close', EYES); await shoot('printed', above);
  await unseen(p, async () => { await press(p, '#blind'); await says(p, 'Printed where'); }); await shoot('blind', above);
  await printed(p, 'Wave'); await shoot('wave', [154, 146, 6, 8, 40, 225, 0, 0.02]);
  await printed(p, 'Control panel'); await shoot('panel', [156, 149, 4, -10, 40, 200, 0, 0.02]);
  await r.end();
}

type Shot = { p: Page; r: Awaited<ReturnType<typeof recorder>>; line(key: string, text: string): Promise<void>; caption(text: string): Promise<void>; rest(extra?: number): Promise<void> };
const HERO: View = [156, 152, 8, 6, 30, 165, 0.04, -0.02], NEAR: View = [159, 146, 6, -14, 40, 315, 0.03, -0.07];
/** Each shot is recorded on a page of its own: what happens before the camera runs, and then the shot. */
const SHOTS: Record<string, [before: (p: Page) => Promise<unknown>, act: (s: Shot) => Promise<void>]> = {
  hello: [(p) => printed(p, 'Portrait'), async ({ r, line, rest }) => {
    r.once = true;
    r.camera(EYES, HERO, 4200); await line('01', 'Print on things you already own.'); await rest(200);
    r.camera(HERO, [150, 172, 10, -20, 30, 400], 7000); await line('02a', 'I do not own a U1 yet. This is a simulation.'); await line('02b', 'Every line is drawn from the real print files.'); await rest(300);
  }],
  miss: [(p) => pick(p, 'Portrait'), async ({ p, r, line, rest }) => {
    r.once = true;
    r.camera([159, 148, 6, -30, 40, 310, 0.02, -0.05], TILE, 6500); await line('03', 'You put it down by hand. It never lies quite straight.'); await rest();
    await unseen(p, () => press(p, '#blind')); r.camera(TILE, [159, 148, 6, 0, 62, 320, 0.02, -0.04], 4000); await line('04', 'A slicer cannot see that. The picture misses.'); await rest(900);
  }],
  touch: [(p) => pick(p, 'Portrait'), async ({ p, r, line, caption, rest }) => {
    r.camera([159, 142, 8, -26, 26, 210], NEAR, 8000); await line('05a', 'So the nozzle feels for the tile first.'); await press(p, '#find'); await r.wait(3300); await line('05b', 'It touches the top and the sides.'); await r.says('Found it');
    r.once = true; await measured(p, true); await caption('Now it knows where the tile lies, and how far it is turned.'); await r.wait(3000); await rest(500);
  }],
  print: [async (p) => { await pick(p, 'Portrait'); await unseen(p, () => found(p)); }, async ({ p, r, line, rest }) => {
    r.once = true;
    r.camera(NEAR, [156, 150, 8, -20, 34, 205], 6000); await line('06', 'Four heads, four colours, lined up with the tile.'); await press(p, '#lay');
    r.rate = 0.42; await r.wait(7400); r.rate = 3; await r.says('Done'); r.rate = 1;
    r.camera([156, 150, 8, -20, 34, 205], [150, 154, 8, -10, 26, 125, 0.03], 2600); await r.wait(3400); await rest();
  }],
  bump: [async (p) => { await pick(p, 'Portrait'); await unseen(p, () => found(p)); }, async ({ p, r, line, caption, rest }) => {
    r.camera([159, 148, 6, 0, 44, 310]); await line('07', 'What if the tile gets bumped before the print?'); await r.wait(700); await r.drag(960, 540, 90, 10); await r.wait(400);
    await press(p, '#lay'); await r.says('Stopped before'); await caption('A touch meets nothing. The job stops before any plastic comes out.'); await r.wait(2200); await rest(500);
  }],
  wave: [(p) => printed(p, 'Wave'), async ({ r, line, rest }) => {
    r.once = true; r.camera([148, 146, 8, 24, 24, 150], [158, 148, 6, 4, 40, 235], 3400); await line('08a', 'A wave on a wide tile.'); await r.wait(3200); await rest();
  }],
  dials: [(p) => printed(p, 'Control panel'), async ({ r, line, rest }) => {
    r.once = true; r.camera([146, 148, 5, -24, 26, 130], [160, 150, 4, -4, 42, 215], 3400); await line('08b', 'Dials around holes that are already there.'); await r.wait(3200); await rest();
  }],
  proof: [(p) => show(p, '#end', true), async ({ r, line, rest }) => { r.once = true; await line('09', ''); await rest(); await line('10', ''); await rest(700); }],
  end: [(p) => printed(p, 'Portrait'), async ({ r, line, caption, rest }) => {
    r.once = true; r.camera([146, 156, 8, -30, 22, 110, 0.06], [156, 150, 7, -8, 40, 260], 6500); await line('11', 'With a real U1, this portrait goes on a real tile.'); await rest(300);
    await caption('github.com/LSUDOKO/printonto'); await r.wait(3200);
  }],
};

if (what === 'film') {
  const lengths = process.env.VOICE ? JSON.parse(readFileSync(process.env.VOICE, 'utf8')) as Record<string, number> : {};
  const names = process.argv[4]?.split(',') ?? Object.keys(SHOTS);
  for (const name of names) {
    const [before, act] = SHOTS[name]!, cues: Record<string, number> = {};
    const p = await open(1920, 1080), r = await recorder(p, join(out, `${name}.mp4`), Number(process.env.FPS ?? 30));
    await dress(p); await before(p); await p.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    const caption = (t: string) => p.evaluate((x) => { const c = document.querySelector<HTMLElement>('#cap')!; c.style.opacity = '0'; setTimeout(() => { c.textContent = x; c.style.opacity = '1'; }, 280); }, t);
    let free = 0;
    const rest = async (extra = 0) => { while (r.seconds() < free + extra / 1000) await r.step(); };
    await act({ p, r, caption, rest,
      /** Starts a spoken line, once the one before it is over. */
      async line(key, text) { await rest(); cues[key] = r.seconds() + 0.15; free = cues[key]! + (lengths[key] ?? 3) + 0.35; await caption(text); },
    });
    await r.end(); await p.close();
    writeFileSync(join(out, `${name}.json`), JSON.stringify({ seconds: r.seconds(), cues }));
  }
  // Join the shots, each fading in from black and out to it.
  const all = Object.keys(SHOTS), cues: Record<string, number> = {}; let at = 0;
  if (all.every((n) => existsSync(join(out, `${n}.json`)))) {
    const parts = all.map((n) => { const m = JSON.parse(readFileSync(join(out, `${n}.json`), 'utf8')) as { seconds: number; cues: Record<string, number> }; for (const [k, t] of Object.entries(m.cues)) cues[k] = at + t; at += m.seconds; return m.seconds; });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...all.flatMap((n) => ['-i', join(out, `${n}.mp4`)]), '-filter_complex',
      `${parts.map((t, i) => `[${i}:v]fade=t=in:d=0.2,fade=t=out:st=${(t - 0.2).toFixed(2)}:d=0.2[v${i}]`).join(';')};${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${all.length}[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(out, 'silent.mp4')]);
    writeFileSync(join(out, 'cues.json'), JSON.stringify({ seconds: at, cues }, null, 1)); console.log(`silent.mp4: ${at.toFixed(1)} s`);
  }
}
await browser.close(); await server.close();
process.exit(0);
