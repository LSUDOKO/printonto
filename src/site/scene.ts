import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { toBed, type ObjectSpec, type Placement, type Point, type Pose } from '../core/object.ts';
import type { Laid } from '../core/print.ts';
import type { Touch } from '../core/touches.ts';
import { bedTexture, gantry, outline, stoneTexture, toolHead } from './materials.ts';

const RED = '#FF5A3C';
const still = matchMedia('(prefers-reduced-motion: reduce)');
export type Scene = ReturnType<typeof createScene>;

export function createScene(canvas: HTMLCanvasElement, detail = false) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(detail ? 1 : Math.min(devicePixelRatio, 1.25));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');
  scene.fog = new THREE.Fog('#000000', 540, 900);
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 2000);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas);
  Object.assign(orbit, { maxPolarAngle: 1.4, minPolarAngle: 0.2, minDistance: 120, maxDistance: 900, enablePan: false, enableDamping: true, enableZoom: false });
  // Reflections only with a graphics card: without one, compiling their shaders takes half a minute.
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  const fast = !detail && !!info && !/swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
  if (fast) {
    const maker = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    scene.environment = maker.fromScene(room, 0.03).texture; scene.environmentIntensity = 0.32; scene.environmentRotation.x = Math.PI / 2;
    room.dispose(); maker.dispose();
  }
  scene.add(new THREE.HemisphereLight('#ffffff', '#8d939f', fast ? 0.75 : 1.15));
  const sun = new THREE.DirectionalLight('#ffffff', fast ? 1.25 : 1.5);
  sun.position.set(40, 60, 290); sun.target.position.set(150, 145, 0); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(fast ? 4096 : 1024); sun.shadow.normalBias = 0.04; sun.shadow.bias = -0.0001; sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 650 });
  scene.add(sun, sun.target);
  const lamp = new THREE.PointLight('#f4f7ff', 0.5, 0, 0);
  lamp.position.set(215, 400, 190); scene.add(lamp);

  const bedMap = bedTexture(() => draw()), stone = stoneTexture();
  const bed = new THREE.Mesh(new THREE.ExtrudeGeometry(outline({ kind: 'rectangle', width: 270, depth: 270, corner: 6 }, -0.5), {
    depth: 1.5, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 3, curveSegments: 8,
  }), [new THREE.MeshStandardMaterial({ color: '#ffffff', map: bedMap, roughness: 0.5 }),
    new THREE.MeshStandardMaterial({ color: '#8b929d', roughness: 0.4 })]);
  // Extrude UVs are in millimetres. The sheet is centred at the origin before placement.
  const uv = bed.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 135) / 270, (uv.getY(i) + 135) / 270);
  bed.position.set(135, 135, -2); bed.receiveShadow = true; scene.add(bed);

  const spot = new THREE.Group(), thing = new THREE.Group(), marks = new THREE.Group();
  const solved = new THREE.Group(), plastic = new THREE.Group();
  scene.add(spot, thing, marks, solved, plastic);
  const { head, band } = toolHead(); head.visible = false; scene.add(head);
  // Four heads wait at the back, as on the U1. The one in use leaves its place empty.
  const parked = [0, 1, 2, 3].map((i) => { const t = toolHead(); t.head.position.set(57 + i * 52, 292, 6); scene.add(t.head); return t; });
  const { beam, frame: rails } = gantry(); scene.add(beam, rails);
  // They would stand behind the page's title, so only the free camera shows them all.
  let whole = false;
  const showHeads = (tool?: number) => { parked.forEach((t, i) => { t.head.visible = whole && i !== tool; }); rails.visible = whole; beam.visible = whole || tool !== undefined; };
  showHeads();
  let object: ObjectSpec, place: Placement, found: Pose | undefined;
  let frame = 0, disposed = false, thingMesh: THREE.Mesh | undefined;
  let inUse: number | undefined;
  let headMotion: { from: THREE.Vector3; to: THREE.Vector3; start: number } | undefined;
  let outlineStart = 0, outlineLine: THREE.Line | undefined;
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.classList.add('dimensions'); overlay.setAttribute('aria-hidden', 'true');
  canvas.after(overlay);
  const project = (p: Point, z = object.height) => {
    const v = new THREE.Vector3(p.x, p.y, z).project(camera);
    return { x: (v.x + 1) * canvas.clientWidth / 2, y: (1 - v.y) * canvas.clientHeight / 2 };
  };
  const local = (x: number, y: number) => project(toBed(found!, { x, y }), object.height + 0.5);
  function dimensions() {
    if (!found) { overlay.replaceChildren(); return; }
    const s = object.shape, w = s.kind === 'circle' ? s.diameter : s.width, d = s.kind === 'circle' ? s.diameter : s.depth;
    const a = local(-w / 2, -d / 2 - 9), b = local(w / 2, -d / 2 - 9);
    const aa = local(-w / 2, -d / 2), bb = local(w / 2, -d / 2);
    const mid = local(-w / 2 - 8, 0);
    const tool = head.visible ? project(head.position, head.position.z + 32) : undefined;
    const end = { x: Math.max(160, Math.min(mid.x - 35, tool ? tool.x - 65 : Infinity)), y: mid.y - 25 };
    const distance = Math.hypot(found.x - place.x, found.y - place.y).toFixed(2);
    const size = s.kind === 'circle' ? `Ø ${w.toFixed(1)} mm` : `${w.toFixed(1)} × ${d.toFixed(1)} mm`;
    const mobile = canvas.clientWidth <= 760;
    const foot = Math.max(a.y, b.y);
    overlay.innerHTML = `<path d="M${aa.x},${aa.y}L${a.x},${a.y + 7}M${bb.x},${bb.y}L${b.x},${b.y + 7}M${a.x},${a.y}L${b.x},${b.y}"/>
      <path class="tick" d="M${a.x - 3},${a.y - 5}l6,10M${b.x - 3},${b.y - 5}l6,10"/>
      <text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 + 21}" text-anchor="middle">${size}</text>
      ${mobile ? `<text x="${(a.x + b.x) / 2}" y="${foot + 44}" text-anchor="middle">${s.kind === 'circle' ? 'Round object' : `${found.deg.toFixed(2)}° turned`} / ${distance} mm off the mark</text>` : `<path d="M${mid.x},${mid.y}L${end.x},${end.y}h-90"/><circle cx="${mid.x}" cy="${mid.y}" r="2"/>
      <text x="${end.x - 5}" y="${end.y - 10}" text-anchor="end">${s.kind === 'circle' ? 'Round object' : `${found.deg.toFixed(2)}° turned`}</text>
      <text x="${end.x - 5}" y="${end.y + 20}" text-anchor="end">${distance} mm off the mark</text>`}`;
  }
  const render = () => {
    frame = 0;
    if (disposed) return;
    let moving = orbit.update();
    if (headMotion) {
      const t = Math.min(1, (performance.now() - headMotion.start) / 36);
      head.position.lerpVectors(headMotion.from, headMotion.to, t * t * (3 - 2 * t));
      if (t === 1) headMotion = undefined; else moving = true;
    }
    beam.position.set(0, head.visible ? head.position.y : 276, head.visible ? head.position.z : 6);
    if (outlineLine && !still.matches) {
      const t = Math.min(1, (performance.now() - outlineStart) / 650);
      outlineLine.geometry.setDrawRange(0, Math.ceil(t * outlineLine.geometry.getAttribute('position').count));
      if (t < 1) moving = true;
    }
    renderer.render(scene, camera); dimensions();
    if (moving) draw();
  };
  const draw = () => { if (!frame && !disposed) frame = requestAnimationFrame(render); };
  orbit.addEventListener('change', draw);
  const ready = Promise.resolve();
  const clear = (g: THREE.Group) => {
    g.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
      o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose();
    } }); g.clear();
  };
  const put = (g: THREE.Group, p: Pose) => { g.position.set(p.x, p.y, 0); g.rotation.z = p.deg * Math.PI / 180; };
  let centre: Point = { x: 160, y: 150 };
  function aim() {
    const w = canvas.clientWidth, h = canvas.clientHeight, wide = w > 760;
    const distance = detail ? 215 : wide ? 355 : 390;
    orbit.target.set(centre.x, centre.y, 1);
    camera.position.set(centre.x + 20, centre.y - distance * 0.78, distance * 0.72);
    const x = detail ? w / 2 : wide ? (w - 412) / 2 + 54 : w / 2;
    const y = detail ? h * 0.5 : wide ? h * 0.56 : h * 0.64;
    camera.setViewOffset(w, h, w / 2 - x, h / 2 - y, w, h);
    orbit.update(); draw();
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(detail ? 1 : Math.min(devicePixelRatio, 1.25, 2560 / w));
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); aim();
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas);

  /** Five vertices across each low bead, with normals following its rounded crown. */
  function ribbons(laid: Laid[], colours: string[], width: number, z: (p: Point, layer: number) => number) {
    const count = laid.reduce((s, l) => s + l.line.length - 1, 0), verts = 10, indices = 24;
    const pos = new Float32Array(count * verts * 3), normals = new Float32Array(pos.length), col = new Float32Array(pos.length);
    const index = new Uint32Array(count * indices), ends: { p: Point; z: number; tool: number }[] = [];
    const colour = new THREE.Color();
    let k = 0;
    for (const { tool, layer, line } of laid) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      colour.set(colours[tool]!);
      for (let side = 0; side < 2; side++) for (let v = 0; v < 5; v++) {
        const p = side ? b : a, angle = v * Math.PI / 4;
        const offset = Math.cos(angle) * width * 0.51, j = (k * verts + side * 5 + v) * 3;
        pos.set([p.x + nx * offset, p.y + ny * offset, z(p, layer) + Math.sin(angle) * 0.16], j);
        normals.set([nx * Math.cos(angle), ny * Math.cos(angle), Math.sin(angle)], j);
        colour.toArray(col, j);
      }
      for (let v = 0; v < 4; v++) {
        const base = k * verts + v;
        index.set([base, base + 1, base + 5, base + 5, base + 1, base + 6], k * indices + v * 6);
      }
      ends.push({ p: b, z: z(b, layer) + 0.16, tool }); k++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(index, 1));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0, side: THREE.DoubleSide });
    // A little colour-matched fill keeps the narrow rib flanks from going muddy.
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 0.12;');
    };
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = false; mesh.frustumCulled = false;
    return { mesh, ends };
  }
  let ends: { p: Point; z: number; tool: number }[] = [], strip: THREE.Mesh | undefined, tools: string[] = [];
  const api = {
    draw, ready,
    snapshot() { renderer.render(scene, camera); return canvas.toDataURL('image/webp'); },
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); orbit.dispose(); overlay.remove();
      for (const g of [spot, thing, marks, solved, plastic, head, beam, rails, ...parked.map((t) => t.head)]) clear(g);
      scene.environment?.dispose();
      bed.geometry.dispose(); for (const m of bed.material) m.dispose(); bedMap.dispose();
      stone.dispose(); renderer.dispose();
    },
    setObject(o: ObjectSpec, intended: Placement) {
      object = o; place = intended; clear(thing); clear(spot);
      // The bevel extends outwards and below zero. Inset its path and lift its base by b.
      const b = Math.min(0.65, o.height / 5), s = outline(o.shape, -b);
      for (const h of o.holes) { const p = new THREE.Path(); p.absarc(h.x, h.y, h.r + b, 0, Math.PI * 2, true); s.holes.push(p); }
      const g = new THREE.ExtrudeGeometry(s, { depth: o.height - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 48 });
      g.computeBoundingBox();
      const bounds = g.boundingBox!.getSize(new THREE.Vector3());
      const width = o.shape.kind === 'circle' ? o.shape.diameter : o.shape.width;
      const depth = o.shape.kind === 'circle' ? o.shape.diameter : o.shape.depth;
      g.scale(width / bounds.x, depth / bounds.y, 1);
      const objectUV = g.getAttribute('uv');
      for (let i = 0; i < objectUV.count; i++) objectUV.setXY(i, (objectUV.getX(i) + width / 2) / width, (objectUV.getY(i) + depth / 2) / depth);
      const coaster = o.shape.kind === 'circle';
      const top = new THREE.MeshStandardMaterial({ color: coaster ? '#eeebe2' : o.heatproof ? (fast ? '#dedcd6' : '#f4f4f0') : '#3d5068', map: coaster ? stone : null, roughness: coaster ? 0.8 : fast && o.heatproof ? 0.16 : 0.34 });
      const side = new THREE.MeshStandardMaterial({ color: o.heatproof ? '#e6e6e0' : '#63778c', roughness: 0.45 });
      thingMesh = new THREE.Mesh(g, [top, side]); thingMesh.position.z = b;
      thingMesh.castShadow = thingMesh.receiveShadow = true; thing.add(thingMesh);
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline(o.shape, 0.8).getPoints(48)), new THREE.LineDashedMaterial({ color: '#b1b5be', dashSize: 3, gapSize: 2 }));
      ring.computeLineDistances(); ring.position.z = 0.2; spot.add(ring); put(spot, place);
      centre = place; aim();
    },
    /** Puts the camera `far` mm from a point, `turn` and `up` in degrees. `side` and `drop` move the picture, as a share of its size. For scripts/film.ts. */
    look(x: number, y: number, z: number, turn: number, up: number, far: number, side = 0, drop = 0) {
      const w = canvas.clientWidth, h = canvas.clientHeight, a = turn * Math.PI / 180, e = up * Math.PI / 180;
      whole = true; showHeads(inUse); orbit.minDistance = 10; orbit.enableDamping = false; orbit.maxPolarAngle = 1.55;
      orbit.target.set(x, y, z); camera.position.set(x + far * Math.cos(e) * Math.sin(a), y - far * Math.cos(e) * Math.cos(a), z + far * Math.sin(e));
      camera.setViewOffset(w, h, -side * w, -drop * h, w, h); orbit.update(); draw();
    },
    setPose(p: Pose) { put(thing, p); put(plastic, p); draw(); },
    setFound(p: Pose | undefined) {
      clear(solved); outlineLine = undefined; found = p;
      if (p) {
        const points = outline(object.shape, 1).getPoints(96);
        outlineLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: RED }));
        outlineLine.position.z = object.height + 0.3; solved.add(outlineLine); put(solved, p); outlineStart = performance.now();
      }
      draw();
    },
    clearTouches() { clear(marks); draw(); },
    addTouch(_t: Touch, at: Point, z: number) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.15, 6, 24), new THREE.MeshBasicMaterial({ color: '#8b9098' }));
      ring.position.set(at.x, at.y, z + 0.2); marks.add(ring); draw();
    },
    moveHead(p: Point | undefined, z = 0, colour = '#f2f3f4', tool = 0) {
      if (p) {
        const target = new THREE.Vector3(p.x, p.y, z);
        if (head.visible && !still.matches) headMotion = { from: head.position.clone(), to: target, start: performance.now() };
        else { head.position.copy(target); headMotion = undefined; }
        band.color.set(colour); band.emissive.set(colour);
      } else headMotion = undefined;
      head.visible = !!p; inUse = p ? tool : undefined; showHeads(inUse); draw();
    },
    setPrint(laid: Laid[] | undefined, colours: string[], width: number, z: (p: Point, layer: number) => number) {
      clear(plastic); ends = []; strip = undefined; tools = colours;
      parked.forEach((t, i) => { const c = colours[i] ?? '#f2f3f4'; t.band.color.set(c); t.band.emissive.set(c); });
      if (laid) { const r = ribbons(laid, colours, width, z); strip = r.mesh; ends = r.ends; plastic.add(r.mesh); }
      draw();
    },
    playPrint(part: number, pose: Pose) {
      if (!strip || !ends.length) return;
      const n = Math.round(part * ends.length); strip.geometry.setDrawRange(0, n * 24);
      const e = ends[Math.max(0, n - 1)]!;
      if (part < 1) api.moveHead(toBed(pose, e.p), e.z, tools[e.tool], e.tool); else api.moveHead(undefined);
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

  resize();
  return { ...api, onDrag: (f: (p: Point) => void) => { onMove = f; } };
}
