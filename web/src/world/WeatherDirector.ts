import * as THREE from 'three';
import type { BiomeId } from '../core/EventBus.ts';
import type { BackdropDeckAnchors } from './CycloramaBackdropWorld.ts';

export type WeatherMode =
  | 'rainforest'
  | 'desert'
  | 'alpine'
  | 'savanna'
  | 'taiga'
  | 'wetland'
  | 'mangrove'
  | 'volcanic';

export interface WeatherDirectorConfig {
  biome: BiomeId;
  weather: WeatherMode;
  midX: number;
  groundY: number;
  deckMidY: number;
  anchors: BackdropDeckAnchors;
  sunDir: THREE.Vector3;
  keyHex: number;
  mistHex: number;
  mistOpacity: number;
  mistTex: THREE.CanvasTexture;
  snowTex: THREE.Texture;
  windSpeed: number;
  isMobile: boolean;
  qualityScale: number;
}

export interface WeatherDirectorHandle {
  /** Normalized gust envelope [0..1] (smooth waves / storm surges). */
  gustEnvelope: number;
  /** Instantaneous wind speed scalar synchronized to cloth, foliage, and audio. */
  currentWind: number;
  /** Normalized storm intensity hint for AudioEngine wind bed filtering. */
  readonly stormFactor: number;
  update(time: number, camera: THREE.PerspectiveCamera, qualityScale: number): void;
  setParityNeutral(enabled: boolean): void;
  dispose(): void;
}

interface ScalableLayer {
  baseCount: number;
  applyCount: (count: number) => void;
}

interface MistPuff {
  sprite: THREE.Sprite;
  baseX: number;
  baseY: number;
  baseOpacity: number;
  phase: number;
  speed: number;
  ampX: number;
  ampY: number;
  gustScale: number;
}

/** Deterministic PRNG so weather spawns reproducibly across captures and devices. */
function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) & 0xfffffff) / 0x10000000;
  };
}

/**
 * Unified GPU-instanced atmospheric & volumetric weather director for all 8 biomes.
 *
 * Color-space contract:
 *  - Every ShaderMaterial outputs linear HDR directly (NO #include <tonemapping_fragment>
 *    and NO #include <colorspace_fragment>), because EffectComposer + OutputPass runs
 *    uniformly across ultra/high/medium/low/mobile and parityNeutral.
 *  - All vertex motion & gust envelopes derive from a single shared biome wind clock so
 *    weather particles, finish banner cloth, overhanging ferns, and AudioEngine match 1:1.
 */
export function buildWeatherDirector(
  parent: THREE.Group,
  cfg: WeatherDirectorConfig,
): WeatherDirectorHandle {
  const root = new THREE.Group();
  root.name = `WeatherDirector_${cfg.weather}`;
  parent.add(root);

  const rand = seededRand(cfg.weather.length * 919 + Math.round(cfg.midX * 13));
  const disposables: Array<{ dispose: () => void }> = [];
  const animatedUniforms: Array<Record<string, THREE.IUniform>> = [];
  const scalableLayers: ScalableLayer[] = [];
  const mistPuffs: MistPuff[] = [];

  const { midX, groundY, deckMidY, anchors, isMobile, weather } = cfg;
  const lX1 = anchors.launchX1;
  const lY = anchors.launchY;
  const rX2 = anchors.landingX2;
  const rY = anchors.landingY;
  const keyColor = new THREE.Color(cfg.keyHex);
  const sunSide = cfg.sunDir.x >= 0 ? 1.0 : -1.0;

  const registerInstanced = (geo: THREE.InstancedBufferGeometry, desktop: number, mobile: number) => {
    const base = isMobile ? mobile : desktop;
    geo.instanceCount = Math.max(4, Math.round(base * cfg.qualityScale));
    scalableLayers.push({
      baseCount: base,
      applyCount: (c) => {
        geo.instanceCount = Math.max(2, c);
      },
    });
  };

  const registerPoints = (geo: THREE.BufferGeometry, desktop: number, mobile: number) => {
    const base = isMobile ? mobile : desktop;
    geo.setDrawRange(0, Math.max(4, Math.round(base * cfg.qualityScale)));
    scalableLayers.push({
      baseCount: base,
      applyCount: (c) => {
        geo.setDrawRange(0, Math.max(2, c));
      },
    });
  };

  const makeQuadInstGeo = (width: number, height: number, count: number): THREE.InstancedBufferGeometry => {
    const q = new THREE.PlaneGeometry(width, height);
    const g = new THREE.InstancedBufferGeometry();
    g.index = q.index;
    g.attributes.position = q.attributes.position;
    g.attributes.uv = q.attributes.uv;
    g.instanceCount = count;
    q.dispose();
    return g;
  };

  // Smooth multi-octave gust envelope tailored per biome
  const evalGust = (time: number): number => {
    if (weather === 'desert') {
      // Dramatic sandstorm surge cycle (~12s): calm haze -> sweeping sand wave -> settle
      const wave = 0.5 + 0.5 * Math.sin(time * 0.52 - 0.8);
      const swell = 0.5 + 0.5 * Math.sin(time * 0.21 + 1.4);
      return THREE.MathUtils.clamp(Math.pow(wave, 1.8) * 0.72 + swell * 0.36, 0, 1);
    }
    if (weather === 'alpine') {
      // Slow pulsing crosswind snow gusts (~9s)
      const w1 = 0.5 + 0.5 * Math.sin(time * 0.68);
      const w2 = 0.5 + 0.5 * Math.sin(time * 0.27 + 0.9);
      return THREE.MathUtils.clamp(w1 * 0.55 + w2 * 0.45, 0, 1);
    }
    if (weather === 'rainforest') {
      // Steady driving monsoon with rolling squall swells
      return THREE.MathUtils.clamp(0.42 + 0.32 * Math.sin(time * 0.48) + 0.24 * Math.sin(time * 1.15), 0, 1);
    }
    if (weather === 'volcanic') {
      return THREE.MathUtils.clamp(0.35 + 0.40 * Math.sin(time * 0.62) + 0.22 * Math.cos(time * 0.29), 0, 1);
    }
    if (weather === 'wetland') {
      return THREE.MathUtils.clamp(0.18 + 0.16 * Math.sin(time * 0.35), 0, 1);
    }
    // savanna, taiga, mangrove
    return THREE.MathUtils.clamp(0.28 + 0.36 * Math.sin(time * 0.46) + 0.18 * Math.sin(time * 0.95 + 1.2), 0, 1);
  };

  /** Camera-aligned velocity-stretched billboard streaks (rain, sleet, salt-spray, saltating sand). */
  const addBillboardStreaks = (opts: {
    desktop: number;
    mobile: number;
    width: number;
    length: number;
    spanX: number;
    spanY: number;
    minY: number;
    minZ: number;
    spanZ: number;
    velX: number;
    velY: number;
    colorA: THREE.Color;
    colorB: THREE.Color;
    minAlpha: number;
    maxAlpha: number;
    sunBacklit: boolean;
    gustBoost: number;
    streakPower?: number;
  }) => {
    const base = isMobile ? opts.mobile : opts.desktop;
    const iGeo = makeQuadInstGeo(opts.width, opts.length, base);
    const seeds = new Float32Array(base * 4);
    for (let i = 0; i < base; i++) {
      seeds[i * 4] = rand();
      seeds[i * 4 + 1] = rand();
      seeds[i * 4 + 2] = opts.minZ + rand() * opts.spanZ;
      seeds[i * 4 + 3] = 0.62 + rand() * 0.92;
    }
    iGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    registerInstanced(iGeo, opts.desktop, opts.mobile);

    const sMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uGust: { value: 0.4 },
        uGustBoost: { value: opts.gustBoost },
        uMidX: { value: midX },
        uSpanX: { value: opts.spanX },
        uSpanY: { value: opts.spanY },
        uMinY: { value: opts.minY },
        uVel: { value: new THREE.Vector3(opts.velX, opts.velY, 0) },
        uColorA: { value: opts.colorA },
        uColorB: { value: opts.colorB },
        uMinAlpha: { value: opts.minAlpha },
        uMaxAlpha: { value: opts.maxAlpha },
        uSunSide: { value: sunSide },
        uSunBacklit: { value: opts.sunBacklit ? 1.0 : 0.0 },
        uStreakPower: { value: opts.streakPower ?? 2.0 },
        uParity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform float uGust;
        uniform float uGustBoost;
        uniform float uMidX;
        uniform float uSpanX;
        uniform float uSpanY;
        uniform float uMinY;
        uniform vec3 uVel;
        uniform float uSunSide;
        varying vec2 vUv;
        varying float vSunLit;
        varying float vAlphaBoost;
        void main() {
          vUv = uv;
          float speedMult = (0.78 + uGust * uGustBoost) * aSeed.w;
          vec3 vel = uVel * speedMult;
          float x = (uMidX - uSpanX * 0.5) + mod(aSeed.x * uSpanX + uTime * vel.x, uSpanX);
          float y = uMinY + mod(aSeed.y * uSpanY + uTime * vel.y, uSpanY);
          vec3 center = vec3(x, y, aSeed.z);

          // True camera-facing velocity-aligned billboard basis (sharp from any view angle!)
          vec3 toCam = normalize(cameraPosition - center);
          vec3 dirY = normalize(vel);
          vec3 right = cross(toCam, dirY);
          float rLen = length(right);
          right = rLen > 0.001 ? right / rLen : vec3(0.0, 0.0, 1.0);

          float lenScale = 0.65 + 0.72 * aSeed.w + uGust * 0.25 * uGustBoost;
          float widScale = 0.72 + 0.45 * aSeed.w;
          vec3 worldPos = center + right * (position.x * widScale) + dirY * (position.y * lenScale);

          vSunLit = smoothstep(-10.0, 22.0, (x - uMidX) * uSunSide);
          vAlphaBoost = 0.82 + uGust * 0.38 * uGustBoost;
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform float uMinAlpha;
        uniform float uMaxAlpha;
        uniform float uSunBacklit;
        uniform float uStreakPower;
        uniform float uParity;
        varying vec2 vUv;
        varying float vSunLit;
        varying float vAlphaBoost;
        void main() {
          float yFade = pow(max(0.0, sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265)), uStreakPower);
          float xFade = max(0.0, 1.0 - abs(vUv.x - 0.5) * 2.0);
          float lit = vSunLit * uSunBacklit * mix(1.0, 0.55, uParity);
          vec3 col = mix(uColorA, uColorB, lit * 0.82);
          float a = clamp(yFade * xFade * mix(uMinAlpha, uMaxAlpha, lit) * vAlphaBoost, 0.0, 0.56);
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(iGeo, sMat);
    mesh.frustumCulled = false;
    mesh.userData.skipGTAO = true;
    mesh.renderOrder = 2;
    root.add(mesh);
    animatedUniforms.push(sMat.uniforms);
    disposables.push(iGeo, sMat);
  };

  /** Rotating textured snowflake layer (far fine powder, mid crystalline flakes, near bokeh). */
  const addSnowLayer = (opts: {
    desktop: number;
    mobile: number;
    size: number;
    minZ: number;
    spanZ: number;
    fallSpeed: number;
    driftX: number;
    spinSpeed: number;
    alpha: number;
    useTexture: boolean;
    softBokeh?: boolean;
  }) => {
    const base = isMobile ? opts.mobile : opts.desktop;
    const iGeo = makeQuadInstGeo(opts.size, opts.size, base);
    const sA = new Float32Array(base * 4);
    const sB = new Float32Array(base * 4);
    for (let i = 0; i < base; i++) {
      sA[i * 4] = rand();
      sA[i * 4 + 1] = rand();
      sA[i * 4 + 2] = opts.minZ + rand() * opts.spanZ;
      sA[i * 4 + 3] = 0.58 + rand() * 0.96;
      sB[i * 4] = rand() * Math.PI * 2; // rot angle
      sB[i * 4 + 1] = (rand() > 0.5 ? 1 : -1) * (0.4 + rand() * 0.9); // spin dir & speed
      sB[i * 4 + 2] = rand() * Math.PI * 2; // curl phase
      sB[i * 4 + 3] = 0.55 + rand() * 0.55; // twinkle/opacity weight
    }
    iGeo.setAttribute('aSeedA', new THREE.InstancedBufferAttribute(sA, 4));
    iGeo.setAttribute('aSeedB', new THREE.InstancedBufferAttribute(sB, 4));
    registerInstanced(iGeo, opts.desktop, opts.mobile);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uGust: { value: 0.4 },
        uMidX: { value: midX },
        uMap: { value: cfg.snowTex },
        uFallSpeed: { value: opts.fallSpeed },
        uDriftX: { value: opts.driftX },
        uSpinSpeed: { value: opts.spinSpeed },
        uAlpha: { value: opts.alpha },
        uUseTex: { value: opts.useTexture ? 1.0 : 0.0 },
        uSoftBokeh: { value: opts.softBokeh ? 1.0 : 0.0 },
        uTint: { value: new THREE.Color(0xdce8f4).lerp(keyColor, 0.22) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeedA;
        attribute vec4 aSeedB;
        uniform float uTime;
        uniform float uGust;
        uniform float uMidX;
        uniform float uFallSpeed;
        uniform float uDriftX;
        uniform float uSpinSpeed;
        varying vec2 vUv;
        varying float vOpacity;
        void main() {
          vUv = uv;
          float spanX = 84.0;
          float spanY = 38.0;
          float gustDrift = uDriftX * (0.55 + uGust * 1.15);
          // Curl-style organic flutter across horizontal & vertical axes
          float flutterX = sin(uTime * 0.85 + aSeedB.z) * 1.85 + sin(uTime * 1.7 + aSeedB.z * 2.3) * 0.55;
          float flutterY = cos(uTime * 0.62 + aSeedB.z * 1.3) * 0.42;
          float x = (uMidX - spanX * 0.5) + mod(aSeedA.x * spanX + uTime * gustDrift * aSeedA.w + flutterX, spanX);
          float y = -12.0 + mod(aSeedA.y * spanY + uTime * uFallSpeed * aSeedA.w + flutterY, spanY);
          vec3 center = vec3(x, y, aSeedA.z);

          float ang = aSeedB.x + uTime * uSpinSpeed * aSeedB.y * (0.85 + uGust * 0.4);
          float ca = cos(ang), sa = sin(ang);
          vec2 rot = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca) * aSeedA.w;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 worldPos = center + right * rot.x + up * rot.y;

          // Fade softly near bottom abyss & outer X bounds
          float yFade = smoothstep(-11.5, -6.5, y);
          vOpacity = aSeedB.w * yFade;
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uAlpha;
        uniform float uUseTex;
        uniform float uSoftBokeh;
        uniform vec3 uTint;
        varying vec2 vUv;
        varying float vOpacity;
        void main() {
          float shape = 0.0;
          if (uUseTex > 0.5) {
            shape = texture2D(uMap, vUv).a;
            if (uSoftBokeh > 0.5) {
              float d = length(vUv - 0.5) * 2.0;
              shape = mix(smoothstep(1.0, 0.15, d), shape, 0.25);
            }
          } else {
            float d = length(vUv - 0.5) * 2.0;
            shape = smoothstep(1.0, 0.18, d);
          }
          float a = shape * uAlpha * vOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uTint, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(iGeo, mat);
    mesh.frustumCulled = false;
    mesh.userData.skipGTAO = true;
    mesh.renderOrder = opts.softBokeh ? 3 : 2;
    root.add(mesh);
    animatedUniforms.push(mat.uniforms);
    disposables.push(iGeo, mat);
  };

  /** Soft volumetric curtains / spindrift wisps / alkali silt / bayou fog sheets. */
  const addDriftingCurtains = (opts: {
    desktop: number;
    mobile: number;
    width: number;
    height: number;
    baseY: number;
    spanY: number;
    minZ: number;
    spanZ: number;
    speedX: number;
    spanX?: number;
    centerX?: number;
    color: THREE.Color;
    alpha: number;
    gustBoost: number;
    gustAlphaBoost?: number;
  }) => {
    const base = isMobile ? opts.mobile : opts.desktop;
    const iGeo = makeQuadInstGeo(opts.width, opts.height, base);
    const seeds = new Float32Array(base * 4);
    for (let i = 0; i < base; i++) {
      seeds[i * 4] = rand();
      seeds[i * 4 + 1] = opts.baseY + rand() * opts.spanY;
      seeds[i * 4 + 2] = opts.minZ + rand() * opts.spanZ;
      seeds[i * 4 + 3] = 0.62 + rand() * 0.88;
    }
    iGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    registerInstanced(iGeo, opts.desktop, opts.mobile);

    const gMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uGust: { value: 0.4 },
        uGustBoost: { value: opts.gustBoost },
        uGustAlphaBoost: { value: opts.gustAlphaBoost ?? 0.65 },
        uMidX: { value: opts.centerX ?? midX },
        uSpanX: { value: opts.spanX ?? 98.0 },
        uMap: { value: cfg.mistTex },
        uColor: { value: opts.color },
        uAlpha: { value: opts.alpha },
        uSpeed: { value: opts.speedX },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform float uGust;
        uniform float uGustBoost;
        uniform float uMidX;
        uniform float uSpanX;
        uniform float uSpeed;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          float s = uSpeed * (0.68 + uGust * uGustBoost) * aSeed.w;
          float x = (uMidX - uSpanX * 0.5) + mod(aSeed.x * uSpanX + uTime * s, uSpanX);
          float y = aSeed.y + sin(uTime * 0.85 + aSeed.x * 11.0) * 0.42;
          vec3 local = vec3(position.x * (0.72 + aSeed.w * 0.55), position.y * (0.68 + aSeed.w * 0.35), position.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(vec3(x, y, aSeed.z) + local, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        uniform float uAlpha;
        uniform float uGust;
        uniform float uGustAlphaBoost;
        varying vec2 vUv;
        void main() {
          float edgeX = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
          float edgeY = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.76, vUv.y);
          float m = texture2D(uMap, vUv).a;
          float a = m * edgeX * edgeY * uAlpha * (0.62 + uGust * uGustAlphaBoost);
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(iGeo, gMat);
    mesh.frustumCulled = false;
    mesh.userData.skipGTAO = true;
    mesh.renderOrder = 1;
    root.add(mesh);
    animatedUniforms.push(gMat.uniforms);
    disposables.push(iGeo, gMat);
  };

  /** Floating ambient GPU Points (glints, pollen/chaff, fireflies, ash, embers, coastal haze). */
  const addFloatingPoints = (opts: {
    desktop: number;
    mobile: number;
    color: THREE.Color;
    velX: number;
    velY: number;
    minY: number;
    spanY: number;
    baseSize: number;
    maxPointSize: number;
    twinklePow?: number;
    twinkleFreq?: number;
    alpha: number;
    additive: boolean;
  }) => {
    const base = isMobile ? opts.mobile : opts.desktop;
    const pos = new Float32Array(base * 3);
    const phase = new Float32Array(base);
    const size = new Float32Array(base);
    for (let i = 0; i < base; i++) {
      pos[i * 3] = midX - 30 + rand() * 64;
      pos[i * 3 + 1] = opts.minY + rand() * opts.spanY;
      pos[i * 3 + 2] = -16 + rand() * 24;
      phase[i] = rand() * Math.PI * 2;
      size[i] = 0.65 + rand() * 1.15;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    registerPoints(geo, opts.desktop, opts.mobile);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uGust: { value: 0.4 },
        uColor: { value: opts.color },
        uVelX: { value: opts.velX },
        uVelY: { value: opts.velY },
        uMidX: { value: midX },
        uMinY: { value: opts.minY },
        uSpanY: { value: opts.spanY },
        uBaseSize: { value: opts.baseSize },
        uMaxSize: { value: opts.maxPointSize },
        uTwinkleFreq: { value: opts.twinkleFreq ?? 2.2 },
        uTwinklePow: { value: opts.twinklePow ?? 1.0 },
        uAlpha: { value: opts.alpha },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uGust;
        uniform float uVelX;
        uniform float uVelY;
        uniform float uMidX;
        uniform float uMinY;
        uniform float uSpanY;
        uniform float uBaseSize;
        uniform float uMaxSize;
        uniform float uTwinkleFreq;
        uniform float uTwinklePow;
        varying float vTwinkle;
        void main() {
          vec3 p = position;
          if (abs(uVelY) > 0.35) {
            p.y = uMinY + mod((p.y - uMinY) + uTime * uVelY * (0.7 + aSize * 0.3), uSpanY);
          } else {
            p.y += cos(uTime * 0.36 + aPhase * 1.4) * 0.85;
          }
          if (abs(uVelX) > 0.35) {
            p.x = (uMidX - 32.0) + mod((p.x - (uMidX - 32.0)) + uTime * uVelX * (0.65 + uGust * 0.7) * (0.7 + aSize * 0.3), 66.0);
          } else {
            p.x += sin(uTime * 0.38 + aPhase) * 1.2;
          }
          float tw = 0.5 + 0.5 * sin(uTime * uTwinkleFreq + aPhase * 3.1);
          vTwinkle = uTwinklePow > 1.5 ? pow(tw, uTwinklePow) : (0.38 + 0.62 * tw);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp((uBaseSize * aSize) / max(4.0, -mv.z), 1.5, uMaxSize);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.05, d) * vTwinkle * uAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.userData.skipGTAO = true;
    pts.renderOrder = 2;
    root.add(pts);
    animatedUniforms.push(mat.uniforms);
    disposables.push(geo, mat);
  };

  // ------------------------------------------------------------------
  // SHARED DEPTH MIST / PLUNGE MIST / BAYOU FOG / SULFUR PLUMES
  // ------------------------------------------------------------------
  const mistBaseY =
    weather === 'wetland'
      ? groundY + 3.4
      : weather === 'taiga'
        ? groundY + 5.2
        : weather === 'volcanic'
          ? groundY + 8.5
          : groundY + 4.4;
  const mistCoords: Array<[number, number, number, number, number, number, number, number]> =
    weather === 'volcanic'
      ? [
          [midX + 6.5, groundY + 7.2, -16.0, 22, 14, 1.4, 2.2, 0.45],
          [midX + 7.2, groundY + 13.5, -18.0, 30, 16, 2.2, 1.6, 0.55],
          [midX - 5.0, groundY + 5.5, -14.0, 28, 11, 2.8, 0.9, 0.35],
        ]
      : weather === 'wetland' || weather === 'taiga'
        ? [
            [midX - 4.0, mistBaseY, -13.0, 34, 9.5, 3.6, 0.5, 0.25],
            [midX + 5.0, mistBaseY + 1.0, -11.5, 32, 9.0, 2.8, 0.4, 0.28],
            [midX + 0.4, mistBaseY + 4.2, -16.5, 36, 11.5, 3.2, 0.7, 0.32],
          ]
        : [
            [midX - 2.6, mistBaseY + 0.4, -14.0, 26, 10.5, 2.4, 0.8, 0.35],
            [midX + 3.8, mistBaseY - 0.8, -12.5, 24, 9.5, 2.0, 0.7, 0.32],
            [midX + 0.5, mistBaseY + 3.2, -18.0, 32, 12.0, 2.8, 0.8, 0.30],
          ];
  const mistMatColor = new THREE.Color(cfg.mistHex);
  for (let i = 0; i < mistCoords.length; i++) {
    const [sx, sy, sz, sw, sh, ampX, ampY, gScale] = mistCoords[i];
    const baseOp = i === 2 ? cfg.mistOpacity * 0.78 : cfg.mistOpacity;
    const mMat = new THREE.SpriteMaterial({
      map: cfg.mistTex,
      color: mistMatColor,
      transparent: true,
      opacity: baseOp,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mMat);
    sp.position.set(sx, sy, sz);
    sp.scale.set(sw, sh, 1);
    sp.userData.skipGTAO = true;
    root.add(sp);
    mistPuffs.push({
      sprite: sp,
      baseX: sx,
      baseY: sy,
      baseOpacity: baseOp,
      phase: i * 2.1,
      speed: (weather === 'volcanic' ? 0.34 : 0.18 + i * 0.05) * cfg.windSpeed,
      ampX,
      ampY,
      gustScale: gScale,
    });
    disposables.push(mMat);
  }

  // ------------------------------------------------------------------
  // BIOME-SPECIFIC ATMOSPHERIC WEATHER LAYERS
  // ------------------------------------------------------------------
  if (weather === 'alpine') {
    // 1. Far fine blowing snow powder
    addSnowLayer({
      desktop: 140, mobile: 70, size: 0.24, minZ: -22, spanZ: 18,
      fallSpeed: -2.2, driftX: -3.2, spinSpeed: 0.6, alpha: 0.52, useTexture: false,
    });
    // 2. Mid drifting rotating crystalline snowflakes (T_VFX_Snowflake.webp!)
    addSnowLayer({
      desktop: 92, mobile: 48, size: 0.66, minZ: -9, spanZ: 17,
      fallSpeed: -3.0, driftX: -4.4, spinSpeed: 1.15, alpha: 0.78, useTexture: true,
    });
    // 3. Subtle near-camera out-of-focus bokeh flakes (low alpha, non-obstructing!)
    addSnowLayer({
      desktop: 18, mobile: 10, size: 1.35, minZ: 10, spanZ: 12,
      fallSpeed: -3.8, driftX: -5.8, spinSpeed: 0.55, alpha: 0.14, useTexture: true, softBokeh: true,
    });
    // 4. Low deck-hugging spindrift wisps sliding off ramp & landing lips
    addDriftingCurtains({
      desktop: 12, mobile: 7, width: 10.5, height: 1.15,
      baseY: Math.min(lY, rY) - 0.15, spanY: Math.abs(lY - rY) + 0.85,
      minZ: -3.6, spanZ: 5.8, speedX: -6.8, spanX: 74,
      color: new THREE.Color(0xdcebf6), alpha: 0.16, gustBoost: 1.05, gustAlphaBoost: 0.85,
    });
    // 5. Sunlit ice-crystal diamond glints
    addFloatingPoints({
      desktop: 42, mobile: 18, color: new THREE.Color(0xebf6ff),
      velX: -1.4, velY: -0.6, minY: groundY + 4, spanY: 24,
      baseSize: 94.0, maxPointSize: 5.8, twinkleFreq: 5.4, twinklePow: 6.0, alpha: 0.86, additive: true,
    });
  } else if (weather === 'desert') {
    // 1. Volumetric wind-driven dust / sandstorm curtains modulated by surge envelope
    addDriftingCurtains({
      desktop: 26, mobile: 13, width: 16.5, height: 3.6,
      baseY: deckMidY - 2.6, spanY: 9.2, minZ: -15, spanZ: 21,
      speedX: 9.2, color: new THREE.Color(0xc99c62), alpha: 0.21, gustBoost: 1.2, gustAlphaBoost: 1.25,
    });
    // 2. Ground-hugging alkali silt drift skimming across decks & canyon rims
    addDriftingCurtains({
      desktop: 14, mobile: 8, width: 12.0, height: 1.25,
      baseY: Math.min(lY, rY) - 0.06, spanY: Math.abs(lY - rY) + 1.0,
      minZ: -3.8, spanZ: 6.4, speedX: 12.2, spanX: 78,
      color: new THREE.Color(0xd5af78), alpha: 0.24, gustBoost: 1.25, gustAlphaBoost: 1.05,
    });
    // 3. Fast foreground saltating sand grains streaking horizontally across sun cones
    addBillboardStreaks({
      desktop: 160, mobile: 76, width: 0.056, length: 1.35,
      spanX: 82, spanY: 26, minY: deckMidY - 6, minZ: -10, spanZ: 22,
      velX: 21.5, velY: -1.9,
      colorA: new THREE.Color(0x9b7040),
      colorB: new THREE.Color(0xe6be7e),
      minAlpha: 0.14, maxAlpha: 0.36, sunBacklit: true, gustBoost: 1.3, streakPower: 1.55,
    });
    // 4. Subtle localized warm heat-haze shimmer band low over distant canyon floor
    const hazeGeo = new THREE.PlaneGeometry(66, 4.4, 24, 1);
    const hazeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xc8a472) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.y += sin(p.x * 0.28 + uTime * 2.4) * 0.22;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float ex = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          float ey = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
          float shimmer = 0.65 + 0.35 * sin(vUv.x * 26.0 + uTime * 3.6 + sin(vUv.y * 8.0 - uTime * 2.1) * 1.4);
          gl_FragColor = vec4(uColor, ex * ey * shimmer * 0.075);
        }
      `,
    });
    const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
    hazeMesh.position.set(midX, deckMidY - 2.4, -22);
    hazeMesh.userData.skipGTAO = true;
    root.add(hazeMesh);
    animatedUniforms.push(hazeMat.uniforms);
    disposables.push(hazeGeo, hazeMat);
    // 5. Fine sunlit sand motes
    addFloatingPoints({
      desktop: 52, mobile: 24, color: new THREE.Color(0xcfa66a),
      velX: 7.4, velY: 0.2, minY: groundY + 4, spanY: 22,
      baseSize: 64.0, maxPointSize: 4.5, alpha: 0.44, additive: false,
    });
  } else if (weather === 'rainforest') {
    // 1. Camera-aligned velocity-stretched backlit monsoon rain streaks
    addBillboardStreaks({
      desktop: 230, mobile: 115, width: 0.042, length: 2.15,
      spanX: 86, spanY: 44, minY: -12, minZ: -18, spanZ: 26,
      velX: -4.4, velY: -24.5,
      colorA: new THREE.Color(0x6e858a),
      colorB: new THREE.Color(0xdccca2),
      minAlpha: 0.11, maxAlpha: 0.25, sunBacklit: true, gustBoost: 0.55, streakPower: 2.0,
    });
    // 2. Animated wet-deck raindrop ripple/splash rings
    const splashBase = isMobile ? 16 : 28;
    const sQuad = new THREE.PlaneGeometry(0.62, 0.62);
    sQuad.rotateX(-Math.PI / 2);
    const sGeo = new THREE.InstancedBufferGeometry();
    sGeo.index = sQuad.index;
    sGeo.attributes.position = sQuad.attributes.position;
    sGeo.attributes.uv = sQuad.attributes.uv;
    sQuad.dispose();
    const splashData = new Float32Array(splashBase * 4);
    for (let i = 0; i < splashBase; i++) {
      const onLeft = i < Math.floor(splashBase * 0.45);
      const w = onLeft ? anchors.launchWidth : anchors.landingWidth;
      splashData[i * 4] = onLeft
        ? lX1 + 1.0 + rand() * Math.max(2, anchors.launchX2 - lX1 - 2.0)
        : anchors.landingX1 + 1.0 + rand() * Math.max(2, rX2 - anchors.landingX1 - 2.0);
      splashData[i * 4 + 1] = (onLeft ? lY : rY) + 0.032;
      splashData[i * 4 + 2] = (rand() - 0.5) * Math.max(1.0, w - 0.6);
      splashData[i * 4 + 3] = rand();
    }
    sGeo.setAttribute('aSplash', new THREE.InstancedBufferAttribute(splashData, 4));
    registerInstanced(sGeo, 28, 16);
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
          vLife = fract(uTime * 1.48 + aSplash.w * 7.3);
          gl_Position = projectionMatrix * viewMatrix * vec4(position * (0.25 + vLife * 1.2) + aSplash.xyz, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vLife;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = smoothstep(0.08, 0.0, abs(d - vLife)) * (1.0 - vLife) * 0.54;
          gl_FragColor = vec4(0.76, 0.90, 0.88, a);
        }
      `,
    });
    const splashMesh = new THREE.Mesh(sGeo, splashMat);
    splashMesh.frustumCulled = false;
    splashMesh.userData.skipGTAO = true;
    root.add(splashMesh);
    animatedUniforms.push(splashMat.uniforms);
    disposables.push(sGeo, splashMat);
    // 3. Dripping edge condensation falling cleanly off launch & landing front deck lips
    const dripBase = isMobile ? 12 : 22;
    const dGeo = makeQuadInstGeo(0.055, 0.55, dripBase);
    const dSeeds = new Float32Array(dripBase * 4);
    for (let i = 0; i < dripBase; i++) {
      const onLeft = i % 2 === 0;
      dSeeds[i * 4] = onLeft
        ? lX1 + rand() * Math.max(2, anchors.launchX2 - lX1)
        : anchors.landingX1 + rand() * Math.max(2, rX2 - anchors.landingX1);
      dSeeds[i * 4 + 1] = (onLeft ? lY : rY) - anchors.deckThickness;
      dSeeds[i * 4 + 2] = (onLeft ? anchors.launchWidth : anchors.landingWidth) * 0.5 + 0.08;
      dSeeds[i * 4 + 3] = rand();
    }
    dGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(dSeeds, 4));
    registerInstanced(dGeo, 22, 12);
    const dripMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime;
        varying vec2 vUv;
        varying float vLife;
        void main() {
          vUv = uv;
          vLife = fract(uTime * (0.65 + aSeed.w * 0.55) + aSeed.w * 9.1);
          vec3 p = vec3(aSeed.x, aSeed.y - vLife * vLife * 14.0, aSeed.z);
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 worldPos = p + right * position.x + vec3(0.0, position.y * (0.4 + vLife * 1.1), 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vLife;
        void main() {
          float xFade = 1.0 - abs(vUv.x - 0.5) * 2.0;
          float yFade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
          float a = xFade * yFade * (1.0 - vLife) * 0.34;
          gl_FragColor = vec4(0.72, 0.88, 0.86, a);
        }
      `,
    });
    const dripMesh = new THREE.Mesh(dGeo, dripMat);
    dripMesh.frustumCulled = false;
    dripMesh.userData.skipGTAO = true;
    root.add(dripMesh);
    animatedUniforms.push(dripMat.uniforms);
    disposables.push(dGeo, dripMat);
    // 4. Humid sunlit mist motes
    addFloatingPoints({
      desktop: 46, mobile: 22, color: new THREE.Color(0xcfb886),
      velX: -0.6, velY: 0.25, minY: groundY + 3.5, spanY: 22,
      baseSize: 66.0, maxPointSize: 4.8, alpha: 0.34, additive: true,
    });
  } else if (weather === 'savanna') {
    addDriftingCurtains({
      desktop: 16, mobile: 9, width: 14.0, height: 2.2,
      baseY: deckMidY - 2.2, spanY: 6.5, minZ: -14, spanZ: 18,
      speedX: 4.4, color: new THREE.Color(0xcfb074), alpha: 0.09, gustBoost: 0.72, gustAlphaBoost: 0.55,
    });
    addFloatingPoints({
      desktop: 64, mobile: 30, color: new THREE.Color(0xe8c87a),
      velX: 3.8, velY: 0.22, minY: groundY + 3.5, spanY: 24,
      baseSize: 74.0, maxPointSize: 5.0, alpha: 0.56, additive: true,
    });
  } else if (weather === 'taiga') {
    // Camera-aligned fine windblown sleet / mist flecks
    addBillboardStreaks({
      desktop: 118, mobile: 56, width: 0.032, length: 0.96,
      spanX: 84, spanY: 40, minY: -12, minZ: -18, spanZ: 25,
      velX: -2.4, velY: -11.5,
      colorA: new THREE.Color(0x8899a4),
      colorB: new THREE.Color(0xb8c8d2),
      minAlpha: 0.07, maxAlpha: 0.14, sunBacklit: false, gustBoost: 0.5, streakPower: 2.0,
    });
    // Low cold valley drift fog ribbons
    addDriftingCurtains({
      desktop: 12, mobile: 6, width: 18.0, height: 3.4,
      baseY: groundY + 4.8, spanY: 5.2, minZ: -18, spanZ: 12,
      speedX: 1.9, color: new THREE.Color(0xa6b8c4), alpha: 0.11, gustBoost: 0.45,
    });
    addFloatingPoints({
      desktop: 42, mobile: 20, color: new THREE.Color(0xb6c8d2),
      velX: -0.9, velY: 0.18, minY: groundY + 3.5, spanY: 22,
      baseSize: 62.0, maxPointSize: 4.4, alpha: 0.28, additive: false,
    });
  } else if (weather === 'wetland') {
    // Low layered bayou mist banks clinging near water level
    addDriftingCurtains({
      desktop: 12, mobile: 6, width: 19.0, height: 3.2,
      baseY: groundY + 2.8, spanY: 4.2, minZ: -16, spanZ: 14,
      speedX: 1.15, color: new THREE.Color(0xa8bfb8), alpha: 0.12, gustBoost: 0.3,
    });
    // Drifting warm firefly spores
    addFloatingPoints({
      desktop: 68, mobile: 32, color: new THREE.Color(0xd8d85c),
      velX: 0.3, velY: 0.18, minY: groundY + 3.2, spanY: 20,
      baseSize: 82.0, maxPointSize: 5.8, twinkleFreq: 2.6, twinklePow: 2.4, alpha: 0.72, additive: true,
    });
  } else if (weather === 'mangrove') {
    // Camera-aligned sea-breeze salt-spray wisps
    addBillboardStreaks({
      desktop: 56, mobile: 28, width: 0.08, length: 0.56,
      spanX: 84, spanY: 32, minY: -10, minZ: -16, spanZ: 24,
      velX: 5.4, velY: -0.35,
      colorA: new THREE.Color(0x9ac8c8),
      colorB: new THREE.Color(0xdad4b2),
      minAlpha: 0.05, maxAlpha: 0.12, sunBacklit: true, gustBoost: 0.65, streakPower: 1.8,
    });
    addFloatingPoints({
      desktop: 48, mobile: 22, color: new THREE.Color(0xc4ebe2),
      velX: 2.2, velY: 0.2, minY: groundY + 3.2, spanY: 22,
      baseSize: 64.0, maxPointSize: 4.4, alpha: 0.34, additive: true,
    });
  } else if (weather === 'volcanic') {
    // Ready behind VOLCANIC_PLATES_READY flag: buoyant embers + ash flakes + steam plumes
    addFloatingPoints({
      desktop: 112, mobile: 52, color: new THREE.Color(0xff6b1c),
      velX: 1.4, velY: 4.2, minY: groundY + 2, spanY: 30,
      baseSize: 84.0, maxPointSize: 6.2, twinkleFreq: 4.2, twinklePow: 2.0, alpha: 0.85, additive: true,
    });
    addFloatingPoints({
      desktop: 86, mobile: 40, color: new THREE.Color(0x4a4642),
      velX: 2.6, velY: -1.6, minY: groundY + 3, spanY: 28,
      baseSize: 70.0, maxPointSize: 5.2, alpha: 0.56, additive: false,
    });
    addDriftingCurtains({
      desktop: 14, mobile: 7, width: 16.0, height: 4.2,
      baseY: groundY + 5.5, spanY: 9.0, minZ: -18, spanZ: 14,
      speedX: 2.4, color: new THREE.Color(0x887d76), alpha: 0.16, gustBoost: 0.65,
    });
  }

  let lastQualityScale = cfg.qualityScale;
  const stormFactor = weather === 'desert' ? 1.0 : weather === 'alpine' ? 0.72 : weather === 'rainforest' ? 0.68 : weather === 'volcanic' ? 0.80 : 0.32;

  const handle: WeatherDirectorHandle = {
    gustEnvelope: evalGust(0),
    currentWind: cfg.windSpeed,
    stormFactor,
    update(time: number, _camera: THREE.PerspectiveCamera, qualityScale: number) {
      if (Math.abs(qualityScale - lastQualityScale) > 0.02) {
        lastQualityScale = qualityScale;
        for (let i = 0; i < scalableLayers.length; i++) {
          const l = scalableLayers[i];
          l.applyCount(Math.round(l.baseCount * qualityScale));
        }
      }
      const gust = evalGust(time);
      handle.gustEnvelope = gust;
      handle.currentWind = cfg.windSpeed * (0.72 + gust * 0.68);
      for (let i = 0; i < animatedUniforms.length; i++) {
        const u = animatedUniforms[i];
        u.uTime.value = time;
        if (u.uGust) u.uGust.value = gust;
      }
      for (let i = 0; i < mistPuffs.length; i++) {
        const mp = mistPuffs[i];
        const ampMult = 1.0 + gust * mp.gustScale;
        mp.sprite.position.x = mp.baseX + Math.sin(time * mp.speed + mp.phase) * mp.ampX * ampMult;
        mp.sprite.position.y = mp.baseY + Math.cos(time * mp.speed * 0.8 + mp.phase) * mp.ampY;
        mp.sprite.material.opacity = mp.baseOpacity * (0.85 + gust * 0.30 * mp.gustScale);
      }
    },
    setParityNeutral(enabled: boolean) {
      for (let i = 0; i < animatedUniforms.length; i++) {
        const u = animatedUniforms[i];
        if (u.uParity) u.uParity.value = enabled ? 1.0 : 0.0;
      }
    },
    dispose() {
      parent.remove(root);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
  return handle;
}
