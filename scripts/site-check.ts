/** Uses the built website in a real browser, the way a person would. Run: npm run build && npm run test:site. Set SITE_URL to test a published copy instead. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';
import { check } from '../src/core/check.ts';
import type { ObjectSpec, Placement } from '../src/core/object.ts';
import { USUAL, seeded, virtualConsole } from '../src/core/virtual.ts';

const TILE: ObjectSpec = { shape: { kind: 'rectangle', width: 98, depth: 98, corner: 3 }, height: 8, holes: [], heatproof: true };
const PLACE: Placement = { x: 160, y: 150, deg: 0, within: 5, withinDeg: 5 };
const shots = process.env.SHOTS;

const server = process.env.SITE_URL ? undefined : await preview({ preview: { port: 0, host: '127.0.0.1' } });
const url = process.env.SITE_URL ?? server!.resolvedUrls!.local[0]!;
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args } : { channel: 'chrome', args });
const errors: string[] = [];

async function open(options: Parameters<typeof browser.newPage>[0] = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, reducedMotion: 'reduce', ...options });
  page.setDefaultTimeout(50_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!/^(blob:|data:)/.test(r.url()) && !r.url().startsWith(url)) errors.push(`The page called ${r.url()}`); });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#status')!.textContent !== '');
  return page;
}
const ready = (p: Page) => p.locator('.heads').waitFor();
const status = (p: Page) => p.locator('#status').innerText();
async function download(p: Page, button: string) {
  const [d] = await Promise.all([p.waitForEvent('download'), p.click(button)]);
  return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
}
async function accessible(p: Page, where: string) {
  await p.addScriptTag({ content: readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8') });
  const found = await p.evaluate(async () => (await (window as unknown as { axe: { run(): Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe.run()).violations.map((v) => `${v.id}: ${v.nodes[0]!.html.slice(0, 120)}`));
  assert.deepEqual(found, [], `accessibility, ${where}`);
}

const tests: Record<string, () => Promise<void>> = {
  async 'virtual printer: find, print, compare'() {
    const p = await open();
    await p.click('#find'); await ready(p);
    const error = Number(/True error of the result\s*([\d.]+)/.exec(await p.locator('#found').innerText())![1]);
    assert.ok(error < 0.1, `true error ${error}`);
    const file = await download(p, '#save-print');
    assert.match(file.name, /^simulated.*\.txt$/); assert.match(file.text, /^; SIMULATED/);
    await p.click('#lay'); await p.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Done'));
    if (shots) await p.screenshot({ path: `${shots}/printed.png` });
    await p.check('#blind'); assert.match(await status(p), /Printed where the object should have been/);
    if (shots) await p.screenshot({ path: `${shots}/blind.png` });
    await accessible(p, 'desktop');
  },
  async 'pictures, control panel, coaster and text all make a file'() {
    const p = await open();
    for (const [object, design] of [['Portrait', 'Portrait'], ['Wave', 'Wave'], ['Control panel', 'Dials'], ['Coaster', 'Compass'], ['Coaster', 'Text']] as const) {
      await p.click(`#examples >> text=${object}`); await p.click(`#designs >> text=${design}`);
      await p.click('#find'); await ready(p);
      assert.match(await p.locator('#report').innerText(), /Safety check passed/, `${object}, ${design}`);
      if (shots) { await p.click('#lay'); await p.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Done')); await p.screenshot({ path: `${shots}/${design}.png` }); }
    }
  },
  async 'own printer: three files and a job file'() {
    const p = await open();
    await p.click('#examples >> text=Tile'); await p.click('text=My U1');
    assert.match((await download(p, '#save-spot')).text, /NOTHING on the bed/);
    const touch = await download(p, '#save-find');
    assert.deepEqual(check(touch.text, TILE, PLACE).problems, []);
    await p.fill('[name=console]', 'hello'); await p.click('#read');
    assert.match(await status(p), /No PrintOnto lines found/);
    await p.fill('[name=console]', virtualConsole(TILE, PLACE, { ...USUAL, pose: { x: 163, y: 147, deg: 3 } }, seeded(4)));
    await p.click('#read'); await ready(p);
    // A newer run that failed must take the older print file away.
    const good = await p.inputValue('[name=console]');
    await p.fill('[name=console]', `${good}\n${good.split('\n').slice(0, 40).join('\n')}\n!! stopped`); await p.click('#read');
    assert.ok(await p.locator('#save-print').isDisabled());
    await p.fill('[name=console]', good); await p.click('#read'); await ready(p);
    assert.match(await p.locator('#found').innerText(), /X 16[23]\.\d+, Y 14[67]\.\d+/);
    assert.match((await download(p, '#save-print')).text, /PRINT_END/);
    await p.check('#blind'); assert.match(await status(p), /4\.2 mm and 3\.0 degrees off/);
    const job = await download(p, '#save-job');
    await p.click('#examples >> text=Coaster');
    await p.setInputFiles('#open-job', { name: job.name, mimeType: 'application/json', buffer: Buffer.from(job.text) });
    await p.waitForFunction(() => (document.querySelector('[name=width]') as HTMLInputElement).closest('[data-for]')!.hasAttribute('hidden') === false);
    assert.equal(await p.inputValue('[name=width]'), '98');
    // Settings the form does not show must survive.
    const odd = JSON.parse(job.text); odd.place.deg = 10; odd.settings.layerHeight = 0.12;
    await p.setInputFiles('#open-job', { name: 'odd.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(odd)) });
    await p.waitForFunction(() => (document.querySelector('#open-job') as HTMLInputElement).files?.[0]?.name === 'odd.json'); await p.waitForTimeout(300);
    const again = JSON.parse((await download(p, '#save-job')).text);
    assert.deepEqual([again.place.deg, again.settings.layerHeight], [10, 0.12]);
  },
  async 'an object that moved after it was found is not printed on'() {
    const p = await open();
    await p.click('#find'); await ready(p);
    const drag = async (by: number) => { await p.mouse.move(600, 430); await p.mouse.down(); await p.mouse.move(600 + by, 430, { steps: 4 }); await p.mouse.up(); };
    await drag(14); assert.match(await status(p), /You moved it after it was found/);
    await p.click('#lay'); await p.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Stopped before any plastic'));
    if (shots) await p.screenshot({ path: `${shots}/stopped.png` });
    await p.click('#find'); await p.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Found it'));
    await p.click('#lay'); await p.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Done'));
  },
  async 'bad input is explained and makes no file'() {
    const p = await open();
    for (const [field, value, message] of [['height', '1', /3/], ['width', '400', /./], ['holes', 'abc', /is not a hole/]] as const) {
      await p.click('#examples >> text=Tile'); await p.fill(`[name=${field}]`, value); await p.locator(`[name=${field}]`).blur();
      assert.ok(await p.locator('#status.wrong').isVisible(), field); assert.match(await status(p), message);
      assert.ok(await p.locator('#save-print').isDisabled());
    }
    await p.click('#examples >> text=Tile'); await p.click('#designs >> text=Picture'); assert.match(await status(p), /Choose a picture/);
  },
  async 'keyboard and phone'() {
    const p = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
    if (shots) await p.screenshot({ path: `${shots}/phone.png` });
    await p.focus('#view'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('q');
    await p.focus('#find'); await p.keyboard.press('Enter'); await ready(p);
    await accessible(p, 'phone');
  },
};

const only = process.argv[2];
const results = await Promise.allSettled(Object.entries(tests).filter(([k]) => !only || k.includes(only)).map(async ([name, run]) => {
  try { await run(); console.log(`pass  ${name}`); } catch (e) { console.log(`FAIL  ${name}\n${(e as Error).message}`); throw e; }
}));
await browser.close(); await server?.close();
if (errors.length) console.log('FAIL  errors in the page', errors);
process.exit(errors.length || results.some((r) => r.status === 'rejected') ? 1 : 0);
