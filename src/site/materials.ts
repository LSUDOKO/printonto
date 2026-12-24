import * as THREE from 'three';
import type { Shape } from '../core/object.ts';

export function outline(shape: Shape, grow = 0): THREE.Shape {
  const s = new THREE.Shape();
  if (shape.kind === 'circle') {
    s.absarc(0, 0, shape.diameter / 2 + grow, 0, Math.PI * 2, false);
    return s;
  }
  const w = shape.width / 2 + grow, d = shape.depth / 2 + grow;
  const r = Math.max(0.01, Math.min(shape.corner + grow, w, d));
  s.moveTo(-w + r, -d);
  s.lineTo(w - r, -d); s.absarc(w - r, -d + r, r, -Math.PI / 2, 0, false);
  s.lineTo(w, d - r); s.absarc(w - r, d - r, r, 0, Math.PI / 2, false);
  s.lineTo(-w + r, d); s.absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w, -d + r); s.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export function bedTexture(onChange: () => void) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  const image = g.createImageData(c.width, c.height);
  let seed = 27;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const n = 43 + ((seed >>> 24) / 255) * 7;
    image.data[i] = n; image.data[i + 1] = n + 1; image.data[i + 2] = n + 3; image.data[i + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  const pool = g.createRadialGradient(600, 480, 40, 600, 480, 600);
  pool.addColorStop(0, '#ffffff12'); pool.addColorStop(1, '#ffffff00');
  g.fillStyle = pool; g.fillRect(0, 0, c.width, c.height);
  const k = c.width / 270;
  for (let i = 10; i < 270; i += 10) {
    g.strokeStyle = i % 50 ? '#ffffff13' : '#ffffff28';
    g.lineWidth = i % 50 ? 0.7 : 1.1;
    g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, c.height);
    g.moveTo(0, c.height - i * k); g.lineTo(c.width, c.height - i * k); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  void document.fonts.ready.then(() => {
    g.fillStyle = '#92969e'; g.font = `400 ${3.1 * k}px "Outfit Variable", sans-serif`;
    for (let i = 50; i <= 250; i += 50) {
      g.fillText(String(i), i * k + 7, c.height - 11);
      g.fillText(String(i), 12, c.height - i * k - 7);
    }
    t.needsUpdate = true; onChange();
  });
  return t;
}

export function toolHead() {
  const head = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: '#d5aa58', emissive: '#9b6424', emissiveIntensity: 0.18, metalness: 0.1, roughness: 0.3 });
  const alloy = new THREE.MeshStandardMaterial({ color: '#a8abb1', metalness: 0.1, roughness: 0.35 });
  const shell = new THREE.MeshStandardMaterial({ color: '#4a5464', metalness: 0.1, roughness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: '#090a0c', roughness: 0.55 });
  const band = new THREE.MeshStandardMaterial({ color: '#f2f3f4', emissive: '#f2f3f4', emissiveIntensity: 0.25, metalness: 0.1, roughness: 0.28 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.castShadow = true; head.add(m); return m;
  };
  const nozzle = add(new THREE.CylinderGeometry(3.2, 0.45, 4, 24), brass, 0, 0, 2);
  nozzle.rotation.x = Math.PI / 2;
  const neck = add(new THREE.CylinderGeometry(3, 3, 3, 6), brass, 0, 0, 5);
  neck.rotation.x = Math.PI / 2;
  add(new THREE.BoxGeometry(11, 10, 5), alloy, 0, 0, 8);
  const body = new THREE.ExtrudeGeometry(outline({ kind: 'rectangle', width: 21, depth: 18, corner: 3 }), { depth: 20, bevelEnabled: true, bevelSize: 0.7, bevelThickness: 0.7, bevelSegments: 3, steps: 1 });
  add(body, shell, 0, 4, 18);
  add(new THREE.BoxGeometry(23, 20.5, 4), band, 0, 4, 21);
  const fan = add(new THREE.CylinderGeometry(7, 7, 1.5, 32), dark, 0, -5.6, 29);
  fan.rotation.x = 0;
  const rim = add(new THREE.TorusGeometry(7, 0.5, 6, 32), alloy, 0, -6.5, 29);
  rim.rotation.x = Math.PI / 2;
  for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(11, 0.5, 0.55), shell, 0, -6.8, 29 + i * 2);
  add(new THREE.SphereGeometry(1.8, 12, 8), alloy, 0, -6.7, 29);
  // Heat sink fins, and the filament going in at the top through its guide tube.
  for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(12, 11, 0.7), alloy, 0, 1, 11.4 + i * 1.35);
  const way = new THREE.CatmullRomCurve3([[0, 3, 40], [0, 4, 58], [0, 14, 78], [0, 34, 92], [0, 60, 98]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  add(new THREE.TubeGeometry(way, 32, 1.1, 10), band, 0, 0, 0);
  add(new THREE.CylinderGeometry(2.6, 3.2, 5, 20), dark, 0, 3, 41).rotation.x = Math.PI / 2;
  head.scale.setScalar(0.9);
  return { head, band };
}

/** The rails that carry the head. The beam follows it, the frame stands still. */
export function gantry() {
  const beam = new THREE.Group(), frame = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: '#c3c7cd', metalness: 0.55, roughness: 0.24 });
  const black = new THREE.MeshStandardMaterial({ color: '#23272e', roughness: 0.45 });
  const add = (to: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; to.add(o); return o;
  };
  for (const z of [24, 36]) add(beam, new THREE.CylinderGeometry(1.7, 1.7, 302, 16), steel, 135, 17, z).rotation.z = Math.PI / 2;
  for (const x of [-15, 285]) {
    add(beam, new THREE.BoxGeometry(14, 22, 24), black, x, 17, 30);
    add(frame, new THREE.CylinderGeometry(2.4, 2.4, 350, 16), steel, x, 145, 38);
  }
  add(frame, new THREE.BoxGeometry(316, 12, 16), black, 135, 322, 30);
  return { beam, frame };
}

/** Fine mineral grain for the stone coaster, generated locally. */
export function stoneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!, data = g.createImageData(256, 256);
  let seed = 71;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const n = 220 + (seed >>> 24) / 255 * 26;
    data.data[i] = n; data.data[i + 1] = n; data.data[i + 2] = n; data.data[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  for (let i = 0; i < 9; i++) {
    g.beginPath(); g.moveTo(-20, i * 35);
    g.bezierCurveTo(80, i * 35 - 35, 130, i * 35 + 35, 280, i * 35 - 10);
    g.strokeStyle = '#a49e9130'; g.lineWidth = 1 + i % 3; g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
