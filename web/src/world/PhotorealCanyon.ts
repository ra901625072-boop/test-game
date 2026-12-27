import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import type { CanyonSkyVariant } from '../shaders/PhotorealSkyDome.ts';
import type { AssetLoader } from './AssetLoader.ts';

export interface PhotorealCanyonResult {
  sunDir: THREE.Vector3;
  balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }>;
  update: (time: number) => void;
  dispose: () => void;
}

interface VariantPalette {
  sunDir: THREE.Vector3;
  waterColor: number;
  sunColor: number;
  distortionScale: number;
  glitterColor: THREE.Color;
  glitterOpacity: number;
  rockBase: THREE.Color;
  rockDark: THREE.Color;
  snowTint: THREE.Color;
  forestTint: THREE.Color;
  sunLightCol: THREE.Color;
  shadeLightCol: THREE.Color;
  hazeCol: THREE.Color;
  hazeAmount: number;
  archTint: number;
  godRayColor: number;
  godRayOpacity: number;
  mistColor: number;
  mistOpacity: number;
  moteColor: number;
  moteOpacity: number;
  bankRockTint: number;
  pineTint: number;
  snowLine: number;
}

const PALETTES: Record<CanyonSkyVariant, VariantPalette> = {
  day: {
    sunDir: new THREE.Vector3(-0.62, 0.17, -0.76).normalize(),
    waterColor: 0x0a2335,
    sunColor: 0xffc04c,
    distortionScale: 1.45,
    glitterColor: new THREE.Color(0xffb83c),
    glitterOpacity: 0.68,
    rockBase: new THREE.Color(0x4b5159),
    rockDark: new THREE.Color(0x1b222c),
    snowTint: new THREE.Color(0xf4f7fc),
    forestTint: new THREE.Color(0x283622),
    sunLightCol: new THREE.Color(1.0, 0.80, 0.48),
    shadeLightCol: new THREE.Color(0.30, 0.42, 0.62),
    hazeCol: new THREE.Color(0xb8c0cc),
    hazeAmount: 0.18,
    archTint: 0xc8aa8a,
    godRayColor: 0xffcc64,
    godRayOpacity: 0.22,
    mistColor: 0xebe4da,
    mistOpacity: 0.36,
    moteColor: 0xffe4a0,
    moteOpacity: 0.62,
    bankRockTint: 0x928270,
    pineTint: 0x4f6338,
    snowLine: 0.36,
  },
  sunset: {
    sunDir: new THREE.Vector3(-0.62, 0.13, -0.77).normalize(),
    waterColor: 0x16243a,
    sunColor: 0xff9a48,
    distortionScale: 0.9,
    glitterColor: new THREE.Color(0xff923c),
    glitterOpacity: 0.38,
    rockBase: new THREE.Color(0x635558),
    rockDark: new THREE.Color(0x2a2434),
    snowTint: new THREE.Color(0xffe0c8),
    forestTint: new THREE.Color(0x283228),
    sunLightCol: new THREE.Color(1.0, 0.62, 0.32),
    shadeLightCol: new THREE.Color(0.36, 0.38, 0.58),
    hazeCol: new THREE.Color(0xb68a84),
    hazeAmount: 0.32,
    archTint: 0xc09c86,
    godRayColor: 0xffa458,
    godRayOpacity: 0.16,
    mistColor: 0xe4beb0,
    mistOpacity: 0.32,
    moteColor: 0xffc688,
    moteOpacity: 0.52,
    bankRockTint: 0x8c786a,
    pineTint: 0x354430,
    snowLine: 0.44,
  },
  dusk: {
    sunDir: new THREE.Vector3(-0.64, 0.09, -0.76).normalize(),
    waterColor: 0x0b1224,
    sunColor: 0xe87a40,
    distortionScale: 0.8,
    glitterColor: new THREE.Color(0xe67238),
    glitterOpacity: 0.26,
    rockBase: new THREE.Color(0x3a3f54),
    rockDark: new THREE.Color(0x181c2e),
    snowTint: new THREE.Color(0x9ca4c2),
    forestTint: new THREE.Color(0x182224),
    sunLightCol: new THREE.Color(0.95, 0.48, 0.28),
    shadeLightCol: new THREE.Color(0.20, 0.25, 0.46),
    hazeCol: new THREE.Color(0x3a3858),
    hazeAmount: 0.4,
    archTint: 0x766e76,
    godRayColor: 0xe87842,
    godRayOpacity: 0.1,
    mistColor: 0x625a78,
    mistOpacity: 0.26,
    moteColor: 0xffaa68,
    moteOpacity: 0.42,
    bankRockTint: 0x565460,
    pineTint: 0x1d2926,
    snowLine: 0.45,
  },
};

// Module-level caches for procedural textures so level switching never recomputes them
let cachedWaterNormals: THREE.DataTexture | null = null;
let cachedMistTex: THREE.CanvasTexture | null = null;
let cachedMoteTex: THREE.CanvasTexture | null = null;

function hash2D(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function ridgedFbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    let n = smoothNoise2D(x * freq, y * freq, seed + i * 19.3);
    n = 1.0 - Math.abs(n * 2.0 - 1.0);
    n = n * n * weight;
    weight = Math.max(0.25, Math.min(1.0, n * 1.8));
    sum += n * amp;
    freq *= 2.12;
    amp *= 0.49;
  }
  return sum;
}

/**
 * Generates & caches a seamless 256x256 capillary water normal map once per session
 * (16x faster load than recomputing 512x512 on every level switch).
 */
function getSeamlessWaterNormals(): THREE.DataTexture {
  if (cachedWaterNormals) return cachedWaterNormals;
  const size = 256;
  const heights = new Float32Array(size * size);
  const waves: Array<[number, number, number, number]> = [
    [2, 5, 0.22, 0.4],
    [-3, 7, 0.16, 1.9],
    [5, -9, 0.12, 3.1],
    [-6, 11, 0.09, 0.8],
    [9, 14, 0.065, 2.7],
    [-11, -17, 0.05, 4.2],
    [15, 23, 0.036, 1.2],
    [-19, 29, 0.025, 3.7],
  ];
  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let h = 0;
      for (const [kx, ky, amp, ph] of waves) {
        h += Math.sin(tau * (kx * u + ky * v) + ph) * amp;
      }
      heights[y * size + x] = h;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const y0 = (y - 1 + size) % size;
    const y1 = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const x0 = (x - 1 + size) % size;
      const x1 = (x + 1) % size;
      const dx = (heights[y * size + x1] - heights[y * size + x0]) * strength;
      const dy = (heights[y1 * size + x] - heights[y0 * size + x]) * strength;
      const invLen = 1.0 / Math.hypot(dx, dy, 1.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedWaterNormals = tex;
  return tex;
}

function getSoftRadialTexture(size: number, innerAlpha: number, isMote: boolean): THREE.CanvasTexture {
  if (isMote && cachedMoteTex) return cachedMoteTex;
  if (!isMote && cachedMistTex) return cachedMistTex;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(255,255,255,${innerAlpha})`);
  grad.addColorStop(0.35, `rgba(255,255,255,${innerAlpha * 0.55})`);
  grad.addColorStop(0.7, `rgba(255,255,255,${innerAlpha * 0.14})`);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (isMote) cachedMoteTex = tex;
  else cachedMistTex = tex;
  return tex;
}

/**
 * Optimized Photorealistic Alpine Lake Canyon:
 *  - Real-time Three.js Water.js planar mirror lake (512x512 RT = 4x faster fill)
 *  - Cached procedural 256x256 seamless wave normal map (zero recompute on level switch)
 *  - 7 alpine peaks sharing ONE single ShaderMaterial via per-vertex aHNorm (56x56 = 3x fewer tris)
 *  - Instanced pine trunks, pine needle cards, grass tufts & 56 boulders (213 -> 4 draw calls!)
 *  - GPU vertex-animated pollen motes (zero per-frame CPU buffer upload)
 */
export function buildPhotorealCanyon(
  envGroup: THREE.Group,
  loader: AssetLoader,
  groundY: number,
  variant: CanyonSkyVariant,
): PhotorealCanyonResult {
  const pal = PALETTES[variant];
  const root = new THREE.Group();
  root.name = `PhotorealCanyon_${variant}`;
  envGroup.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  const birds: Array<{ group: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  const mistPlanes: Array<{ mesh: THREE.Mesh; baseX: number; speed: number; phase: number }> = [];

  // --- Shared Hyper-Real PBR Textures ---
  const rockTex = loader.loadTexture('./assets/textures/hyper/T_MountainRock_Hyper_Albedo.png', true, 1);
  const rockNorm = loader.loadTexture('./assets/textures/hyper/T_MountainRock_Hyper_Normal.png', false, 1);
  const snowTex = loader.loadTexture('./assets/textures/hyper/T_Snow_Albedo.png', true, 1);
  const snowNorm = loader.loadTexture('./assets/textures/hyper/T_Snow_Normal.png', false, 1);
  const pineAlpha = loader.loadTexture('./assets/textures/hyper/T_PineNeedle_Alpha.png', true, 1);
  pineAlpha.wrapS = THREE.ClampToEdgeWrapping;
  pineAlpha.wrapT = THREE.ClampToEdgeWrapping;
  const grassAlpha = loader.loadTexture('./assets/textures/hyper/T_CliffGrass_Alpha.png', true, 1);
  grassAlpha.wrapS = THREE.ClampToEdgeWrapping;
  grassAlpha.wrapT = THREE.ClampToEdgeWrapping;
  const woodTex = loader.loadTexture('./assets/textures/hyper/T_WoodCrate_Hyper_Albedo.png', true, 1);
  const woodNorm = loader.loadTexture('./assets/textures/hyper/T_WoodCrate_Hyper_Normal.png', false, 1);

  // =========================================================================
  // 1. REAL-TIME PLANAR MIRROR LAKE (512x512 RT for 4x faster fill)
  // =========================================================================
  const waterGeo = new THREE.PlaneGeometry(520, 340);
  const water = new Water(waterGeo, {
    textureWidth: 512,
    textureHeight: 512,
    waterNormals: getSeamlessWaterNormals(),
    sunDirection: pal.sunDir.clone(),
    sunColor: pal.sunColor,
    waterColor: pal.waterColor,
    distortionScale: pal.distortionScale,
    clipBias: 0.004,
    fog: false,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(4, groundY, -78);
  const waterUniforms = (water.material as THREE.ShaderMaterial).uniforms;
  waterUniforms['size'].value = 22.0;
  root.add(water);
  disposables.push(waterGeo, water.material as THREE.Material);

  // Additive golden sunrise glitter path shimmering across the left lake surface
  const glitterGeo = new THREE.PlaneGeometry(54, 185);
  glitterGeo.rotateX(-Math.PI / 2);
  const glitterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: pal.glitterColor.clone() },
      uOpacity: { value: pal.glitterOpacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float xFade = exp(-pow((vUv.x - 0.5) * 2.8, 2.0));
        float yFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float row = floor(vUv.y * 120.0);
        float streak = sin(vUv.y * 280.0 + uTime * 3.8 + hash(vec2(row, 1.0)) * 6.28) * 0.5 + 0.5;
        float sparkle = pow(sin(vUv.x * 68.0 + uTime * 2.6 + row * 1.9) * 0.5 + 0.5, 4.0);
        float broad = 0.28 + 0.54 * streak + 1.05 * sparkle * streak;
        float a = xFade * yFade * broad * uOpacity;
        vec3 col = mix(uColor, vec3(1.0, 0.96, 0.78), sparkle * 0.62);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
  const glitterMesh = new THREE.Mesh(glitterGeo, glitterMat);
  glitterMesh.position.set(-22, groundY + 0.08, -36);
  glitterMesh.rotation.y = 0.22;
  root.add(glitterMesh);
  disposables.push(glitterGeo, glitterMat);

  // =========================================================================
  // 2. SHARED-SHADER 56x56 RIDGED-FBM ALPINE MOUNTAINS (3x fewer tris, 1 shader!)
  // =========================================================================
  const sharedMountainMat = new THREE.ShaderMaterial({
    uniforms: {
      uRockTex: { value: rockTex },
      uSnowTex: { value: snowTex },
      uSnowNorm: { value: snowNorm },
      uSunDir: { value: pal.sunDir.clone() },
      uRockBase: { value: pal.rockBase.clone() },
      uRockDark: { value: pal.rockDark.clone() },
      uSnowTint: { value: pal.snowTint.clone() },
      uForestTint: { value: pal.forestTint.clone() },
      uSunCol: { value: pal.sunLightCol.clone() },
      uShadeCol: { value: pal.shadeLightCol.clone() },
      uHazeCol: { value: pal.hazeCol.clone() },
      uHazeAmt: { value: pal.hazeAmount },
      uSnowLine: { value: pal.snowLine },
    },
    vertexShader: /* glsl */ `
      attribute float aHNorm;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vHNorm;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vHNorm = aHNorm;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRockTex;
      uniform sampler2D uSnowTex;
      uniform sampler2D uSnowNorm;
      uniform vec3 uSunDir;
      uniform vec3 uRockBase;
      uniform vec3 uRockDark;
      uniform vec3 uSnowTint;
      uniform vec3 uForestTint;
      uniform vec3 uSunCol;
      uniform vec3 uShadeCol;
      uniform vec3 uHazeCol;
      uniform float uHazeAmt;
      uniform float uSnowLine;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vHNorm;

      float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float mNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mHash(i), mHash(i + vec2(1, 0)), f.x), mix(mHash(i + vec2(0, 1)), mHash(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 blend = pow(abs(n), vec3(4.0));
        blend /= max(blend.x + blend.y + blend.z, 0.0001);

        // Triplanar granite & snow detail
        float rs = 0.042;
        vec3 rockS = texture2D(uRockTex, vWorldPos.yz * rs).rgb * blend.x
                   + texture2D(uRockTex, vWorldPos.xz * rs).rgb * blend.y
                   + texture2D(uRockTex, vWorldPos.xy * rs).rgb * blend.z;
        float ss = 0.055;
        vec3 snowS = texture2D(uSnowTex, vWorldPos.xy * ss).rgb * blend.z
                   + texture2D(uSnowTex, vWorldPos.xz * ss).rgb * (blend.x + blend.y);

        float hNorm = clamp(vHNorm, 0.0, 1.0);
        float detailN = mNoise(vWorldPos.xz * 0.22 + vec2(0.0, vWorldPos.y * 0.15));
        float crack1 = smoothstep(0.56, 0.88, abs(sin(vWorldPos.x * 0.42 + vWorldPos.y * 0.26 + detailN * 2.2)));
        float crack2 = smoothstep(0.62, 0.92, abs(sin(vWorldPos.x * 1.15 - vWorldPos.y * 0.82 + vWorldPos.z * 0.45)));
        float fissure = max(crack1 * 0.68, crack2 * 0.52);

        vec3 rockCol = mix(uRockDark, uRockBase, clamp(rockS.r * 1.35 + detailN * 0.22 - 0.1, 0.0, 1.0));
        rockCol *= (1.0 - fissure * 0.56);

        float forestMask = (1.0 - smoothstep(0.14, 0.36, hNorm)) * smoothstep(0.28, 0.68, n.y);
        vec3 forestCol = uForestTint * (0.68 + 0.64 * detailN);
        vec3 baseAlbedo = mix(rockCol, forestCol, forestMask * 0.88);

        float gully1 = mNoise(vWorldPos.xz * 0.11 + vec2(vWorldPos.y * 0.07, -vWorldPos.x * 0.05));
        float snowThreshold = uSnowLine + (1.0 - n.y) * 0.34 - (gully1 - 0.48) * 0.44;
        float snowMask = smoothstep(snowThreshold - 0.07, snowThreshold + 0.09, hNorm);
        snowMask *= (1.0 - fissure * 0.58);
        snowMask = max(snowMask, smoothstep(0.68, 0.90, hNorm) * smoothstep(0.45, 0.78, gully1) * 0.9);
        vec3 snowCol = uSnowTint * (0.88 + 0.16 * snowS.r);
        baseAlbedo = mix(baseAlbedo, snowCol, clamp(snowMask, 0.0, 0.95));

        vec3 sDir = normalize(uSunDir);
        float ndl = dot(n, sDir);
        float lit = smoothstep(-0.12, 0.54, ndl);
        float rim = pow(1.0 - max(dot(n, normalize(cameraPosition - vWorldPos)), 0.0), 2.8) * smoothstep(-0.12, 0.48, ndl);
        vec3 lighting = mix(uShadeCol * 0.62, uSunCol * 1.28, lit);
        lighting += uSunCol * rim * 0.44;

        vec3 col = baseAlbedo * lighting;

        vec3 snN = texture2D(uSnowNorm, vWorldPos.xz * 0.16 + vWorldPos.xy * 0.08).rgb * 2.0 - 1.0;
        float snowSparkle = pow(max(dot(normalize(n + snN * 0.42), sDir), 0.0), 10.0);
        col += uSunCol * snowMask * (pow(max(ndl, 0.0), 6.0) * 0.14 + snowSparkle * 0.22);

        float baseMist = (1.0 - smoothstep(0.0, 0.42, hNorm)) * 0.55;
        float distFog = clamp((length(vWorldPos - cameraPosition) - 90.0) / 150.0, 0.0, 1.0);
        float fog = clamp(distFog * uHazeAmt + baseMist * uHazeAmt * 0.9, 0.0, 0.72);
        col = mix(col, uHazeCol, fog);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  disposables.push(sharedMountainMat);

  const buildAlpinePeak = (
    cx: number,
    cz: number,
    width: number,
    depth: number,
    height: number,
    seed: number,
    ridgeAngle = 0.0,
    sharpness = 1.6,
  ) => {
    const segs = 56;
    const geo = new THREE.PlaneGeometry(width, depth, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const hNorms = new Float32Array(pos.count);
    const ca = Math.cos(ridgeAngle);
    const sa = Math.sin(ridgeAngle);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const nx = (lx * ca - lz * sa) / (width * 0.5);
      const nz = (lx * sa + lz * ca) / (depth * 0.5);

      const radial = Math.sqrt(nx * nx * 0.92 + nz * nz * 1.15);
      let envelope = Math.max(0, 1.0 - radial);
      envelope = Math.pow(envelope, sharpness);

      const spine = Math.exp(-nz * nz * 5.2) * Math.max(0, 1.0 - Math.abs(nx) * 1.05);
      const n1 = ridgedFbm2D(lx * 0.022, lz * 0.022, seed, 4);
      const n2 = ridgedFbm2D(lx * 0.068, lz * 0.068, seed + 41.2, 2);
      const h = (envelope * 0.78 + spine * 0.34) * (0.58 + n1 * 0.72 + n2 * 0.22) * height;
      const finalY = h > 0.2 ? h - 1.2 : -1.2;
      pos.setY(i, finalY);
      hNorms[i] = Math.max(0, Math.min(1, finalY / height));
    }
    geo.setAttribute('aHNorm', new THREE.BufferAttribute(hNorms, 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, sharedMountainMat);
    mesh.position.set(cx, groundY, cz);
    root.add(mesh);
    disposables.push(geo);
  };

  buildAlpinePeak(-106, -132, 114, 86, 52, 1.4, 0.22, 1.62);
  buildAlpinePeak(-24, -134, 112, 84, 64, 3.7, -0.18, 1.78);
  buildAlpinePeak(18, -150, 98, 78, 52, 6.1, 0.14, 1.56);
  buildAlpinePeak(48, -126, 118, 86, 62, 9.3, 0.26, 1.74);
  buildAlpinePeak(106, -124, 120, 88, 56, 12.8, -0.22, 1.64);
  buildAlpinePeak(-76, -96, 84, 60, 20, 15.2, 0.18, 1.48);
  buildAlpinePeak(80, -90, 92, 66, 26, 18.6, -0.2, 1.45);

  // =========================================================================
  // 3. SCULPTED GRANITE ROCK ARCH (64x18 TubeGeometry) + WOODED ISLAND
  // =========================================================================
  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-33, groundY - 1.5, -58),
    new THREE.Vector3(-25, groundY + 12.5, -58),
    new THREE.Vector3(-12, groundY + 25.0, -58.5),
    new THREE.Vector3(3.0, groundY + 29.8, -58),
    new THREE.Vector3(18, groundY + 24.4, -57.5),
    new THREE.Vector3(30, groundY + 12.0, -58),
    new THREE.Vector3(37, groundY - 1.5, -58),
  ]);
  const radialSegs = 18;
  const tubularSegs = 64;
  const archGeo = new THREE.TubeGeometry(archCurve, tubularSegs, 3.75, radialSegs, false);
  const aPos = archGeo.attributes.position as THREE.BufferAttribute;
  const centerPt = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i < aPos.count; i++) {
    const segIdx = Math.floor(i / (radialSegs + 1));
    const t = Math.min(1, segIdx / tubularSegs);
    archCurve.getPointAt(t, centerPt);
    const vx = aPos.getX(i);
    const vy = aPos.getY(i);
    const vz = aPos.getZ(i);
    dir.set(vx - centerPt.x, vy - centerPt.y, vz - centerPt.z);

    const abutFlare = 1.0 + Math.pow(Math.abs(t - 0.5) * 2.0, 2.0) * 1.25;
    const strata = Math.sin(vy * 1.55 + vx * 0.22) * 0.42;
    const crag = (ridgedFbm2D(vx * 0.19, vy * 0.24 + vz * 0.12, 23.5, 3) - 0.42) * 1.95;
    const scale = Math.max(0.58, abutFlare + crag * 0.42);
    aPos.setXYZ(
      i,
      centerPt.x + dir.x * scale + strata * 0.34,
      centerPt.y + dir.y * (scale * 0.84) + crag * 0.32,
      centerPt.z + dir.z * (scale * 1.22) + crag * 0.52,
    );
  }
  archGeo.computeVertexNormals();

  const archMat = new THREE.MeshStandardMaterial({
    color: pal.archTint,
    map: rockTex,
    normalMap: rockNorm,
    normalScale: new THREE.Vector2(2.6, 2.6),
    roughness: 0.94,
    metalness: 0.02,
  });
  archMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vArcWp;\nvarying vec3 vArcWn;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\nvec4 awp = modelMatrix * vec4(transformed, 1.0);\nvArcWp = awp.xyz;\nvArcWn = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vArcWp;\nvarying vec3 vArcWn;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 an = normalize(vArcWn);
  float strata = sin(vArcWp.y * 1.95 + vArcWp.x * 0.22) * 0.5 + 0.5;
  float vCrack = smoothstep(0.68, 0.94, abs(sin(vArcWp.x * 0.85 + vArcWp.z * 0.55)));
  float crack = max(vCrack * 0.52, smoothstep(0.74, 0.96, abs(sin(vArcWp.x * 0.55 + vArcWp.y * 0.62))) * 0.45);
  diffuseColor.rgb *= (0.72 + 0.42 * strata) * (1.0 - crack * 0.52);
  float moss = smoothstep(0.62, 0.94, an.y) * smoothstep(-4.0, 6.0, vArcWp.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.42, 0.28), moss * 0.26);
  float soffit = smoothstep(0.12, -0.7, an.y);
  diffuseColor.rgb *= (1.0 - soffit * 0.54);
  float wet = 1.0 - smoothstep(-9.8, -5.0, vArcWp.y);
  diffuseColor.rgb *= (1.0 - wet * 0.52);
}`);
  };
  const archMesh = new THREE.Mesh(archGeo, archMat);
  root.add(archMesh);
  disposables.push(archGeo, archMat);

  const islandGeo = new THREE.DodecahedronGeometry(9.5, 2);
  islandGeo.scale(1.65, 0.38, 0.95);
  const islandMat = new THREE.MeshStandardMaterial({
    color: pal.bankRockTint,
    map: rockTex,
    normalMap: rockNorm,
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughness: 0.9,
  });
  const island = new THREE.Mesh(islandGeo, islandMat);
  island.position.set(1.5, groundY + 0.8, -86);
  root.add(island);
  disposables.push(islandGeo, islandMat);

  // =========================================================================
  // 4. INSTANCED PINE TREES, GRASS TUFTS & 56 BOULDERS (213 -> 4 draw calls!)
  // =========================================================================
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x4b382a,
    map: woodTex,
    normalMap: woodNorm,
    roughness: 0.95,
  });
  const pineCardMat = new THREE.MeshStandardMaterial({
    map: pineAlpha,
    color: pal.pineTint,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.88,
  });
  const grassCardMat = new THREE.MeshStandardMaterial({
    map: grassAlpha,
    color: variant === 'dusk' ? 0x303c32 : 0x5c723e,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.92,
  });
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 4.6, 6);
  const cardGeo = new THREE.PlaneGeometry(4.4, 5.2);
  const tuftGeo = new THREE.PlaneGeometry(2.2, 1.5);
  disposables.push(trunkMat, pineCardMat, grassCardMat, trunkGeo, cardGeo, tuftGeo);

  const buildBank = (cx: number, cz: number, rx: number, ry: number, rz: number, seed: number) => {
    const bGeo = new THREE.SphereGeometry(1, 16, 12);
    const bp = bGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const vx = bp.getX(i);
      const vy = bp.getY(i);
      const vz = bp.getZ(i);
      const bump = 0.82 + ridgedFbm2D(vx * 1.8, vz * 1.8 + vy * 1.2, seed, 3) * 0.42;
      bp.setXYZ(i, vx * rx * bump, (vy < 0 ? vy * 0.5 : vy) * ry * bump, vz * rz * bump);
    }
    bGeo.computeVertexNormals();
    const m = new THREE.Mesh(bGeo, islandMat);
    m.position.set(cx, groundY + 0.6, cz);
    root.add(m);
    disposables.push(bGeo);
  };

  buildBank(-44, -26, 20, 9.5, 16, 3.1);
  buildBank(-34, -44, 15, 7.2, 13, 5.4);
  buildBank(46, -26, 22, 10.2, 16, 7.8);
  buildBank(36, -46, 16, 7.6, 13, 10.2);

  const allPines: Array<[number, number, number, number]> = [
    // Left bank
    [-33, groundY + 4.8, -19, 1.05],
    [-38, groundY + 6.4, -23, 1.32],
    [-44, groundY + 7.2, -26, 1.48],
    [-49, groundY + 6.6, -21, 1.25],
    [-31, groundY + 3.8, -36, 0.95],
    [-37, groundY + 5.6, -40, 1.22],
    [-42, groundY + 6.0, -45, 1.35],
    [-28, groundY + 3.2, -48, 0.88],
    [-53, groundY + 5.4, -32, 1.18],
    // Right bank
    [35, groundY + 4.6, -20, 1.05],
    [40, groundY + 6.8, -24, 1.38],
    [47, groundY + 7.6, -26, 1.5],
    [52, groundY + 6.2, -21, 1.26],
    [33, groundY + 3.8, -38, 0.98],
    [39, groundY + 5.8, -43, 1.24],
    [45, groundY + 6.4, -46, 1.38],
    [56, groundY + 5.2, -31, 1.15],
    // Wooded island inside arch
    [-6.2, groundY + 2.4, -84, 0.62],
    [-3.1, groundY + 3.6, -86.5, 0.96],
    [-0.4, groundY + 3.1, -83.5, 0.72],
    [2.6, groundY + 4.1, -88, 1.12],
    [6.1, groundY + 2.8, -85, 0.68],
    [9.4, groundY + 2.2, -83.5, 0.52],
  ];

  const tiers: Array<[number, number, number]> = [
    [3.2, 1.15, 1.0],
    [5.0, 0.92, 0.86],
    [6.6, 0.72, 0.72],
    [7.9, 0.48, 0.56],
  ];
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, allPines.length);
  const cardInst = new THREE.InstancedMesh(cardGeo, pineCardMat, allPines.length * tiers.length * 2);
  const dummy = new THREE.Object3D();
  let cIdx = 0;

  for (let i = 0; i < allPines.length; i++) {
    const [x, y, z, scale] = allPines[i];
    dummy.position.set(x, y + 2.3 * scale, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    const rotBase = x * 0.31 + z * 0.17;
    for (const [ty, sx, sy] of tiers) {
      for (let k = 0; k < 2; k++) {
        dummy.position.set(x, y + ty * scale, z);
        dummy.rotation.set(0, (k * Math.PI) / 2 + rotBase, 0);
        dummy.scale.set(sx * scale, sy * scale, scale);
        dummy.updateMatrix();
        cardInst.setMatrixAt(cIdx++, dummy.matrix);
      }
    }
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  cardInst.instanceMatrix.needsUpdate = true;
  root.add(trunkInst, cardInst);

  // Instanced grass tufts
  const tuftCoords: Array<[number, number, number, number]> = [
    [-31, groundY + 4.0, -17, 1.3],
    [-36, groundY + 5.4, -19, 1.5],
    [34, groundY + 4.2, -18, 1.35],
    [42, groundY + 5.6, -20, 1.55],
    [-11, groundY + 24.8, -56.5, 1.4],
    [13, groundY + 25.0, -56.5, 1.45],
  ];
  const tuftInst = new THREE.InstancedMesh(tuftGeo, grassCardMat, tuftCoords.length);
  for (let i = 0; i < tuftCoords.length; i++) {
    const [gx, gy, gz, gs] = tuftCoords[i];
    dummy.position.set(gx, gy, gz);
    dummy.rotation.set(0, gx * 0.15, 0);
    dummy.scale.setScalar(gs);
    dummy.updateMatrix();
    tuftInst.setMatrixAt(i, dummy.matrix);
  }
  tuftInst.instanceMatrix.needsUpdate = true;
  root.add(tuftInst);

  // 56 InstancedMesh shoreline & arch-base talus boulders
  const boulderGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const boulderCount = 56;
  const boulders = new THREE.InstancedMesh(boulderGeo, islandMat, boulderCount);
  for (let i = 0; i < boulderCount; i++) {
    let bx = 0;
    let bz = -20;
    if (i < 20) {
      bx = -48 + (i % 10) * 3.1 + hash2D(i, 1, 9) * 1.8;
      bz = -12 - Math.floor(i / 10) * 7.5 - hash2D(i, 2, 9) * 6;
    } else if (i < 40) {
      const k = i - 20;
      bx = 28 + (k % 10) * 3.1 + hash2D(i, 3, 9) * 1.8;
      bz = -12 - Math.floor(k / 10) * 7.5 - hash2D(i, 4, 9) * 6;
    } else {
      const k = i - 40;
      bx = (k < 8 ? -34 + (k % 4) * 3.4 : 30 + ((k - 8) % 4) * 3.4) + hash2D(i, 5, 9) * 1.5;
      bz = -55 - Math.floor(k / 4) * 2.4;
    }
    const sc = 0.65 + hash2D(i, 6, 9) * 1.85;
    dummy.position.set(bx, groundY + 0.35 * sc, bz);
    dummy.rotation.set(hash2D(i, 7, 9) * 3, hash2D(i, 8, 9) * 3, hash2D(i, 9, 9) * 3);
    dummy.scale.set(sc * 1.25, sc * 0.72, sc);
    dummy.updateMatrix();
    boulders.setMatrixAt(i, dummy.matrix);
  }
  boulders.instanceMatrix.needsUpdate = true;
  root.add(boulders);
  disposables.push(boulderGeo);

  // =========================================================================
  // 5. MORNING GOD-RAYS, SOFT VALLEY MIST & GPU-ANIMATED POLLEN MOTES
  // =========================================================================
  const rayGeo = new THREE.PlaneGeometry(24, 92);
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(pal.godRayColor) },
      uOpacity: { value: pal.godRayOpacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float xFade = exp(-pow((vUv.x - 0.5) * 3.3, 2.0));
        float yFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float a = xFade * yFade * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
  disposables.push(rayGeo, rayMat);
  for (const [rx, ry, rz, rotZ, s] of [
    [-42, 16, -72, -0.58, 1.2],
    [-26, 18, -78, -0.66, 1.05],
    [-12, 14, -84, -0.74, 0.92],
    [-54, 15, -68, -0.48, 1.0],
  ] as Array<[number, number, number, number, number]>) {
    const ray = new THREE.Mesh(rayGeo, rayMat);
    ray.position.set(rx, ry, rz);
    ray.rotation.z = rotZ;
    ray.scale.setScalar(s);
    root.add(ray);
  }

  const mistTex = getSoftRadialTexture(128, 0.9, false);
  const mistGeo = new THREE.PlaneGeometry(78, 18);
  const mistMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    color: pal.mistColor,
    transparent: true,
    opacity: pal.mistOpacity,
    depthWrite: false,
  });
  disposables.push(mistGeo, mistMat);
  for (const [mx, my, mz, s, spd] of [
    [-60, groundY + 11, -96, 1.2, 0.8],
    [-14, groundY + 10, -108, 1.15, 0.65],
    [32, groundY + 11, -102, 1.25, 0.72],
    [76, groundY + 10, -94, 1.18, 0.58],
    [-34, groundY + 7, -70, 0.95, 0.9],
    [42, groundY + 7, -72, 1.0, 0.82],
  ] as Array<[number, number, number, number, number]>) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    m.position.set(mx, my, mz);
    m.scale.setScalar(s);
    root.add(m);
    mistPlanes.push({ mesh: m, baseX: mx, speed: spd, phase: mx * 0.13 });
  }

  // GPU-animated golden pollen motes (zero per-frame CPU buffer uploads!)
  const moteCount = 70;
  const motePositions = new Float32Array(moteCount * 3);
  const motePhases = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = -36 + hash2D(i, 1, 77) * 76;
    motePositions[i * 3 + 1] = -4 + hash2D(i, 2, 77) * 24;
    motePositions[i * 3 + 2] = -26 + hash2D(i, 3, 77) * 44;
    motePhases[i] = hash2D(i, 4, 77) * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhases, 1));
  const moteTex = getSoftRadialTexture(64, 1.0, true);
  const moteMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uTex: { value: moteTex },
      uColor: { value: new THREE.Color(pal.moteColor) },
      uOpacity: { value: pal.moteOpacity },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      void main() {
        vec3 p = position;
        p.y += sin(uTime * 0.55 + aPhase) * 0.9;
        p.x += cos(uTime * 0.32 + aPhase * 1.3) * 0.45;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(240.0 / max(-mv.z, 1.0), 2.0, 12.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        vec4 s = texture2D(uTex, gl_PointCoord);
        float a = s.a * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  root.add(motes);
  disposables.push(moteGeo, moteMat);

  // =========================================================================
  // 6. THREE GORE-STRIPED CANVAS HOT-AIR BALLOONS (shared small geometries!)
  // =========================================================================
  const createGoreBalloonTexture = (colA: string, colB: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const gores = 12;
    const gw = c.width / gores;
    for (let i = 0; i < gores; i++) {
      ctx.fillStyle = i % 2 === 0 ? colA : colB;
      ctx.fillRect(i * gw, 0, gw + 1, c.height);
      ctx.fillStyle = 'rgba(20,16,12,0.16)';
      ctx.fillRect(i * gw, 0, 1.5, c.height);
    }
    ctx.fillStyle = 'rgba(30,24,18,0.3)';
    ctx.fillRect(0, 37, c.width, 3);
    ctx.fillRect(0, 54, c.width, 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const bEnvGeo = new THREE.SphereGeometry(2.8, 20, 14);
  bEnvGeo.scale(1, 1.24, 1);
  const bSkirtGeo = new THREE.CylinderGeometry(1.05, 0.72, 0.95, 12);
  const bBurnerGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const bRopeGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.35, 4);
  const bBasketGeo = new THREE.BoxGeometry(0.95, 0.78, 0.95);
  const ropeMat = new THREE.MeshBasicMaterial({ color: 0x2c241d });
  const basketMat = new THREE.MeshStandardMaterial({ color: 0x624228, roughness: 0.92 });
  const burnerMat = new THREE.MeshBasicMaterial({ color: 0xffb84d });
  disposables.push(bEnvGeo, bSkirtGeo, bBurnerGeo, bRopeGeo, bBasketGeo, ropeMat, basketMat, burnerMat);

  const addGoreBalloon = (x: number, y: number, z: number, colA: string, colB: string, scale: number) => {
    const g = new THREE.Group();
    const tex = createGoreBalloonTexture(colA, colB);
    const envMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.02 });
    const env = new THREE.Mesh(bEnvGeo, envMat);
    const skirt = new THREE.Mesh(bSkirtGeo, envMat);
    skirt.position.y = -3.3;
    const burner = new THREE.Mesh(bBurnerGeo, burnerMat);
    burner.position.y = -3.9;
    g.add(env, skirt, burner);
    for (const [rx, rz] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]]) {
      const rope = new THREE.Mesh(bRopeGeo, ropeMat);
      rope.position.set(rx, -4.15, rz);
      g.add(rope);
    }
    const basket = new THREE.Mesh(bBasketGeo, basketMat);
    basket.position.y = -4.95;
    g.add(basket);
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    root.add(g);
    balloons.push({ obj: g, baseY: y, phase: x * 0.21 + z * 0.13 });
    disposables.push(tex, envMat);
  };

  addGoreBalloon(-15, 25.5, -54, '#c23f2c', '#f0e7d4', 1.12);
  addGoreBalloon(7, 29.0, -60, '#2e5c82', '#f0ece1', 1.02);
  addGoreBalloon(29, 24.5, -56, '#c8a93e', '#585b4c', 0.92);

  // =========================================================================
  // 7. SIX SOARING ANIMATED 3D BIRDS FLAPPING ACROSS THE RIGHT SKY
  // =========================================================================
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.06);
  wingShape.quadraticCurveTo(0.45, 0.16, 0.92, -0.06);
  wingShape.quadraticCurveTo(0.46, -0.02, 0, -0.08);
  wingShape.closePath();
  const birdGeo = new THREE.ShapeGeometry(wingShape);
  const birdMat = new THREE.MeshBasicMaterial({ color: variant === 'dusk' ? 0x161926 : 0x222830, side: THREE.DoubleSide });
  disposables.push(birdGeo, birdMat);
  for (let i = 0; i < 6; i++) {
    const bg = new THREE.Group();
    const wL = new THREE.Mesh(birdGeo, birdMat);
    wL.scale.x = -1;
    const wR = new THREE.Mesh(birdGeo, birdMat);
    bg.add(wL, wR);
    const bx = 18 + i * 3.8;
    const by = 22 + (i % 3) * 3.2;
    const bz = -48 - (i % 2) * 8;
    bg.position.set(bx, by, bz);
    bg.scale.setScalar(0.68 + (i % 3) * 0.16);
    root.add(bg);
    birds.push({ group: bg, wingL: wL, wingR: wR, baseX: bx, baseY: by, baseZ: bz, phase: i * 1.15, speed: 0.5 + (i % 3) * 0.15 });
  }

  return {
    sunDir: pal.sunDir,
    balloons,
    update: (time: number) => {
      waterUniforms['time'].value = time * 0.62;
      glitterMat.uniforms.uTime.value = time;
      moteMat.uniforms.uTime.value = time;

      for (const mp of mistPlanes) {
        mp.mesh.position.x = mp.baseX + Math.sin(time * 0.08 * mp.speed + mp.phase) * 6.5;
      }

      for (const b of birds) {
        const flap = Math.sin(time * 6.2 + b.phase) * 0.52;
        b.wingL.rotation.z = flap;
        b.wingR.rotation.z = -flap;
        b.group.position.x = b.baseX + Math.sin(time * 0.12 * b.speed + b.phase) * 9.0;
        b.group.position.y = b.baseY + Math.cos(time * 0.25 + b.phase) * 1.4;
      }

      for (const bl of balloons) {
        bl.obj.rotation.z = Math.sin(time * 0.45 + bl.phase) * 0.04;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      envGroup.remove(root);
    },
  };
}
