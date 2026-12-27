import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { AssetLoader } from './AssetLoader.ts';

/** Procedural soft billowing desert sand-dust puff texture (open feathery edges!). */
function createDustPlumeTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  ctx.clearRect(0, 0, size, size);
  // Multi-lobe radial puffs for organic billowing dust cloud silhouette
  const lobes: Array<[number, number, number, number]> = [
    [0, 0, half * 0.92, 0.58],
    [-half * 0.24, -half * 0.08, half * 0.58, 0.38],
    [half * 0.26, half * 0.10, half * 0.55, 0.34],
    [half * 0.10, -half * 0.22, half * 0.50, 0.30],
    [-half * 0.18, half * 0.22, half * 0.48, 0.28],
  ];
  for (const [ox, oy, rad, alpha] of lobes) {
    const g = ctx.createRadialGradient(half + ox, half + oy, 2, half + ox, half + oy, rad);
    g.addColorStop(0.0, `rgba(232, 206, 168, ${alpha})`);
    g.addColorStop(0.45, `rgba(218, 188, 144, ${alpha * 0.52})`);
    g.addColorStop(1.0, 'rgba(205, 174, 128, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Bake transform & normalize geometry attributes for safe mergeGeometries batching. */
function bakeForMerge(geo: THREE.BufferGeometry, mat4?: THREE.Matrix4): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (mat4) g.applyMatrix4(mat4);
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

export interface DesertDeckAnchors {
  launchX1: number;
  launchX2: number;
  launchY: number;
  landingX1: number;
  landingX2: number;
  landingY: number;
  hasSolidLanding: boolean;
}

export interface DesertWorldResult {
  sunDir: THREE.Vector3;
  update: (time: number) => void;
  dispose: () => void;
}

// ---------------------------------------------------------------------------
// Deterministic noise helpers (exact spatial grounding across terrain/rocks)
// ---------------------------------------------------------------------------
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function vnoise(x: number, y: number): number {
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

function fbm(x: number, y: number, octaves = 4): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    v += amp * vnoise(x * freq, y * freq);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return v / Math.max(0.0001, norm);
}

function smoothstep(e0: number, e1: number, x: number): number {
  if (e0 > e1) {
    const t = Math.max(0, Math.min(1, (e0 - x) / Math.max(1e-5, e0 - e1)));
    return t * t * (3 - 2 * t);
  }
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** High-resolution alpha-cutout feathery desert sagebrush texture (open twig negative space!). */
function createDesertScrubTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const baseY = size - 12;

  const drawTwig = (x: number, y: number, ang: number, len: number, width: number, depth: number, seed: number) => {
    const bend = (hash2(seed, 1.9) - 0.5) * 0.42;
    const ex = x + Math.sin(ang + bend) * len;
    const ey = y - Math.cos(ang + bend) * len;
    const mx = x + Math.sin(ang + bend * 0.4) * len * 0.52;
    const my = y - Math.cos(ang + bend * 0.4) * len * 0.52;

    const shade = 0.72 + hash2(seed, 3.1) * 0.50;
    ctx.strokeStyle = depth === 0
      ? `rgb(${Math.round(78 * shade)},${Math.round(64 * shade)},${Math.round(46 * shade)})`
      : `rgb(${Math.round(98 * shade)},${Math.round(88 * shade)},${Math.round(62 * shade)})`;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    // Fine dry olive-tan desert scrub needles/tufts along secondary & tip twigs
    if (depth >= 1) {
      const tufts = depth === 1 ? 5 : 6;
      for (let t = 0; t < tufts; t++) {
        const u = 0.30 + (t / tufts) * 0.70;
        const px = (1 - u) * (1 - u) * x + 2 * (1 - u) * u * mx + u * u * ex;
        const py = (1 - u) * (1 - u) * y + 2 * (1 - u) * u * my + u * u * ey;
        for (const side of [-1, 1]) {
          const la = ang + side * (0.45 + hash2(seed + t * 3, side + 4) * 0.65);
          const ll = 12 + hash2(seed * 2 + t, side + 7) * 14;
          const tone = hash2(seed + t, 8.2);
          ctx.strokeStyle = `rgb(${Math.round(86 + tone * 46)},${Math.round(88 + tone * 42)},${Math.round(56 + tone * 26)})`;
          ctx.lineWidth = 2.6 + tone * 1.4;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.sin(la) * ll, py - Math.cos(la) * ll);
          ctx.stroke();
        }
      }
    }

    if (depth < 2) {
      const kids = depth === 0 ? 3 : 2;
      for (let k = 0; k < kids; k++) {
        const u = 0.38 + (k / kids) * 0.56;
        const px = (1 - u) * (1 - u) * x + 2 * (1 - u) * u * mx + u * u * ex;
        const py = (1 - u) * (1 - u) * y + 2 * (1 - u) * u * my + u * u * ey;
        const ka = ang + (k - (kids - 1) * 0.5) * 0.68 + (hash2(seed + k * 7, 5.5) - 0.5) * 0.32;
        drawTwig(px, py, ka, len * (0.58 + hash2(seed + k, 2.7) * 0.22), width * 0.62, depth + 1, seed * 3.1 + k * 17.3);
      }
    }
  };

  for (let i = 0; i < 11; i++) {
    const spread = ((i / 10) - 0.5) * 1.85 + (hash2(i, 4.3) - 0.5) * 0.16;
    const len = 148 + hash2(i, 6.7) * 112;
    drawTwig(cx + (hash2(i, 1.2) - 0.5) * 34, baseY, spread, len, 6.5, 0, i * 13.7 + 2.1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soft radial contact shadow decal texture (grounds rocks/bushes/crates cleanly). */
function createContactAO(size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0.0, 'rgba(32, 19, 10, 0.56)');
  grad.addColorStop(0.5, 'rgba(32, 19, 10, 0.25)');
  grad.addColorStop(1.0, 'rgba(32, 19, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Ridged 2D noise helper for sharp sandstone fracture crests and vertical flutes. */
function ridgedFbm(x: number, y: number, octaves = 3): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(vnoise(x * freq, y * freq) * 2.0 - 1.0);
    v += amp * n * n;
    norm += amp;
    freq *= 2.13;
    amp *= 0.48;
  }
  return v / Math.max(0.0001, norm);
}

/**
 * Step 4: Sculpted, vertically fluted, horizontally terraced Navajo sandstone cliff buttress.
 * Replaces smooth stacked oval rock-pancakes with a continuous blocky rock mass featuring:
 *   - Crisp vertical columnar joints / fissures & sharp angular ridges
 *   - Irregular stepped horizontal bedding shelves & undercut alcoves
 *   - Broad flat-topped caprock flush under landing decks + splayed rocky base skirt
 *   - Supports lod='hero' (LOD0 foreground) and lod='mid' (LOD1 midground canyon walls)
 */
function createErodedCliffButtressGeo(
  width: number,
  height: number,
  depth: number,
  seed: number,
  lod: 'hero' | 'mid' = 'hero',
): THREE.BufferGeometry {
  const segW = lod === 'hero' ? 18 : 11;
  const segH = lod === 'hero' ? 14 : 9;
  const segD = lod === 'hero' ? 12 : 7;
  const geo = new THREE.BoxGeometry(width, height, depth, segW, segH, segD);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  const p1 = hash2(seed, 1.3) * 6.28;
  const p2 = hash2(seed, 2.7) * 6.28;
  const p3 = hash2(seed, 4.9) * 6.28;
  // 2–3 random hard horizontal undercut notch heights per buttress
  const notch1 = 0.24 + hash2(seed, 6.1) * 0.16;
  const notch2 = 0.58 + hash2(seed, 7.3) * 0.16;
  const notch3 = 0.80 + hash2(seed, 8.9) * 0.10;

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const halfD = depth * 0.5;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / Math.max(0.001, halfW); // -1..1
    const ny = (y + halfH) / Math.max(0.001, height); // 0 bottom .. 1 top
    const nz = z / Math.max(0.001, halfD); // -1..1
    const ang = Math.atan2(nz, nx);
    const isTop = ny > 0.96;

    // Natural outward taper toward broad talus base so cliff walls anchor solidly into sand
    const baseSplay = smoothstep(0.42, 0.0, ny) * 0.42;
    // Slight caprock overhang right under the top edge
    const capLip = smoothstep(0.84, 0.98, ny) * 0.07 * (1.0 - smoothstep(0.98, 1.0, ny));

    // Irregular stepped sedimentary ledges & dark undercut alcoves
    const l1 = Math.exp(-(((ny - notch1) / 0.065) ** 2)) * 0.14;
    const l2 = Math.exp(-(((ny - notch2) / 0.055) ** 2)) * 0.13;
    const l3 = Math.exp(-(((ny - notch3) / 0.045) ** 2)) * 0.09;
    // Broad blocky step offset by height band
    const bandStep =
      (fbm(Math.floor(ny * 4.5 + hash2(seed, 9.2) * 2.0) * 0.7 + seed, ang * 1.1, 2) - 0.5) * 0.22;

    // Strong vertical columnar fracture flutes (real sandstone jointing!)
    const fluteA = Math.abs(Math.sin(ang * (5 + Math.floor(hash2(seed, 3.1) * 3)) + p1));
    const fluteB = ridgedFbm(nx * 2.4 + seed * 0.37, nz * 2.4 - seed * 0.21, 3);
    const vJoint =
      ((1.0 - fluteA) * 0.15 + (fluteB - 0.45) * 0.24) *
      (0.45 + 0.55 * (1.0 - smoothstep(0.90, 1.0, ny)));

    // Sharp corner bevel breaking box silhouette organically without rounding into ovals!
    const cornerMask = Math.max(0, Math.abs(nx) * Math.abs(nz) - 0.34);
    const cornerChip = cornerMask * (0.34 + 0.26 * Math.sin(ang * 4.0 + p2));

    // Horizontal craggy rock face perturbation
    const rockNoise = (ridgedFbm(nx * 1.9 + ny * 0.6 + seed, nz * 1.9 + ny * 0.4 - seed, 3) - 0.42) * 0.28;
    const coarseLobe = 0.09 * Math.sin(ang * 3.0 + p3) + 0.06 * Math.cos(ang * 5.0 + p1);

    const radialScale = 1.0 + baseSplay + capLip - l1 - l2 - l3 + bandStep - vJoint - cornerChip + rockNoise + coarseLobe;

    if (!isTop) {
      x *= Math.max(0.58, radialScale);
      z *= Math.max(0.58, radialScale);
    } else {
      // Keep top caprock slightly jagged around perimeter while remaining flush underneath deck
      const edgeDist = Math.max(Math.abs(nx), Math.abs(nz));
      if (edgeDist > 0.72) {
        const edgeScale = 0.96 + (rockNoise - vJoint * 0.5) * 0.65 - cornerChip * 0.55;
        x *= Math.max(0.66, edgeScale);
        z *= Math.max(0.66, edgeScale);
      }
      // Subtle rocky surface unevenness, never rising above +halfH
      y -= Math.max(0, fbm(x * 0.42 + seed, z * 0.42 - seed, 2) - 0.32) * 0.34;
    }

    // Slight vertical crag jitter along side ledges
    if (!isTop && ny > 0.06) {
      y += (fbm(x * 0.35 + seed, z * 0.35 + ny * 2.0, 2) - 0.5) * 0.36;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Step 4: Angular, eroded, wind-chipped sandstone boulder with hard cleavage planes
 * and flat sedimentary underside (replaces smooth rounded icosahedron pillows).
 */
function createErodedBoulderGeo(sx: number, sy: number, sz: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.66, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  // 9 aggressive random fracture cleavage planes for sharp flat rock facets
  const planes: Array<{ n: THREE.Vector3; d: number; strength: number }> = [];
  for (let i = 0; i < 9; i++) {
    const n = new THREE.Vector3(
      hash2(seed + i * 4.3, 1.7) * 2 - 1,
      (hash2(seed + i * 4.3, 2.9) * 2 - 1) * 0.85,
      hash2(seed + i * 4.3, 4.1) * 2 - 1,
    ).normalize();
    planes.push({
      n,
      d: 0.22 + hash2(seed + i, 6.7) * 0.20,
      strength: 0.86 + hash2(seed + i, 8.3) * 0.14,
    });
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    for (const p of planes) {
      const dot = v.dot(p.n);
      if (dot > p.d) v.addScaledVector(p.n, -(dot - p.d) * p.strength);
    }
    const chip = (ridgedFbm(v.x * 3.1 + seed, v.z * 3.1 - seed * 0.7, 3) - 0.45) * 0.18;
    const strataStep = Math.floor((v.y + 0.6) * 5.0 + 0.5) * 0.012 * (hash2(seed, 5.2) > 0.5 ? 1 : -1);
    v.x = (v.x + chip + strataStep) * sx;
    v.y = (v.y + (fbm(v.x * 2.1, v.z * 2.1, 2) - 0.5) * 0.09) * sy;
    v.z = (v.z + chip * 0.85 - strataStep * 0.6) * sz;
    // Flat heavy resting underside so boulders sit anchored in sand
    if (v.y < -sy * 0.26) v.y = -sy * 0.26 + (v.y + sy * 0.26) * 0.15;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Step 3: True World-Space 3-Axis Triplanar PBR Shader with anti-tiling macro breakup.
 *   - Samples Albedo, Normal (Whiteout world-space -> view-space), and ORM (AO + Roughness)
 *     across X (ZY plane), Y (XZ plane), and Z (XY plane) — ZERO UV stretching!
 *   - Blends dual rotated scales driven by low-frequency fBm — ZERO visible tiling!
 *   - Replaces harsh sinusoidal zebra stripes with organic wind-eroded sedimentary strata.
 *   - Branches skip axis taps with weight < 0.06 for smooth 60 FPS mobile performance.
 */
function applySandstoneWorldShader(
  mat: THREE.MeshStandardMaterial,
  opts: { isMesa?: boolean; isMobile?: boolean; dustStrength?: number; hazeStrength?: number; triScale?: number; keySuffix: string },
): void {
  const isMesa = opts.isMesa ?? false;
  const isMob = opts.isMobile ?? false;
  const dustStrength = opts.dustStrength ?? 0.52;
  const hazeStrength = opts.hazeStrength ?? 0.24;
  const triScale = opts.triScale ?? (isMesa ? 0.042 : 0.16);

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDustStr = { value: dustStrength };
    shader.uniforms.uHazeStr = { value: hazeStrength };
    shader.uniforms.uTriScale = { value: triScale };
    shader.uniforms.uNrmStr = { value: isMesa ? 1.55 : 1.95 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vDsWp;
varying vec3 vDsWn;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 dswp = modelMatrix * vec4(transformed, 1.0);
vDsWp = dswp.xyz;
vDsWn = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uDustStr;
uniform float uHazeStr;
uniform float uTriScale;
uniform float uNrmStr;
varying vec3 vDsWp;
varying vec3 vDsWn;
float dsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dsNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dsHash(i), dsHash(i + vec2(1.0, 0.0)), f.x), mix(dsHash(i + vec2(0.0, 1.0)), dsHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float dsFbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < ${isMob ? 2 : 4}; i++) { v += a * dsNoise(p); p *= 2.07; a *= 0.5; }
  return v;
}
vec3 dsTriBlend(vec3 n) {
  vec3 w = pow(max(abs(n), vec3(1e-4)), vec3(5.0));
  return w / max(w.x + w.y + w.z, 0.0001);
}
// Rotated anti-tiling 2D UV transform (37° + irrational offset)
vec2 dsRotUv(vec2 uv) {
  return mat2(0.7986, -0.6018, 0.6018, 0.7986) * (uv * 0.37) + vec2(11.31, 7.19);
}
vec3 dsSampleTriTex(sampler2D tex, vec3 wp, vec3 w, float sc, float macroMix) {
  vec3 col = vec3(0.0);
  ${isMob ? `
  // Mobile fast-path: single tap per dominant axis (cuts texture fetches 2x on Mali/Adreno!)
  if (w.x >= w.y && w.x >= w.z) return texture2D(tex, wp.zy * sc).rgb;
  if (w.y >= w.z) return texture2D(tex, wp.xz * sc).rgb;
  return texture2D(tex, wp.xy * sc).rgb;` : `
  if (w.x > 0.05) {
    vec2 uv = wp.zy * sc;
    vec3 c0 = texture2D(tex, uv).rgb;
    vec3 c1 = texture2D(tex, dsRotUv(uv + vec2(3.1, 1.7))).rgb;
    col += mix(c0, c1, macroMix) * w.x;
  }
  if (w.y > 0.05) {
    vec2 uv = wp.xz * sc;
    vec3 c0 = texture2D(tex, uv).rgb;
    vec3 c1 = texture2D(tex, dsRotUv(uv + vec2(5.7, 2.3))).rgb;
    col += mix(c0, c1, macroMix) * w.y;
  }
  if (w.z > 0.05) {
    vec2 uv = wp.xy * sc;
    vec3 c0 = texture2D(tex, uv).rgb;
    vec3 c1 = texture2D(tex, dsRotUv(uv + vec2(1.9, 6.4))).rgb;
    col += mix(c0, c1, macroMix) * w.z;
  }
  return col;`}
}
// Single-tap triplanar lookup for packed ORM maps (skipped entirely on mobile!)
vec3 dsSampleTriOrm(sampler2D tex, vec3 wp, vec3 w, float sc) {
  ${isMob ? 'return vec3(0.85, 0.9, 0.0);' : `
  vec3 col = vec3(0.0);
  if (w.x > 0.05) col += texture2D(tex, wp.zy * sc).rgb * w.x;
  if (w.y > 0.05) col += texture2D(tex, wp.xz * sc).rgb * w.y;
  if (w.z > 0.05) col += texture2D(tex, wp.xy * sc).rgb * w.z;
  return col;`}
}
vec3 dsTriNormalWorld(sampler2D nrmTex, vec3 wp, vec3 wn, vec3 w, float sc, float str) {
  ${isMob ? `
  vec2 nUv = (w.x >= w.y && w.x >= w.z) ? wp.zy * sc : (w.y >= w.z ? wp.xz * sc : wp.xy * sc);
  vec3 tn = texture2D(nrmTex, nUv).xyz * 2.0 - 1.0;
  tn.xy *= str;
  if (w.x >= w.y && w.x >= w.z) return normalize(vec3(wn.x, tn.y + wn.y, tn.x + wn.z));
  if (w.y >= w.z) return normalize(vec3(tn.x + wn.x, wn.y, tn.y + wn.z));
  return normalize(vec3(tn.x + wn.x, tn.y + wn.y, wn.z));` : `
  vec3 accum = vec3(0.0);
  if (w.x > 0.06) {
    vec3 tn = texture2D(nrmTex, wp.zy * sc).xyz * 2.0 - 1.0;
    tn.xy *= str;
    vec3 worldN = vec3(wn.x, tn.y + wn.y, tn.x + wn.z);
    accum += worldN * w.x;
  }
  if (w.y > 0.06) {
    vec3 tn = texture2D(nrmTex, wp.xz * sc).xyz * 2.0 - 1.0;
    tn.xy *= str;
    vec3 worldN = vec3(tn.x + wn.x, wn.y, tn.y + wn.z);
    accum += worldN * w.y;
  }
  if (w.z > 0.06) {
    vec3 tn = texture2D(nrmTex, wp.xy * sc).xyz * 2.0 - 1.0;
    tn.xy *= str;
    vec3 worldN = vec3(tn.x + wn.x, tn.y + wn.y, wn.z);
    accum += worldN * w.z;
  }
  return normalize(accum);`}
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Cached once here & reused in <roughnessmap_fragment> and <normal_fragment_maps> (saves 9 fetches + 4 fBm octaves/px!)
vec3 dsWn = normalize(vDsWn);
vec3 dsTw = dsTriBlend(dsWn);
vec3 dsTriOrm = dsSampleTriOrm(roughnessMap, vDsWp, dsTw, uTriScale);
{
  float macroNoise = dsFbm(vDsWp.xz * ${isMesa ? '0.015' : '0.085'} + vDsWp.y * 0.025);
  float macroMix = smoothstep(0.28, 0.72, macroNoise);

  // True 3-axis triplanar Albedo lookup (ZERO UV stretching, ZERO repeating tile grid!)
  vec3 triAlb = dsSampleTriTex(map, vDsWp, dsTw, uTriScale, macroMix);

  // Multi-scale crisp world-space triplanar + procedural rock texture & fracture noise!
  // On far mesas (200-350m away), boost macro rock facets, columnar shadow chutes & ledge cracks so surfaces NEVER look flat/smooth!
  float latTilt = (vDsWp.x * 0.006 + vDsWp.z * 0.004) + (dsFbm(vec2(vDsWp.x * 0.032, vDsWp.z * 0.032)) - 0.5) * ${isMesa ? '0.45' : '0.16'};
  float yBed = vDsWp.y + latTilt;
  float bedBroad = dsFbm(vec2(yBed * ${isMesa ? '0.09' : '0.24'}, 2.7));
  float bedMid = dsFbm(vec2(yBed * ${isMesa ? '0.32' : '0.78'}, 9.1));
  float bedFine = dsNoise(vec2(yBed * ${isMesa ? '1.10' : '2.35'}, 4.3));
  float strata = clamp(bedBroad * 0.46 + bedMid * 0.34 + bedFine * 0.20, 0.0, 1.0);
  // Wide distance-readable horizontal bedding crevices & recessed dark shale bands
  float bedCrack = smoothstep(${isMesa ? '0.72, 0.90' : '0.84, 0.96'}, dsNoise(vec2(yBed * ${isMesa ? '0.38' : '1.15'}, vDsWp.x * 0.03 + 1.3)));

  // High-contrast sunlit Monument Valley terracotta/rust/ochre sandstone palette
  vec3 cUmber = vec3(${isMesa ? '0.16, 0.075, 0.048' : '0.18, 0.115, 0.075'});
  vec3 cSienna = vec3(${isMesa ? '0.44, 0.185, 0.095' : '0.36, 0.215, 0.125'});
  vec3 cOchre = vec3(${isMesa ? '0.62, 0.325, 0.155' : '0.51, 0.345, 0.215'});
  vec3 cBuff  = vec3(${isMesa ? '0.72, 0.450, 0.240' : '0.64, 0.475, 0.315'});
  vec3 rockCol = mix(cUmber, cSienna, smoothstep(0.14, 0.40, strata));
  rockCol = mix(rockCol, cOchre, smoothstep(0.36, 0.66, strata));
  rockCol = mix(rockCol, cBuff, smoothstep(0.62, 0.90, strata));

  // Crisp coarse+fine rock mottling & real triplanar sandstone albedo detail (strong contrast on far mesas!)
  float macroRock = dsFbm(vec2(vDsWp.x * ${isMesa ? '0.055' : '0.24'} + vDsWp.z * ${isMesa ? '0.048' : '0.22'}, vDsWp.y * ${isMesa ? '0.045' : '0.16'}));
  float grainRock = dsFbm(vec2(vDsWp.x * ${isMesa ? '0.18' : '0.82'} - vDsWp.z * ${isMesa ? '0.15' : '0.66'}, vDsWp.y * ${isMesa ? '0.14' : '0.58'}));
  float albLuma = dot(triAlb, vec3(0.299, 0.587, 0.114));
  float detailGain = clamp((albLuma - 0.38) * ${isMesa ? '1.85' : '1.25'} + (macroRock - 0.5) * ${isMesa ? '0.65' : '0.28'} + (grainRock - 0.5) * ${isMesa ? '0.45' : '0.20'} + 0.88, 0.38, 1.48);
  rockCol *= detailGain;

  // Bold vertical columnar fracture chutes, dark shadow gullies & iron desert varnish streaks!
  float vCol = abs(dsFbm(vec2(vDsWp.x * ${isMesa ? '0.14' : '0.65'} + vDsWp.z * ${isMesa ? '0.12' : '0.58'}, vDsWp.y * ${isMesa ? '0.018' : '0.06'})) - 0.5);
  float vChute = (1.0 - smoothstep(0.0, ${isMesa ? '0.105' : '0.055'}, vCol)) * (1.0 - smoothstep(0.50, 0.86, dsWn.y));
  float vCrackField = abs(dsNoise(vec2(vDsWp.x * ${isMesa ? '0.28' : '0.78'} + vDsWp.z * ${isMesa ? '0.24' : '0.70'}, vDsWp.y * ${isMesa ? '0.03' : '0.08'})) - 0.5);
  float vCrack = (1.0 - smoothstep(0.0, ${isMesa ? '0.075' : '0.042'}, vCrackField)) * (1.0 - smoothstep(0.52, 0.86, dsWn.y));
  float vStreak = dsFbm(vec2(vDsWp.x * ${isMesa ? '0.18' : '0.54'} + vDsWp.z * ${isMesa ? '0.15' : '0.48'}, vDsWp.y * ${isMesa ? '0.012' : '0.04'}));
  float varnish = smoothstep(0.46, 0.82, vStreak) * (1.0 - smoothstep(0.42, 0.82, dsWn.y));
  float creaseDark = clamp(bedCrack * 0.62 + vChute * ${isMesa ? '0.68' : '0.32'} + vCrack * 0.58 + varnish * ${isMesa ? '0.42' : '0.24'}, 0.0, 0.84);
  rockCol = mix(rockCol, cUmber * 0.48, creaseDark);

  // Triplanar crevice AO darkening + strong under-ledge shadow bias
  float triAO = mix(${isMesa ? '0.38' : '0.52'}, 1.0, clamp(dsTriOrm.r, 0.0, 1.0));
  float underLedge = smoothstep(-0.04, -0.52, dsWn.y);
  rockCol *= triAO * (1.0 - underLedge * 0.40);

  // Warm sunset sand dust settling naturally on horizontal caprock & talus shoulders
  float grain = dsFbm(vDsWp.xz * ${isMesa ? '0.09' : '0.38'} + vec2(3.1, 1.7));
  vec3 sandDust = mix(vec3(0.52, 0.34, 0.20), vec3(0.74, 0.49, 0.27), grain);
  float topMask = smoothstep(0.46, 0.82, dsWn.y + (grain - 0.5) * 0.22) * uDustStr;
  rockCol = mix(rockCol, sandDust, topMask);

  // Sunset aerial perspective haze: cool lavender-blue on shadow sides -> warm apricot-gold toward low sunset sun!
  float dist = length(vDsWp - cameraPosition);
  vec3 viewDir = normalize(vDsWp - cameraPosition + vec3(0.0, 0.0, 1e-4));
  float sunAlign = pow(max(dot(viewDir, normalize(vec3(-0.94, 0.26, 0.16))), 0.0), 1.4);
  vec3 violetHaze = vec3(0.46, 0.40, 0.56);
  vec3 sunsetHaze = vec3(0.94, 0.58, 0.32);
  vec3 hazeCol = mix(violetHaze, sunsetHaze, sunAlign * 0.82 + 0.12);
  float fogT = smoothstep(${isMesa ? '175.0' : '64.0'}, ${isMesa ? '480.0' : '270.0'}, dist) * ${isMesa ? '0.42' : 'uHazeStr'};
  diffuseColor.rgb = mix(rockCol, hazeCol, clamp(fogT, 0.0, 0.62));
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
  vec3 worldPerturb = dsTriNormalWorld(normalMap, vDsWp, dsWn, dsTw, uTriScale, uNrmStr);
  ${isMesa ? `
  // Extra distance-readable procedural vertical flute & horizontal ledge normal relief (zero NaN!)
  float flN = sin(vDsWp.x * 0.38 + dsNoise(vec2(vDsWp.z * 0.12, vDsWp.y * 0.04)) * 3.8);
  float brN = sin(vDsWp.y * 0.85 + dsNoise(vDsWp.xz * 0.08) * 2.2);
  float crN = (dsNoise(vec2(vDsWp.x * 0.42 + vDsWp.z * 0.34, vDsWp.y * 0.26)) - 0.5) * 2.0;
  vec3 macroPert = vec3(flN * 0.36 + crN * 0.24, brN * 0.34 + crN * 0.16, flN * 0.22);
  worldPerturb = normalize(worldPerturb + macroPert * (1.0 - smoothstep(0.65, 0.94, dsWn.y)) + vec3(0.0, 1e-4, 0.0));` : ''}
  normal = normalize(mat3(viewMatrix) * worldPerturb);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness * clamp(mix(0.76, 0.98, dsTriOrm.g), 0.72, 0.99);`,
      );
  };
  mat.customProgramCacheKey = () => `ds_tri_rock_${opts.keySuffix}_${isMob ? 'm' : 'd'}`;
}

/**
 * Environment 02 — Hot Desert (Concept-Art Matched Hyper-Real Edition!)
 * Grounded dynamically to each level's exact launch/landing deck anchors:
 *   - Solid sculpted layered terracotta sandstone cliff mesa directly beneath the right landing deck
 *   - Rocky sandstone bedrock framing the bolted steel piers on the left launch deck
 *   - Deep continuous dry cracked arroyo canyon carving back into sweeping golden sand dunes
 *   - Full 360° seamless dune sea (1200 m × 1200 m) + 13 Monument Valley atmospheric flat-top mesas
 *   - Fractured sandstone boulders + feathery alpha-cutout sagebrush shrubs + drifting dust motes
 */
export function buildDesertWorld(
  envGroup: THREE.Group,
  loader: AssetLoader,
  groundY: number,
  anchors: DesertDeckAnchors,
  isMobile = false,
): DesertWorldResult {
  // Low ~15° golden-hour sunset sun (-86, 23, 15) carving dramatic rims & violet-blue shadows!
  const sunDir = new THREE.Vector3(-0.94, 0.26, 0.16).normalize();

  const root = new THREE.Group();
  root.name = 'DesertWorldRoot';
  envGroup.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const fxSkipObjects: THREE.Object3D[] = [];
  const windTime = { value: 0 };

  // Step 2: Full PBR map sets (Albedo sRGB, Normal OpenGL +Y Linear, packed ORM Linear: R=AO, G=Roughness, B=Metal)
  const sandAlbedo = loader.loadTexture('./assets/textures/desert/T_DesertSand_Albedo.png', true, 1);
  const sandNormal = loader.loadTexture('./assets/textures/desert/T_DesertSand_Normal.png', false, 1);
  const sandORM = loader.loadTexture('./assets/textures/desert/T_DesertSand_ORM.png', false, 1);
  const arroyoAlbedo = loader.loadTexture('./assets/textures/desert/T_ArroyoDirt_Albedo.png', true, 1);
  const arroyoNormal = loader.loadTexture('./assets/textures/desert/T_ArroyoDirt_Normal.png', false, 1);
  const arroyoORM = loader.loadTexture('./assets/textures/desert/T_ArroyoDirt_ORM.png', false, 1);
  const rockAlbedo = loader.loadTexture('./assets/textures/desert/T_SandstoneCliff_Albedo.png', true, 1);
  const rockNormal = loader.loadTexture('./assets/textures/desert/T_SandstoneCliff_Normal.png', false, 1);
  const rockORM = loader.loadTexture('./assets/textures/desert/T_SandstoneCliff_ORM.png', false, 1);
  const plateauAlbedo = loader.loadTexture('./assets/textures/desert/T_PlateauDirt_Albedo.png', true, 1);
  const plateauNormal = loader.loadTexture('./assets/textures/desert/T_PlateauDirt_Normal.png', false, 1);
  const plateauORM = loader.loadTexture('./assets/textures/desert/T_PlateauDirt_ORM.png', false, 1);
  const mesaAlbedo = loader.loadTexture('./assets/textures/desert/T_MesaRock_Albedo.png', true, 1);
  const mesaNormal = loader.loadTexture('./assets/textures/desert/T_MesaRock_Normal.png', false, 1);
  const mesaORM = loader.loadTexture('./assets/textures/desert/T_MesaRock_ORM.png', false, 1);

  // Share UV0 natively for aoMap on Three.js 0.172 + RepeatWrapping for triplanar sampling!
  for (const orm of [sandORM, arroyoORM, rockORM, plateauORM, mesaORM]) {
    orm.channel = 0;
  }
  for (const t of [rockAlbedo, rockNormal, rockORM, mesaAlbedo, mesaNormal, mesaORM, plateauAlbedo, plateauNormal, plateauORM]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }

  const scrubTex = createDesertScrubTexture();
  const aoTex = createContactAO(128);
  disposables.push(scrubTex, aoTex);

  // Materials — unified red-orange sandstone palette + full Albedo/Normal/Roughness/AO PBR!
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: rockAlbedo,
    normalMap: rockNormal,
    normalScale: new THREE.Vector2(1.75, 1.75),
    roughnessMap: rockORM,
    aoMap: rockORM,
    aoMapIntensity: 0.95,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.72,
  });
  applySandstoneWorldShader(cliffMat, { isMesa: false, isMobile, dustStrength: 0.48, hazeStrength: 0.16, triScale: 0.21, keySuffix: 'cliff_tri_v6' });

  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: rockAlbedo,
    normalMap: rockNormal,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: rockORM,
    aoMap: rockORM,
    aoMapIntensity: 0.90,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.68,
  });
  applySandstoneWorldShader(boulderMat, { isMesa: false, isMobile, dustStrength: 0.42, hazeStrength: 0.10, triScale: 0.31, keySuffix: 'boulder_tri_v6' });

  const mesaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mesaAlbedo,
    normalMap: mesaNormal,
    normalScale: new THREE.Vector2(2.6, 2.6),
    roughnessMap: mesaORM,
    aoMap: mesaORM,
    aoMapIntensity: 0.96,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.48,
  });
  applySandstoneWorldShader(mesaMat, { isMesa: true, isMobile, dustStrength: 0.26, hazeStrength: 0.42, triScale: 0.088, keySuffix: 'mesa_tri_sunset_v10' });

  const plateauCapMat = new THREE.MeshStandardMaterial({
    color: 0xb89062,
    map: plateauAlbedo,
    normalMap: plateauNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: plateauORM,
    aoMap: plateauORM,
    aoMapIntensity: 0.85,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.68,
  });
  disposables.push(cliffMat, boulderMat, mesaMat, plateauCapMat);

  // ---------------------------------------------------------------------------
  // 1. Unified Foreground Arroyo Floor + 360° Sharp-Crested Golden Sand Dunes
  // ---------------------------------------------------------------------------
  const gapCenter = (anchors.launchX2 + anchors.landingX1) * 0.5;
  const gapHalf = Math.max(4.8, (anchors.landingX1 - anchors.launchX2) * 0.5);

  // Asymmetric desert dune wave: gentle windward rise (0..0.72) -> crisp razor crest -> steep leeward slip face (0.72..1.0)!
  const asymDuneWave = (phase: number): number => {
    const u = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
    const crestAt = 0.72;
    if (u < crestAt) {
      const t = u / crestAt;
      return Math.pow(t, 1.32); // Gentle curved windward slope
    }
    const t = (1 - u) / (1 - crestAt);
    return Math.pow(t, 0.86); // Steep straighter leeward avalanche slip face!
  };

  const duneFieldHeight = (x: number, z: number): number => {
    const distFromPlay = Math.hypot(
      Math.max(0, anchors.launchX1 - 10 - x, x - (anchors.landingX2 + 16)),
      Math.max(0, -14 - z, z - 18),
    );
    const duneRamp = smoothstep(4.0, 42.0, distFromPlay);

    // Sweeping sinuous barchan/transverse ridges aligned perpendicular to desert wind (-X -> +X)!
    const warp1 = Math.sin(z * 0.022 + 0.4) * 16.0 + Math.cos(z * 0.011 - 0.8) * 14.0 + (fbm(x * 0.009, z * 0.009, 2) - 0.5) * 12.0;
    const phase1 = (x + warp1) * 0.068 + z * 0.021;
    const r1 = asymDuneWave(phase1);

    const warp2 = Math.cos(x * 0.015 - 0.5) * 11.0 + Math.sin(z * 0.019) * 8.0;
    const phase2 = (x + warp2) * 0.044 - z * 0.032 + 1.9;
    const r2 = asymDuneWave(phase2);

    const macro = (fbm(x * 0.008 + 2.1, z * 0.008 - 3.7, 3) - 0.5) * 3.0;
    const amp = 6.2 + smoothstep(42.0, 200.0, distFromPlay) * 8.4;
    const gapDip =
      1.0 -
      0.34 *
        Math.exp(-(((x - gapCenter) / 56.0) ** 2)) *
        Math.exp(-(((z + 88.0) / 62.0) ** 2));
    const horizonRise = smoothstep(230.0, 560.0, Math.hypot(x, z)) * 4.8;

    return groundY + 1.3 + (r1 * 0.72 + r2 * 0.28) * amp * gapDip * duneRamp + macro * duneRamp + horizonRise;
  };

  // Shared deterministic arroyo terrain height (includes seamless sculpted sand buildup at cliff & pier bases!)
  const arroyoHeightAt = (x: number, z: number): number => {
    const ravX = gapCenter + Math.sin(z * 0.068 - 0.4) * 2.2 - z * 0.06;
    const dxRav = Math.abs(x - ravX);
    const n1 = fbm(x * 0.14 + 5.2, z * 0.14 - 3.1, 3) - 0.5;
    const n2 = fbm(x * 0.38 - 1.7, z * 0.38 + 4.9, 2) - 0.5;
    let y = groundY + 0.15 + smoothstep(8.0, -56.0, z) * 4.4 + n1 * 0.65 + n2 * 0.22;
    const bankRise = smoothstep(gapHalf * 0.58, gapHalf * 1.45, dxRav);
    const northOpen = smoothstep(-28.0, -52.0, z);
    y += bankRise * (2.6 + smoothstep(gapHalf * 1.6, gapHalf * 4.2, dxRav) * 1.4) * (1.0 - northOpen * 0.72);
    const bx = Math.max(smoothstep(anchors.launchX1 - 8, anchors.launchX1 - 38, x), smoothstep(anchors.landingX2 + 12, anchors.landingX2 + 46, x));
    const bz = Math.max(smoothstep(-26.0, -68.0, z), smoothstep(14.0, 38.0, z));
    const duneBlend = Math.max(bx, bz);
    if (duneBlend > 0) {
      y = THREE.MathUtils.lerp(y, duneFieldHeight(x, z), duneBlend);
    }

    // Seamless continuous windblown sand buildup hugging the full right cliff wall foot (zero seams!)
    if (anchors.hasSolidLanding) {
      const cliffSpan = smoothstep(anchors.landingX1 - 3.5, anchors.landingX1 + 2.5, x) *
        smoothstep(anchors.landingX2 + 9.0, anchors.landingX2 + 1.0, x);
      const cliffDistZ = z - 6.0;
      const cliffSlope = Math.exp(-(((cliffDistZ) / 5.4) ** 2)) * (cliffDistZ > -2.5 ? 1.0 : 0.65);
      const wave = 0.78 + 0.36 * fbm(x * 0.18 + 2.1, z * 0.18 - 1.3, 2);
      y += cliffSpan * cliffSlope * 1.55 * wave;
    }

    // Subtle windblown sand drifts piled softly around left launch pier footings
    const lfx1 = anchors.launchX1 + 2.8;
    const lfx2 = anchors.launchX2 - 1.4;
    const d1 = (x - lfx1) * (x - lfx1) + (z - 2.2) * (z - 2.2);
    const d2 = (x - lfx2) * (x - lfx2) + (z - 2.2) * (z - 2.2);
    y += (Math.exp(-d1 / 14.0) + Math.exp(-d2 / 12.0)) * 0.42;

    return y;
  };

  // Inner foreground arroyo + ravine floor (leaner grid on mobile!)
  const arroyoGeo = new THREE.PlaneGeometry(170, 120, isMobile ? 52 : 96, isMobile ? 36 : 68);
  arroyoGeo.rotateX(-Math.PI / 2);
  const aPos = arroyoGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < aPos.count; i++) {
    const x = aPos.getX(i) + gapCenter;
    const z = aPos.getZ(i) - 18;
    aPos.setXYZ(i, x, arroyoHeightAt(x, z), z);
  }
  arroyoGeo.computeVertexNormals();

  // Step 5: Dual-normal world-space sand + cracked earth shader with anti-tiling breakup!
  const arroyoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: arroyoAlbedo,
    normalMap: arroyoNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: arroyoORM,
    aoMap: arroyoORM,
    aoMapIntensity: 0.88,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.72,
  });
  arroyoAlbedo.wrapS = arroyoAlbedo.wrapT = THREE.RepeatWrapping;
  arroyoNormal.wrapS = arroyoNormal.wrapT = THREE.RepeatWrapping;
  arroyoORM.wrapS = arroyoORM.wrapT = THREE.RepeatWrapping;
  sandAlbedo.wrapS = sandAlbedo.wrapT = THREE.RepeatWrapping;
  sandNormal.wrapS = sandNormal.wrapT = THREE.RepeatWrapping;
  sandORM.wrapS = sandORM.wrapT = THREE.RepeatWrapping;
  arroyoMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSandMap = { value: sandAlbedo };
    shader.uniforms.uSandNorm = { value: sandNormal };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vArWp;\nvarying vec3 vArWn;`)
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>\nvec4 awp = modelMatrix * vec4(transformed, 1.0);\nvArWp = awp.xyz;\nvArWn = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uSandMap;
uniform sampler2D uSandNorm;
varying vec3 vArWp;
varying vec3 vArWn;
float arHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float arNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(arHash(i), arHash(i + vec2(1.0, 0.0)), f.x), mix(arHash(i + vec2(0.0, 1.0)), arHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float arFbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < ${isMobile ? 2 : 3}; i++) { v += a * arNoise(p); p *= 2.07; a *= 0.5; }
  return v;
}
vec2 arRot(vec2 uv) {
  return mat2(0.8192, -0.5736, 0.5736, 0.8192) * (uv * 0.41) + vec2(7.3, 13.7);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Cached for reuse in <normal_fragment_maps> (eliminates duplicate arFbm/normal work!)
vec3 arWn = normalize(vArWn);
float arSandMix = 0.0;
{
  // Anti-tiled cracked alkali earth in ravine wash vs wind-rippled golden sand on banks/dunes
  vec2 crackUv = vArWp.xz * 0.24;
  vec2 sandUv = vArWp.xz * 0.13;
  float macro = arFbm(vArWp.xz * 0.065 + vec2(3.1, -1.7));
  float macroRot = smoothstep(0.28, 0.72, macro);

  vec3 crack0 = texture2D(map, crackUv).rgb;
  vec3 crackCol = ${isMobile ? 'crack0 * vec3(1.10, 0.90, 0.68);' : 'mix(crack0, texture2D(map, arRot(crackUv + vec2(2.4, 5.1))).rgb, macroRot * 0.65) * vec3(1.10, 0.90, 0.68);'}

  vec3 sand0 = texture2D(uSandMap, sandUv).rgb;
  vec3 sandCol = ${isMobile ? 'sand0;' : 'mix(sand0, texture2D(uSandMap, arRot(sandUv + vec2(4.7, 1.3))).rgb, macroRot * 0.55);'}
  float sandLuma = dot(sandCol, vec3(0.299, 0.587, 0.114));
  // Sun-bleached golden-buff desert sand matching 02_hot_desert.jpg & dunes seamlessly!
  sandCol = mix(vec3(0.50, 0.33, 0.165), vec3(0.76, 0.55, 0.305), clamp(sandLuma * 1.15, 0.0, 1.0));

  // Blend cracked mud primarily in low dry ravine wash; golden wind-rippled sand dominates banks & distance
  float driftMask = arFbm(vArWp.xz * 0.095 + vec2(-2.2, 4.1));
  float farSand = smoothstep(-8.0, -34.0, vArWp.z);
  float highBank = smoothstep(${(groundY + 0.55).toFixed(2)}, ${(groundY + 2.65).toFixed(2)}, vArWp.y);
  arSandMix = clamp(smoothstep(0.38, 0.74, driftMask) * 0.62 + highBank * 0.74 + farSand * 0.78, 0.0, 1.0);
  vec3 col = mix(crackCol * 0.88, sandCol * vec3(0.94, 0.88, 0.78), arSandMix);
  // Subtle dry ochre dusting on steep bank slopes (let REAL sun + cool sky Hemisphere carve light & shadow!)
  float steep = 1.0 - smoothstep(0.58, 0.88, arWn.y);
  col = mix(col, vec3(0.46, 0.31, 0.17), steep * 0.28);
  diffuseColor.rgb = col;
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
  vec3 tnMix = vec3(0.0, 0.0, 1.0);
  vec2 ripUvA = vArWp.xz * vec2(0.38, 0.11);
  vec2 ripUvB = mat2(0.96, -0.28, 0.28, 0.96) * vArWp.xz * vec2(0.76, 0.22);
  vec3 tnSandA = texture2D(uSandNorm, ripUvA).xyz * 2.0 - 1.0;
  vec3 tnSand = ${isMobile ? 'normalize(vec3(tnSandA.xy * 0.85, 1.0));' : 'normalize(vec3(tnSandA.xy * 0.72 + (texture2D(uSandNorm, ripUvB).xyz * 2.0 - 1.0).xy * 0.42, 1.0));'}
  if (arSandMix > 0.96) {
    tnMix = tnSand;
  } else if (arSandMix < 0.04) {
    vec3 tnCrack = texture2D(normalMap, vArWp.xz * 0.24).xyz * 2.0 - 1.0;
    tnMix = tnCrack * vec3(1.55, 1.55, 1.0);
  } else {
    vec3 tnCrack = texture2D(normalMap, vArWp.xz * 0.24).xyz * 2.0 - 1.0;
    tnMix = normalize(mix(tnCrack * vec3(1.55, 1.55, 1.0), tnSand, arSandMix));
  }
  vec3 worldN = normalize(vec3(arWn.x + tnMix.x * 0.58, max(0.25, arWn.y), arWn.z + tnMix.y * 0.58));
  normal = normalize(mat3(viewMatrix) * worldN);
}`,
      );
  };
  arroyoMat.customProgramCacheKey = () => `ds_arroyo_v7_${isMobile ? 'm' : 'd'}`;
  const arroyoMesh = new THREE.Mesh(arroyoGeo, arroyoMat);
  arroyoMesh.receiveShadow = true;
  arroyoMesh.name = 'DesertArroyoTerrain';
  root.add(arroyoMesh);
  disposables.push(arroyoGeo, arroyoMat);

  // Optimized 360° sharp-crested dunes (mobile 64×64 cuts ~70% dune tris!)
  const duneGeo = new THREE.PlaneGeometry(1250, 1250, isMobile ? 64 : 120, isMobile ? 64 : 120);
  duneGeo.rotateX(-Math.PI / 2);
  const dPos = duneGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dPos.count; i++) {
    const x = dPos.getX(i);
    const z = dPos.getZ(i);
    let y = duneFieldHeight(x, z);
    // Tuck smoothly beneath inner arroyo terrain so ZERO seam or hump pokes through foreground silt!
    const inInnerX = smoothstep(anchors.launchX1 - 74, anchors.launchX1 - 52, x) * smoothstep(anchors.landingX2 + 86, anchors.landingX2 + 60, x);
    const inInnerZ = smoothstep(-78.0, -56.0, z) * smoothstep(46.0, 28.0, z);
    y -= inInnerX * inInnerZ * 4.4;
    dPos.setXYZ(i, x, y, z);
  }
  duneGeo.computeVertexNormals();

  const duneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sandAlbedo,
    normalMap: sandNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: sandORM,
    aoMap: sandORM,
    aoMapIntensity: 0.72,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });
  duneMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDnWp;\nvarying vec3 vDnWn;`)
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>\nvec4 dnwp = modelMatrix * vec4(transformed, 1.0);\nvDnWp = dnwp.xyz;\nvDnWn = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDnWp;\nvarying vec3 vDnWn;`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec3 rip = texture2D(map, vDnWp.xz * 0.065).rgb;
  // True golden-ochre sand albedo (real Directional + cool blue Hemisphere lights carve sunlit gold vs blue shadows!)
  // Sunset-lit golden-ochre sand + lavender-blue ↔ warm-apricot horizon haze
  float rLuma = dot(rip, vec3(0.3, 0.59, 0.11));
  vec3 baseSand = mix(vec3(0.50, 0.30, 0.145), vec3(0.76, 0.49, 0.225), clamp(rLuma * 1.12, 0.0, 1.0));
  float dist = length(vDnWp - cameraPosition);
  vec3 viewDir = normalize(vDnWp - cameraPosition + vec3(0.0, 0.0, 1e-4));
  float sunAlign = pow(max(dot(viewDir, normalize(vec3(-0.94, 0.26, 0.16))), 0.0), 1.4);
  vec3 hazeCol = mix(vec3(0.46, 0.40, 0.56), vec3(0.94, 0.58, 0.32), sunAlign * 0.82 + 0.12);
  float haze = smoothstep(135.0, 440.0, dist) * 0.40;
  diffuseColor.rgb = mix(baseSand, hazeCol, haze);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
  // Fine subtle wind-ripple normal map across two non-harmonic scales (natural sand, zero corduroy stripes!)
  vec3 wnD = normalize(vDnWn);
  vec2 rUvA = vDnWp.xz * vec2(0.42, 0.16);
  vec2 rUvB = mat2(0.95, -0.31, 0.31, 0.95) * vDnWp.xz * vec2(0.88, 0.34);
  vec3 nA = texture2D(normalMap, rUvA).xyz * 2.0 - 1.0;
  vec3 nB = texture2D(normalMap, rUvB).xyz * 2.0 - 1.0;
  float ripMask = smoothstep(260.0, 45.0, length(vDnWp - cameraPosition));
  float ripWave = (cos(vDnWp.x * 6.8 + sin(vDnWp.z * 0.9) * 2.4) * 0.075 + cos(vDnWp.x * 12.4 + vDnWp.z * 1.1) * 0.035) * ripMask;
  vec2 pert = (nA.xy * 0.32 + nB.xy * 0.18) * ripMask + vec2(ripWave, ripWave * 0.22);
  vec3 worldN = normalize(vec3(wnD.x + pert.x * 0.24, max(0.32, wnD.y), wnD.z + pert.y * 0.24));
  normal = normalize(mat3(viewMatrix) * worldN);
}`,
      );
  };
  duneMat.customProgramCacheKey = () => 'ds_dunes_v5';
  const duneMesh = new THREE.Mesh(duneGeo, duneMat);
  duneMesh.receiveShadow = true; // Real cliff/gantry/ridge shadows cut crisply across the dunes!
  duneMesh.name = 'DesertDunes360';
  root.add(duneMesh);
  disposables.push(duneGeo, duneMat);

  // ---------------------------------------------------------------------------
  // 2. Solid Eroded Sandstone Cliff Buttresses — BATCHED into 1 single draw call!
  // ---------------------------------------------------------------------------
  const cliffParts: THREE.BufferGeometry[] = [];
  const tmpMat4 = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3(1, 1, 1);

  const pushCliffPart = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx: number, ry: number, rz: number, sc = 1) => {
    tmpPos.set(x, y, z);
    tmpEuler.set(rx, ry, rz);
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.setScalar(sc);
    tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
    cliffParts.push(bakeForMerge(geo, tmpMat4));
    geo.dispose();
  };

  const addCliffButtress = (
    _parent: THREE.Group,
    cx: number,
    baseY: number,
    topY: number,
    cz: number,
    sx: number,
    sz: number,
    yaw: number,
    seed: number,
    lod: 'hero' | 'mid' = 'hero',
  ) => {
    const h = Math.max(1.4, topY - baseY);
    const geo = createErodedCliffButtressGeo(sx, h, sz, seed, lod);
    pushCliffPart(geo, cx, baseY + h * 0.5, cz, 0, yaw, 0);

    // Optional angular projecting caprock ledge shard (breaks straight top edges, embedded deep!)
    if (lod === 'hero' && h > 4.2 && hash2(seed, 3.9) > 0.42) {
      const capH = Math.min(2.2, h * 0.30);
      const capGeo = createErodedBoulderGeo(sx * 0.40, capH * 0.56, sz * 0.34, seed + 41.7);
      const side = hash2(seed, 7.2) > 0.5 ? 1 : -1;
      pushCliffPart(
        capGeo,
        cx + side * sx * 0.14,
        topY - capH * 0.52,
        cz + sz * 0.28,
        0.03,
        yaw + (hash2(seed, 5.5) - 0.5) * 0.4,
        (hash2(seed, 8.1) - 0.5) * 0.06,
      );
    }
  };

  const cliffsGroup = new THREE.Group();
  cliffsGroup.name = 'DesertSandstoneCliffs';
  root.add(cliffsGroup);

  if (anchors.hasSolidLanding) {
    const lX1 = anchors.landingX1;
    const lX2 = anchors.landingX2;
    const lY = anchors.landingY - 0.08;
    const span = lX2 - lX1;
    const segs = Math.max(4, Math.ceil(span / 6.0));
    // Solid continuous vertically fluted terracotta cliff wall right beneath the entire landing deck!
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const px = THREE.MathUtils.lerp(lX1 + 2.2, lX2 + 1.6, t);
      addCliffButtress(cliffsGroup, px, groundY - 2.6, lY, -0.3 + (i % 2 === 0 ? 0.55 : -0.45), 8.2, 10.8, (i % 2 === 0 ? 0.08 : -0.09), 100 + i * 23, 'hero');
    }
    // Dramatic jutting sculpted sandstone cliff buttresses forming the chasm wall & foreground face!
    addCliffButtress(cliffsGroup, lX1 + 1.6, groundY - 2.6, lY - 0.06, 3.6, 5.8, 6.4, 0.22, 171, 'hero');
    addCliffButtress(cliffsGroup, lX1 + 7.2, groundY - 2.6, lY - 0.14, 4.3, 8.0, 6.8, -0.16, 189, 'hero');
    addCliffButtress(cliffsGroup, lX1 + 14.8, groundY - 2.6, lY - 0.20, 4.9, 9.4, 7.6, 0.12, 205, 'hero');
    addCliffButtress(cliffsGroup, lX1 + 23.4, groundY - 2.6, lY - 0.32, 5.2, 10.6, 8.2, -0.14, 223, 'hero');
    // Right-side extension tapering into golden sand dunes
    addCliffButtress(cliffsGroup, lX2 + 7.2, groundY - 1.4, lY - 0.95, 1.8, 12.2, 11.4, 0.10, 241, 'mid');
    addCliffButtress(cliffsGroup, lX2 + 17.5, groundY - 1.2, lY - 2.6, -2.6, 13.6, 12.4, -0.16, 259, 'mid');
    // Rear cliff shoulder extending behind landing plateau toward the arroyo exit
    addCliffButtress(cliffsGroup, lX1 + 3.4, groundY - 1.4, lY - 0.15, -9.8, 8.6, 10.2, 0.18, 277, 'mid');
    addCliffButtress(cliffsGroup, lX1 + 12.2, groundY - 1.2, lY - 0.65, -13.2, 11.2, 11.0, -0.12, 293, 'mid');
    // Angular protruding talus rock shelves anchored low at the cliff foot
    pushCliffPart(createErodedBoulderGeo(3.4, 1.9, 3.6, 311), lX1 - 0.4, groundY + 1.2, 2.4, 0.06, 0.38, -0.05);
    pushCliffPart(createErodedBoulderGeo(3.8, 2.2, 4.4, 329), lX1 + 0.1, groundY + 1.5, -4.8, -0.04, -0.32, 0.04);
  }

  // Left sandstone bedrock outcrops cradling launch viaduct piers (seated deep in sand!)
  const laX1 = anchors.launchX1;
  const laX2 = anchors.launchX2;
  addCliffButtress(cliffsGroup, laX1 - 7.0, groundY - 2.6, anchors.launchY - 0.72, 0.5, 12.6, 11.8, -0.14, 401, 'hero');
  addCliffButtress(cliffsGroup, laX1 - 15.6, groundY - 2.6, anchors.launchY - 2.0, -3.2, 14.4, 13.0, 0.16, 419, 'mid');
  addCliffButtress(cliffsGroup, laX1 + 2.0, groundY - 2.6, groundY + 2.1, 6.2, 7.6, 5.4, 0.22, 437, 'mid');
  addCliffButtress(cliffsGroup, laX2 - 4.2, groundY - 2.6, groundY + 1.8, 6.4, 6.8, 4.8, -0.20, 455, 'mid');
  addCliffButtress(cliffsGroup, laX2 - 2.8, groundY - 2.6, groundY + 2.9, -8.2, 9.0, 7.6, 0.12, 473, 'mid');

  // Midground receding twin arroyo canyon walls (grounded deep below sand — zero floating slabs!)
  for (let i = 0; i < 6; i++) {
    const z = -16 - i * 8.2;
    const cx = gapCenter + Math.sin(z * 0.068 - 0.4) * 2.2 - z * 0.06;
    const hDecay = Math.max(2.6, 8.2 - i * 0.95);
    addCliffButtress(cliffsGroup, cx + gapHalf + 3.8 + i * 0.7, groundY - 4.2, groundY + hDecay, z, 8.4 + i * 0.8, 9.2, (i % 2 ? 0.22 : -0.16), 500 + i * 29, 'mid');
    addCliffButtress(cliffsGroup, cx - gapHalf - 3.6 - i * 0.8, groundY - 4.2, groundY + hDecay * 0.92, z - 2.0, 8.2 + i * 0.8, 9.0, (i % 2 ? -0.18 : 0.16), 600 + i * 31, 'mid');
  }

  const mergedCliffsGeo = mergeGeometries(cliffParts, false);
  for (const p of cliffParts) p.dispose();
  if (mergedCliffsGeo) {
    const cliffsMesh = new THREE.Mesh(mergedCliffsGeo, cliffMat);
    cliffsMesh.name = 'DesertSandstoneCliffsMerged';
    cliffsMesh.castShadow = true;
    cliffsMesh.receiveShadow = true;
    cliffsGroup.add(cliffsMesh);
    disposables.push(mergedCliffsGeo);
  }

  // Soft wind-blown sand drift apron lapping over the left edge of the launch deck!
  const driftGeo = new THREE.PlaneGeometry(11.5, 5.4, 24, 12);
  driftGeo.rotateX(-Math.PI / 2);
  const drPos = driftGeo.attributes.position as THREE.BufferAttribute;
  // Feather both left & right edges smoothly onto the deck (zero sharp seam edge!)
  for (let i = 0; i < drPos.count; i++) {
    const lx = drPos.getX(i);
    const lz = drPos.getZ(i);
    const u = (lx + 5.75) / 11.5; // 0 left, 1 right fading into deck
    const v = 1.0 - Math.abs(lz / 2.7);
    const h = Math.max(0, smoothstep(0.0, 0.22, u) * Math.pow(1 - u, 1.55) * smoothstep(0.0, 0.55, v) * (0.14 + 0.12 * fbm(lx * 0.55, lz * 0.55, 2)));
    drPos.setY(i, h);
  }
  driftGeo.computeVertexNormals();
  const driftMat = new THREE.MeshStandardMaterial({
    color: 0xcab08a,
    map: sandAlbedo,
    normalMap: sandNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: sandORM,
    aoMap: sandORM,
    aoMapIntensity: 0.45,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const drift = new THREE.Mesh(driftGeo, driftMat);
  drift.position.set(laX1 + 4.8, anchors.launchY - 0.015, -0.25);
  drift.receiveShadow = true;
  root.add(drift);
  disposables.push(driftGeo, driftMat);

  // Continuous weathered approach road left of launchX1 reusing already-loaded PBR textures (zero black load flash!)
  const approachGeo = new THREE.BoxGeometry(28, 1.1, 5.4);
  const aUv = approachGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < aUv.count; i++) {
    aUv.setXY(i, aUv.getX(i) * 4.0, aUv.getY(i));
  }
  const approachMat = new THREE.MeshStandardMaterial({
    color: 0xc2b29c,
    map: plateauAlbedo,
    normalMap: plateauNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.48,
  });
  const approachMesh = new THREE.Mesh(approachGeo, approachMat);
  approachMesh.position.set(laX1 - 14.0, anchors.launchY - 0.555, 0);
  approachMesh.receiveShadow = true;
  approachMesh.castShadow = false;
  approachMesh.name = 'DesertApproachRoadL';
  root.add(approachMesh);
  disposables.push(approachGeo, approachMat);

  // ---------------------------------------------------------------------------
  // 3. 360° Iconic Monument Valley Flat-Top Mesas — BATCHED into 1 draw call!
  // ---------------------------------------------------------------------------
  const mesaParts: THREE.BufferGeometry[] = [];
  const addMesa = (cx: number, cz: number, rx: number, rz: number, height: number, seed: number, segs = 56) => {
    // 14 terraced profile rings for dramatic Monument Valley ledges, recessed alcoves & crisp caprock cornice!
    const profile: Array<[number, number]> = [
      [0.00, 1.92],
      [0.12, 1.56],
      [0.24, 1.28],
      [0.34, 1.13],
      [0.42, 1.04],
      [0.48, 0.97], // lower shale undercut
      [0.54, 1.02], // protruding sandstone bench
      [0.64, 0.99],
      [0.69, 0.91], // deep mid-cliff alcove notch
      [0.75, 0.98], // upper cliff shelf
      [0.84, 0.95],
      [0.91, 0.98], // sharp caprock overhang cornice
      [0.97, 0.94],
      [1.00, 0.88],
    ];
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const p1 = hash2(seed, 1.3) * 6.28;
    const p2 = hash2(seed, 2.7) * 6.28;
    const p3 = hash2(seed, 4.1) * 6.28;
    const baseY = groundY + 1.5;

    for (let ri = 0; ri < profile.length; ri++) {
      const [hFrac, rScale] = profile[ri];
      const y = baseY + hFrac * height;
      const flute = hFrac < 0.28 ? 0.14 : 0.30;
      for (let s = 0; s <= segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        // Bold jagged vertical spires, buttresses, deep gullies & chipped rock facets!
        const rNoise = ridgedFbm(Math.cos(ang) * 2.2 + seed * 0.31, Math.sin(ang) * 2.2 + hFrac * 0.9 - seed * 0.17, 3);
        const rib = 1.0 - Math.abs(Math.sin(ang * 11 + p3));
        const crag = 1.0 - Math.abs(Math.cos(ang * 21 + p1 * 1.4));
        const chimney = (fbm(ang * 4.5 + seed, hFrac * 1.4, 2) - 0.5) * 0.26;
        const lobe =
          1.0 +
          0.18 * Math.sin(ang * 3 + p1) +
          0.12 * Math.cos(ang * 5 + p2) +
          flute * (rib * rib * 1.15 - 0.42) +
          flute * 0.62 * (crag * crag - 0.44) +
          (rNoise - 0.48) * 0.32 +
          chimney;
        const px = cx + Math.cos(ang) * rx * rScale * lobe;
        const pz = cz + Math.sin(ang) * rz * rScale * lobe;
        const py = y + (hFrac > 0.90 ? (Math.sin(ang * 7 + p2) * 0.75 + Math.cos(ang * 17 + p3) * 0.65) : (rNoise - 0.5) * 0.85);
        positions.push(px, py, pz);
        uvs.push((s / segs) * 4.0, hFrac * (height / 20.0));
      }
    }
    const stride = segs + 1;
    for (let ri = 0; ri < profile.length - 1; ri++) {
      for (let s = 0; s < segs; s++) {
        const a = ri * stride + s;
        const b = a + 1;
        const c = (ri + 1) * stride + s + 1;
        const d = (ri + 1) * stride + s;
        indices.push(a, d, b, b, d, c);
      }
    }
    // Flat caprock summit disc
    const capCenterIdx = positions.length / 3;
    positions.push(cx, baseY + height, cz);
    uvs.push(0.5, 0.5);
    const topStart = (profile.length - 1) * stride;
    for (let s = 0; s < segs; s++) {
      indices.push(capCenterIdx, topStart + s + 1, topStart + s);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesaParts.push(bakeForMerge(geo));
    geo.dispose();
  };

  // North horizon skyline — scaled segment counts for mobile TBDR vs crisp desktop silhouettes
  addMesa(-112, -198, 42, 30, 56, 11, isMobile ? 36 : 64);  // Hero towering red mesa far left
  addMesa(-72, -268, 44, 28, 30, 12, isMobile ? 30 : 52);   // Layered ridge extending left-center
  addMesa(-8, -338, 56, 30, 21, 13, isMobile ? 26 : 44);    // Low hazy center tabletop horizon
  addMesa(66, -264, 48, 30, 32, 14, isMobile ? 30 : 52);    // Right-center twin mesa 1
  addMesa(142, -236, 54, 34, 38, 15, isMobile ? 32 : 56);   // Right-center twin mesa 2
  addMesa(216, -198, 48, 30, 35, 16, isMobile ? 28 : 48);   // Far right bluff behind gantry
  addMesa(172, -182, 22, 16, 22, 17, isMobile ? 24 : 40);   // Low foreground butte right
  // Side & rear 360° mesas (endless Monument Valley from every angle!)
  addMesa(248, 38, 48, 32, 34, 19, 32);
  addMesa(262, 168, 52, 34, 38, 20, 32);
  addMesa(24, 295, 58, 34, 32, 21, 32);
  addMesa(-198, 204, 50, 32, 38, 22, 32);
  addMesa(-264, 22, 46, 30, 34, 23, 32);

  const mergedMesasGeo = mergeGeometries(mesaParts, false);
  for (const p of mesaParts) p.dispose();
  if (mergedMesasGeo) {
    const mesasMesh = new THREE.Mesh(mergedMesasGeo, mesaMat);
    mesasMesh.name = 'DesertMesasMerged';
    root.add(mesasMesh);
    disposables.push(mergedMesasGeo);
  }

  // ---------------------------------------------------------------------------
  // 4. Eroded Angular Sandstone Boulders + Instanced Pebbles + Scrub
  //    (Sand buildup is sculpted directly into arroyoHeightAt for zero seams!)
  // ---------------------------------------------------------------------------
  const boulderGeos = [
    createErodedBoulderGeo(1.95, 1.12, 1.48, 701),
    createErodedBoulderGeo(1.42, 0.98, 1.18, 709),
    createErodedBoulderGeo(0.96, 0.68, 0.88, 717),
    createErodedBoulderGeo(1.68, 0.76, 1.32, 733),
    createErodedBoulderGeo(1.15, 1.18, 1.05, 747),
  ];
  disposables.push(...boulderGeos);

  const bSpots: Array<[number, number, number, number, number, number]> = [
    // [x, y, z, scale, yaw, geoIdx] — big/medium angular talus sunk deeply (35-45%) into sand & clustered at cliff bases!
    [gapCenter - 1.4, arroyoHeightAt(gapCenter - 1.4, 7.6) - 0.10, 7.6, 1.52, 0.4, 0],
    [gapCenter + 2.6, arroyoHeightAt(gapCenter + 2.6, 5.2) - 0.12, 5.2, 1.24, -0.8, 3],
    [gapCenter - 2.9, arroyoHeightAt(gapCenter - 2.9, 2.5) - 0.10, 2.5, 1.08, 1.2, 1],
    [gapCenter + 1.8, arroyoHeightAt(gapCenter + 1.8, -1.8) - 0.12, -1.8, 1.28, -0.5, 4],
    [gapCenter - 1.0, arroyoHeightAt(gapCenter - 1.0, -7.2) - 0.14, -7.2, 1.44, 0.9, 0],
    // Fallen angular talus rubble clustered right along the right sandstone cliff base!
    [anchors.landingX1 + 0.3, arroyoHeightAt(anchors.landingX1 + 0.3, 5.8) - 0.18, 5.8, 1.72, 0.52, 0],
    [anchors.landingX1 + 2.2, arroyoHeightAt(anchors.landingX1 + 2.2, 6.4) - 0.14, 6.4, 0.94, 1.12, 2],
    [anchors.landingX1 + 4.4, arroyoHeightAt(anchors.landingX1 + 4.4, 6.6) - 0.18, 6.6, 1.46, -0.94, 4],
    [anchors.landingX1 + 6.4, arroyoHeightAt(anchors.landingX1 + 6.4, 7.0) - 0.14, 7.0, 0.88, 0.34, 2],
    [anchors.landingX1 + 9.2, arroyoHeightAt(anchors.landingX1 + 9.2, 7.0) - 0.18, 7.0, 1.38, 1.35, 3],
    [anchors.landingX1 + 14.4, arroyoHeightAt(anchors.landingX1 + 14.4, 7.2) - 0.22, 7.2, 1.74, -0.45, 0],
    [anchors.landingX1 + 16.5, arroyoHeightAt(anchors.landingX1 + 16.5, 7.5) - 0.12, 7.5, 0.96, 2.05, 1],
    [anchors.landingX1 + 20.8, arroyoHeightAt(anchors.landingX1 + 20.8, 7.6) - 0.18, 7.6, 1.50, 0.88, 1],
    // Bottom-left bedrock talus around launch concrete footings
    [laX1 + 2.2, arroyoHeightAt(laX1 + 2.2, 6.0) - 0.20, 6.0, 1.85, 0.3, 0],
    [laX1 + 4.4, arroyoHeightAt(laX1 + 4.4, 6.6) - 0.12, 6.6, 0.95, 1.8, 2],
    [laX2 - 3.6, arroyoHeightAt(laX2 - 3.6, 5.8) - 0.16, 5.8, 1.38, -0.7, 4],
    [laX2 - 1.2, arroyoHeightAt(laX2 - 1.2, 6.6) - 0.12, 6.6, 0.96, 1.1, 2],
    // Rim rubble tucked tightly into cliff shoulder ledges
    [gapCenter + 0.5, arroyoHeightAt(gapCenter + 0.5, 9.2) - 0.08, 9.2, 0.72, 0.2, 2],
    [anchors.landingX1 + 3.8, anchors.landingY - 0.08, 3.6, 0.58, 0.5, 2],
    [anchors.landingX1 + 10.6, anchors.landingY - 0.08, 3.8, 0.52, -0.4, 2],
  ];

  // Crisp low-poly angular sandstone pebbles (detail=0 cuts ~19k tris vs detail=1 and looks sharper!)
  const pebbleGeo = new THREE.IcosahedronGeometry(0.18, 0);
  const pp = pebbleGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    const px = pp.getX(i);
    const py = pp.getY(i);
    const pz = pp.getZ(i);
    const chip = 0.74 + hash2(px * 9.1 + pz * 3.7, py * 7.3) * 0.44;
    pp.setXYZ(i, px * chip * 1.24, py * 0.58 * chip, pz * chip);
  }
  pebbleGeo.computeVertexNormals();
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: rockAlbedo,
    normalMap: rockNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: rockORM,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.46,
  });
  const pebbleCount = isMobile ? 120 : 320;
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
  pebbleInst.name = 'DesertInstancedPebbles';
  pebbleInst.castShadow = false;
  pebbleInst.receiveShadow = true;
  const pDummy = new THREE.Object3D();
  const pCol = new THREE.Color();
  // Muted dusty sandstone shades matching cliffs exactly (zero candy red-orange!)
  const pebblePalette = [0xa88260, 0x937050, 0xb9946e, 0x7a5c42, 0xc3a07c];
  const clusterAnchors: Array<[number, number, number]> = [
    [anchors.landingX1 + 0.8, 5.6, 3.6],
    [anchors.landingX1 + 6.8, 6.4, 4.2],
    [anchors.landingX1 + 14.5, 6.9, 4.8],
    [anchors.landingX1 + 21.0, 7.2, 4.4],
    [laX1 + 2.6, 5.8, 3.8],
    [laX2 - 2.4, 5.9, 3.2],
    [gapCenter - 1.6, 6.8, 4.0],
    [gapCenter + 2.2, 4.4, 3.4],
    [gapCenter - 0.8, -6.5, 3.8],
    [gapCenter + 1.8, -1.6, 3.0],
  ];
  for (let i = 0; i < pebbleCount; i++) {
    const r1 = hash2(i * 1.37, 4.1);
    const r2 = hash2(i * 2.91, 9.7);
    const r3 = hash2(i * 5.13, 2.3);
    const r4 = hash2(i * 7.41, 1.9);
    let px = 0;
    let py = 0;
    let pz = 0;
    let sc = 1;
    if (i < 250) {
      // Natural radial clustering around cliff bases & talus boulders (sparse clean windblown sand elsewhere!)
      const [ax, az, spread] = clusterAnchors[i % clusterAnchors.length];
      const ang = r1 * Math.PI * 2;
      const rad = Math.pow(r2, 1.85) * spread;
      px = ax + Math.cos(ang) * rad;
      pz = az + Math.sin(ang) * rad * 0.72;
      // Mix big cobbles (2.8x), medium stones (1.2x), and tiny gravel (0.35x)
      sc = r3 > 0.86 ? 2.1 + r4 * 1.35 : r3 > 0.42 ? 0.85 + r4 * 0.85 : 0.34 + r4 * 0.42;
      py = arroyoHeightAt(px, pz) - 0.045 * sc; // Sunk 35-50% deep into the sand!
    } else if (i < 292) {
      // Sparse weathered gravel hugging the dry wash edges
      px = gapCenter + (r1 > 0.5 ? 1 : -1) * (gapHalf * 0.42 + r2 * 2.6);
      pz = -20 + r3 * 28;
      sc = 0.42 + r4 * 1.15;
      py = arroyoHeightAt(px, pz) - 0.045 * sc;
    } else {
      // Tiny rim stones right along the edge of the landing mesa plateau
      px = anchors.landingX1 + 0.6 + r1 * Math.max(8, anchors.landingX2 - anchors.landingX1 - 2);
      pz = r2 > 0.5 ? 2.8 + r3 * 1.2 : -3.4 - r3 * 0.9;
      sc = 0.36 + r4 * 0.72;
      py = anchors.landingY - 0.04 * sc;
    }
    pDummy.position.set(px, py, pz);
    pDummy.rotation.set(r1 * 0.35, r2 * Math.PI * 2, r3 * 0.35);
    pDummy.scale.set(sc * (0.85 + r1 * 0.45), sc * (0.62 + r3 * 0.40), sc * (0.85 + r2 * 0.40));
    pDummy.updateMatrix();
    pebbleInst.setMatrixAt(i, pDummy.matrix);
    pCol.setHex(pebblePalette[i % pebblePalette.length]);
    pebbleInst.setColorAt(i, pCol);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  root.add(pebbleInst);
  fxSkipObjects.push(pebbleInst);
  disposables.push(pebbleGeo, pebbleMat);

  // Grounded soft Contact AO decals under ALL boulders AND desert sagebrush bushes (1 InstancedMesh draw!)
  const bushCoords: Array<[number, number, number, number]> = [
    // Arroyo floor & canyon edges (grounded accurately via arroyoHeightAt!)
    [gapCenter - 2.2, arroyoHeightAt(gapCenter - 2.2, 6.2) - 0.06, 6.2, 1.15],
    [gapCenter + 1.8, arroyoHeightAt(gapCenter + 1.8, 3.8) - 0.06, 3.8, 1.05],
    [gapCenter - 0.6, arroyoHeightAt(gapCenter - 0.6, -0.4) - 0.06, -0.4, 1.25],
    [gapCenter + 1.5, arroyoHeightAt(gapCenter + 1.5, -5.8) - 0.06, -5.8, 0.95],
    [gapCenter - 2.1, arroyoHeightAt(gapCenter - 2.1, -10.2) - 0.06, -10.2, 1.18],
    [gapCenter + 0.9, arroyoHeightAt(gapCenter + 0.9, -15.4) - 0.06, -15.4, 1.02],
    // Foreground left around bedrock & footings
    [laX1 + 4.8, arroyoHeightAt(laX1 + 4.8, 6.4) - 0.06, 6.4, 1.15],
    [laX2 - 2.6, arroyoHeightAt(laX2 - 2.6, 6.2) - 0.06, 6.2, 1.05],
    // Right cliff rim beside crates & drums
    [anchors.landingX1 + 1.8, anchors.landingY - 0.02, 3.2, 0.95],
    [anchors.landingX1 + 7.2, anchors.landingY - 0.02, 3.4, 1.12],
    [anchors.landingX1 + 15.8, anchors.landingY - 0.02, 3.3, 1.08],
    [anchors.landingX1 + 21.5, anchors.landingY - 0.02, 3.0, 0.92],
    [anchors.landingX2 - 2.5, anchors.landingY - 0.02, -3.2, 1.05],
    [anchors.landingX1 + 4.0, anchors.landingY - 0.02, -3.6, 0.88],
  ];

  const aoGeo = new THREE.PlaneGeometry(1, 1);
  aoGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.88, depthWrite: false });
  const aoInst = new THREE.InstancedMesh(aoGeo, aoMat, bSpots.length + bushCoords.length);
  aoInst.name = 'DesertContactAO';
  aoInst.userData.skipGTAO = true;
  disposables.push(aoGeo, aoMat);

  const boulderParts: THREE.BufferGeometry[] = [];
  const aoDummy = new THREE.Object3D();
  bSpots.forEach(([bx, by, bz, sc, yaw, gi], idx) => {
    tmpPos.set(bx, by, bz);
    tmpEuler.set(hash2(bx, bz) * 0.16, yaw, hash2(bz, bx) * 0.14);
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.setScalar(sc);
    tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
    boulderParts.push(bakeForMerge(boulderGeos[gi], tmpMat4));

    const aoY = bz > -20 && bz < 12 && bx > anchors.landingX1 && bx < anchors.landingX2 && Math.abs(by - anchors.landingY) < 0.3
      ? anchors.landingY + 0.02
      : arroyoHeightAt(bx, bz) + 0.03;
    aoDummy.position.set(bx, aoY, bz);
    aoDummy.rotation.set(0, 0, 0);
    aoDummy.scale.set(sc * 2.5, 1, sc * 2.1);
    aoDummy.updateMatrix();
    aoInst.setMatrixAt(idx, aoDummy.matrix);
  });
  bushCoords.forEach(([bx, by, bz, sc], bi) => {
    aoDummy.position.set(bx, by + 0.03, bz);
    aoDummy.rotation.set(0, 0, 0);
    aoDummy.scale.set(sc * 1.9, 1, sc * 1.9);
    aoDummy.updateMatrix();
    aoInst.setMatrixAt(bSpots.length + bi, aoDummy.matrix);
  });
  aoInst.instanceMatrix.needsUpdate = true;
  root.add(aoInst);
  fxSkipObjects.push(aoInst);

  const mergedBouldersGeo = mergeGeometries(boulderParts, false);
  for (const p of boulderParts) p.dispose();
  if (mergedBouldersGeo) {
    const bouldersMesh = new THREE.Mesh(mergedBouldersGeo, boulderMat);
    bouldersMesh.name = 'DesertBouldersMerged';
    bouldersMesh.castShadow = true;
    bouldersMesh.receiveShadow = true;
    root.add(bouldersMesh);
    disposables.push(mergedBouldersGeo);
  }

  // Alpha-cutout feathery desert sagebrush via InstancedMesh (3 crossed cards per bush = 1 draw call!)
  const bushCardGeo = new THREE.PlaneGeometry(1.75, 1.55);
  bushCardGeo.translate(0, 0.70, 0);
  const bushMat = new THREE.MeshStandardMaterial({
    map: scrubTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });
  bushMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWindTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float wPhase = instanceMatrix[3][0] * 0.45 + instanceMatrix[3][2] * 0.37;
float sway = smoothstep(0.0, 1.0, uv.y);
transformed.x += sin(uWindTime * 2.2 + wPhase) * 0.06 * sway;`,
      );
  };
  bushMat.customProgramCacheKey = () => 'ds_scrub_wind';

  const bushInst = new THREE.InstancedMesh(bushCardGeo, bushMat, bushCoords.length * 3);
  bushInst.userData.skipGTAO = true;
  bushInst.castShadow = false; // Avoid alpha-tested discard inside shadow map pass on mobile TBDR GPUs
  bushInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let bIdx = 0;
  for (const [bx, by, bz, sc] of bushCoords) {
    const baseYaw = hash2(bx, bz) * Math.PI;
    for (let k = 0; k < 3; k++) {
      dummy.position.set(bx, by, bz);
      dummy.rotation.set(0, baseYaw + (k * Math.PI) / 3, (hash2(bx + k, bz) - 0.5) * 0.12);
      dummy.scale.setScalar(sc * (0.88 + k * 0.08));
      dummy.updateMatrix();
      bushInst.setMatrixAt(bIdx++, dummy.matrix);
    }
  }
  bushInst.instanceMatrix.needsUpdate = true;
  root.add(bushInst);
  fxSkipObjects.push(bushInst);
  disposables.push(bushCardGeo, bushMat);

  // ---------------------------------------------------------------------------
  // 5. Planar Alkali Mirage Reflection — DESKTOP ONLY (skips full-scene 2nd render on mobile GPUs!)
  let mirageMat: THREE.ShaderMaterial | null = null;
  if (!isMobile) {
    const mirageY = arroyoHeightAt(gapCenter, -12.0) + 0.09;
    const mirageGeo = new THREE.PlaneGeometry(11.5, 22.0);
    const mirageShader = {
      name: 'DesertMirageReflectorShader',
      uniforms: {
        color: { value: new THREE.Color(0xffffff) },
        tDiffuse: { value: null },
        textureMatrix: { value: new THREE.Matrix4() },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUvRef;
        varying vec2 vLocalUv;
        varying vec3 vWp;
        void main() {
          vLocalUv = uv;
          vUvRef = textureMatrix * vec4(position, 1.0);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        varying vec4 vUvRef;
        varying vec2 vLocalUv;
        varying vec3 vWp;
        float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float mNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          vec2 c = (vLocalUv - 0.5) * 2.0;
          float n = mNoise(vWp.xz * 0.24 + vec2(uTime * 0.08, -uTime * 0.05));
          float dist = length(c * vec2(1.15, 0.92)) + (n - 0.5) * 0.35;
          float mask = 1.0 - smoothstep(0.32, 0.92, dist);
          if (mask < 0.01) discard;
          vec2 shimmer = vec2(sin(vWp.z * 2.8 + uTime * 3.1) * 0.004, cos(vWp.x * 2.2 - uTime * 2.4) * 0.003);
          vec2 uvRef = clamp(vUvRef.xy / max(vUvRef.w, 0.001) + shimmer, vec2(0.002), vec2(0.998));
          vec3 refl = clamp(texture2D(tDiffuse, uvRef).rgb, vec3(0.0), vec3(4.0));
          vec3 viewDir = normalize(cameraPosition - vWp);
          float fresnel = pow(max(1.0 - max(viewDir.y, 0.0), 0.0), 3.4);
          vec3 alkaliTint = mix(vec3(0.70, 0.57, 0.40), refl * vec3(1.05, 0.96, 0.86), 0.78);
          float alpha = mask * mix(0.10, 0.42, fresnel);
          gl_FragColor = vec4(alkaliTint, alpha);
        }
      `,
    };
    const mirageReflector = new Reflector(mirageGeo, {
      clipBias: 0.004,
      textureWidth: 256,
      textureHeight: 128,
      color: 0xffffff,
      multisample: 0,
      shader: mirageShader,
    });
    mirageReflector.rotation.x = -Math.PI / 2;
    mirageReflector.position.set(gapCenter - 0.4, mirageY, -12.0);
    mirageReflector.name = 'DesertMirageReflector';
    mirageReflector.userData.skipGTAO = true;
    mirageMat = mirageReflector.material as THREE.ShaderMaterial;
    mirageMat.transparent = true;
    mirageMat.depthWrite = false;

    let mirageReflecting = false;
    let mirageFrame = 0;
    let mirageHasRendered = false;
    const origMirageBefore = mirageReflector.onBeforeRender;
    mirageReflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      if (mirageReflecting) return;
      mirageFrame++;
      if (mirageHasRendered && mirageFrame % 3 !== 0) return;
      mirageHasRendered = true;
      mirageReflecting = true;
      const prev = fxSkipObjects.map((o) => o.visible);
      for (const o of fxSkipObjects) o.visible = false;
      try {
        origMirageBefore.call(this, renderer, scene, camera, geometry, material, group);
      } finally {
        for (let i = 0; i < fxSkipObjects.length; i++) fxSkipObjects[i].visible = prev[i];
        mirageReflecting = false;
      }
    };
    root.add(mirageReflector);
    disposables.push(mirageGeo, mirageMat, mirageReflector.getRenderTarget());
  }

  // ---------------------------------------------------------------------------
  // 6. Volumetric Desert Fog Sheets & Diagonal Golden Sun Shafts (lean overdraw on mobile!)
  // ---------------------------------------------------------------------------
  const volGroup = new THREE.Group();
  volGroup.name = 'DesertVolumetricFog';
  const volMats: THREE.ShaderMaterial[] = [];

  const fogSheetGeo = new THREE.PlaneGeometry(1, 1);
  const fogLayers: Array<[number, number, number, number, number, number, number]> = isMobile
    ? [
        [gapCenter - 6, groundY + 7.2, -46, 130, 26, 0.12, 0.025],
        [gapCenter, groundY + 15.0, -168, 320, 56, 0.16, 0.012],
      ]
    : [
        [gapCenter, groundY + 4.8, -14, 78, 16, 0.09, 0.04],
        [gapCenter - 6, groundY + 7.2, -46, 130, 26, 0.12, 0.025],
        [gapCenter + 8, groundY + 10.5, -96, 210, 38, 0.14, 0.018],
        [gapCenter, groundY + 15.0, -168, 320, 56, 0.16, 0.012],
      ];
  fogLayers.forEach(([fx, fy, fz, fw, fh, fop, fsp], i) => {
    const fMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: fop },
        uSpeed: { value: fsp },
        uSeed: { value: i * 1.7 + 0.5 },
        uColor: { value: new THREE.Color(0xe6ad84) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uOpacity, uSpeed, uSeed;
        uniform vec3 uColor;
        varying vec2 vUv;
        float vfHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vfNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(vfHash(i), vfHash(i + vec2(1.0, 0.0)), f.x), mix(vfHash(i + vec2(0.0, 1.0)), vfHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float n1 = vfNoise(vec2(vUv.x * 3.2 - uTime * uSpeed + uSeed, vUv.y * 2.0 + uSeed));
          float n2 = vfNoise(vec2(vUv.x * 6.5 - uTime * uSpeed * 1.6, vUv.y * 3.5));
          float wisp = smoothstep(0.24, 0.85, n1 * 0.65 + n2 * 0.35);
          float hFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.36, vUv.y);
          float xFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          float a = wisp * hFade * xFade * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const fm = new THREE.Mesh(fogSheetGeo, fMat);
    fm.position.set(fx, fy, fz);
    fm.scale.set(fw, fh, 1);
    fm.userData.skipGTAO = true;
    volGroup.add(fm);
    volMats.push(fMat);
    disposables.push(fMat);
  });

  // Subtle horizon heat-shimmer band drifting gently over the distant mesas!
  const shimmerMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float w1 = sin(vUv.x * 38.0 - uTime * 3.4 + vUv.y * 12.0);
        float w2 = sin(vUv.x * 74.0 + uTime * 2.1 - vUv.y * 22.0);
        float wave = smoothstep(-0.3, 0.9, w1 * 0.6 + w2 * 0.4);
        float yMask = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float xMask = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        float a = wave * yMask * xMask * 0.11;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(vec3(0.76, 0.82, 0.90), vec3(0.95, 0.84, 0.68), vUv.x), a);
      }
    `,
  });
  const shimmerBand = new THREE.Mesh(fogSheetGeo, shimmerMat);
  shimmerBand.position.set(gapCenter, groundY + 12.5, -142);
  shimmerBand.scale.set(360, 24, 1);
  shimmerBand.userData.skipGTAO = true;
  volGroup.add(shimmerBand);
  volMats.push(shimmerMat);
  disposables.push(shimmerMat);

  // Subtle diagonal low-angle golden sunbeam shafts streaming from upper-left sun!
  const rayGeo = new THREE.PlaneGeometry(1, 1);
  const rayConfigs: Array<[number, number, number, number, number, number]> = isMobile
    ? [[gapCenter - 6, groundY + 12.0, -18, 13.0, 40, 0.11]]
    : [
        [gapCenter - 12, groundY + 11.5, -10, 11.5, 38, 0.125],
        [gapCenter + 2, groundY + 13.0, -22, 14.0, 44, 0.105],
        [anchors.landingX1 + 6, groundY + 12.0, -6, 10.5, 36, 0.095],
      ];
  rayConfigs.forEach(([rx, ry, rz, rw, rh, ra], idx) => {
    const rMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uAlpha: { value: ra },
        uSeed: { value: idx * 2.3 + 1.1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uAlpha, uSeed;
        varying vec2 vUv;
        void main() {
          float edgeX = pow(max(1.0 - abs(vUv.x - 0.5) * 2.0, 0.0), 2.1);
          float fadeY = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.20, vUv.y);
          float shimmer = 0.78 + 0.22 * sin(vUv.x * 12.0 + uTime * 0.45 + uSeed);
          float a = edgeX * fadeY * shimmer * uAlpha;
          if (a < 0.002) discard;
          gl_FragColor = vec4(vec3(1.0, 0.68, 0.34) * a, a);
        }
      `,
    });
    const ray = new THREE.Mesh(rayGeo, rMat);
    ray.position.set(rx, ry, rz);
    ray.rotation.z = -0.86; // aligned diagonally with low-angle upper-left sun!
    ray.scale.set(rw, rh, 1);
    ray.userData.skipGTAO = true;
    volGroup.add(ray);
    volMats.push(rMat);
    disposables.push(rMat);
  });
  root.add(volGroup);
  fxSkipObjects.push(volGroup);
  disposables.push(fogSheetGeo, rayGeo);

  // ---------------------------------------------------------------------------
  // 7. Upgraded 2-Layer Desert Particle System (Dust Plumes + Golden Sand Motes)
  // ---------------------------------------------------------------------------
  const plumeTex = createDustPlumeTexture(128);
  const plumeCount = isMobile ? 14 : 42;
  const plumePos = new Float32Array(plumeCount * 3);
  const plumeSeeds = new Float32Array(plumeCount);
  for (let i = 0; i < plumeCount; i++) {
    if (i < 16) {
      // Hero billowing sunlit dust plumes trailing across the left launch edge (like concept art!)
      plumePos[i * 3] = laX1 + Math.random() * 14.0;
      plumePos[i * 3 + 1] = anchors.launchY + 0.6 + Math.random() * 3.8;
      plumePos[i * 3 + 2] = -3.0 + Math.random() * 6.5;
    } else {
      // Drifting canyon dust clouds sweeping through the gorge and across dunes
      plumePos[i * 3] = (Math.random() - 0.5) * 90;
      plumePos[i * 3 + 1] = groundY + 1.8 + Math.random() * 9.5;
      plumePos[i * 3 + 2] = -42 + Math.random() * 52;
    }
    plumeSeeds[i] = Math.random() * Math.PI * 2;
  }
  const plumeGeo = new THREE.BufferGeometry();
  plumeGeo.setAttribute('position', new THREE.BufferAttribute(plumePos, 3));
  plumeGeo.setAttribute('aSeed', new THREE.BufferAttribute(plumeSeeds, 1));
  const plumeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uTex: { value: plumeTex },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vAlpha;
      varying float vHero;
      void main() {
        vec3 p = position;
        float hero = step(aSeed, 2.4);
        float driftX = uTime * (1.1 + fract(aSeed * 2.1) * 1.6);
        p.x = mod(p.x + driftX + 46.0, 92.0) - 46.0;
        p.y += sin(uTime * 0.45 + aSeed * 4.0) * 0.55;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((mix(420.0, 620.0, hero) + fract(aSeed * 3.7) * 280.0) / max(-mv.z, 8.0), 18.0, 128.0);
        vAlpha = 0.16 + 0.08 * sin(uTime * 0.8 + aSeed * 5.0);
        vHero = hero;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex;
      varying float vAlpha;
      void main() {
        vec4 t = texture2D(uTex, gl_PointCoord);
        float a = t.a * vAlpha;
        if (a < 0.005) discard;
        gl_FragColor = vec4(t.rgb, a);
      }
    `,
  });
  const dustPlumes = new THREE.Points(plumeGeo, plumeMat);
  dustPlumes.name = 'DesertDustPlumes';
  dustPlumes.userData.skipGTAO = true;
  root.add(dustPlumes);
  fxSkipObjects.push(dustPlumes);
  disposables.push(plumeTex, plumeGeo, plumeMat);

  const dustCount = isMobile ? 96 : 360;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustSeeds = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 96;
    dustPositions[i * 3 + 1] = groundY + 1.2 + Math.random() * 14.5;
    dustPositions[i * 3 + 2] = -32 + Math.random() * 44;
    dustSeeds[i] = Math.random() * Math.PI * 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeeds, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xf4dcac) },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x = mod(p.x + uTime * (2.4 + fract(aSeed) * 2.8) + 48.0, 96.0) - 48.0;
        p.y += sin(uTime * 0.9 + aSeed * 5.0) * 0.50;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((38.0 + fract(aSeed * 3.1) * 32.0) / max(-mv.z, 4.0), 1.5, 6.2);
        vAlpha = 0.28 + 0.22 * sin(uTime * 1.6 + aSeed * 7.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = smoothstep(0.5, 0.08, d);
        if (soft < 0.01) discard;
        gl_FragColor = vec4(uColor, soft * vAlpha);
      }
    `,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.name = 'DesertSandMotes';
  dustPoints.userData.skipGTAO = true;
  root.add(dustPoints);
  fxSkipObjects.push(dustPoints);
  disposables.push(dustGeo, dustMat);

  // Fast blowing sand-streak ribbons sweeping low across the dunes and canyon wash!
  const streakCount = isMobile ? 16 : 48;
  const streakPos = new Float32Array(streakCount * 3);
  const streakSeeds = new Float32Array(streakCount);
  for (let i = 0; i < streakCount; i++) {
    streakPos[i * 3] = (Math.random() - 0.5) * 90;
    streakPos[i * 3 + 1] = groundY + 1.2 + Math.random() * 11.5;
    streakPos[i * 3 + 2] = -28 + Math.random() * 36;
    streakSeeds[i] = Math.random() * Math.PI * 2;
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  streakGeo.setAttribute('aSeed', new THREE.BufferAttribute(streakSeeds, 1));
  const streakMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xe6c89a) } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vA;
      void main() {
        vec3 p = position;
        float speed = 9.0 + fract(aSeed * 2.7) * 8.0;
        p.x = mod(p.x + uTime * speed + 45.0, 90.0) - 45.0;
        p.y += sin(uTime * 1.4 + aSeed * 6.0) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((140.0 + fract(aSeed * 4.1) * 90.0) / max(-mv.z, 6.0), 8.0, 34.0);
        vA = 0.08 + 0.08 * sin(uTime * 2.2 + aSeed * 5.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float rx = 1.0 - smoothstep(0.08, 0.50, abs(c.x));
        float ry = 1.0 - smoothstep(0.01, 0.09, abs(c.y));
        float a = rx * ry * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  const sandStreaks = new THREE.Points(streakGeo, streakMat);
  sandStreaks.name = 'DesertBlowingSandStreaks';
  sandStreaks.userData.skipGTAO = true;
  root.add(sandStreaks);
  fxSkipObjects.push(sandStreaks);
  disposables.push(streakGeo, streakMat);

  return {
    sunDir,
    update(time: number) {
      windTime.value = time;
      if (mirageMat) mirageMat.uniforms.uTime.value = time;
      plumeMat.uniforms.uTime.value = time;
      dustMat.uniforms.uTime.value = time;
      streakMat.uniforms.uTime.value = time;
      for (const m of volMats) m.uniforms.uTime.value = time;
    },
    dispose() {
      for (const d of disposables) d.dispose();
      root.removeFromParent();
    },
  };
}
