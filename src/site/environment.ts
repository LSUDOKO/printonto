import * as THREE from 'three';

// Six faces, six GGX-filtered levels per face. Baked with the studio rig in materials.ts
// through PMREMGenerator so each visit does not repeat the convolution on the GPU.
const bytes = fetch('/studio-pmrem.bin.gz').then(async response => {
  if (!response.ok || !response.body) throw new Error('Studio texture unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
});

export async function studioEnvironment() {
  const buffer = await bytes;
  let offset = 0;
  const faces = Array.from({ length: 6 }, () => {
    const levels = Array.from({ length: 6 }, (_, level) => {
      const size = 256 >> level, length = size * size * 4;
      const data = new Uint16Array(buffer, offset, length); offset += length * 2;
      return { width: size, height: size, data };
    });
    return { width: 256, height: 256, mipmaps: levels };
  });
  const texture = new THREE.CompressedCubeTexture(faces, undefined, THREE.HalfFloatType);
  texture.isPMREMTexture = true;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
