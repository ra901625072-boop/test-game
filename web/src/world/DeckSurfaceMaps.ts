import * as THREE from 'three';

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 3): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * valueNoise(x * freq, y * freq);
    freq *= 2.05;
    amp *= 0.5;
  }
  return v;
}

function periodicNoise(x: number, y: number, period: number): number {
  const ix = ((Math.floor(x) % period) + period) % period;
  const iy = ((Math.floor(y) % period) + period) % period;
  const nx = (ix + 1) % period;
  const ny = (iy + 1) % period;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(nx, iy);
  const c = hash2(ix, ny);
  const d = hash2(nx, ny);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let p = basePeriod;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u * p + i * 3.17, v * p + i * 7.41, p);
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / Math.max(0.0001, norm);
}

const contactAOCache = new Map<number, THREE.CanvasTexture>();
const softFoamCache = new Map<number, THREE.CanvasTexture>();
const wetConcRoughCache = new Map<number, THREE.DataTexture>();
const wetPlankCache = new Map<
  number,
  { map: THREE.CanvasTexture; normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture }
>();

/** Dispose all cached procedural deck surface maps (call only on full app teardown). */
export function disposeCachedDeckSurfaceMaps(): void {
  for (const t of contactAOCache.values()) t.dispose();
  contactAOCache.clear();
  for (const t of softFoamCache.values()) t.dispose();
  softFoamCache.clear();
  for (const t of wetConcRoughCache.values()) t.dispose();
  wetConcRoughCache.clear();
  for (const m of wetPlankCache.values()) {
    m.map.dispose();
    m.normalMap.dispose();
    m.roughnessMap.dispose();
  }
  wetPlankCache.clear();
}

/** Shared soft radial contact AO shadow texture (no sharp circle/box edges). Cached per size. */
export function createContactAOTexture(size = 128): THREE.CanvasTexture {
  const hit = contactAOCache.get(size);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0.0, 'rgba(4, 8, 9, 0.72)');
  grad.addColorStop(0.45, 'rgba(4, 8, 9, 0.42)');
  grad.addColorStop(0.78, 'rgba(4, 8, 9, 0.14)');
  grad.addColorStop(1.0, 'rgba(4, 8, 9, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  contactAOCache.set(size, tex);
  return tex;
}

/** Seamless rain-soaked weathered wooden plank PBR maps (albedo sRGB, normal & roughness Linear). Cached per size. */
export function createWetPlankMaps(size = 256): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const hit = wetPlankCache.get(size);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const height = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  const plankCount = 6;
  const plankH = size / plankCount;

  ctx.fillStyle = '#3b2b1e';
  ctx.fillRect(0, 0, size, size);

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const tone = 0.72 + hash2(p, 1.3) * 0.52;
    ctx.fillStyle = `rgb(${Math.round(80 * tone)},${Math.round(60 * tone)},${Math.round(42 * tone)})`;
    ctx.fillRect(0, y0 + 2, size, plankH - 4);
    const streaks = Math.max(48, Math.round(size * 0.28));
    for (let s = 0; s < streaks; s++) {
      const gy = y0 + 3 + hash2(p * 100 + s, 2.7) * (plankH - 6);
      const shade = hash2(p * 100 + s, 4.1);
      ctx.fillStyle = shade > 0.5
        ? `rgba(128, 96, 66, ${0.08 + shade * 0.14})`
        : `rgba(26, 18, 12, ${0.12 + (1 - shade) * 0.24})`;
      ctx.fillRect(0, gy, size, 1 + hash2(s, p) * 1.8);
    }
    const jointX = ((p * 193 + 90) % Math.max(16, size - 40)) + 20;
    ctx.fillStyle = '#18100a';
    ctx.fillRect(jointX, y0, 3, plankH);
    ctx.fillStyle = '#241c15';
    for (const bx of [jointX - 10, jointX + 12]) {
      ctx.beginPath();
      ctx.arc(bx, y0 + plankH * 0.26, 2.2, 0, Math.PI * 2);
      ctx.arc(bx, y0 + plankH * 0.74, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const pPos = (y % plankH) / plankH;
    const seamDist = Math.min(pPos, 1 - pPos);
    const seamDip = seamDist < 0.045 ? seamDist / 0.045 : 1.0;
    const pIdx = Math.floor(y / plankH);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const grain = fbm(u * 6.0, v * 46.0 + pIdx * 3.1, 3);
      const puddleN = periodicFbm(u, v, 3, 3);
      const puddle = Math.max(0, Math.min(1, (puddleN - 0.44) / 0.24));
      height[y * size + x] = (0.35 + grain * 0.35 + (pIdx % 2) * 0.05) * seamDip - puddle * 0.14;
      const rVal = seamDist < 0.045 ? 0.88 : THREE.MathUtils.lerp(0.42 + (1 - grain) * 0.30, 0.07, puddle);
      const ri = Math.round(rVal * 255);
      const idx = (y * size + x) * 4;
      rough[idx] = ri;
      rough[idx + 1] = ri;
      rough[idx + 2] = ri;
      rough[idx + 3] = 255;
    }
  }

  const nData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x - 1 + size) % size)];
      const r = height[y * size + ((x + 1) % size)];
      const u = height[((y - 1 + size) % size) * size + x];
      const d = height[((y + 1) % size) * size + x];
      const nx = (l - r) * 5.2;
      const ny = (u - d) * 5.2;
      const len = Math.hypot(nx, ny, 1.0) || 1;
      const idx = (y * size + x) * 4;
      nData[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round(((1.0 / len) * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  const normalMap = new THREE.DataTexture(nData, size, size, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.needsUpdate = true;
  const roughnessMap = new THREE.DataTexture(rough, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;
  const bundle = { map, normalMap, roughnessMap };
  wetPlankCache.set(size, bundle);
  return bundle;
}

/** Procedural Linear puddle mask + roughness breakup for rain-slicked concrete launch decks. Cached per size. */
export function createWetConcreteRoughnessMap(size = 256): THREE.DataTexture {
  const hit = wetConcRoughCache.get(size);
  if (hit) return hit;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pN = periodicFbm(u, v, 3, 4);
      const puddle = Math.max(0, Math.min(1, (pN - 0.42) / 0.22));
      const grain = periodicFbm(u, v, 16, 2);
      const rVal = THREE.MathUtils.lerp(0.58 + (grain - 0.5) * 0.24, 0.06, puddle);
      const ri = Math.round(rVal * 255);
      const idx = (y * size + x) * 4;
      data[idx] = ri;
      data[idx + 1] = ri;
      data[idx + 2] = ri;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  wetConcRoughCache.set(size, tex);
  return tex;
}

/** Soft organic radial foam texture (retained for reusable wet deck/shoreline effects). Cached per size. */
export function createSoftFoamTexture(size = 128): THREE.CanvasTexture {
  const hit = softFoamCache.get(size);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  for (let i = 0; i < 8; i++) {
    const ox = (hash2(i, 1.3) - 0.5) * size * 0.24;
    const oy = (hash2(i, 3.7) - 0.5) * size * 0.24;
    const rad = size * (0.28 + hash2(i, 5.1) * 0.14);
    const g = ctx.createRadialGradient(half + ox, half + oy, 2, half + ox, half + oy, rad);
    g.addColorStop(0.0, 'rgba(225, 240, 238, 0.40)');
    g.addColorStop(0.55, 'rgba(195, 224, 222, 0.14)');
    g.addColorStop(1.0, 'rgba(195, 224, 222, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  softFoamCache.set(size, tex);
  return tex;
}
