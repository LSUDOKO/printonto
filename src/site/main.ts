import '@fontsource-variable/outfit';
import './style.css';
import accuracy from '../../docs/evidence/accuracy.json';
import jobsRun from '../../docs/evidence/firmware-jobs.json';
import mishaps from '../../docs/evidence/mishaps.json';
import { traceImage, type Design } from '../core/design.ts';
import { makeLocateFile, makePrintFile, makeSpotFile, measure, type Measured } from '../core/index.ts';
import { parseJob, type Job } from '../core/job.ts';
import { jobName } from '../core/locate.ts';
import { CHOICE } from '../core/machine.ts';
import { DEG, Refusal, toBed, type Hole, type ObjectSpec, type Placement, type Point, type Pose, type Shape, toObject } from '../core/object.ts';
import { compass, dials, rosette, type Palette } from '../core/presets.ts';
import { DEFAULTS, type Print, type Settings } from '../core/print.ts';
import { heightAt } from '../core/surface.ts';
import { planTouches } from '../core/touches.ts';
import { USUAL, realTop, seeded, virtualConsole, type Truth } from '../core/virtual.ts';
import { createScene } from './scene.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('job');
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
const num = (name: string) => field(name).valueAsNumber;
const still = matchMedia('(prefers-reduced-motion: reduce)');

const EXAMPLES = {
  Portrait: { object: { shape: { kind: 'rectangle', width: 110, depth: 140, corner: 3 }, height: 8, holes: [], heatproof: true }, design: 'Portrait', size: 104 },
  Wave: { object: { shape: { kind: 'rectangle', width: 140, depth: 100, corner: 3 }, height: 8, holes: [], heatproof: true }, design: 'Wave', size: 134 },
  Tile: { object: { shape: { kind: 'rectangle', width: 98, depth: 98, corner: 3 }, height: 8, holes: [], heatproof: true }, design: 'Rosette', size: 88 },
  Coaster: { object: { shape: { kind: 'circle', diameter: 100 }, height: 6, holes: [], heatproof: true }, design: 'Compass', size: 92 },
  'Control panel': {
    object: { shape: { kind: 'rectangle', width: 130, depth: 76, corner: 4 }, height: 4, holes: [{ x: -38, y: 0, r: 4 }, { x: 0, y: 0, r: 4 }, { x: 38, y: 0, r: 4 }], heatproof: false },
    design: 'Dials', size: 100,
  },
} satisfies Record<string, { object: ObjectSpec; design: string; size: number }>;
const DESIGNS = ['Portrait', 'Wave', 'Rosette', 'Compass', 'Dials', 'Text', 'Picture'];
const PALETTES: Record<string, Palette> = {
  Rosette: ['#5B8CFF', '#FF5A3C', '#FFC23D', '#35C48B'], Compass: ['#5B8CFF', '#35C48B', '#FFC23D', '#FF5A3C'], Dials: ['#f3f6f5', '#FFC23D', '#FF5A3C', '#35C48B'],
};

/** Paintings in the public domain, drawn again in four flat colours. Clear pixels stay bare tile. See public/art/README.md. */
const ART: Record<string, HTMLImageElement> = Object.fromEntries(['Portrait', 'Wave'].map((name) => {
  const img = new Image(); img.src = `./art/${name.toLowerCase()}.png`; return [name, img];
}));
let chosen = 'Rosette', picture: HTMLImageElement | undefined, opened: Design | undefined;
/** Fields a job file can have and the form does not show. They must survive opening and saving, because they are part of the job's name. */
let hiddenDeg = 0, hiddenSettings: Settings = DEFAULTS;
let truth: Truth, found: Measured | undefined, print: (Print & { report: { ok: boolean } }) | undefined, seed = 11, run = 0;
const scene = createScene($<HTMLCanvasElement>('view'));
Object.assign($('view'), { look: scene.look });

// --- form to job --------------------------------------------------------------------------------------------------------
function readObject(): ObjectSpec {
  const shape: Shape = field('shape').value === 'circle' ? { kind: 'circle', diameter: num('diameter') } : { kind: 'rectangle', width: num('width'), depth: num('depth'), corner: num('corner') };
  const holes: Hole[] = field('holes').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [x, y, r] = l.split(/[,;\s]+/).map(Number);
    if (![x, y, r].every(Number.isFinite)) throw new Refusal('holes', `"${l}" is not a hole. Write x, y and radius, for example: -35, 0, 4`);
    return { x: x!, y: y!, r: r! };
  });
  return { shape, height: num('height'), holes, heatproof: field('heatproof').checked };
}
const readPlace = (): Placement => ({ x: num('x'), y: num('y'), deg: hiddenDeg, within: num('within'), withinDeg: num('withinDeg') });
const readSettings = (): Settings => ({ ...hiddenSettings, layers: num('layers'), temperature: num('temperature'), bed: num('bed'), edge: num('edge') });

function drawn(paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, aspect: number) {
  const w = aspect >= 1 ? 480 : Math.round(480 * aspect), h = Math.max(8, Math.round(w / aspect));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  paint(g, w, h);
  return g.getImageData(0, 0, w, h);
}

function readDesign(object: ObjectSpec): Design {
  const colours = [0, 1, 2, 3].map((i) => field(`c${i}`).value) as Palette, size = num('size');
  if (!(size >= 5 && size <= 250)) throw new Refusal('size', 'The design size must be 5 to 250 mm.');
  let d: Design;
  if (chosen === 'Job file' && opened) return opened;
  if (chosen === 'Rosette') d = rosette(size / 2, colours);
  else if (chosen === 'Compass') d = compass(size / 2, colours);
  else if (chosen === 'Dials') {
    if (!object.holes.length) throw new Refusal('holes', 'Dials are drawn around holes. Add a hole to the object, or choose another design.');
    return dials(object, colours);
  } else if (chosen === 'Text') {
    const words = field('text').value.trim();
    if (!words) throw new Refusal('text', 'Type the text to print.');
    const font = '800 200px "Outfit Variable"', probe = document.createElement('canvas').getContext('2d')!;
    probe.font = font;
    const wide = probe.measureText(words).width;
    d = traceImage(words, drawn((g, w, h) => {
      g.font = font; g.setTransform(w / (wide * 1.06), 0, 0, w / (wide * 1.06), w / 2, h / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = colours[0]; g.fillText(words, 0, 8);
    }, (wide * 1.06) / 230), 1, size, false);
    d.regions = d.regions.slice(0, 1).map((r) => ({ ...r, colour: colours[0] }));
  } else if (ART[chosen]) {
    const p = ART[chosen]!;
    if (!p.complete || !p.naturalWidth) throw new Refusal('picture', 'This picture is still loading. Try again in a moment.');
    d = traceImage(chosen, drawn((g, w, h) => g.drawImage(p, 0, 0, w, h), p.naturalWidth / p.naturalHeight), 4, size, false);
  } else {
    if (!picture) throw new Refusal('picture', 'Choose a picture. Flat colours and clear shapes work best.');
    const p = picture;
    d = traceImage('Picture', drawn((g, w, h) => g.drawImage(p, 0, 0, w, h), p.naturalWidth / p.naturalHeight), num('colourCount'), p.naturalWidth >= p.naturalHeight ? size : (size * p.naturalWidth) / p.naturalHeight, field('skipBackground').checked);
  }
  const a = (num('turn') || 0) * DEG, c = Math.cos(a), s = Math.sin(a);
  return a ? { ...d, regions: d.regions.map((r) => ({ ...r, paths: r.paths.map((q) => q.map(({ x, y }) => ({ x: x * c - y * s, y: x * s + y * c }))) })) } : d;
}

// --- talking to the person ------------------------------------------------------------------------------------------------
function say(text: string, wrong = false) { const s = $('status'); s.textContent = text; s.classList.toggle('wrong', wrong); }
const attempt = <T>(f: () => T): T | undefined => {
  try { return f(); } catch (e) {
    if (!(e instanceof Refusal)) { console.error(e); say('Something broke in the app. Reload the page and try again.', true); } else say(e.message, true);
    return undefined;
  }
};
/** Where the object lies: the hidden truth of the virtual printer, or what your own printer measured. */
const real = (): Pose => (virtual() ? truth.pose : found?.found.pose ?? readPlace());
const next = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });

/** The wordmark is printed in three colours that are out of line by as much as the object is. */
function register(p: Pose | undefined, place?: Placement) {
  const mark = document.querySelector<HTMLElement>('.mark')!.style;
  mark.setProperty('--x', String(p && place ? p.x - place.x : 0)); mark.setProperty('--y', String(p && place ? place.y - p.y : 0)); mark.setProperty('--a', String(p && place ? place.deg - p.deg : 0));
}

const virtual = () => field('printer').value === 'virtual';

function forget() {
  run++; found = undefined; print = undefined;
  scene.setFound(undefined); scene.clearTouches(); scene.setPrint(undefined, [], 0, () => 0); scene.moveHead(undefined);
  $('found').hidden = true; $<HTMLButtonElement>('save-print').disabled = true;
  $('report').innerHTML = '<p>Find the object first. The print file is made for the exact spot where it lies.</p>';
  $<HTMLInputElement>('blind').checked = false;
  buttons();
}
function buttons(busy = false) {
  $<HTMLButtonElement>('find').disabled = busy || !virtual(); $<HTMLButtonElement>('lay').disabled = busy || !found; $<HTMLButtonElement>('crooked').disabled = busy;
  $('find').classList.toggle('main', !found); $('lay').classList.toggle('main', !!found);
}

function setTruth(pose: Pose) {
  const r = seeded(seed), span = (a: number) => (r() * 2 - 1) * a;
  truth = { ...USUAL, pose, sizeError: span(0.4), heightError: span(0.4), top: { dome: r() * 0.3, tiltX: span(0.15), tiltY: span(0.15) }, head: [span(1), span(1), span(0.1)] };
  scene.setPose(pose); register(pose, readPlace());
}

/** Reads the whole form again after the object or its place changed. */
function reset(pose?: Pose) {
  forget();
  attempt(() => {
    const object = readObject(), place = readPlace();
    planTouches(object, place);
    scene.setObject(object, place);
    setTruth(pose ?? truth?.pose ?? place);
    say(virtual() ? 'The dashed line is where it should be. Drag the object, then find it.' : 'Download the touch file in step 3 and run it on your U1.');
  });
}
function crooked() {
  const place = readPlace(), r = seeded(++seed * 7919), a = r() * 2 * Math.PI, d = place.within * (0.75 + 0.2 * r());
  reset({ x: place.x + d * Math.cos(a), y: place.y + d * Math.sin(a), deg: place.withinDeg * (0.7 + 0.25 * r()) * (r() < 0.5 ? -1 : 1) });
}

function showFound(object: ObjectSpec, place: Placement, m: Measured) {
  found = m;
  const { pose, fitError } = m.found, round = object.shape.kind === 'circle';
  const rows = [
    ['Middle', `X ${pose.x.toFixed(2)}, Y ${pose.y.toFixed(2)} mm`], ['Turned', round ? 'A round object has no angle' : `${pose.deg.toFixed(2)}°`],
    ['Off the mark by', `${Math.hypot(pose.x - place.x, pose.y - place.y).toFixed(2)} mm`], ['Typical fit of the touches', `${fitError.toFixed(3)} mm`],
  ];
  if (virtual()) rows.push(['True error of the result', `${Math.hypot(pose.x - truth.pose.x, pose.y - truth.pose.y).toFixed(3)} mm${round ? '' : ` and ${Math.abs(pose.deg - truth.pose.deg).toFixed(3)}°`}`]);
  $('found').replaceChildren(...rows.flatMap(([k, v]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = k!; d.textContent = v!; const row = document.createElement('div'); row.append(t, d); return [row]; }));
  $('found').hidden = false;
  scene.setFound(pose); register(undefined); buttons();
}

async function find() {
  const object = attempt(readObject), place = readPlace();
  if (!object || !attempt(() => planTouches(object, place))) return;
  forget(); focusStep(2); buttons(true);
  const mine = run, touches = planTouches(object, place), text = virtualConsole(object, place, truth, seeded(seed));
  // Play the touches in about five seconds, then read the console text exactly as if a printer had written it.
  const m = attempt(() => measure(object, place, text));
  const answers = new Map(m?.answers.edges.map((e, i) => [i, e]));
  say(`Touching the object in ${touches.length} places…`);
  let side = 0;
  for (const t of touches) {
    const top = object.height + truth.heightError, at = t.kind === 'top' ? t.at : t.over;
    const edge = t.kind === 'side' && !t.repeats ? answers.get(side++) : undefined;
    if (!still.matches) {
      for (const [p, z] of [[at, top + 9], [at, top], ...(edge && t.kind === 'side' ? [[t.from, top + 5], [t.from, top - 1], [edge, top - 1]] as const : [])] as const) {
        scene.moveHead(p, z);
        await new Promise((r) => setTimeout(r, 38));
        if (mine !== run) return;
      }
    }
    if (t.kind === 'top') scene.addTouch(t, t.at, top + 0.2); else if (edge) scene.addTouch(t, edge, top - 0.6);
  }
  scene.moveHead(undefined);
  if (!m) { buttons(); return; }
  showFound(object, place, m);
  focusStep(3);
  say('Found it. The red line is where the solver says it is.');
  await makePrint();
}

async function makePrint() {
  if (!found) return;
  const m = found, mine = run;
  $('report').innerHTML = '<p>Making the print file…</p>';
  await next();
  const p = attempt(() => { const object = readObject(); return makePrintFile(object, readPlace(), m, readDesign(object), readSettings()); });
  if (mine !== run) return;
  print = p;
  const box = $('report'), ok = !!p?.report.ok;
  $<HTMLButtonElement>('save-print').disabled = !ok; buttons();
  if (!p) { box.innerHTML = '<p>There is no print file yet. The message under the bed says why.</p>'; return; }
  const heads = p.colours.filter((c) => c).length;
  const lines = [
    `${heads} ${heads === 1 ? 'colour' : 'colours'}, ${readSettings().layers} layers, about ${Math.round(p.minutes)} minutes and ${p.grams.toFixed(1)} g.`,
    ok ? `Safety check passed: ${p.report.facts.lines.toLocaleString('en')} commands read, ${p.report.facts.headChanges} head changes, ${p.report.facts.closestHeadRoom.toFixed(1)} mm of room under the head body.`
      : `Safety check failed, so this file cannot be downloaded. Line ${p.report.problems[0]!.line}: ${p.report.problems[0]!.text}`,
    ...(p.tooThin > 0.08 ? [`${Math.round(p.tooThin * 100)}% of the design is thinner than one printed line and will be missing. Make it larger.`] : []),
  ];
  box.replaceChildren(...lines.map((t) => { const e = document.createElement('p'); e.textContent = t; return e; }),
    Object.assign(document.createElement('ol'), { className: 'heads' }));
  box.lastElementChild!.replaceChildren(...p.colours.flatMap((c, i) => { if (!c) return []; const li = document.createElement('li'); li.style.setProperty('--c', c); li.textContent = `Head ${i + 1}`; return [li]; }));
  focusStep(3);
}

const shades = (p: Print) => p.colours.map((c) => c ?? '#000000');
const lift = (object: ObjectSpec) => (p: { x: number; y: number }, layer: number) => (virtual() ? realTop(object, truth, p) - truth.heightError : heightAt(found!.surface, p)) + 0.25 + (layer + 1) * 0.35;

/** Object moved after it was found: play the check at the start of the print file up to the touch that meets nothing. */
async function stopped(object: ObjectSpec, by: Point) {
  const mine = ++run, was = found!.found.pose, top = object.height + truth.heightError, wait = (ms: number) => new Promise((r) => setTimeout(r, still.matches ? 0 : ms));
  buttons(true); scene.setPrint(undefined, [], 0, () => 0);
  say('Checking that the object is where it was found…');
  // The side it moved away from is where a touch misses. After a large move, the top just inside that side is bare too.
  const { x: dx, y: dy } = toObject({ x: 0, y: 0, deg: was.deg }, by), k = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y', out = -Math.sign(k === 'x' ? dx : dy);
  const s = object.shape, half = s.kind === 'circle' ? s.diameter / 2 : (k === 'x' ? s.width : s.depth) / 2;
  const at = (d: number): Point => toBed(was, k === 'x' ? { x: out * d, y: 0 } : { x: 0, y: out * d });
  const far = Math.max(Math.abs(dx), Math.abs(dy)) > CHOICE.guardInset + 0.7;
  const path: [Point, number][] = far ? [[at(0), top + 9], [at(0), top], [at(0), top + 9], [at(half - CHOICE.guardInset), top + 9], [at(half - CHOICE.guardInset), top - CHOICE.guardGate]]
    : [[at(0), top + 9], [at(0), top], [at(0), top + 9], [at(half + CHOICE.gateStart), top + 9], [at(half + CHOICE.gateStart), top - 1], [at(half + 0.7), top - 1]];
  for (const [p, z] of path) { scene.moveHead(p, z); await wait(420); if (mine !== run) return; }
  buttons(); $('find').classList.add('main'); $('lay').classList.remove('main');
  say(`Stopped before any plastic. The object moved ${Math.hypot(dx, dy).toFixed(1)} mm after it was found, so a touch met nothing. Find it again.`, true);
}

async function lay() {
  if (!found) return;
  if (virtual()) {
    const by = { x: truth.pose.x - found.found.pose.x, y: truth.pose.y - found.found.pose.y };
    if (Math.max(Math.abs(by.x), Math.abs(by.y)) > CHOICE.gate) { await stopped(readObject(), by); return; }
  }
  if (!print) await makePrint();
  const p = print;
  if (!p) return;
  const object = readObject(), mine = ++run;
  $<HTMLInputElement>('blind').checked = false;
  scene.clearTouches(); scene.setFound(found.found.pose);
  scene.setPose(real());
  scene.setPrint(p.laid, shades(p), DEFAULTS.lineWidth, lift(object));
  buttons(true); say('Printing, about 200 times faster than a real U1.');
  const time = 9000, start = performance.now();
  while (!still.matches) {
    const part = Math.min(1, (performance.now() - start) / time);
    scene.playPrint(part, real());
    if (part === 1) break;
    await next();
    if (mine !== run) return;
  }
  scene.playPrint(1, real());
  buttons(); say('Done. The design sits on the object, not on the bed. Look at it from the side.');
}

/** The same plastic, laid where the object was supposed to be. */
function blind(on: boolean) {
  attempt(() => {
    const object = readObject(), place = readPlace(), pose = real();
    if (!on) { scene.setFound(found?.found.pose); if (print && found) { scene.setPrint(print.laid, shades(print), DEFAULTS.lineWidth, lift(object)); scene.setPose(real()); } else scene.setPrint(undefined, [], 0, () => 0); say(''); return; }
    const perfect = measure(object, place, virtualConsole(object, place, { ...USUAL, pose: place, noise: { side: 0, top: 0 } }, seeded(1)));
    const p = makePrintFile(object, place, perfect, readDesign(object), { ...readSettings(), layers: 1 });
    // From bed coordinates back into the frame of the real, crooked object.
    const a = (place.deg - pose.deg) * DEG, t = -pose.deg * DEG, dx = place.x - pose.x, dy = place.y - pose.y;
    const ox = dx * Math.cos(t) - dy * Math.sin(t), oy = dx * Math.sin(t) + dy * Math.cos(t);
    const laid = p.laid.map((l) => ({ ...l, line: l.line.map(({ x, y }) => ({ x: ox + x * Math.cos(a) - y * Math.sin(a), y: oy + x * Math.sin(a) + y * Math.cos(a) })) }));
    scene.setFound(undefined); scene.clearTouches();
    scene.setPrint(laid, shades(p), DEFAULTS.lineWidth, (_q, layer) => object.height + 0.5 + layer * 0.35);
    say(`Printed where the object should have been: ${Math.hypot(dx, dy).toFixed(1)} mm and ${Math.abs(pose.deg - place.deg).toFixed(1)} degrees off.`);
  });
}

// --- files ----------------------------------------------------------------------------------------------------------------
function save(name: string, text: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('save-find').onclick = () => attempt(() => {
  const object = readObject(), place = readPlace(), { gcode, report } = makeLocateFile(object, place);
  if (!report.ok) throw new Refusal('check', `Safety check failed on line ${report.problems[0]!.line}: ${report.problems[0]!.text}`);
  save(`printonto-1-find-${jobName(object, place)}.gcode`, gcode);
  say('Saved. Run it on your U1, then paste the console text in step 3.');
});
$('save-spot').onclick = () => attempt(() => {
  const object = readObject(), place = readPlace(), { gcode, report } = makeSpotFile(object, place);
  if (!report.ok) throw new Refusal('check', `Safety check failed on line ${report.problems[0]!.line}: ${report.problems[0]!.text}`);
  save(`printonto-0-spot-${jobName(object, place)}.gcode`, gcode);
  say('Saved. Run it with nothing on the bed and mark the four points with tape.');
});
$('read').onclick = () => attempt(() => {
  forget();   // first, so that a failed run never leaves an older print file on offer
  const object = readObject(), place = readPlace(), m = measure(object, place, field('console').value);
  showFound(object, place, m);
  focusStep(3); scene.setPose(m.found.pose);
  say('Found it. The object is shown where your printer touched it.');
  void makePrint();
});
$('save-print').onclick = () => {
  if (!print?.report.ok) return;
  const name = jobName(readObject(), readPlace());
  // Made for a virtual object, so it must not look like something to print. A real run would also stop at its first touch.
  if (virtual()) { save(`simulated-print-${name}.txt`, `; SIMULATED. Made for the virtual printer on the website. Do not print this.\n${print.gcode}`); say('Saved as text, to read. To print, choose "My U1" in step 3.'); return; }
  save(`printonto-2-print-${name}.gcode`, print.gcode); say('Saved. Do not touch the object before you print this.');
};
$('save-job').onclick = () => attempt(() => {
  const object = readObject(), place = readPlace();
  const job: Job = { version: 1, object, place, design: readDesign(object), settings: readSettings() };
  save(`printonto-${jobName(object, place)}.json`, JSON.stringify(job), 'application/json');
});
$<HTMLInputElement>('open-job').onchange = async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const text = await file.text();
  attempt(() => {
    const job = parseJob(text);
    fillObject(job.object);
    field('x').valueAsNumber = job.place.x; field('y').valueAsNumber = job.place.y; field('within').valueAsNumber = job.place.within; field('withinDeg').valueAsNumber = job.place.withinDeg;
    for (const k of ['layers', 'temperature', 'bed', 'edge'] as const) field(k).valueAsNumber = job.settings[k];
    hiddenDeg = job.place.deg; hiddenSettings = job.settings;
    opened = job.design; choose('Job file'); reset(job.place);
  });
};

// --- form wiring -------------------------------------------------------------------------------------------------------------
function fillObject(o: ObjectSpec) {
  field('shape').value = o.shape.kind; field('height').valueAsNumber = o.height; field('heatproof').checked = o.heatproof;
  field('holes').value = o.holes.map((h) => `${h.x}, ${h.y}, ${h.r}`).join('\n');
  if (o.shape.kind === 'circle') field('diameter').valueAsNumber = o.shape.diameter;
  else for (const k of ['width', 'depth', 'corner'] as const) field(k).valueAsNumber = o.shape[k];
  show();
}
function choose(name: string) {
  chosen = name;
  const p = PALETTES[name];
  if (p) p.forEach((c, i) => { field(`c${i}`).value = c; });
  for (const b of $('designs').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.textContent === name));
  show();
}
function show() {
  for (const e of form.querySelectorAll<HTMLElement>('[data-for]')) e.hidden = e.dataset.for !== field('shape').value;
  for (const e of form.querySelectorAll<HTMLElement>('[data-design]')) {
    const d = e.dataset.design;
    e.hidden = d === 'palette' ? ['Picture', 'Job file', ...Object.keys(ART)].includes(chosen) : d !== chosen.toLowerCase();
  }
  for (const e of form.querySelectorAll<HTMLElement>('[data-printer]')) e.hidden = (e.dataset.printer === 'virtual') !== virtual();
  $('save-print').textContent = virtual() ? 'Save the simulated file as text' : 'Download the print file';
}
function choice(name: string, act: () => void) { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.onclick = act; return b; }

$('examples').replaceChildren(...Object.entries(EXAMPLES).map(([name, e]) => choice(name, () => { focusStep(0); hiddenDeg = 0; hiddenSettings = DEFAULTS; fillObject(e.object); field('size').valueAsNumber = e.size; choose(e.design); crooked(); })));
$('designs').replaceChildren(...DESIGNS.map((name) => choice(name, () => { focusStep(1); choose(name); void redesign(); })));

async function redesign() {
  run++; print = undefined;
  scene.setPrint(undefined, [], 0, () => 0); scene.moveHead(undefined);
  $<HTMLInputElement>('blind').checked = false; say('');
  if (found) { scene.setFound(found.found.pose); await makePrint(); } else { attempt(() => readDesign(readObject())); buttons(); }
}
const OBJECT_FIELDS = ['shape', 'height', 'width', 'depth', 'corner', 'diameter', 'holes', 'heatproof', 'x', 'y', 'within', 'withinDeg'];
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('change', async (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'printer') { show(); reset(); focusStep(2); return; }
  if (t.name === 'picture' && t.files?.[0]) {
    const img = new Image(); img.src = URL.createObjectURL(t.files[0]);
    try { await img.decode(); picture = img; } catch { say('This file is not a picture the browser can open.', true); return; }
  }
  if (t.name === 'console' || t.id === 'open-job') return;
  show();
  if (OBJECT_FIELDS.includes(t.name)) reset(['x', 'y'].includes(t.name) ? readPlace() : undefined); else void redesign();
});
$('crooked').onclick = () => { crooked(); focusStep(2); };
$('find').onclick = () => void find();
$('lay').onclick = () => void lay();
$<HTMLInputElement>('blind').onchange = (e) => { run++; scene.moveHead(undefined); buttons(); blind((e.target as HTMLInputElement).checked); };
scene.onDrag((p) => {
  if (!virtual()) return;
  const place = readPlace(), dx = p.x - place.x, dy = p.y - place.y, d = Math.hypot(dx, dy), k = d > place.within ? place.within / d : 1;
  if ($<HTMLInputElement>('blind').checked) forget();
  run++; scene.moveHead(undefined); scene.setPrint(undefined, [], 0, () => 0); scene.clearTouches();
  setTruth({ x: place.x + dx * k, y: place.y + dy * k, deg: truth.pose.deg });
  if (found) { scene.setFound(found.found.pose); buttons(); $('find').classList.add('main'); say('You moved it after it was found. The red line is where the printer thinks it is. Print on it to see what happens.'); return; }
  say(k < 1 ? `That is as far as ${place.within} mm goes. You can change this under "Where it goes on the bed".` : 'Now find it.');
});
$('view').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [-0.5, 0, 0], ArrowRight: [0.5, 0, 0], ArrowUp: [0, 0.5, 0], ArrowDown: [0, -0.5, 0], q: [0, 0, 0.5], e: [0, 0, -0.5] }[e.key];
  if (!step || !virtual()) return;
  e.preventDefault(); forget();
  const place = readPlace(), p = truth.pose, lim = (v: number, m: number, a: number) => Math.max(m - a, Math.min(m + a, v));
  setTruth({ x: lim(p.x + step[0]!, place.x, place.within * 0.7), y: lim(p.y + step[1]!, place.y, place.within * 0.7), deg: lim(p.deg + step[2]!, place.deg, place.withinDeg) });
});

// --- what the tests show, straight from the evidence files -------------------------------------------------------------------
{
  const worst = Math.max(...jobsRun.map((j) => j.worstMm)), blindMean = jobsRun.reduce((s, j) => s + j.withoutTouch.meanMm, 0) / jobsRun.length;
  const moves = jobsRun.reduce((s, j) => s + j.printingMoves, 0), crashes = jobsRun.reduce((s, j) => s + j.crashes, 0);
  $('figures').innerHTML = `<div class="figure-main"><strong>${worst.toFixed(2)}<small> mm</small></strong><span>Worst printed move error in virtual firmware</span></div>
    <div class="figure-context"><p><b>${jobsRun.length} jobs</b><span>Run through Snapmaker's U1 firmware</span></p><p><b>${blindMean.toFixed(1)} mm</b><span>Average error without finding the object first</span></p></div>`;
  $('evidence').textContent = `${jobsRun.length} jobs ran through Snapmaker's U1 firmware against objects in random spots. The worst of ${moves.toLocaleString('en')} printed moves landed ${worst.toFixed(2)} mm from where it belonged. Without finding the object first, the average was ${blindMean.toFixed(1)} mm. ${crashes === 0 ? 'The nozzle and the head body hit nothing.' : `There were ${crashes} crashes.`} A further ${accuracy.accuracy.reduce((s, a) => s + a.runs, 0).toLocaleString('en')} placements were solved without the firmware, with a worst error of ${Math.max(...accuracy.accuracy.map((a) => a.worstMm)).toFixed(2)} mm. All of this is simulation.`;
  const plain = (o: string) => (o === 'finished' ? 'Printed as normal' : o === 'accepted' ? 'Found as normal' : o.startsWith('refused') ? 'The app refused to make a print file' : 'The printer stopped');
  $('mishaps').replaceChildren(...mishaps.filter((m) => /^(moved (0|0\.2|1|8) mm to the right|turned (0\.5|10) degrees|lifted|swapped|taken|never|6 mm|domed|sliding)/.test(m.what)).map((m) => {
    const tr = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td');
    a.textContent = m.what.replace('moved 0 mm to the right', 'where the first file left it'); b.textContent = plain(m.outcome); tr.append(a, b); return tr;
  }));
}

// Keep every outcome, arranged in two short semantic tables on wider screens.
const outcomeTable = $('mishaps').closest('table')!;
const outcomeColumns = document.createElement('div');
outcomeColumns.className = 'mishap-columns';
outcomeTable.before(outcomeColumns);
const continued = outcomeTable.cloneNode(true) as HTMLTableElement;
continued.querySelector('tbody')!.removeAttribute('id');
const allRows = [...outcomeTable.querySelectorAll('tbody tr')];
continued.querySelector('tbody')!.replaceChildren(...allRows.slice(Math.ceil(allRows.length / 2)));
continued.querySelector('caption')!.textContent = 'More outcomes from the same simulation';
continued.querySelector('caption')!.className = 'sr-only';
const outcomeCaption = document.createElement('p');
outcomeCaption.className = 'outcome-caption';
outcomeCaption.textContent = outcomeTable.querySelector('caption')!.textContent;
outcomeColumns.before(outcomeCaption);
outcomeTable.querySelector('caption')!.className = 'sr-only';
outcomeColumns.append(outcomeTable, continued);

const first = EXAMPLES.Portrait;
for (const [k, v] of Object.entries({ x: 160, y: 150, within: 5, withinDeg: 5, width: 98, depth: 98, corner: 3, diameter: 100, size: first.size, turn: 0, colourCount: 4, layers: DEFAULTS.layers, temperature: DEFAULTS.temperature, bed: DEFAULTS.bed, edge: DEFAULTS.edge })) field(k).valueAsNumber = v;
field('text').value = 'Hello'; field('skipBackground').checked = true;
truth = { ...USUAL, pose: readPlace() };
fillObject(first.object); choose(first.design);
void Promise.allSettled([document.fonts.load('600 40px "Outfit Variable"'), ART.Portrait!.decode()]).then(crooked);

const sections = [...form.querySelectorAll<HTMLElement>('fieldset')];
function unfold(i: number, open = true) {
  const section = sections[i]!;
  const body = section.querySelector<HTMLElement>('.step-body')!;
  body.id = `step-body-${i}`; body.hidden = !open;
  section.querySelector('[data-fold]')!.setAttribute('aria-controls', body.id);
  section.querySelector('[data-fold]')!.setAttribute('aria-expanded', String(open));
}
function focusStep(i: number) {
  unfold(i);
  document.querySelectorAll<HTMLElement>('[data-step]').forEach((b, n) => {
    b.classList.toggle('active', n === i);
    b.setAttribute('aria-current', n === i ? 'step' : 'false');
  });
  sections.forEach((s, n) => s.classList.toggle('active', n === i));
  const panel = $('bench'), section = sections[i === 3 ? 2 : i]!;
  panel.scrollTo({ top: panel.scrollTop + section.getBoundingClientRect().top - panel.getBoundingClientRect().top - (panel.querySelector('.panel-chrome')!.clientHeight + 12),
    behavior: 'instant' });
}
document.querySelectorAll<HTMLElement>('[data-step]').forEach(b => b.onclick = () => focusStep(Number(b.dataset.step)));
document.querySelectorAll<HTMLElement>('[data-fold]').forEach(b => b.onclick = () => {
  const i = Number(b.dataset.fold);
  if (b.getAttribute('aria-expanded') === 'false') focusStep(i); else unfold(i, false);
});
for (let i = 1; i < 4; i++) unfold(i, false);
focusStep(0);
for (const el of document.querySelectorAll<HTMLElement>('button, .button, .glass, .bench, .deck')) {
  el.addEventListener('pointermove', e => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--gx', `${(e.clientX - r.left) / r.width * 100}%`);
    el.style.setProperty('--gy', `${(e.clientY - r.top) / r.height * 100}%`);
  });
}
// Two real renders of the same scene, captured once without changing the visible job.
async function comparison() {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:360px;height:252px';
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;width:360px;height:252px';
  host.append(canvas); document.body.append(host);
  const preview = createScene(canvas, true), object = EXAMPLES.Tile.object;
  const place: Placement = { x: 160, y: 150, deg: 0, within: 5, withinDeg: 5 };
  const pose = { x: 163, y: 147, deg: 4 };
  try {
    await preview.ready;
    preview.setObject(object, place); preview.setPose(pose);
    const measured = measure(object, place, virtualConsole(object, place,
      { ...USUAL, pose: place, noise: { side: 0, top: 0 } }, seeded(1)));
    const print = makePrintFile(object, place, measured, rosette(44, PALETTES.Rosette!), DEFAULTS);
    for (const [id, offset] of [['before-render', true], ['after-render', false]] as const) {
      const laid = print.laid.map(line => ({ ...line, line: line.line.map(point =>
        offset ? toObject(pose, toBed(place, point)) : point) }));
      preview.setPrint(laid, shades(print), DEFAULTS.lineWidth, () => 8.7);
      await next();
      $<HTMLImageElement>(id).src = preview.snapshot();
    }
  } finally { preview.dispose(); host.remove(); }
}
const comparisonObserver = new IntersectionObserver(entries => {
  if (!entries.some(e => e.isIntersecting)) return;
  comparisonObserver.disconnect();
  void document.fonts.ready.then(comparison);
}, { rootMargin: '250px' });
comparisonObserver.observe(document.querySelector('.comparison')!);

const menu = document.querySelector<HTMLButtonElement>('.menu-toggle')!;
menu.onclick = () => {
  const open = menu.getAttribute('aria-expanded') !== 'true';
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  document.querySelector('.nav')!.classList.toggle('is-open', open);
  if (open) document.querySelector<HTMLAnchorElement>('#nav-links a')!.focus();
};
document.querySelectorAll('#nav-links a').forEach(a => a.addEventListener('click', () => {
  menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', 'Open navigation');
  document.querySelector('.nav')!.classList.remove('is-open');
}));
document.querySelector('.nav')!.addEventListener('keydown', e => {
  if ((e as KeyboardEvent).key !== 'Escape') return;
  menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', 'Open navigation');
  document.querySelector('.nav')!.classList.remove('is-open'); menu.focus();
});

const brandObserver = new IntersectionObserver(([entry]) => {
  document.querySelector('.nav')!.classList.toggle('show-word', !entry!.isIntersecting);
}, { rootMargin: '-80px 0px 0px 0px' });
brandObserver.observe(document.querySelector('.title .mark')!);
