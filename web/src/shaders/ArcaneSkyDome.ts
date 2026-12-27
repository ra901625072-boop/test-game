import * as THREE from 'three';
import type { BiomeColorScript } from './ArcaneRealismMaterial.ts';

/**
 * Hand-painted Fortiche-style Sky Dome with sweeping gouache cloud strokes,
 * warm-to-cool biome gradient, directional sun halation, and subtle atmospheric break.
 */
export function createArcaneSkyDome(script: BiomeColorScript): {
  mesh: THREE.Mesh;
  update: (time: number) => void;
  dispose: () => void;
} {
  const geo = new THREE.SphereGeometry(260, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: script.skyZenith.clone() },
      uMid: { value: script.skyMid.clone() },
      uHorizon: { value: script.skyHorizon.clone() },
      uSunColor: { value: script.sunColor.clone() },
      uSunDir: { value: script.sunDir.clone() },
      uShadowTint: { value: script.shadowTint.clone() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uShadowTint;
      uniform float uTime;
      varying vec3 vWorldDir;

      // Smooth painterly fbm for broad gouache cloud streaks
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.07;
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, -0.2, 1.0);
        float t1 = smoothstep(-0.08, 0.24, h);
        float t2 = smoothstep(0.18, 0.78, h);
        vec3 col = mix(uHorizon, uMid, t1);
        col = mix(col, uZenith, t2);

        // Sweeping gouache cloud bands (broad, calm, painterly!)
        if (d.y > -0.04) {
          vec2 uv = d.xz / (max(d.y, 0.08) + 0.35);
          uv.x *= 0.75;
          uv.x += uTime * 0.008;
          float c1 = fbm(uv * 1.45 + vec2(2.1, -0.8));
          float c2 = fbm(uv * 2.9 - vec2(uTime * 0.004, 1.5));
          float cloudMask = smoothstep(0.40, 0.74, c1 * 0.72 + c2 * 0.34);
          cloudMask *= smoothstep(-0.02, 0.16, d.y) * (1.0 - smoothstep(0.65, 0.98, d.y) * 0.45);

          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          vec3 cloudShadow = mix(uShadowTint * 1.25, uMid * 0.85, 0.45);
          vec3 cloudLit = mix(uHorizon * 1.15, uSunColor * 1.18, smoothstep(0.15, 0.85, sunDot + c2 * 0.25));
          vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.32, 0.78, c1 + sunDot * 0.35));
          col = mix(col, cloudCol, cloudMask * 0.72);
        }

        // Directional sun glow & atmospheric bloom disk (ACES-friendly)
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmt, 8.0) * 0.32;
        col += uSunColor * pow(sunAmt, 72.0) * 0.75;

        // Subtle warm horizon mist band
        float mistBand = exp(-abs(d.y - 0.02) * 14.0);
        col = mix(col, mix(uHorizon, uSunColor, 0.35), mistBand * 0.35);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ArcaneSkyDome';
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (time: number) => {
      mat.uniforms.uTime.value = time;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
