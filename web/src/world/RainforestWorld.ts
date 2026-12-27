import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import type { AssetLoader } from './AssetLoader.ts';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshes.ts';

export interface RainforestDeckAnchors {
  launchX1: number;
  launchX2: number;
  launchY: number;
  landingX1: number;
  landingX2: number;
  landingY: number;
  launchSurface: string;
  landingSurface: string;
}

export interface RainforestWorldResult {
  sunDir: THREE.Vector3;
  waterMesh: THREE.Object3D;
  reflectionSkipObjects: THREE.Object3D[];
  puddleSkipObjects: THREE.Object3D[];
  update: (time: number) => void;
  setMirrorPassGuard: (guard: { isReflecting: boolean; skipObjects?: THREE.Object3D[]; puddleSkipObjects?: THREE.Object3D[] }) => void;
  dispose: () => void;
}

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

/** Seamless tileable periodic value noise (guarantees ZERO grid seams across river & textures!). */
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

function periodicFbm(u: number, v: number, basePeriod: number, octaves = 5): number {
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

function fbm(x: number, y: number, octaves = 5): number {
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

/** Sharp eroded ridged-multifractal noise for volcanic peaks, spurs & craggy cliff ridges (never rounded domes!). */
function ridgeFbm(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise(x * freq, y * freq);
    let signal = 1.0 - Math.abs(n * 2.0 - 1.0);
    signal = signal * signal * weight;
    weight = Math.max(0.25, Math.min(1.0, signal * 1.8));
    sum += signal * amp;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum;
}

/**
 * True organic periodic multi-octave FBM water normal map (Linear / NoColorSpace).
 * Eliminates the diagonal sine-wave grid pattern completely!
 */
function createOrganicWaterNormals(size = 256, basePeriod = 6, strength = 4.6): THREE.DataTexture {
  const hMap = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Blend slightly rotated FBM octaves so waves feel organic, never axis-aligned!
      const n1 = periodicFbm(u, v, basePeriod, 5);
      const n2 = periodicFbm(u * 1.0 + 0.37, v * 1.0 + 0.61, basePeriod * 2, 4);
      hMap[y * size + x] = n1 * 0.65 + n2 * 0.35;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = hMap[y * size + ((x - 1 + size) % size)];
      const r = hMap[y * size + ((x + 1) % size)];
      const u = hMap[((y - 1 + size) % size) * size + x];
      const d = hMap[((y + 1) % size) * size + x];
      const nx = (l - r) * strength;
      const ny = (u - d) * strength;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Shared soft radial contact AO shadow texture (no sharp circle/box edges!). */
export function createContactAOTexture(size = 128): THREE.CanvasTexture {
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
  return tex;
}

/** Seamless rain-soaked weathered wooden plank PBR maps (albedo sRGB, normal Linear, roughness Linear). */
export function createWetPlankMaps(size = 512): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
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
    for (let s = 0; s < 140; s++) {
      const gy = y0 + 3 + hash2(p * 100 + s, 2.7) * (plankH - 6);
      const shade = hash2(p * 100 + s, 4.1);
      ctx.fillStyle = shade > 0.5
        ? `rgba(128, 96, 66, ${0.08 + shade * 0.14})`
        : `rgba(26, 18, 12, ${0.12 + (1 - shade) * 0.24})`;
      ctx.fillRect(0, gy, size, 1 + hash2(s, p) * 2.2);
    }
    const jointX = ((p * 193 + 90) % (size - 80)) + 40;
    ctx.fillStyle = 'rgba(14, 10, 8, 0.92)';
    ctx.fillRect(jointX - 1.5, y0, 3, plankH);
    for (const nx of [jointX - 12, jointX + 12]) {
      for (const ny of [y0 + plankH * 0.28, y0 + plankH * 0.72]) {
        ctx.fillStyle = '#1b1a18';
        ctx.beginPath();
        ctx.arc(nx, ny, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(12, 10, 8, 0.95)';
    ctx.fillRect(0, y0, size, 3.5);
    ctx.fillStyle = 'rgba(28, 52, 22, 0.24)';
    ctx.fillRect(0, y0 + 3, size, 5);
  }

  for (let y = 0; y < size; y++) {
    const pIdx = Math.floor(y / plankH);
    const localY = (y % plankH) / plankH;
    const seamDist = Math.min(localY, 1 - localY);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const grain = fbm(u * 6.0, v * 46.0 + pIdx * 3.1, 3);
      const puddleN = fbm(u * 3.2 + 1.4, v * 3.2 + 0.8, 4);
      const puddle = Math.max(0, Math.min(1, (puddleN - 0.44) * 3.8));
      const seamDip = seamDist < 0.045 ? seamDist / 0.045 : 1.0;
      height[y * size + x] = (0.35 + grain * 0.35 + (pIdx % 2) * 0.05) * seamDip - puddle * 0.14;
      const rVal = seamDist < 0.045 ? 0.88 : THREE.MathUtils.lerp(0.42 + (1 - grain) * 0.30, 0.07, puddle);
      const rv = Math.round(Math.max(0, Math.min(1, rVal)) * 255);
      const idx = (y * size + x) * 4;
      rough[idx] = rv;
      rough[idx + 1] = rv;
      rough[idx + 2] = rv;
      rough[idx + 3] = 255;
    }
  }

  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const r = rough[i * 4] / 255;
    const wetDark = r < 0.25 ? 0.58 : r < 0.48 ? 0.78 : 1.0;
    img.data[i * 4] = Math.round(img.data[i * 4] * wetDark);
    img.data[i * 4 + 1] = Math.round(img.data[i * 4 + 1] * wetDark);
    img.data[i * 4 + 2] = Math.round(img.data[i * 4 + 2] * wetDark);
  }
  ctx.putImageData(img, 0, 0);

  const nData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x - 1 + size) % size)];
      const r = height[y * size + ((x + 1) % size)];
      const u = height[((y - 1 + size) % size) * size + x];
      const d = height[((y + 1) % size) * size + x];
      const nx = (l - r) * 5.2;
      const ny = (u - d) * 5.2;
      const len = Math.hypot(nx, ny, 1) || 1;
      const idx = (y * size + x) * 4;
      nData[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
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
  return { map, normalMap, roughnessMap };
}

/** Procedural Linear puddle mask + roughness breakup for rain-slicked concrete launch decks. */
export function createWetConcreteRoughnessMap(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n = periodicFbm(u, v, 4, 4);
      const puddle = Math.max(0, Math.min(1, (n - 0.44) * 3.8));
      const grain = periodicFbm(u, v, 16, 2);
      const rVal = THREE.MathUtils.lerp(0.58 + (grain - 0.5) * 0.24, 0.06, puddle);
      const rv = Math.round(Math.max(0, Math.min(1, rVal)) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = rv;
      data[idx + 1] = rv;
      data[idx + 2] = rv;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Realistic organic fibrous rainforest bark texture with wet moss patches. */
function createBarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#241d15';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 640; i++) {
    const x = hash2(i, 1.7) * 256;
    const y = hash2(i, 2.3) * 512;
    const h = 14 + hash2(i, 3.1) * 72;
    const w = 1.5 + hash2(i, 4.9) * 5.0;
    const tone = hash2(i, 5.5);
    ctx.fillStyle = tone > 0.65
      ? 'rgba(44, 78, 30, 0.44)'
      : `rgba(${Math.round(30 + tone * 42)}, ${Math.round(23 + tone * 32)}, ${Math.round(16 + tone * 20)}, 0.72)`;
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Airy botanical compound leaf-branch spray texture!
 * Genuine open negative space BETWEEN twigs & individual pointed leaves so sky & god rays filter through!
 */
function createBotanicalLeafSprayTexture(variant: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Delicate forked twig skeleton
  ctx.strokeStyle = '#241c13';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  const branchTips: Array<[number, number, number]> = [];
  const mainCount = variant === 0 ? 5 : 4;
  for (let b = 0; b < mainCount; b++) {
    const spread = (b / Math.max(1, mainCount - 1) - 0.5) * 1.9 + (hash2(b + variant * 11, 2.2) - 0.5) * 0.25;
    const len = 180 + hash2(b + variant * 7, 3.3) * 140;
    const sx = 256;
    const sy = 450;
    const ex = sx + Math.sin(spread) * len;
    const ey = sy - Math.cos(spread * 0.72) * len;
    const cx = sx + Math.sin(spread * 0.6) * len * 0.52;
    const cy = sy - Math.cos(spread * 0.5) * len * 0.58;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();

    // Sample points along each twig to grow distinct pointed individual leaves
    const steps = variant === 0 ? 7 : 6;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const omt = 1 - t;
      const px = omt * omt * sx + 2 * omt * t * cx + t * t * ex;
      const py = omt * omt * sy + 2 * omt * t * cy + t * t * ey;
      branchTips.push([px, py, spread + (s % 2 === 0 ? -0.9 : 0.9)]);
      if (s === steps) branchTips.push([px, py, spread]);
    }
  }

  // Draw crisp pointed tropical leaves radiating naturally off each twig node (plenty of sky gaps!)
  const drawLeaf = (x: number, y: number, ang: number, len: number, wid: number, seed: number) => {
    const lit = Math.max(0, Math.min(1, (420 - y) / 340));
    const colTone = hash2(seed, 5.1);
    let r = 34 + colTone * 22 + lit * 28;
    let g = 74 + colTone * 38 + lit * 42;
    let b = 26 + colTone * 14 + lit * 8;
    if (variant === 1) {
      // Slightly cooler deep emerald species
      r *= 0.78;
      g *= 0.92;
      b *= 1.18;
    } else if (variant === 2) {
      // Warm sunlit olive-gold crown species
      r = Math.min(255, r * 1.28);
      g = Math.min(255, g * 1.12);
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const grad = ctx.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, `rgb(${Math.round(r * 0.58)},${Math.round(g * 0.58)},${Math.round(b * 0.58)})`);
    grad.addColorStop(0.55, `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`);
    grad.addColorStop(1, `rgb(${Math.min(255, Math.round(r * 1.28))},${Math.min(255, Math.round(g * 1.24))},${Math.min(255, Math.round(b * 1.05))})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-wid, -len * 0.30, -wid * 0.85, -len * 0.75, 0, -len);
    ctx.bezierCurveTo(wid * 0.85, -len * 0.75, wid, -len * 0.30, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(${Math.min(255, Math.round(r * 1.35))},${Math.min(255, Math.round(g * 1.35))},${Math.round(b)},0.45)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(0, -len * 0.88);
    ctx.stroke();
    ctx.restore();
  };

  branchTips.forEach(([px, py, ang], idx) => {
    const count = 2 + (idx % 2);
    for (let k = 0; k < count; k++) {
      const a = ang + (k - (count - 1) * 0.5) * 0.65 + (hash2(idx + k * 9, variant + 1) - 0.5) * 0.3;
      const len = 42 + hash2(idx * 3 + k, variant + 3) * 32;
      const wid = len * (variant === 0 ? 0.28 : variant === 1 ? 0.22 : 0.34);
      drawLeaf(px, py, a, len, wid, idx * 7 + k + variant * 13);
    }
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Tropical split banana / elephant-ear paddle leaf texture (Species 3!). */
function createBananaLeafTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);
  const grad = ctx.createLinearGradient(0, 500, 0, 24);
  grad.addColorStop(0, '#1d4414');
  grad.addColorStop(0.5, '#346d22');
  grad.addColorStop(1, '#689c36');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(128, 496);
  ctx.bezierCurveTo(228, 430, 242, 160, 128, 22);
  ctx.bezierCurveTo(14, 160, 28, 430, 128, 496);
  ctx.closePath();
  ctx.fill();

  // Natural wind-split tears across leaf blade!
  ctx.globalCompositeOperation = 'destination-out';
  for (const [yy, side] of [
    [130, 1], [210, -1], [280, 1], [345, -1], [410, 1],
  ] as Array<[number, number]>) {
    ctx.beginPath();
    ctx.moveTo(128 + side * 24, yy);
    ctx.lineTo(128 + side * 120, yy - 18);
    ctx.lineTo(128 + side * 120, yy - 4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(130, 180, 74, 0.7)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 504);
  ctx.lineTo(128, 30);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp alpha-cutout tropical fern frond texture (Species 4!). */
function createFernTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = '#1f3711';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(256, 504);
  ctx.quadraticCurveTo(250, 260, 258, 18);
  ctx.stroke();
  const pairs = 24;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = 474 - t * 438;
    const xBase = 256 - Math.sin(t * Math.PI) * 5;
    const span = Math.sin(Math.pow(t, 0.7) * Math.PI * 0.94) * 204 + (1 - t) * 24;
    const w = 11 + (1 - t) * 10;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(xBase, y, xBase + side * span, y - 34);
      grad.addColorStop(0, '#0f250b');
      grad.addColorStop(0.5, '#254c19');
      grad.addColorStop(1, '#588c31');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(xBase, y + 3);
      ctx.quadraticCurveTo(xBase + side * span * 0.48, y - w * 1.15 - 12 * t, xBase + side * span, y - 30 - 18 * t);
      ctx.quadraticCurveTo(xBase + side * span * 0.52, y + w * 0.42 - 6 * t, xBase, y - 4);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Vibrant crimson-scarlet rainforest bromeliad accent plant. */
function createBromeliadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    const ang = -Math.PI * 0.88 + (i / 7) * Math.PI * 0.76;
    ctx.save();
    ctx.translate(128, 232);
    ctx.rotate(ang + Math.PI * 0.5);
    const g = ctx.createLinearGradient(0, 0, 0, -140);
    g.addColorStop(0, '#183812');
    g.addColorStop(0.65, '#306420');
    g.addColorStop(1, '#58822e');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-12, 0);
    ctx.quadraticCurveTo(-22, -88, 0, -142);
    ctx.quadraticCurveTo(22, -88, 12, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  for (let i = 0; i < 7; i++) {
    const ang = -Math.PI * 0.76 + (i / 6) * Math.PI * 0.52;
    ctx.save();
    ctx.translate(128, 224);
    ctx.rotate(ang + Math.PI * 0.5);
    const g = ctx.createLinearGradient(0, 0, 0, -118);
    g.addColorStop(0, '#45120d');
    g.addColorStop(0.45, '#b6241f');
    g.addColorStop(1, '#e84c35');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.quadraticCurveTo(-16, -70, 0, -124);
    ctx.quadraticCurveTo(16, -70, 8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Graceful feathered palm frond texture (Species 2!). */
function createPalmFrondTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = '#254216';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(256, 508);
  ctx.lineTo(256, 16);
  ctx.stroke();
  for (let i = 0; i < 44; i++) {
    const t = i / 43;
    const y = 480 - t * 448;
    const len = Math.sin(Math.pow(t, 0.62) * Math.PI * 0.96) * 242 + 16;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(256, y, 256 + side * len, y - 40);
      grad.addColorStop(0, '#122c0c');
      grad.addColorStop(0.55, '#27531a');
      grad.addColorStop(1, '#609236');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(256, y + 3);
      ctx.quadraticCurveTo(256 + side * len * 0.55, y - 22 - 14 * t, 256 + side * len, y + 2 + 26 * (1 - t));
      ctx.quadraticCurveTo(256 + side * len * 0.5, y - 6 - 8 * t, 256, y - 4);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Trailing hanging vine / liana ivy strip texture. */
function createVineTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);
  ctx.strokeStyle = '#1d3310';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  for (let y = 0; y <= 512; y += 32) ctx.lineTo(128 + Math.sin(y * 0.025) * 18, y);
  ctx.stroke();
  for (let i = 0; i < 28; i++) {
    const y = 12 + i * 17.5;
    const x = 128 + Math.sin(y * 0.025) * 18;
    const side = i % 2 === 0 ? -1 : 1;
    const sz = 20 + (1 - i / 30) * 18;
    const grad = ctx.createLinearGradient(x, y, x + side * sz * 1.4, y + sz);
    grad.addColorStop(0, '#0f270a');
    grad.addColorStop(1, '#4c822c');
    ctx.fillStyle = grad;
    ctx.save();
    ctx.translate(x + side * 5, y);
    ctx.rotate(side * (0.45 + (i % 3) * 0.2));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(side * sz, -sz * 0.6, side * sz * 1.5, sz * 0.4, side * sz * 0.2, sz * 1.2);
    ctx.bezierCurveTo(-side * sz * 0.35, sz * 0.7, -side * sz * 0.2, -sz * 0.2, 0, 0);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soft billowing cloud-like mist texture for waterfall plunge spray & jungle fog banks. */
function createMistTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const puffs = [
    [128, 128, 112, 0.56],
    [84, 138, 78, 0.40],
    [172, 134, 76, 0.40],
    [116, 94, 70, 0.32],
    [154, 108, 66, 0.30],
  ];
  for (const [px, py, rad, op] of puffs) {
    const grad = ctx.createRadialGradient(px, py, 6, px, py, rad);
    grad.addColorStop(0, `rgba(232,246,244,${op})`);
    grad.addColorStop(0.5, `rgba(196,222,220,${op * 0.48})`);
    grad.addColorStop(1, 'rgba(170,204,198,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft organic radial foam texture for waterfall bases, boulders & piers. */
export function createSoftFoamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  grad.addColorStop(0, 'rgba(232, 248, 248, 0.78)');
  grad.addColorStop(0.28, 'rgba(182, 232, 230, 0.44)');
  grad.addColorStop(0.54, 'rgba(128, 206, 206, 0.16)');
  grad.addColorStop(1, 'rgba(92, 178, 180, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 96; i++) {
    const ang = hash2(i, 2.1) * Math.PI * 2;
    const rad = 18 + hash2(i, 3.7) * 82;
    const sz = 3 + hash2(i, 5.1) * 11;
    ctx.fillStyle = `rgba(244, 252, 250, ${0.14 + hash2(i, 7.3) * 0.28})`;
    ctx.beginPath();
    ctx.ellipse(128 + Math.cos(ang) * rad, 128 + Math.sin(ang) * rad, sz, sz * 0.62, ang, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a gracefully drooping arched frond PlaneGeometry starting at origin. */
function createArchedFrondGeometry(width: number, length: number, archDrop: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, length, 2, 10);
  geo.translate(0, length * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, pos.getY(i) / length));
    const outZ = t * length * 0.92;
    const archY = Math.sin(t * Math.PI * 0.72) * (length * 0.34) - t * t * archDrop;
    const vFold = Math.abs(pos.getX(i)) * 0.14;
    pos.setXYZ(i, pos.getX(i), archY - vFold, outZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a tapered curved organic tree trunk or gnarled root along a CatmullRomCurve3. */
function createTaperedTrunkGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  radiusBase: number,
  radiusTip: number,
  radialSegments = 8,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, pt);
    const flare = t < 0.30 ? Math.pow(1 - t / 0.30, 1.8) * radiusBase * 0.85 : 0;
    const r = THREE.MathUtils.lerp(radiusBase, radiusTip, t) + flare;
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);
      const flute = t < 0.28 ? 1 + Math.sin(v * 5) * 0.22 * (1 - t / 0.28) : 1;
      n.set(cos * N.x + sin * B.x, cos * N.y + sin * B.y, cos * N.z + sin * B.z).normalize();
      positions.push(pt.x + n.x * r * flute, pt.y + n.y * r * flute, pt.z + n.z * r * flute);
      uvs.push(j / radialSegments, t * 2.5);
    }
  }
  const stride = radialSegments + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: injects live vertex-shader wind sway onto foliage materials (zero CPU cost per leaf!).
 */
function injectWindSway(mat: THREE.MeshStandardMaterial, amp: number, speed: number, timeUniform: { value: number }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uWindAmp = { value: amp };
    shader.uniforms.uWindSpeed = { value: speed };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uWindTime;
uniform float uWindAmp;
uniform float uWindSpeed;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float windPhase = position.x * 0.7 + position.y * 0.5;
#ifdef USE_INSTANCING
  windPhase += instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.29;
#endif
float swayMask = smoothstep(0.0, 1.0, uv.y);
transformed.x += sin(uWindTime * uWindSpeed + windPhase) * uWindAmp * swayMask;
transformed.z += cos(uWindTime * uWindSpeed * 0.8 + windPhase * 1.3) * uWindAmp * 0.55 * swayMask;`);
  };
  mat.customProgramCacheKey = () => `rf_wind_${amp.toFixed(3)}_${speed.toFixed(2)}`;
}

export function buildRainforestWorld(
  envGroup: THREE.Group,
  loader: AssetLoader,
  groundY: number,
  anchors: RainforestDeckAnchors,
  isMobile = false,
): RainforestWorldResult {
  const sunDir = new THREE.Vector3(0.56, 0.42, -0.71).normalize();
  const root = new THREE.Group();
  root.name = 'RainforestWorldRoot';
  envGroup.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const animatedShaders: Array<THREE.ShaderMaterial> = [];
  const windTime = { value: 0 };
  const mistPuffs: Array<{ sprite: THREE.Sprite; baseX: number; baseY: number; phase: number; speed: number }> = [];
  const foamPatches: Array<{ mesh: THREE.Mesh; phase: number; baseScale: number }> = [];
  let mirrorGuard: { isReflecting: boolean; skipObjects?: THREE.Object3D[]; puddleSkipObjects?: THREE.Object3D[] } = { isReflecting: false };
  const reflectionSkipObjects: THREE.Object3D[] = [];
  const puddleSkipObjects: THREE.Object3D[] = [];

  const rockAlbedo = loader.loadTexture('./assets/textures/hyper/T_MountainRock_Hyper_Albedo.png', true, 1);
  const roadTex = loader.loadTexture('./assets/textures/hyper/T_RoadDeck_Hyper_Albedo.png', true, 4);
  const roadNorm = loader.loadTexture('./assets/textures/hyper/T_RoadDeck_Hyper_Normal.png', false, 4);

  const wetWood = createWetPlankMaps(512);
  const wetConcreteRough = createWetConcreteRoughnessMap(256);
  const waterNormA = createOrganicWaterNormals(256, 5, 4.4);
  const waterNormB = createOrganicWaterNormals(256, 11, 3.6);
  const barkTex = createBarkTexture();
  const sprayTexA = createBotanicalLeafSprayTexture(0);
  const sprayTexB = createBotanicalLeafSprayTexture(1);
  const sprayTexC = createBotanicalLeafSprayTexture(2);
  const bananaTex = createBananaLeafTexture();
  const fernTex = createFernTexture();
  const bromeliadTex = createBromeliadTexture();
  const palmTex = createPalmFrondTexture();
  const vineTex = createVineTexture();
  const mistTex = createMistTexture();
  const softFoamTex = createSoftFoamTexture();
  const aoTex = createContactAOTexture(128);

  disposables.push(
    wetWood.map, wetWood.normalMap, wetWood.roughnessMap, wetConcreteRough,
    waterNormA, waterNormB, barkTex, sprayTexA, sprayTexB, sprayTexC,
    bananaTex, fernTex, bromeliadTex, palmTex, vineTex, mistTex, softFoamTex, aoTex,
  );

  // ------------------------------------------------------------------
  // 1. REAL-TIME PLANAR MIRROR EMERALD RIVER (desktop) / FAST SINGLE-PASS SHADER (mobile!)
  //    Mobile skips Water.js's full-scene 2nd render every frame -> ~2x FPS jump!
  // ------------------------------------------------------------------
  const waterGeo = new THREE.PlaneGeometry(380, 290);
  let water: THREE.Mesh;
  let waterMat: THREE.ShaderMaterial;
  if (isMobile) {
    waterMat = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        uTimeReal: { value: 0 },
        normalSampler: { value: waterNormA },
        uNormB: { value: waterNormB },
        uSunDir: { value: sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWp;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTimeReal;
        uniform sampler2D normalSampler;
        uniform sampler2D uNormB;
        uniform vec3 uSunDir;
        varying vec3 vWp;
        void main() {
          vec2 wp = vWp.xz;
          vec2 nA = texture2D(normalSampler, wp * 0.036 + vec2(uTimeReal * 0.018, uTimeReal * 0.042)).xy * 2.0 - 1.0;
          vec2 nB = texture2D(uNormB, wp * 0.072 + vec2(-uTimeReal * 0.028, uTimeReal * 0.052)).xy * 2.0 - 1.0;
          vec3 N = normalize(vec3((nA.x + nB.x * 0.7) * 0.45, 1.0, (nA.y + nB.y * 0.7) * 0.45));
          vec3 V = normalize(cameraPosition - vWp + vec3(0.0, 1e-4, 0.0));
          float fres = pow(max(1.0 - max(dot(N, V), 0.0), 1e-4), 4.2);
          float dWf1 = length(wp - vec2(-5.2, -39.6));
          float dWf2 = length(wp - vec2(10.5, -42.4));
          float plunge = clamp(exp(-dWf1 * 0.13) + exp(-dWf2 * 0.14), 0.0, 1.0);
          vec3 deepCol = vec3(0.012, 0.052, 0.058);
          vec3 skyRefl = mix(vec3(0.24, 0.34, 0.36), vec3(0.76, 0.72, 0.56), smoothstep(-30.0, 50.0, vWp.x));
          vec3 col = mix(deepCol, vec3(0.065, 0.24, 0.25), plunge * 0.85);
          col = mix(col, skyRefl, fres * 0.58 + 0.08);
          col = mix(col, vec3(0.65, 0.80, 0.80), smoothstep(0.42, 0.86, plunge + nA.x * 0.18) * 0.65);
          vec3 H = normalize(normalize(uSunDir) + V);
          col += vec3(1.0, 0.88, 0.62) * pow(max(dot(N, H), 0.0), 64.0) * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(6, groundY, -54);
  } else {
    const waterObj = new Water(waterGeo, {
      textureWidth: 384,
      textureHeight: 384,
      waterNormals: waterNormA,
      sunDirection: sunDir,
      sunColor: 0xffe29c,
      waterColor: 0x03181c,
      distortionScale: 0.72,
      fog: true,
    });
    waterObj.rotation.x = -Math.PI / 2;
    waterObj.position.set(6, groundY, -54);
    water = waterObj;
    waterMat = waterObj.material as THREE.ShaderMaterial;
    waterMat.uniforms.uNormB = { value: waterNormB };
    waterMat.uniforms.uTimeReal = { value: 0 };
    waterMat.uniforms.size.value = 1.0;

    // Replace pure sine grid sampling with dual-scale rotated organic flow + raindrop ripples + depth & plunge foam!
    waterMat.fragmentShader = waterMat.fragmentShader
      .replace(
        'uniform sampler2D normalSampler;',
        `uniform sampler2D normalSampler;
         uniform sampler2D uNormB;
         uniform float uTimeReal;
         float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
         vec2 waterRainRipple(vec2 wp, float t) {
           vec2 g = floor(wp * 0.42);
           vec2 f = fract(wp * 0.42) - 0.5;
           float rnd = wHash(g);
           float ph = fract(t * 0.85 + rnd * 6.2831);
           vec2 ctr = (vec2(wHash(g + 1.7), wHash(g + 5.3)) - 0.5) * 0.42;
           vec2 dv = f - ctr;
           float d = length(dv);
           float ring = sin((d - ph * 0.44) * 52.0) * exp(-abs(d - ph * 0.44) * 28.0);
           return normalize(dv + vec2(0.0001)) * ring * (1.0 - ph) * smoothstep(0.46, 0.04, d);
         }`,
      )
      .replace(
        'vec4 getNoise( vec2 uv ) {',
        `vec4 getNoise( vec2 uv ) {
           vec2 wp = worldPosition.xz;
           vec2 uvA = wp * 0.036 + vec2( uTimeReal * 0.018, uTimeReal * 0.042 );
           mat2 rot = mat2( 0.7986, -0.6018, 0.6018, 0.7986 );
           vec2 uvB = rot * wp * 0.091 + vec2( -uTimeReal * 0.031, uTimeReal * 0.056 );
           vec3 nA = texture2D( normalSampler, uvA ).rgb * 2.0 - 1.0;
           vec3 nB = texture2D( uNormB, uvB ).rgb * 2.0 - 1.0;
           vec2 rip = waterRainRipple( wp, uTimeReal ) + waterRainRipple( wp + vec2( 7.3, 4.1 ), uTimeReal * 1.13 );
           vec3 combined = normalize( vec3( (nA.xy * 0.62 + nB.xy * 0.52 + rip * 0.22), 1.0 ) );
           return vec4( combined, 1.0 );
         }
         vec4 _unused_getNoise( vec2 uv ) {`,
      )
      .replace(
        'vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',
        'vec3 surfaceNormal = normalize( vec3( noise.x * 1.15, noise.z, noise.y * 1.15 ) );',
      )
      .replace(
        'specularColor += pow( direction, shiny ) * sunColor * spec;',
        'specularColor += pow( max( direction, 1e-4 ), shiny ) * sunColor * spec;',
      )
      .replace('float rf0 = 0.3;', 'float rf0 = 0.12;')
      .replace(
        'float reflectance = rf0 + ( 1.0 - rf0 ) * pow( ( 1.0 - theta ), 5.0 );',
        'float reflectance = rf0 + ( 1.0 - rf0 ) * pow( max( 1.0 - theta, 1e-4 ), 5.0 );',
      )
      .replace(
        'vec3 reflectionSample = vec3( texture2D( mirrorSampler, mirrorCoord.xy / mirrorCoord.w + distortion ) );',
        'vec2 wMirrorUv = clamp( mirrorCoord.xy / max( mirrorCoord.w, 0.001 ) + distortion, vec2( 0.002 ), vec2( 0.998 ) ); vec3 reflectionSample = clamp( vec3( texture2D( mirrorSampler, wMirrorUv ) ), vec3( 0.0 ), vec3( 8.0 ) );',
      )
      .replace(
        'vec3 scatter = max( 0.0, dot( surfaceNormal, eyeDirection ) ) * waterColor;',
        `float dWf1 = length( worldPosition.xz - vec2( -5.2, -39.6 ) );
         float dWf2 = length( worldPosition.xz - vec2( 10.5, -42.4 ) );
         float plungeAerated = clamp( exp( -dWf1 * 0.13 ) + exp( -dWf2 * 0.14 ), 0.0, 1.0 );
         float plungeFoam = smoothstep( 0.42, 0.88, plungeAerated + ( noise.x * 0.22 ) );
         float depthFactor = smoothstep( 4.0, 26.0, abs( worldPosition.x - 1.0 ) );
         vec3 deepRiver = mix( vec3( 0.010, 0.046, 0.052 ), vec3( 0.022, 0.068, 0.056 ), depthFactor );
         vec3 aeratedTeal = vec3( 0.065, 0.24, 0.25 );
         vec3 riverTint = mix( deepRiver, aeratedTeal, plungeAerated * 0.88 );
         vec3 scatter = ( 0.35 + 0.65 * max( 0.0, dot( surfaceNormal, eyeDirection ) ) ) * riverTint;
         scatter = mix( scatter, vec3( 0.62, 0.78, 0.78 ), plungeFoam * 0.72 );`,
      )
      .replace(
        '( vec3( 0.1 ) + reflectionSample * 0.9 + reflectionSample * specularLight )',
        '( reflectionSample * 0.62 + reflectionSample * specularLight * 0.35 )',
      );
    waterMat.needsUpdate = true;

    const origWaterBeforeRender = waterObj.onBeforeRender;
    waterObj.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      if (mirrorGuard.isReflecting) return;
      mirrorGuard.isReflecting = true;
      const skips = mirrorGuard.skipObjects ?? reflectionSkipObjects;
      const prevVis = skips.map((o) => o.visible);
      for (const o of skips) o.visible = false;
      try {
        origWaterBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
      } finally {
        for (let i = 0; i < skips.length; i++) skips[i].visible = prevVis[i];
        mirrorGuard.isReflecting = false;
      }
    };
  }
  root.add(water);
  puddleSkipObjects.push(water);
  disposables.push(waterGeo, waterMat);

  // ------------------------------------------------------------------
  // 2. TRUE TRIPLANAR WET VOLCANIC ROCK SHADER (zero UV stretching!)
  //    Moss strictly on top faces (n.y) + glistening wet dark band near river!
  // ------------------------------------------------------------------
  const createTriplanarRockMat = (tint: number, mossWeight: number, baseRough: number): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial({
      color: tint,
      map: rockAlbedo,
      roughness: baseRough,
      metalness: 0.08,
      envMapIntensity: 1.25,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMossW = { value: mossWeight };
      shader.uniforms.uGroundY = { value: groundY };
      shader.uniforms.uRockScale = { value: 0.24 };
      shader.uniforms.uRockTex = { value: rockAlbedo };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
varying vec3 vTriWp;
varying vec3 vTriWn;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 twp = modelMatrix * vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  twp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
#endif
vTriWp = twp.xyz;
mat3 tnm = mat3(modelMatrix);
#ifdef USE_INSTANCING
  tnm = tnm * mat3(instanceMatrix);
#endif
vTriWn = normalize(tnm * objectNormal);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uMossW;
uniform float uGroundY;
uniform float uRockScale;
uniform sampler2D uRockTex;
varying vec3 vTriWp;
varying vec3 vTriWn;
float trHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float trNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(trHash(i), trHash(i+vec2(1,0)), f.x), mix(trHash(i+vec2(0,1)), trHash(i+vec2(1,1)), f.x), f.y);
}
float trFbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < ${isMobile ? 2 : 4}; i++) { v += a * trNoise(p); p *= 2.07; a *= 0.5; }
  return v;
}
float triRockHeight(vec3 p, vec3 n) {
  vec3 bw = pow(max(abs(n), vec3(1e-4)), vec3(4.0));
  bw /= max(bw.x + bw.y + bw.z, 1e-4);
  vec3 tx = texture2D(uRockTex, p.yz * uRockScale).rgb;
  vec3 ty = texture2D(uRockTex, p.xz * uRockScale).rgb;
  vec3 tz = texture2D(uRockTex, p.xy * uRockScale).rgb;
  float albedoH = dot(tx * bw.x + ty * bw.y + tz * bw.z, vec3(0.333));
  float strata = sin(p.y * 1.85 + trNoise(p.xz * 0.38) * 3.1) * 0.5 + 0.5;
  float crag = trNoise(vec2(p.x * 0.72 + p.z * 0.58, p.y * 1.45)) * 0.65 + trNoise(vec2(p.x * 1.6 + p.z * 1.2, p.y * 2.8)) * 0.35;
  return albedoH * 0.48 + strata * 0.28 + crag * 0.46;
}`)
        .replace('#include <map_fragment>', `{
  vec3 n = normalize(vTriWn + vec3(0.0, 1e-5, 0.0));
  vec3 blendW = pow(max(abs(n), vec3(1e-4)), vec3(4.0));
  blendW /= max(blendW.x + blendW.y + blendW.z, 1e-4);
  // TRUE world-space triplanar sampling (desktop 3-tap blend; mobile single dominant-axis tap cuts 6->1!)
  vec3 triCol;
  ${isMobile ? `
  if (blendW.x >= blendW.y && blendW.x >= blendW.z) triCol = texture2D(uRockTex, vTriWp.yz * uRockScale).rgb;
  else if (blendW.y >= blendW.z) triCol = texture2D(uRockTex, vTriWp.xz * uRockScale).rgb;
  else triCol = texture2D(uRockTex, vTriWp.xy * uRockScale).rgb;` : `
  vec3 sx = texture2D(uRockTex, vTriWp.yz * uRockScale).rgb;
  vec3 sy = texture2D(uRockTex, vTriWp.xz * uRockScale).rgb;
  vec3 sz = texture2D(uRockTex, vTriWp.xy * uRockScale).rgb;
  triCol = sx * blendW.x + sy * blendW.y + sz * blendW.z;`}
  float hMacro = trFbm(vec2(vTriWp.x * 0.65 + vTriWp.z * 0.45, vTriWp.y * 1.35));
  float strata = sin(vTriWp.y * 1.85 + trNoise(vTriWp.xz * 0.38) * 3.1) * 0.5 + 0.5;
  float crack = smoothstep(0.56, 0.88, trFbm(vec2(vTriWp.x * 1.35 + vTriWp.z * 1.1, vTriWp.y * 2.4)));
  vec3 col = diffuseColor.rgb * triCol * (0.42 + 0.44 * strata + 0.34 * hMacro) * (1.0 - crack * 0.54);

  // Subtle natural forest-olive moss clinging strictly on upward faces & shelf ledges
  float mN = trFbm(vTriWp.xz * 0.68 + vTriWp.y * 0.28);
  float moss = smoothstep(0.42, 0.78, n.y + (mN - 0.5) * 0.42) * uMossW;
  vec3 mossCol = mix(vec3(0.028, 0.068, 0.028), vec3(0.095, 0.168, 0.056), mN);
  col = mix(col, mossCol, moss);

  // Dark glistening wet band hugging the river waterline!
  float wetBand = 1.0 - smoothstep(uGroundY - 0.2, uGroundY + 4.4, vTriWp.y);
  col *= (1.0 - wetBand * 0.56);

  // Layered valley mist cooling far waterfall cliff walls
  float farMask = smoothstep(-28.0, -56.0, vTriWp.z);
  float lowMist = exp(-max(0.0, vTriWp.y - (uGroundY + 0.8)) * 0.18) * farMask;
  col = mix(col, vec3(0.32, 0.43, 0.45), lowMist * 0.54);
  diffuseColor.rgb = col;
}`)
        .replace('#include <normal_fragment_maps>', isMobile ? '#include <normal_fragment_maps>' : `#include <normal_fragment_maps>
{
  // Safe world-space triplanar dFdx/dFdy rocky bump perturbation (guarded against det==0 NaN!)
  float hC = triRockHeight(vTriWp, normalize(vTriWn + vec3(0.0, 1e-5, 0.0)));
  vec3 dPx = dFdx(vViewPosition);
  vec3 dPy = dFdy(vViewPosition);
  float dHx = clamp(dFdx(hC), -0.35, 0.35);
  float dHy = clamp(dFdy(hC), -0.35, 0.35);
  vec3 r1 = cross(dPy, normal);
  vec3 r2 = cross(normal, dPx);
  float det = dot(dPx, r1);
  if (abs(det) > 1e-6) {
    vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
    vec3 bumped = abs(det) * normal - 0.65 * surfGrad;
    float bLen = length(bumped);
    if (bLen > 1e-6) normal = bumped / bLen;
  }
}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  float wetBandR = 1.0 - smoothstep(uGroundY - 0.2, uGroundY + 4.4, vTriWp.y);
  roughnessFactor = mix(roughnessFactor, 0.16, wetBandR);
}`);
    };
    mat.customProgramCacheKey = () => `rf_triplanar_bump_rock_${mossWeight.toFixed(2)}_${baseRough.toFixed(2)}_${isMobile ? 'm' : 'd'}`;
    disposables.push(mat);
    return mat;
  };

  const gorgeRockMat = createTriplanarRockMat(0x666d6f, 0.76, 0.68);
  const farRockMat = createTriplanarRockMat(0x525e62, 0.80, 0.74);

  // ------------------------------------------------------------------
  // 3. ORGANIC CRAGGY CLIFF BUILDER + ROCKY ROAD ABUTMENTS WITH ROOTS!
  //    COMPLETELY REPLACES THE BLACK RECTANGULAR BLOCKS UNDER ROAD ENDS!
  // ------------------------------------------------------------------
  const cliffsGroup = new THREE.Group();
  cliffsGroup.name = 'CraggyCliffsBatched';
  root.add(cliffsGroup);

  const buildCraggyCliff = (
    x: number,
    baseY: number,
    topY: number,
    z: number,
    w: number,
    d: number,
    seed: number,
    mat = gorgeRockMat,
    taperTop = 0.42,
    ridgePeak = 3.8,
  ) => {
    const h = Math.max(3, topY - baseY);
    const geo = new THREE.BoxGeometry(w, h, d, 16, 12, 10);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let lx = pos.getX(i);
      let ly = pos.getY(i);
      let lz = pos.getZ(i);
      const vNorm = Math.max(0, Math.min(1, (ly + h * 0.5) / h));
      const nx = lx / Math.max(0.01, w * 0.5);
      const nz = lz / Math.max(0.01, d * 0.5);
      // Aggressive stepped rock-buttress flare at base narrowing to asymmetric jagged volcanic ridge crest!
      const taper = THREE.MathUtils.lerp(1.38, taperTop, Math.pow(vNorm, 0.78));
      lx *= taper;
      lz *= taper;
      const gully = ridgeFbm(lx * 0.14 + seed, ly * 0.08 + lz * 0.14 + seed, 4) - 0.4;
      const strata = Math.sin(ly * 1.35 + seed) * 0.55 + (fbm(lx * 0.22, ly * 0.35 + seed, 3) - 0.5) * 1.4;
      const edgeMask = Math.min(1, Math.hypot(nx, nz) * 0.9);
      // Sharp ridged crestline (eliminates smooth rounded pillow domes!)
      if (vNorm > 0.65) {
        const crestBlend = (vNorm - 0.65) / 0.35;
        const spine = Math.max(0, 1.0 - Math.abs(nz * 0.85)) * (1.0 - nx * nx * 0.45);
        const r = (ridgeFbm(lx * 0.13 + seed, lz * 0.12 + seed * 1.7, 4) - 0.25) * ridgePeak;
        ly += (spine * ridgePeak * 0.72 + r) * crestBlend;
      }
      pos.setXYZ(i, lx + (gully * 4.4 + strata * 0.8) * edgeMask, ly, lz + (gully * 3.8 + strata * 0.6) * edgeMask);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, baseY + h * 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    cliffsGroup.add(mesh);
    disposables.push(geo);
  };

  /**
   * Continuous geological canyon headwall spanning BOTH waterfalls with carved natural rocky
   * spillway notches — completely replaces the floating mushroom-cap/anvil slabs!
   */
  const buildWaterfallHeadwall = (mat = gorgeRockMat) => {
    const w = 108;
    const h = 34;
    const segX = 76;
    const segY = 26;
    const geo = new THREE.PlaneGeometry(w, h, segX, segY);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i); // -54..+54
      const ly = pos.getY(i); // -17..+17
      const vNorm = (ly + h * 0.5) / h; // 0 bottom underwater, 1 crest
      const worldX = lx + 2.5;

      // Two natural carved rocky spillway notches aligned strictly to waterfall X coords (-5.2 and +10.5)!
      const d1 = Math.abs(worldX + 5.2);
      const d2 = Math.abs(worldX - 10.5);
      const notch1 = Math.exp(-(d1 * d1) / 30.0);
      const notch2 = Math.exp(-(d2 * d2) / 24.0);
      const centerSpur = Math.exp(-((worldX - 2.6) * (worldX - 2.6)) / 36.0);
      const sideRise = Math.min(1, Math.pow(Math.abs(lx) / 26.0, 1.35)) * 12.5;

      // Exact top elevation profile along the continuous rock cliff headwall:
      const jag = (ridgeFbm(lx * 0.09 + 4.1, 1.3, 4) - 0.35) * 8.5;
      let crestY = groundY + 18.0 + sideRise + centerSpur * 3.8 + jag;
      // Carve clean natural waterfall spillways directly to waterfall tops (13.6 & 15.2)!
      crestY = THREE.MathUtils.lerp(crestY, groundY + 13.7, Math.min(1, notch1 * 0.96));
      crestY = THREE.MathUtils.lerp(crestY, groundY + 15.3, Math.min(1, notch2 * 0.96));

      const worldY = THREE.MathUtils.lerp(groundY - 2.0, crestY, vNorm);
      // Curved amphitheater depth: recessed chutes behind waterfalls, jutting rocky buttresses beside them!
      const curveZ = -52.5 + Math.pow(Math.abs(lx) / 48.0, 1.6) * 14.0;
      const chuteRecess = (notch1 * 1.4 + notch2 * 1.2) * (1.0 - Math.pow(vNorm, 4.0));
      const baseSlope = (1.0 - vNorm) * 9.5;
      const crag = (ridgeFbm(worldX * 0.14 + 2.7, worldY * 0.16, 4) - 0.45) * 5.2;
      const lipRound = vNorm > 0.88 ? -Math.pow((vNorm - 0.88) / 0.12, 1.6) * 1.8 : 0;

      // Slight lip protrusion right beneath notch crests so water spills naturally OVER rock!
      const worldZ = curveZ + baseSlope + crag - chuteRecess + lipRound;
      pos.setXYZ(i, worldX, worldY, worldZ);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    cliffsGroup.add(mesh);
    disposables.push(geo);
  };

  const extRoadMat = new THREE.MeshStandardMaterial({
    color: anchors.launchSurface === 'timber' ? 0x86684a : 0x767876,
    map: anchors.launchSurface === 'timber' ? wetWood.map : roadTex,
    normalMap: anchors.launchSurface === 'timber' ? wetWood.normalMap : roadNorm,
    roughnessMap: anchors.launchSurface === 'timber' ? wetWood.roughnessMap : wetConcreteRough,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughness: 1.0,
    metalness: anchors.launchSurface === 'timber' ? 0.12 : 0.22,
    envMapIntensity: 1.65,
  });
  const extLandMat = new THREE.MeshStandardMaterial({
    color: anchors.landingSurface === 'timber' ? 0x8c6e50 : 0x767876,
    map: anchors.landingSurface === 'timber' ? wetWood.map : roadTex,
    normalMap: anchors.landingSurface === 'timber' ? wetWood.normalMap : roadNorm,
    roughnessMap: anchors.landingSurface === 'timber' ? wetWood.roughnessMap : wetConcreteRough,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughness: 1.0,
    metalness: anchors.landingSurface === 'timber' ? 0.12 : 0.20,
    envMapIntensity: 1.55,
  });
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.90, metalness: 0.03 });
  disposables.push(extRoadMat, extLandMat, barkMat);

  // LEFT & RIGHT ROAD APPROACHES + ROCKY CLIFF ABUTMENTS (ZERO black cubes!)
  const lX1 = anchors.launchX1;
  const lY = anchors.launchY;
  const rX2 = anchors.landingX2;
  const rY = anchors.landingY;

  // Sculpted organic rocky ledges directly cradling left & right road ends
  buildCraggyCliff(lX1 - 6.2, groundY - 2, lY - 0.65, -0.4, 14.5, 10.5, 41.2, gorgeRockMat, 0.78, 0.8);
  buildCraggyCliff(lX1 - 21.0, groundY - 2, lY - 0.4, -10.5, 34, 18, 3.8, gorgeRockMat, 0.82, 2.0);
  buildCraggyCliff(lX1 - 6.5, groundY - 2, lY - 0.8, -16.5, 24, 16, 7.2, gorgeRockMat, 0.72, 4.4);
  buildCraggyCliff(lX1 + 6.5, groundY - 2, lY - 3.8, -18.5, 18, 14, 10.4, gorgeRockMat, 0.70, 3.0);

  buildCraggyCliff(rX2 + 6.0, groundY - 2, rY - 0.65, -0.4, 14.5, 10.5, 53.6, gorgeRockMat, 0.78, 0.8);
  buildCraggyCliff(rX2 + 19.0, groundY - 2, rY - 0.4, -8.5, 36, 20, 15.6, gorgeRockMat, 0.84, 2.2);
  buildCraggyCliff(rX2 + 4.5, groundY - 2, rY - 0.6, -17.0, 26, 16, 18.2, gorgeRockMat, 0.72, 4.2);
  buildCraggyCliff(rX2 - 8.5, groundY - 2, rY - 3.2, -19.0, 20, 14, 21.1, gorgeRockMat, 0.70, 2.8);

  // Twisted gnarled tree roots & buttresses gripping the rocky cliffs under BOTH road ends!
  const rootsGroup = new THREE.Group();
  rootsGroup.name = 'CliffRootsBatched';
  const addRoot = (sx: number, sy: number, sz: number, dx: number, dy: number, dz: number, r0: number, seed: number) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, sy, sz),
      new THREE.Vector3(sx + dx * 0.32 + Math.sin(seed) * 0.9, sy + dy * 0.35, sz + dz * 0.4 + 0.5),
      new THREE.Vector3(sx + dx * 0.68 - Math.cos(seed) * 0.8, sy + dy * 0.72, sz + dz * 0.8 + 0.8),
      new THREE.Vector3(sx + dx, sy + dy, sz + dz),
    ]);
    const rGeo = createTaperedTrunkGeometry(curve, 8, r0, r0 * 0.25, 6);
    const m = new THREE.Mesh(rGeo, barkMat);
    m.castShadow = true;
    m.receiveShadow = true;
    rootsGroup.add(m);
  };
  for (let i = 0; i < 6; i++) {
    addRoot(lX1 - 1.2 - i * 1.4, lY - 0.8, 3.2 + (i % 2) * 0.8, (i % 2 === 0 ? 1.8 : -1.5), -(lY - groundY - 0.5), 1.6, 0.34, i * 2.1);
    addRoot(rX2 + 1.2 + i * 1.4, rY - 0.8, 3.2 + (i % 2) * 0.8, (i % 2 === 0 ? -1.8 : 1.5), -(rY - groundY - 0.5), 1.6, 0.34, i * 3.4 + 1.2);
  }
  mergeStaticMeshesByMaterial(rootsGroup, undefined, true);
  rootsGroup.traverse((o) => {
    if (o instanceof THREE.Mesh) disposables.push(o.geometry);
  });
  root.add(rootsGroup);

  const extRoadLGeo = new THREE.BoxGeometry(36, 1.2, 5.4);
  const extRoadL = new THREE.Mesh(extRoadLGeo, extRoadMat);
  extRoadL.position.set(lX1 - 18.0, lY - 0.61, 0);
  extRoadL.receiveShadow = true;
  root.add(extRoadL);
  const extRoadRGeo = new THREE.BoxGeometry(36, 1.2, 5.4);
  const extRoadR = new THREE.Mesh(extRoadRGeo, extLandMat);
  extRoadR.position.set(rX2 + 18.0, rY - 0.61, 0);
  extRoadR.receiveShadow = true;
  root.add(extRoadR);
  disposables.push(extRoadLGeo, extRoadRGeo);

  // Towering jagged flanking canyon walls + single continuous waterfall headwall (NO floating mushroom caps!)
  buildCraggyCliff(-46, groundY - 2, groundY + 30.0, -34, 42, 28, 24.4, farRockMat, 0.34, 9.5);
  buildCraggyCliff(52, groundY - 2, groundY + 32.0, -34, 44, 30, 27.9, farRockMat, 0.32, 10.2);
  buildWaterfallHeadwall(gorgeRockMat);

  mergeStaticMeshesByMaterial(cliffsGroup, undefined, true);
  cliffsGroup.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) disposables.push(o.geometry);
  });

  // 4. LAYERED DEPTH FOG & PALE COOL-BLUE FAR MOUNTAINS (LOD-tuned 52x24 grid!)
  const buildJungleRidge = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    seed: number,
    hazeBlend: number,
    mistHex: number,
    _unused = false,
  ) => {
    const geo = new THREE.PlaneGeometry(w, d, 68, 30);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const heightAt = (lx: number, lz: number) => {
      const nx = lx / (w * 0.5);
      const nz = lz / (d * 0.5);
      const env = Math.max(0, 1 - nx * nx * 0.72) * Math.max(0, 1 - nz * nz * 0.82);
      // Natural broad-shouldered volcanic rainforest mountain ridges (50% eroded ridge + 50% rugged fbm — NO spiky cones!)
      const ridgeMain = ridgeFbm(lx * 0.019 + seed, lz * 0.022 + seed * 1.4, 5);
      const broadFbm = fbm(lx * 0.016 + seed * 1.3, lz * 0.020 + seed * 0.9, 5);
      const spur = fbm(lx * 0.048 - lz * 0.028 + seed * 2.1, lz * 0.044 + seed, 3);
      const canopyBumps = fbm(lx * 0.30 + seed * 2.1, lz * 0.30 - seed, 2) * 2.2;
      const mountainShape = ridgeMain * 0.44 + broadFbm * 0.62;
      return (Math.pow(mountainShape, 1.15) * h * 0.96 + spur * h * 0.24 + canopyBumps) * env;
    };
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      pos.setY(i, heightAt(lx, lz));
    }
    geo.computeVertexNormals();

    const mistColor = new THREE.Color(mistHex);
    const mat = new THREE.MeshStandardMaterial({ color: 0x1a2e25, roughness: 0.96, metalness: 0.0, fog: true });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHaze = { value: hazeBlend };
      shader.uniforms.uMistCol = { value: mistColor };
      shader.uniforms.uGroundY = { value: groundY };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
varying vec3 vRidWp;
varying vec3 vRidN;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vRidWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
vRidN = normalize(mat3(modelMatrix) * objectNormal);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uHaze;
uniform vec3 uMistCol;
uniform float uGroundY;
varying vec3 vRidWp;
varying vec3 vRidN;
float rdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rdNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rdHash(i), rdHash(i+vec2(1,0)), f.x), mix(rdHash(i+vec2(0,1)), rdHash(i+vec2(1,1)), f.x), f.y);
}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  float n1 = rdNoise(vRidWp.xz * 0.42);
  float n2 = rdNoise(vRidWp.xz * 1.45 + 7.1);
  float strata = rdNoise(vec2(vRidWp.x * 0.18, vRidWp.y * 0.65));
  float canopy = n1 * 0.52 + n2 * 0.48;
  vec3 deepShade = vec3(0.015, 0.048, 0.046);
  vec3 midCanopy = vec3(0.055, 0.140, 0.075);
  vec3 sunlitTop = vec3(0.22, 0.34, 0.16);
  float sunFace = clamp(dot(normalize(vRidN), normalize(vec3(0.56, 0.42, -0.71))), 0.0, 1.0);
  vec3 c = mix(deepShade, midCanopy, smoothstep(0.25, 0.72, canopy));
  c = mix(c, sunlitTop, sunFace * smoothstep(0.38, 0.80, canopy) * 0.88);
  c *= (0.82 + strata * 0.32);
  // Layered blue-slate aerial perspective (farther peaks turn paler & bluer!)
  float valleyFog = exp(-max(0.0, vRidWp.y - (uGroundY + 12.0)) * 0.048);
  vec3 sunMist = mix(uMistCol, vec3(0.84, 0.84, 0.72), smoothstep(-25.0, 82.0, vRidWp.x) * 0.55);
  c = mix(c, sunMist, clamp(uHaze + valleyFog * 0.32, 0.0, 0.92));
  diffuseColor.rgb = c;
}`);
    };
    const m = new THREE.Mesh(geo, mat);
    m.position.set(cx, cy, cz);
    root.add(m);
    if (cz < -115) puddleSkipObjects.push(m);
    disposables.push(geo, mat);
    void _unused;
  };

  // Near olive-emerald -> Mid misty blue-teal -> Far paler cool slate-blue peaks (organic jagged crests, zero flat comb strips!)
  buildJungleRidge(-30, groundY - 2, -88, 118, 36, 52, 12.1, 0.24, 0x3b5856, false);
  buildJungleRidge(48, groundY - 2, -86, 118, 34, 50, 15.8, 0.26, 0x45605e, false);
  buildJungleRidge(-72, groundY - 2, -134, 185, 64, 78, 1.3, 0.48, 0x4f6d78, false);
  buildJungleRidge(80, groundY - 2, -130, 185, 68, 78, 4.9, 0.44, 0x5d7a82, false);
  buildJungleRidge(6, groundY - 3, -172, 235, 58, 82, 9.2, 0.68, 0x6c8999, false);
  buildJungleRidge(-2, groundY - 3, -216, 280, 72, 86, 19.4, 0.82, 0x829fae, false);

  // ------------------------------------------------------------------
  // 5. WATERFALLS: ROCK LIP BOULDERS, 4-LAYER BROKEN STREAKS & HEAVY MIST
  // ------------------------------------------------------------------
  const lipBoulderGeo = new THREE.DodecahedronGeometry(1.3, 2);
  const lbPos = lipBoulderGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < lbPos.count; i++) {
    const vx = lbPos.getX(i), vy = lbPos.getY(i), vz = lbPos.getZ(i);
    const n = fbm(vx * 1.4, vz * 1.4 + vy, 3);
    lbPos.setXYZ(i, vx * (0.85 + n * 0.4), vy * (0.58 + n * 0.25), vz * (0.85 + n * 0.4));
  }
  lipBoulderGeo.computeVertexNormals();
  disposables.push(lipBoulderGeo);

  const createWaterfall = (x: number, topY: number, z: number, width: number, curveOut: number, speed: number) => {
    const height = Math.max(4, topY - groundY + 0.3);
    // Natural crest boulders embedded solidly INTO the carved headwall notch (zero floating rocks!)
    for (const [ox, sc] of [[-width * 0.48, 1.25], [-width * 0.14, 0.85], [width * 0.20, 0.72], [width * 0.46, 1.18]] as Array<[number, number]>) {
      const b = new THREE.Mesh(lipBoulderGeo, gorgeRockMat);
      b.scale.set(sc * 1.35, sc * 0.72, sc * 1.55);
      b.position.set(x + ox, topY - 0.58, z - 0.95);
      b.rotation.set(ox * 0.2, x * 0.4, 0.1);
      root.add(b);
    }

    const makeSheet = (wMul: number, zOff: number, alphaMul: number, spdMul: number, mistWeight: number) => {
      const geo = new THREE.PlaneGeometry(width * wMul, height, 24, 32);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const ly = pos.getY(i);
        const t = Math.max(0, Math.min(1, 1 - (ly + height * 0.5) / height));
        pos.setX(i, pos.getX(i) * (0.76 + t * 0.42));
        pos.setZ(i, Math.pow(t, 0.66) * curveOut + Math.sin(t * Math.PI) * 0.46 + zOff);
      }
      geo.computeVertexNormals();
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: speed * spdMul },
          uAlpha: { value: alphaMul },
          uMistW: { value: mistWeight },
          uSunCol: { value: new THREE.Color(0xffe6a6) },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uSpeed; uniform float uAlpha; uniform float uMistW; uniform vec3 uSunCol;
          varying vec2 vUv;
          float wfHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float wfNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(wfHash(i), wfHash(i+vec2(1,0)), f.x), mix(wfHash(i+vec2(0,1)), wfHash(i+vec2(1,1)), f.x), f.y);
          }
          void main() {
            float fall = uTime * uSpeed;
            float n1 = wfNoise(vec2(vUv.x * 16.0, vUv.y * 2.6 + fall));
            float n2 = wfNoise(vec2(vUv.x * 34.0 + 3.1, vUv.y * 6.4 + fall * 1.75));
            float n3 = wfNoise(vec2(vUv.x * 58.0 - 1.7, vUv.y * 13.0 + fall * 2.65));
            // Braided rock-carved chutes exposing dark wet rock between streams!
            float braid = 0.42 + 0.58 * abs(sin(vUv.x * 11.2 + n1 * 1.4));
            float streaks = smoothstep(0.28, 0.86, (n1 * 0.48 + n2 * 0.36 + n3 * 0.28) * braid);
            // Frayed broken outer edges eroding into falling droplets instead of straight curtain sides!
            float edgeWarp = (n1 - 0.5) * 0.22 + (n2 - 0.5) * 0.14;
            float sideDist = min(vUv.x, 1.0 - vUv.x) + edgeWarp * (1.2 - vUv.y * 0.5);
            float sideFade = smoothstep(0.06, 0.28, sideDist);
            float crest = smoothstep(0.84, 0.99, vUv.y);
            float splash = 1.0 - smoothstep(0.0, 0.34, vUv.y);
            float botFade = smoothstep(0.0, 0.08, vUv.y);
            vec3 waterBody = mix(vec3(0.14, 0.34, 0.38), vec3(0.42, 0.58, 0.62), uMistW);
            vec3 foamCol = mix(vec3(0.90, 0.96, 0.97), uSunCol, 0.14 + uMistW * 0.08);
            vec3 col = mix(waterBody, foamCol, clamp(streaks * 0.96 + crest * 0.82 + splash * 0.96, 0.0, 1.0));
            float alpha = uAlpha * sideFade * botFade * clamp(streaks * 0.88 + crest * 0.48 + splash * 0.55, 0.0, 0.96);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, groundY + height * 0.5 - 0.15, z);
      mesh.userData.skipGTAO = true;
      root.add(mesh);
      animatedShaders.push(mat);
      disposables.push(geo, mat);
    };
    makeSheet(0.76, 0.0, 0.94, 1.0, 0.0);
    makeSheet(0.96, 0.28, 0.62, 1.24, 0.28);
    makeSheet(1.18, 0.56, 0.40, 1.48, 0.58);
    makeSheet(1.52, 0.95, 0.24, 0.85, 0.92);

    const fGeo = new THREE.PlaneGeometry(width * 3.2, width * 2.8);
    const fMat = new THREE.MeshBasicMaterial({ map: softFoamTex, transparent: true, opacity: 0.94, depthWrite: false });
    const foam = new THREE.Mesh(fGeo, fMat);
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(x, groundY + 0.07, z + curveOut + 1.4);
    foam.userData.skipGTAO = true;
    root.add(foam);
    foamPatches.push({ mesh: foam, phase: x * 0.4, baseScale: 1.0 });
    disposables.push(fGeo, fMat);

    // Heavy billowing plunge-pool mist rising into canyon air
    for (let i = 0; i < 12; i++) {
      const mMat = new THREE.SpriteMaterial({
        map: mistTex,
        color: i % 3 === 0 ? 0xf2f0df : 0xd9eee9,
        transparent: true,
        opacity: 0.40 + (i % 2) * 0.14,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mMat);
      const sx = x + ((i % 6) - 2.5) * (width * 0.28);
      const sy = groundY + (i < 6 ? 1.1 : 3.4) + (i % 2) * 1.1;
      sp.position.set(sx, sy, z + curveOut + 1.4 + (i % 3) * 0.95);
      const sz = width * (i < 6 ? 2.0 : 1.85 + (i % 2) * 0.45);
      sp.scale.set(sz * 1.32, sz * 0.88, 1);
      sp.userData.skipGTAO = true;
      root.add(sp);
      mistPuffs.push({ sprite: sp, baseX: sx, baseY: sy, phase: i * 1.1 + x, speed: 0.48 + (i % 3) * 0.18 });
      reflectionSkipObjects.push(sp);
      disposables.push(mMat);
    }
  };

  // Seat both waterfalls seamlessly forward from the continuous headwall rock notches!
  createWaterfall(-5.2, groundY + 13.7, -45.5, 6.6, 3.8, 1.44);
  createWaterfall(10.5, groundY + 15.3, -47.0, 5.2, 3.6, 1.66);

  // ------------------------------------------------------------------
  // 6. FOUR REALISTIC SPECIES — ALPHA LEAF CARDS, INSTANCEDMESH, WIND SWAY!
  //    ZERO SOLID FACETED CLUMPS!
  // ------------------------------------------------------------------
  const makeLeafMat = (tex: THREE.Texture, roughness: number, swayAmp: number, swaySpd: number) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness,
      metalness: 0.04,
      envMapIntensity: 1.25,
    });
    injectWindSway(m, swayAmp, swaySpd, windTime);
    disposables.push(m);
    return m;
  };
  const leafMatA = makeLeafMat(sprayTexA, 0.56, 0.12, 1.35);
  const leafMatB = makeLeafMat(sprayTexB, 0.62, 0.10, 1.18);
  const leafMatC = makeLeafMat(sprayTexC, 0.48, 0.14, 1.42);
  const palmMat = makeLeafMat(palmTex, 0.36, 0.18, 1.5);
  const bananaMat = makeLeafMat(bananaTex, 0.28, 0.16, 1.3);
  const fernMat = makeLeafMat(fernTex, 0.42, 0.10, 1.6);
  const bromeliadMat = makeLeafMat(bromeliadTex, 0.32, 0.04, 1.1);
  const vineMat = makeLeafMat(vineTex, 0.52, 0.18, 1.2);

  // Leaf-card instances pooled by species texture (3 InstancedMeshes for ENTIRE forest canopy!)
  const leafBuckets: THREE.Matrix4[][] = [[], [], []];
  const leafColors: THREE.Color[][] = [[], [], []];
  const leafGeo = new THREE.PlaneGeometry(1, 1, 2, 2);
  // Subtle natural cup curve so leaf spray never looks razor-flat from side angles!
  const lPos = leafGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < lPos.count; i++) {
    const lx = lPos.getX(i), ly = lPos.getY(i);
    lPos.setZ(i, -(lx * lx * 0.26 + ly * ly * 0.22));
  }
  leafGeo.computeVertexNormals();
  disposables.push(leafGeo);

  const trunksGroup = new THREE.Group();
  trunksGroup.name = 'TreeTrunksBatched';
  root.add(trunksGroup);
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();
  const tmpCol = new THREE.Color();

  const pushLeafCard = (bucket: number, px: number, py: number, pz: number, rx: number, ry: number, rz: number, sx: number, sy: number, tint: number) => {
    tmpP.set(px, py, pz);
    tmpE.set(rx, ry, rz);
    tmpQ.setFromEuler(tmpE);
    tmpS.set(sx, sy, sx);
    tmpM.compose(tmpP, tmpQ, tmpS);
    leafBuckets[bucket].push(tmpM.clone());
    // Slight warm sunlit highlight on right side of canyon, cooler emerald-blue on left!
    const sunBias = THREE.MathUtils.clamp((px + 20) / 55, 0, 1);
    tmpCol.setHSL(0.24 - sunBias * 0.04 + (tint - 0.5) * 0.03, 0.38 + tint * 0.14, 0.62 + tint * 0.30 + sunBias * 0.12);
    leafColors[bucket].push(tmpCol.clone());
  };

  /** Species 1: Buttressed Emergent Rainforest Tree built from airy compound leaf sprays! */
  const addAiryTree = (x: number, y: number, z: number, height: number, spread: number, seed: number, bucket: number) => {
    const leanX = (hash2(seed, 3.1) - 0.5) * 2.8;
    const leanZ = (hash2(seed, 4.7) - 0.5) * 1.4;
    const mainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(x + leanX * 0.3, y + height * 0.34, z + leanZ * 0.3),
      new THREE.Vector3(x + leanX * 0.72, y + height * 0.65, z + leanZ * 0.6),
      new THREE.Vector3(x + leanX, y + height * 0.80, z + leanZ),
    ]);
    trunksGroup.add(new THREE.Mesh(createTaperedTrunkGeometry(mainCurve, 8, 0.78 + spread * 0.018, 0.28, 7), barkMat));
    const splitPt = mainCurve.getPoint(0.74);

    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2 + seed * 0.8;
      const reach = spread * (0.34 + hash2(seed + b, 2.2) * 0.20);
      const lift = height * (0.10 + hash2(seed + b, 4.9) * 0.11);
      const tip = new THREE.Vector3(
        splitPt.x + Math.cos(ang) * reach,
        splitPt.y + lift,
        splitPt.z + Math.sin(ang) * reach * 0.58,
      );
      const bCurve = new THREE.CatmullRomCurve3([
        splitPt.clone(),
        splitPt.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.9, 0)),
        tip,
      ]);
      trunksGroup.add(new THREE.Mesh(createTaperedTrunkGeometry(bCurve, 4, 0.28, 0.10, 6), barkMat));
      // Cluster 7 varied angled compound leaf sprays around each branch tip!
      for (let i = 0; i < 7; i++) {
        const s = spread * (0.36 + hash2(seed + b * 7 + i, 5.2) * 0.26);
        const jx = (hash2(seed + i + b, 1.4) - 0.5) * spread * 0.36;
        const jy = (hash2(seed + i + b, 2.8) - 0.25) * spread * 0.28;
        const jz = (hash2(seed + i + b, 6.7) - 0.5) * spread * 0.28;
        pushLeafCard(
          (bucket + (i % 3 === 0 ? 1 : 0)) % 3,
          tip.x + jx, tip.y + jy, tip.z + jz,
          (hash2(seed + i, 4.4) - 0.5) * 0.85,
          hash2(seed + i + b, 3.1) * Math.PI * 2,
          (hash2(seed + i, 7.9) - 0.5) * 0.65,
          s, s * 0.92,
          hash2(seed + b * 3 + i, 9.2),
        );
      }
    }
  };

  /** Soft shrub / bush banks covering cliff lips with airy leaf-branch sprays! */
  const addAiryBush = (x: number, y: number, z: number, span: number, seed: number, bucket: number) => {
    for (let i = 0; i < 9; i++) {
      const a = hash2(seed + i, 1.9) * Math.PI * 2;
      const r = hash2(seed + i, 2.7) * span * 0.42;
      pushLeafCard(
        (bucket + (i % 2)) % 3,
        x + Math.cos(a) * r,
        y + (hash2(seed + i, 3.8) - 0.15) * span * 0.28,
        z + Math.sin(a) * r * 0.55,
        (hash2(seed + i, 4.2) - 0.5) * 0.72,
        a + 0.5,
        (hash2(seed + i, 6.1) - 0.5) * 0.55,
        span * (0.48 + hash2(seed + i, 8.3) * 0.26),
        span * (0.46 + hash2(seed + i, 5.4) * 0.22),
        hash2(seed + i * 2, 7.1),
      );
    }
  };

  addAiryTree(lX1 - 12.0, lY - 3.0, -15.0, 21, 12.5, 1.1, 1);
  addAiryTree(lX1 - 24.0, lY - 2.4, -10.5, 25, 14.2, 2.7, 0);
  addAiryTree(-23, groundY + 7.2, -45, 18.5, 11.8, 4.2, 1);
  addAiryTree(-30, groundY + 8.5, -58, 22.0, 13.8, 6.1, 0);
  addAiryTree(25, groundY + 8.5, -52, 20.5, 13.2, 10.2, 2);
  addAiryTree(rX2 + 6.5, rY - 2.8, -14.5, 21, 13.2, 11.9, 2);
  addAiryTree(rX2 + 19.0, rY - 2.2, -10.5, 24.5, 14.8, 13.4, 2);
  addAiryTree(48, groundY + 8.5, -43, 23, 14.0, 15.6, 2);

  const bushSpots: Array<[number, number, number, number, number]> = [
    [lX1 - 14.5, lY + 1.8, -8.5, 8.5, 1],
    [lX1 - 5.5, lY + 1.2, -11.5, 7.8, 0],
    [lX1 + 2.8, lY - 0.6, -15.0, 7.2, 1],
    [-20.5, groundY + 14.2, -47.5, 9.2, 1],
    [-12.5, groundY + 12.8, -54.0, 7.5, 0],
    [2.8, groundY + 11.4, -50.5, 7.8, 0],
    [16.8, groundY + 14.0, -56.0, 8.2, 2],
    [23.5, groundY + 14.8, -50.5, 9.8, 2],
    [rX2 - 7.5, rY + 0.6, -16.0, 7.8, 2],
    [rX2 + 3.5, rY + 1.6, -12.0, 9.0, 2],
    [rX2 + 14.0, rY + 2.2, -9.8, 10.2, 2],
    [-15.0, groundY + 4.8, -33.0, 7.5, 1],
    [20.0, groundY + 5.0, -34.5, 7.8, 2],
    // Subtle leafy clusters softening rocky cliff shoulders under road ends (tucked below entry camera sightline on left!)
    [lX1 - 3.6, lY - 2.35, 4.9, 4.2, 1],
    [rX2 + 3.8, rY - 1.2, 4.4, 5.0, 2],
  ];
  bushSpots.forEach(([bx, by, bz, sp, bk], i) => addAiryBush(bx, by, bz, sp, i * 2.7 + 1.4, bk));

  const leafMats = [leafMatA, leafMatB, leafMatC];
  leafBuckets.forEach((mats, bi) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(leafGeo, leafMats[bi], mats.length);
    for (let i = 0; i < mats.length; i++) {
      inst.setMatrixAt(i, mats[i]);
      inst.setColorAt(i, leafColors[bi][i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    root.add(inst);
  });

  // Species 2: Curved Feathered Tropical Palms (batched trunks + wind-swaying crowns!)
  const palmFrondGeo = createArchedFrondGeometry(2.7, 5.4, 2.7);
  const palmCrownsGroup = new THREE.Group();
  palmCrownsGroup.name = 'PalmCrownsBatched';
  const addPalm = (x: number, y: number, z: number, h: number, scale: number, seed: number) => {
    const leanX = 1.95 * (seed % 2 > 1 ? 1 : -1);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(x + leanX * 0.25, y + h * 0.35, z),
      new THREE.Vector3(x + leanX * 0.72, y + h * 0.72, z + 0.25),
      new THREE.Vector3(x + leanX, y + h, z + 0.3),
    ]);
    trunksGroup.add(new THREE.Mesh(createTaperedTrunkGeometry(curve, 10, 0.34 * scale, 0.14 * scale, 7), barkMat));
    const top = curve.getPoint(1);
    for (let i = 0; i < 12; i++) {
      const f = new THREE.Mesh(palmFrondGeo, palmMat);
      f.position.copy(top);
      f.scale.setScalar(scale * (0.84 + (i % 3) * 0.12));
      f.rotation.order = 'YXZ';
      f.rotation.y = (i / 12) * Math.PI * 2 + seed;
      f.rotation.x = i < 4 ? -0.20 : 0.14 + (i % 2) * 0.20;
      palmCrownsGroup.add(f);
    }
  };
  addPalm(lX1 + 6.5, lY - 3.6, -12.0, 12.2, 1.08, 0.5);
  addPalm(lX1 - 3.5, lY - 0.8, -7.8, 10.6, 0.96, 1.4);
  addPalm(20.0, groundY + 8.0, -37.5, 12.8, 1.05, 2.1);
  addPalm(-12.2, groundY + 8.6, -45.5, 11.4, 0.94, 3.8);
  addPalm(rX2 - 2.0, rY - 2.5, -10.5, 11.2, 0.98, 5.1);
  mergeStaticMeshesByMaterial(palmCrownsGroup, undefined, false);
  palmCrownsGroup.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) disposables.push(o.geometry);
  });
  root.add(palmCrownsGroup);
  disposables.push(palmFrondGeo);

  mergeStaticMeshesByMaterial(trunksGroup, undefined, true);
  trunksGroup.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) disposables.push(o.geometry);
  });

  // Species 3 & 4: Banana paddle clumps, lacy ferns & crimson bromeliads (batched!)
  const fernGeo = createArchedFrondGeometry(2.1, 3.2, 1.28);
  const bananaGeo = createArchedFrondGeometry(1.8, 3.8, 1.45);
  const bromGeo = new THREE.PlaneGeometry(1.5, 1.5);
  bromGeo.translate(0, 0.65, 0);
  disposables.push(fernGeo, bananaGeo, bromGeo);

  const staticUnderstory = new THREE.Group();
  staticUnderstory.name = 'StaticUnderstoryBatched';
  const addClump = (x: number, y: number, z: number, s: number, seed: number, withBrom: boolean) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    for (let i = 0; i < 6; i++) {
      const useBanana = i % 3 === 1;
      const m = new THREE.Mesh(useBanana ? bananaGeo : fernGeo, useBanana ? bananaMat : fernMat);
      m.scale.setScalar(s * (0.78 + (i % 3) * 0.16));
      m.rotation.order = 'YXZ';
      m.rotation.y = (i / 6) * Math.PI * 2 + seed;
      if (useBanana) m.rotation.x = -0.35;
      grp.add(m);
    }
    if (withBrom) {
      for (let bi = 0; bi < 2; bi++) {
        const b = new THREE.Mesh(bromGeo, bromeliadMat);
        b.scale.setScalar(s * 0.92);
        b.position.set((bi - 0.5) * 0.45, 0.1, 0.35);
        b.rotation.y = bi * 1.1 + seed;
        grp.add(b);
      }
    }
    staticUnderstory.add(grp);
  };
  const clumpSpots: Array<[number, number, number, number, boolean]> = [
    [lX1 - 6.8, lY - 0.1, -3.9, 1.25, true],
    [lX1 - 1.5, lY - 0.2, -4.0, 1.2, false],
    [lX1 - 2.0, lY - 1.75, 4.6, 1.05, true],
    [lX1 - 9.0, lY - 1.85, 4.8, 1.15, false],
    [rX2 + 0.5, rY - 0.2, -4.0, 1.25, true],
    [rX2 + 5.8, rY - 0.1, -3.8, 1.35, false],
    [rX2 + 2.2, rY - 0.4, 4.1, 1.2, false],
    [rX2 + 9.2, rY - 0.2, 3.9, 1.35, true],
    [-1.5, groundY + 10.6, -44.8, 1.5, false],
    [-8.5, groundY + 11.4, -44.6, 1.4, false],
    [5.2, groundY + 11.0, -46.8, 1.45, false],
    [13.6, groundY + 12.8, -48.2, 1.45, false],
    [-12.5, groundY + 3.0, -36.5, 1.35, false],
    [15.0, groundY + 3.2, -38.0, 1.35, false],
    [lX1 - 2.2, groundY + 4.4, 11.2, 1.9, false],
    [rX2 + 3.2, groundY + 3.8, 11.4, 1.95, false],
  ];
  clumpSpots.forEach(([x, y, z, s, br], i) => addClump(x, y, z, s, i * 1.3, br));
  mergeStaticMeshesByMaterial(staticUnderstory, undefined, false);
  staticUnderstory.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) disposables.push(o.geometry);
  });
  root.add(staticUnderstory);

  // Trailing hanging vines batched into 1 wind-swaying InstancedMesh!
  const vineGeo = new THREE.PlaneGeometry(1.35, 5.2, 1, 5);
  vineGeo.translate(0, -2.55, 0);
  disposables.push(vineGeo);
  const vineInst = new THREE.InstancedMesh(vineGeo, vineMat, 24);
  const vDummy = new THREE.Object3D();
  for (let i = 0; i < 24; i++) {
    const isLeft = i < 12;
    vDummy.position.set(
      isLeft ? lX1 + 0.6 + i * 1.25 : anchors.landingX1 + 1.0 + (i - 12) * 1.95,
      isLeft ? lY - 0.65 : rY - 0.65,
      i % 2 === 0 ? 2.86 : -2.86,
    );
    vDummy.rotation.set(0, 0, Math.sin(i * 0.85) * 0.04);
    vDummy.scale.set(0.62 + (i % 3) * 0.16, 0.42 + hash2(i, 8.2) * 0.72, 1);
    vDummy.updateMatrix();
    vineInst.setMatrixAt(i, vDummy.matrix);
  }
  vineInst.instanceMatrix.needsUpdate = true;
  root.add(vineInst);

  // Wet mossy shoreline boulders + soft Contact AO & foam collars (InstancedMesh!)
  const boulderGeo = new THREE.DodecahedronGeometry(1.4, 2);
  const bPos = boulderGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i), vy = bPos.getY(i), vz = bPos.getZ(i);
    const n = fbm(vx * 1.4, vz * 1.4 + vy, 3);
    bPos.setXYZ(i, vx * (0.85 + n * 0.4), vy * (0.62 + n * 0.25), vz * (0.85 + n * 0.4));
  }
  boulderGeo.computeVertexNormals();
  const bCount = 44;
  const boulders = new THREE.InstancedMesh(boulderGeo, gorgeRockMat, bCount);
  const bFoamGeo = new THREE.PlaneGeometry(3.8, 3.8);
  const bFoamMat = new THREE.MeshBasicMaterial({ map: softFoamTex, transparent: true, opacity: 0.62, depthWrite: false });
  const bFoamInst = new THREE.InstancedMesh(bFoamGeo, bFoamMat, bCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < bCount; i++) {
    const side = i < 22 ? -1 : 1;
    const bx = side < 0 ? -36 + hash2(i, 1.1) * 34 : 7 + hash2(i, 1.1) * 40;
    const bz = -44 + hash2(i, 2.3) * 38;
    const sc = 0.72 + hash2(i, 3.7) * 1.65;
    dummy.position.set(bx, groundY + 0.16 * sc, bz);
    dummy.rotation.set(hash2(i, 4.1) * 0.6, hash2(i, 5.5) * Math.PI * 2, hash2(i, 6.2) * 0.6);
    dummy.scale.set(sc * 1.25, sc * 0.72, sc);
    dummy.updateMatrix();
    boulders.setMatrixAt(i, dummy.matrix);

    dummy.position.set(bx, groundY + 0.04, bz);
    dummy.rotation.set(-Math.PI / 2, 0, hash2(i, 9.1) * Math.PI * 2);
    dummy.scale.set(sc * 1.35, sc * 1.15, 1);
    dummy.updateMatrix();
    bFoamInst.setMatrixAt(i, dummy.matrix);
  }
  boulders.instanceMatrix.needsUpdate = true;
  boulders.receiveShadow = true;
  boulders.castShadow = true;
  bFoamInst.instanceMatrix.needsUpdate = true;
  bFoamInst.userData.skipGTAO = true;
  root.add(boulders, bFoamInst);
  puddleSkipObjects.push(boulders, bFoamInst, rootsGroup, staticUnderstory, vineInst);
  disposables.push(boulderGeo, bFoamGeo, bFoamMat);

  // ------------------------------------------------------------------
  // 7. ANIMATED VOLUMETRIC CREPUSCULAR GOD RAYS & DRIFTING VALLEY MIST
  // ------------------------------------------------------------------
  const rayGeo = new THREE.PlaneGeometry(18, 92);
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColorTop: { value: new THREE.Color(0xffe9aa) },
      uColorBot: { value: new THREE.Color(0xa6cbb2) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColorTop; uniform vec3 uColorBot;
      varying vec2 vUv;
      float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float gNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gHash(i), gHash(i+vec2(1,0)), f.x), mix(gHash(i+vec2(0,1)), gHash(i+vec2(1,1)), f.x), f.y);
      }
      void main() {
        float xFade = pow(clamp(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 1e-4, 1.0), 1.9);
        float yFade = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
        float streaks = 0.55 + 0.45 * gNoise(vec2(vUv.x * 9.0 + uTime * 0.05, vUv.y * 1.4));
        float wisps = 0.72 + 0.28 * gNoise(vec2(vUv.x * 4.0 - uTime * 0.03, vUv.y * 2.5 + uTime * 0.04));
        vec3 col = mix(uColorBot, uColorTop, smoothstep(0.15, 0.90, vUv.y));
        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(4.0)), clamp(xFade * yFade * streaks * wisps * 0.22, 0.0, 0.65));
      }
    `,
  });
  animatedShaders.push(rayMat);
  disposables.push(rayGeo, rayMat);

  const raysGroup = new THREE.Group();
  raysGroup.name = 'VolumetricGodRays';
  for (let i = 0; i < 8; i++) {
    const ray = new THREE.Mesh(rayGeo, rayMat);
    ray.position.set(0 + i * 7.2, 16.5, -36 - (i % 3) * 14);
    ray.rotation.z = -0.56 - (i % 3) * 0.05;
    ray.scale.set(0.75 + (i % 3) * 0.32, 0.92 + (i % 2) * 0.16, 1);
    raysGroup.add(ray);
  }
  mergeStaticMeshesByMaterial(raysGroup, undefined, false);
  raysGroup.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
      o.userData.skipGTAO = true;
      disposables.push(o.geometry);
    }
  });
  root.add(raysGroup);

  for (let i = 0; i < 10; i++) {
    const mMat = new THREE.SpriteMaterial({
      map: mistTex,
      color: i > 5 ? 0xd9e8ec : 0xbfd4dc,
      transparent: true,
      opacity: 0.18 + (i % 3) * 0.04,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mMat);
    const sx = -28 + i * 10.5;
    const sy = groundY + 11.5 + (i % 3) * 6.0;
    sp.position.set(sx, sy, -56 - (i % 2) * 32);
    sp.scale.set(42, 16, 1);
    sp.userData.skipGTAO = true;
    root.add(sp);
    mistPuffs.push({ sprite: sp, baseX: sx, baseY: sy, phase: i * 1.4, speed: 0.18 + (i % 3) * 0.07 });
    reflectionSkipObjects.push(sp);
    disposables.push(mMat);
  }

  // ------------------------------------------------------------------
  // 8. CAMERA-SAFE VARIED RAIN STREAKS + ANIMATED ROAD SPLASH RINGS!
  // ------------------------------------------------------------------
  const rainCount = isMobile ? 160 : 460;
  const quadGeo = new THREE.PlaneGeometry(0.052, 2.2);
  const rainInstGeo = new THREE.InstancedBufferGeometry();
  rainInstGeo.index = quadGeo.index;
  rainInstGeo.attributes.position = quadGeo.attributes.position;
  rainInstGeo.attributes.uv = quadGeo.attributes.uv;
  const rainSeeds = new Float32Array(rainCount * 4);
  for (let i = 0; i < rainCount; i++) {
    rainSeeds[i * 4] = -44 + Math.random() * 100;
    rainSeeds[i * 4 + 1] = Math.random() * 44;
    // Strictly kept behind camera near zone (z <= +6.0) so drops NEVER blink across the camera lens!
    rainSeeds[i * 4 + 2] = -32 + Math.random() * 38;
    rainSeeds[i * 4 + 3] = 0.58 + Math.random() * 1.15; // varied length & fall speed
  }
  rainInstGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rainSeeds, 4));
  rainInstGeo.instanceCount = rainCount;
  quadGeo.dispose();

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSunLit;
      void main() {
        vUv = uv;
        float speed = 22.0 * aSeed.w;
        float y = -11.0 + mod(aSeed.y - uTime * speed, 44.0);
        float x = -44.0 + mod(aSeed.x - uTime * 3.6 * aSeed.w + 44.0, 100.0);
        float z = aSeed.z;
        vSunLit = smoothstep(-8.0, 32.0, x);
        vec3 local = position;
        local.y *= (0.55 + 0.85 * aSeed.w);
        local.x *= (0.65 + 0.45 * aSeed.w);
        local.x += local.y * 0.14;
        gl_Position = projectionMatrix * viewMatrix * vec4(vec3(x, y, z) + local, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSunLit;
      void main() {
        float yFade = max(0.0, sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265));
        float xFade = max(0.0, 1.0 - abs(vUv.x - 0.5) * 2.0);
        vec3 coolDrop = vec3(0.70, 0.82, 0.86);
        vec3 warmDrop = vec3(1.0, 0.94, 0.76);
        vec3 col = mix(coolDrop, warmDrop, vSunLit * 0.70);
        gl_FragColor = vec4(col, clamp(yFade * yFade * xFade * mix(0.14, 0.28, vSunLit), 0.0, 0.6));
      }
    `,
  });
  const rainMesh = new THREE.Mesh(rainInstGeo, rainMat);
  rainMesh.name = 'MonsoonRainStreaks';
  rainMesh.frustumCulled = false;
  rainMesh.userData.skipGTAO = true;
  root.add(rainMesh);
  reflectionSkipObjects.push(rainMesh);
  animatedShaders.push(rainMat);
  disposables.push(rainInstGeo, rainMat);

  // Animated raindrop splashes on wet launch concrete & landing timber decks!
  const splashCount = 34;
  const sQuad = new THREE.PlaneGeometry(0.65, 0.65);
  sQuad.rotateX(-Math.PI / 2);
  const splashInstGeo = new THREE.InstancedBufferGeometry();
  splashInstGeo.index = sQuad.index;
  splashInstGeo.attributes.position = sQuad.attributes.position;
  splashInstGeo.attributes.uv = sQuad.attributes.uv;
  const splashData = new Float32Array(splashCount * 4);
  for (let i = 0; i < splashCount; i++) {
    const onLeft = i < 15;
    splashData[i * 4] = onLeft
      ? lX1 + 1.0 + Math.random() * Math.max(2, anchors.launchX2 - lX1 - 2.0)
      : anchors.landingX1 + 1.0 + Math.random() * Math.max(2, rX2 - anchors.landingX1 - 2.0);
    splashData[i * 4 + 1] = (onLeft ? lY : rY) + 0.035;
    splashData[i * 4 + 2] = (Math.random() - 0.5) * 4.4;
    splashData[i * 4 + 3] = Math.random(); // phase
  }
  splashInstGeo.setAttribute('aSplash', new THREE.InstancedBufferAttribute(splashData, 4));
  splashInstGeo.instanceCount = splashCount;
  sQuad.dispose();
  const splashMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSplash;
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      void main() {
        vUv = uv;
        vLife = fract(uTime * 1.45 + aSplash.w * 7.3);
        vec3 p = position * (0.25 + vLife * 1.25) + aSplash.xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vLife;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float ring = smoothstep(0.08, 0.0, abs(d - vLife));
        float a = ring * (1.0 - vLife) * 0.58;
        gl_FragColor = vec4(0.84, 0.94, 0.94, a);
      }
    `,
  });
  const splashMesh = new THREE.Mesh(splashInstGeo, splashMat);
  splashMesh.name = 'RoadRainSplashes';
  splashMesh.frustumCulled = false;
  splashMesh.userData.skipGTAO = true;
  root.add(splashMesh);
  reflectionSkipObjects.push(splashMesh);
  animatedShaders.push(splashMat);
  disposables.push(splashInstGeo, splashMat);

  // Backlit floating golden mist droplets / jungle pollen motes
  const moteCount = isMobile ? 32 : 92;
  const motePos = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = -24 + Math.random() * 68;
    motePos[i * 3 + 1] = groundY + 4 + Math.random() * 24;
    motePos[i * 3 + 2] = -28 + Math.random() * 28;
    motePhase[i] = Math.random() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
  const moteMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      varying float vTwinkle;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.25 + aPhase) * 1.4;
        p.y += cos(uTime * 0.22 + aPhase * 1.3) * 0.9;
        vTwinkle = 0.4 + 0.6 * sin(uTime * 1.6 + aPhase * 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(72.0 / max(4.0, -mv.z), 1.5, 5.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(1.0, 0.92, 0.68, smoothstep(0.5, 0.06, d) * vTwinkle * 0.45);
      }
    `,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'GoldenMistMotes';
  motes.userData.skipGTAO = true;
  root.add(motes);
  reflectionSkipObjects.push(motes);
  animatedShaders.push(moteMat);
  disposables.push(moteGeo, moteMat);

  return {
    sunDir,
    waterMesh: water,
    reflectionSkipObjects,
    puddleSkipObjects,
    setMirrorPassGuard(guard) {
      mirrorGuard = guard;
    },
    update(time: number) {
      if (waterMat.uniforms.time) waterMat.uniforms.time.value = time * 0.35;
      if (waterMat.uniforms.uTimeReal) waterMat.uniforms.uTimeReal.value = time;
      windTime.value = time;
      for (const s of animatedShaders) s.uniforms.uTime.value = time;
      for (const fp of foamPatches) {
        const s = fp.baseScale * (0.94 + Math.sin(time * 1.9 + fp.phase) * 0.08);
        fp.mesh.scale.set(s, s, 1);
      }
      for (const mp of mistPuffs) {
        mp.sprite.position.x = mp.baseX + Math.sin(time * mp.speed + mp.phase) * 2.8;
        mp.sprite.position.y = mp.baseY + Math.cos(time * mp.speed * 0.8 + mp.phase) * 0.95;
      }
    },
    dispose() {
      envGroup.remove(root);
      const wt = waterMat.uniforms?.mirrorSampler?.value;
      if (wt && typeof wt.dispose === 'function') wt.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
