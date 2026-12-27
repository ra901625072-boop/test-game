import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export interface PuddleReflectorHandle {
  mesh: Reflector;
  update: (time: number) => void;
  dispose: () => void;
}

export interface PuddleReflectorOptions {
  width: number;
  depth: number;
  textureWidth?: number;
  textureHeight?: number;
  puddleStrength?: number;
  puddleThreshold?: number;
  isTimber?: boolean;
  updateEvery?: number;
  updateOffset?: number;
  mirrorGuard: { isReflecting: boolean; skipObjects?: THREE.Object3D[]; puddleSkipObjects?: THREE.Object3D[] };
}

/**
 * Real-time planar wet-puddle reflection overlay using Three.js Reflector (multisample=0 for speed)
 * with custom procedural rain-puddle masking, animated concentric raindrop splash ripples,
 * Schlick Fresnel grazing boost, and recursion guarding against Water.js & sibling reflectors.
 */
export function createPlanarPuddleReflector(opts: PuddleReflectorOptions): PuddleReflectorHandle {
  const geo = new THREE.PlaneGeometry(opts.width, opts.depth);

  const puddleShader = {
    name: 'WetPuddleReflectorShader',
    uniforms: {
      color: { value: new THREE.Color(0xc8d8d6) },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uStrength: { value: opts.puddleStrength ?? 0.85 },
      uThreshold: { value: opts.puddleThreshold ?? 0.36 },
      uIsTimber: { value: opts.isTimber ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUvRef;
      varying vec2 vLocalUv;
      varying vec3 vWorldPos;

      void main() {
        vLocalUv = uv;
        vUvRef = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uStrength;
      uniform float uThreshold;
      uniform float uIsTimber;
      varying vec4 vUvRef;
      varying vec2 vLocalUv;
      varying vec3 vWorldPos;

      float pHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float pNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x),
          mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float pFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * pNoise(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      // Animated expanding concentric raindrop splash ripple rings!
      vec2 rainRipple(vec2 wp, float t) {
        vec2 grid = floor(wp * 0.85);
        vec2 local = fract(wp * 0.85) - 0.5;
        float rnd = pHash(grid);
        float phase = fract(t * 0.92 + rnd * 6.2831);
        vec2 center = (vec2(pHash(grid + 3.1), pHash(grid + 7.7)) - 0.5) * 0.45;
        vec2 dVec = local - center;
        float d = length(dVec);
        float ring = sin((d - phase * 0.46) * 52.0) * exp(-abs(d - phase * 0.46) * 26.0);
        float fade = (1.0 - phase) * smoothstep(0.48, 0.05, d);
        return normalize(dVec + vec2(0.0001)) * ring * fade;
      }

      void main() {
        vec2 wp = vWorldPos.xz;

        // Organic rain puddle pool mask across deck (broken by timber plank seams on wooden dock!)
        float puddleN = pFbm(wp * 0.24 + vec2(2.1, 4.7));
        float puddle = smoothstep(uThreshold, uThreshold + 0.26, puddleN);
        float edgeFade = smoothstep(0.0, 0.08, vLocalUv.x) * smoothstep(1.0, 0.92, vLocalUv.x) *
                         smoothstep(0.0, 0.14, vLocalUv.y) * smoothstep(1.0, 0.86, vLocalUv.y);
        if (uIsTimber > 0.5) {
          float plankBand = smoothstep(0.05, 0.18, abs(fract(wp.y * 1.15) - 0.5) * 2.0);
          puddle *= (0.45 + 0.55 * plankBand);
        }

        // Combined dual-offset raindrop splash ripple distortion
        vec2 rip = (rainRipple(wp, uTime) + rainRipple(wp + vec2(3.7, 1.9), uTime * 1.17)) * 0.022;
        vec4 uvProj = vUvRef;
        uvProj.xy += rip * uvProj.w;
        if (uvProj.w <= 0.001) discard;
        // Single fast distorted sample (5× fewer texture fetches than 5-tap blur; rain ripples soften edges!)
        vec2 projUv = clamp(uvProj.xy / uvProj.w, vec2(0.002), vec2(0.998));
        vec3 refl = texture2D(tDiffuse, projUv).rgb * color;
        refl = vec3(
          (refl.r >= 0.0 && refl.r <= 8.0) ? refl.r : 0.0,
          (refl.g >= 0.0 && refl.g <= 8.0) ? refl.g : 0.0,
          (refl.b >= 0.0 && refl.b <= 8.0) ? refl.b : 0.0
        );

        // Subtle crisp bright ripple rim highlight
        float rimSpark = clamp(length(rip) * 3.8, 0.0, 0.35);
        refl += vec3(0.75, 0.86, 0.84) * rimSpark * 0.4;

        // Schlick Fresnel grazing reflection curve (wet concrete & rain-soaked timber gleam!)
        vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.0, 1e-4, 0.0));
        float ndv = clamp(V.y, 0.0, 1.0);
        float fresnel = mix(0.28, 0.96, pow(max(1.0 - ndv, 1e-4), 3.0));

        float alpha = puddle * edgeFade * fresnel * uStrength;
        gl_FragColor = vec4(clamp(refl, vec3(0.0), vec3(8.0)), clamp(alpha, 0.0, 0.82));
      }
    `,
  };

  const mesh = new Reflector(geo, {
    clipBias: 0.004,
    textureWidth: opts.textureWidth ?? 512,
    textureHeight: opts.textureHeight ?? 256,
    color: 0xd0dfdd,
    multisample: 0,
    shader: puddleShader,
  });
  mesh.rotation.x = -Math.PI / 2;
  const mat = mesh.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;

  // Guard against recursive rendering, stagger puddle updates every N frames,
  // and skip off-deck/particle objects for huge GPU + draw-call savings!
  const updateEvery = Math.max(1, opts.updateEvery ?? 2);
  const updateOffset = opts.updateOffset ?? 0;
  let frameIdx = 0;
  let hasRendered = false;
  const origBeforeRender = mesh.onBeforeRender;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (opts.mirrorGuard.isReflecting) return;
    frameIdx++;
    if (hasRendered && (frameIdx + updateOffset) % updateEvery !== 0) return;
    hasRendered = true;
    opts.mirrorGuard.isReflecting = true;
    const skipsA = opts.mirrorGuard.skipObjects ?? [];
    const skipsB = opts.mirrorGuard.puddleSkipObjects ?? [];
    const prevA = skipsA.map((o) => o.visible);
    const prevB = skipsB.map((o) => o.visible);
    for (const o of skipsA) o.visible = false;
    for (const o of skipsB) o.visible = false;
    try {
      origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
    } finally {
      for (let i = 0; i < skipsA.length; i++) skipsA[i].visible = prevA[i];
      for (let i = 0; i < skipsB.length; i++) skipsB[i].visible = prevB[i];
      opts.mirrorGuard.isReflecting = false;
    }
  };

  return {
    mesh,
    update(time: number) {
      mat.uniforms.uTime.value = time;
    },
    dispose() {
      mesh.getRenderTarget().dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
