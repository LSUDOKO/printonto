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

/** Four broad studio panels, captured once. No room geometry or light simulation in the capture. */
export function environment(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer), rig = new THREE.Scene();
  rig.background = new THREE.Color('#191a1c');
  for (const [x, y, z, w, h, brightness] of [
    [0, 7, 5, 12, 8, 3], [-8, 0, 4, 6, 10, 2], [8, -6, 3, 4, 9, 2], [0, 0, 10, 9, 9, 2],
  ] as const) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(brightness, brightness, brightness) }));
    panel.position.set(x, y, z); panel.lookAt(0, 0, 0); rig.add(panel);
  }
  const target = pmrem.fromScene(rig, 0.04, 0.1, 30, { size: 128 });
  rig.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
  pmrem.dispose(); return target;
}

export function bedTexture(onChange: () => void) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  const image = g.createImageData(c.width, c.height);
  let seed = 27;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const n = 26 + ((seed >>> 24) / 255) * 5;
    image.data[i] = n; image.data[i + 1] = n + 1; image.data[i + 2] = n + 3; image.data[i + 3] = 255;
  }
  g.putImageData(image, 0, 0);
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
  const brass = new THREE.MeshStandardMaterial({ color: '#c99b50', metalness: 0.8, roughness: 0.26 });
  const alloy = new THREE.MeshStandardMaterial({ color: '#a8abb1', metalness: 0.8, roughness: 0.3 });
  const shell = new THREE.MeshStandardMaterial({ color: '#272a31', metalness: 0.25, roughness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: '#090a0c', roughness: 0.55 });
  const band = new THREE.MeshStandardMaterial({ color: '#f2f3f4', metalness: 0.1, roughness: 0.28 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.castShadow = true; head.add(m); return m;
  };
  const nozzle = add(new THREE.CylinderGeometry(3.2, 0.45, 4, 24), brass, 0, 0, 2);
  nozzle.rotation.x = Math.PI / 2;
  const neck = add(new THREE.CylinderGeometry(3, 3, 3, 6), brass, 0, 0, 5);
  neck.rotation.x = Math.PI / 2;
  add(new THREE.BoxGeometry(11, 10, 5), alloy, 0, 0, 8);
  const body = new THREE.ExtrudeGeometry(outline({ kind: 'rectangle', width: 21, depth: 18, corner: 3 }), { depth: 26, bevelEnabled: true, bevelSize: 0.7, bevelThickness: 0.7, bevelSegments: 3, steps: 1 });
  add(body, shell, 0, 0, 14);
  add(new THREE.BoxGeometry(21.5, 18.5, 2), band, 0, 0, 16);
  const fan = add(new THREE.CylinderGeometry(7, 7, 1.5, 32), dark, 0, -9.6, 29);
  fan.rotation.x = 0;
  const rim = add(new THREE.TorusGeometry(7, 0.5, 6, 32), alloy, 0, -10.5, 29);
  rim.rotation.x = Math.PI / 2;
  for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(11, 0.5, 0.55), shell, 0, -10.8, 29 + i * 2);
  add(new THREE.SphereGeometry(1.8, 12, 8), alloy, 0, -10.7, 29);
  head.visible = false;
  return { head, band };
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
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
