import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toBed, type ObjectSpec, type Placement, type Point, type Pose, type Shape } from '../core/object.ts';
import type { Laid } from '../core/print.ts';
import type { Touch } from '../core/touches.ts';

const MAT = '#1d5a48', LINE = '#3f7f6a', RED = '#f0482e', PALE = '#dfeee7';

function outline(shape: Shape, grow = 0): THREE.Shape {
  const s = new THREE.Shape();
  if (shape.kind === 'circle') { s.absarc(0, 0, shape.diameter / 2 + grow, 0, Math.PI * 2, false); return s; }
  const w = shape.width / 2 + grow, d = shape.depth / 2 + grow, r = Math.max(0.01, Math.min(shape.corner + grow, w, d));
  s.moveTo(-w + r, -d); s.lineTo(w - r, -d); s.absarc(w - r, -d + r, r, -Math.PI / 2, 0, false);
  s.lineTo(w, d - r); s.absarc(w - r, d - r, r, 0, Math.PI / 2, false);
  s.lineTo(-w + r, d); s.absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w, -d + r); s.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** The bed as a cutting mat: 10 mm squares, with numbers every 50 mm. */
function matTexture(): THREE.Texture {
  const k = 7, c = document.createElement('canvas');
  c.width = c.height = 271 * k;
  const g = c.getContext('2d')!;
  g.fillStyle = MAT; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i <= 270; i += 10) {
    g.strokeStyle = LINE; g.lineWidth = i % 50 ? 1.5 : 4;
    g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, c.height); g.moveTo(0, c.height - i * k); g.lineTo(c.width, c.height - i * k); g.stroke();
  }
  g.fillStyle = PALE; g.font = `600 ${7 * k}px "Archivo Variable", sans-serif`;
  for (let i = 50; i < 270; i += 50) { g.fillText(String(i), i * k + 8, c.height - 10); g.fillText(String(i), 10, c.height - i * k - 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export type Scene = ReturnType<typeof createScene>;

export function createScene(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#174a3b');
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 3000);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, { maxPolarAngle: 1.45, minDistance: 120, maxDistance: 900, enablePan: false, enableDamping: true, enableZoom: false });

  scene.add(new THREE.HemisphereLight('#ffffff', '#5d7f72', 2.1));
  const sun = new THREE.DirectionalLight('#fff6e8', 2.4);
  sun.position.set(20, 40, 330); sun.target.position.set(150, 140, 0); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 700 });
  scene.add(sun, sun.target);

  const mat = new THREE.Mesh(new THREE.PlaneGeometry(271, 271), new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.95 }));
  mat.position.set(135.5, 135.5, 0); mat.receiveShadow = true; scene.add(mat);

  const spot = new THREE.Group(), thing = new THREE.Group(), marks = new THREE.Group(), solved = new THREE.Group(), plastic = new THREE.Group();
  scene.add(spot, thing, marks, solved, plastic);

  // One print head: a cone, a heater block and a body in the colour it prints.
  const head = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 0.5, 5, 24), new THREE.MeshStandardMaterial({ color: '#c99a4b', metalness: 0.7, roughness: 0.35 }));
  cone.rotation.x = Math.PI / 2; cone.position.z = 2.5;
  const block = new THREE.Mesh(new THREE.BoxGeometry(14, 12, 6), new THREE.MeshStandardMaterial({ color: '#8d979a', metalness: 0.5, roughness: 0.5 }));
  block.position.z = 8;
  const body = new THREE.Mesh(new THREE.BoxGeometry(24, 20, 34), new THREE.MeshStandardMaterial({ color: PALE, roughness: 0.6 }));
  body.position.z = 28;
  for (const m of [cone, block, body]) m.castShadow = true;
  head.add(cone, block, body); scene.add(head);

  let object: ObjectSpec, frame = 0, thingMesh: THREE.Mesh | undefined;
  const draw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; const moving = orbit.update(); renderer.render(scene, camera); if (moving) draw(); }); };
  orbit.addEventListener('change', draw);
  const clear = (g: THREE.Group) => { g.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Line) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose(); } }); g.clear(); };
  const put = (g: THREE.Group, p: Pose) => { g.position.set(p.x, p.y, 0); g.rotation.z = (p.deg * Math.PI) / 180; };

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.updateProjectionMatrix(); aim();
  }
  let centre: Point = { x: 150, y: 150 };
  function aim() {
    // Narrow screens need more distance to show the same width.
    const far = 330 * Math.max(1, 1.15 / camera.aspect);
    const wide = camera.aspect > 1.1;
    orbit.target.set(centre.x - (wide ? 14 : 0), centre.y + (wide ? 16 : 8), 0);
    camera.position.set(centre.x - 14, centre.y - far * 0.66, far * 0.76);
    orbit.update(); draw();
  }
  new ResizeObserver(resize).observe(canvas.parentElement!);

  /** Flat ribbons, one per printed segment. They are laid in print order, so showing the first n plays the print. */
  function ribbons(laid: Laid[], colours: string[], width: number, z: (p: Point, layer: number) => number) {
    const count = laid.reduce((s, l) => s + l.line.length - 1, 0);
    const pos = new Float32Array(count * 12), col = new Float32Array(count * 12), index = new Uint32Array(count * 6);
    const ends: { p: Point; z: number; tool: number }[] = [];
    let k = 0;
    const shade = new THREE.Color();
    for (const { tool, layer, line } of laid) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (-(b.y - a.y) / len) * width * 0.52, ny = ((b.x - a.x) / len) * width * 0.52;
      const za = z(a, layer), zb = z(b, layer);
      pos.set([a.x + nx, a.y + ny, za, a.x - nx, a.y - ny, za, b.x + nx, b.y + ny, zb, b.x - nx, b.y - ny, zb], k * 12);
      // Lines catch the light by direction, the way real plastic does.
      shade.set(colours[tool]!).multiplyScalar(0.9 + 0.1 * Math.abs(nx + ny) / (width * 0.74));
      for (let v = 0; v < 4; v++) shade.toArray(col, k * 12 + v * 3);
      index.set([0, 1, 2, 2, 1, 3].map((v) => v + k * 4), k * 6);
      ends.push({ p: b, z: zb, tool });
      k++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 12).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
    mesh.receiveShadow = true; mesh.frustumCulled = false;
    return { mesh, ends };
  }
  let ends: { p: Point; z: number; tool: number }[] = [], strip: THREE.Mesh | undefined, tools: string[] = [];

  const api = {
    draw,
    setObject(o: ObjectSpec, place: Placement) {
      object = o; clear(thing); clear(spot);
      const s = outline(o.shape);
      for (const h of o.holes) { const p = new THREE.Path(); p.absarc(h.x, h.y, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
      const g = new THREE.ExtrudeGeometry(s, { depth: o.height, bevelEnabled: false, curveSegments: 48 });
      const side = o.heatproof ? '#a9b4b0' : '#2c3437';
      thingMesh = new THREE.Mesh(g, [new THREE.MeshStandardMaterial({ color: o.heatproof ? '#eef2f0' : '#3a4448', roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: side, roughness: 0.8 })]);
      thingMesh.castShadow = thingMesh.receiveShadow = true;
      thing.add(thingMesh);
      // The marked spot: where the object was meant to go.
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline(o.shape, 0.6).getPoints(48)), new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 5, gapSize: 3 }));
      ring.computeLineDistances(); ring.position.z = 0.3; spot.add(ring);
      put(spot, place);
      centre = place; aim();
    },
    setPose(p: Pose) { put(thing, p); put(plastic, p); draw(); },
    setFound(p: Pose | undefined) {
      clear(solved);
      if (p) {
        for (const grow of [0.9, 1.5]) {
          const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline(object.shape, grow).getPoints(64)), new THREE.LineBasicMaterial({ color: RED }));
          l.position.z = object.height + 0.2; solved.add(l);
        }
        put(solved, p);
      }
      draw();
    },
    clearTouches() { clear(marks); draw(); },
    addTouch(t: Touch, at: Point, z: number) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(t.kind === 'side' ? 1.5 : 1, 16, 12), new THREE.MeshBasicMaterial({ color: t.kind === 'side' ? RED : '#1f6fd0' }));
      dot.position.set(at.x, at.y, z); marks.add(dot);
    },
    moveHead(p: Point | undefined, z = 0, colour: string = PALE) {
      head.visible = !!p;
      if (p) { head.position.set(p.x, p.y, z); (body.material as THREE.MeshStandardMaterial).color.set(colour); }
      draw();
    },
    /** `pose` is where the printer believes the object is. The plastic hangs on the real object, wherever that is. */
    setPrint(laid: Laid[] | undefined, colours: string[], width: number, z: (p: Point, layer: number) => number) {
      clear(plastic); ends = []; strip = undefined; tools = colours;
      if (laid) { const r = ribbons(laid, colours, width, z); strip = r.mesh; ends = r.ends; plastic.add(r.mesh); }
      draw();
    },
    /** Shows the first part of the print, 0 to 1, with the head at the end of it. */
    playPrint(part: number, pose: Pose) {
      if (!strip) return;
      const n = Math.round(part * ends.length);
      strip.geometry.setDrawRange(0, n * 6);
      const e = ends[Math.max(0, n - 1)]!;
      if (part < 1) api.moveHead(toBed(pose, e.p), e.z, tools[e.tool]); else api.moveHead(undefined);
    },
  };

  // Dragging the object moves it. Dragging the mat turns the view.
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();
  let grip: Point | undefined, onMove: (p: Point) => void = () => {};
  const cast = (e: PointerEvent) => {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), camera);
  };
  canvas.addEventListener('pointerdown', (e) => {
    cast(e);
    const h = thingMesh && ray.intersectObject(thingMesh)[0];
    if (!h) return;
    plane.constant = -h.point.z; grip = { x: h.point.x - thing.position.x, y: h.point.y - thing.position.y };
    orbit.enabled = false; canvas.setPointerCapture(e.pointerId);
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    cast(e);
    if (!grip) { canvas.style.cursor = thingMesh && ray.intersectObject(thingMesh)[0] ? 'move' : 'grab'; return; }
    if (ray.ray.intersectPlane(plane, hit)) onMove({ x: hit.x - grip.x, y: hit.y - grip.y });
  });
  const release = () => { grip = undefined; orbit.enabled = true; };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);

  return { ...api, onDrag: (f: (p: Point) => void) => { onMove = f; } };
}
