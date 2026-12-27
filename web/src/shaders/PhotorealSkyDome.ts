import * as THREE from 'three';

export type CanyonSkyVariant = 'day' | 'sunset' | 'dusk';

interface SkyPalette {
  zenith: THREE.Color;
  midSky: THREE.Color;
  horizonCool: THREE.Color;
  horizonWarm: THREE.Color;
  sunGlow1: THREE.Color;
  sunGlow2: THREE.Color;
  sunCore: THREE.Color;
  cShadowCool: THREE.Color;
  cShadowWarm: THREE.Color;
  cLitBase: THREE.Color;
  cLitWarm: THREE.Color;
  cRim: THREE.Color;
  mistCool: THREE.Color;
  mistWarm: THREE.Color;
  underBounce: THREE.Color;
}

const SKY_PALETTES: Record<CanyonSkyVariant, SkyPalette> = {
  day: {
    zenith: new THREE.Color(0.09, 0.26, 0.58),
    midSky: new THREE.Color(0.28, 0.49, 0.74),
    horizonCool: new THREE.Color(0.60, 0.68, 0.76),
    horizonWarm: new THREE.Color(1.00, 0.74, 0.34),
    sunGlow1: new THREE.Color(1.0, 0.66, 0.24),
    sunGlow2: new THREE.Color(1.0, 0.84, 0.44),
    sunCore: new THREE.Color(1.0, 0.96, 0.80),
    cShadowCool: new THREE.Color(0.30, 0.38, 0.52),
    cShadowWarm: new THREE.Color(0.72, 0.52, 0.38),
    cLitBase: new THREE.Color(0.98, 0.94, 0.86),
    cLitWarm: new THREE.Color(1.0, 0.80, 0.46),
    cRim: new THREE.Color(1.0, 0.86, 0.52),
    mistCool: new THREE.Color(0.64, 0.68, 0.74),
    mistWarm: new THREE.Color(1.00, 0.76, 0.44),
    underBounce: new THREE.Color(0.22, 0.30, 0.38),
  },
  sunset: {
    zenith: new THREE.Color(0.16, 0.24, 0.48),
    midSky: new THREE.Color(0.42, 0.36, 0.56),
    horizonCool: new THREE.Color(0.64, 0.48, 0.52),
    horizonWarm: new THREE.Color(1.00, 0.56, 0.30),
    sunGlow1: new THREE.Color(1.0, 0.52, 0.20),
    sunGlow2: new THREE.Color(1.0, 0.72, 0.36),
    sunCore: new THREE.Color(1.0, 0.90, 0.68),
    cShadowCool: new THREE.Color(0.28, 0.28, 0.42),
    cShadowWarm: new THREE.Color(0.68, 0.38, 0.28),
    cLitBase: new THREE.Color(0.96, 0.78, 0.64),
    cLitWarm: new THREE.Color(1.0, 0.64, 0.32),
    cRim: new THREE.Color(1.0, 0.72, 0.42),
    mistCool: new THREE.Color(0.56, 0.46, 0.52),
    mistWarm: new THREE.Color(0.98, 0.60, 0.34),
    underBounce: new THREE.Color(0.22, 0.24, 0.36),
  },
  dusk: {
    zenith: new THREE.Color(0.08, 0.11, 0.24),
    midSky: new THREE.Color(0.18, 0.20, 0.36),
    horizonCool: new THREE.Color(0.32, 0.28, 0.42),
    horizonWarm: new THREE.Color(0.88, 0.44, 0.28),
    sunGlow1: new THREE.Color(0.92, 0.40, 0.22),
    sunGlow2: new THREE.Color(1.0, 0.58, 0.30),
    sunCore: new THREE.Color(1.0, 0.80, 0.54),
    cShadowCool: new THREE.Color(0.14, 0.17, 0.28),
    cShadowWarm: new THREE.Color(0.42, 0.24, 0.26),
    cLitBase: new THREE.Color(0.62, 0.54, 0.60),
    cLitWarm: new THREE.Color(0.96, 0.56, 0.32),
    cRim: new THREE.Color(0.98, 0.62, 0.36),
    mistCool: new THREE.Color(0.26, 0.24, 0.36),
    mistWarm: new THREE.Color(0.80, 0.42, 0.28),
    underBounce: new THREE.Color(0.10, 0.13, 0.24),
  },
};

/**
 * Photographic Golden-Hour Alpine Sunrise/Sunset/Dusk Sky Dome:
 *  - Rich zenith -> soft mid-sky -> warm glowing horizon break
 *  - Restrained HDR Mie scatter & disk perched over the left mountain saddle
 *  - Crisp multi-layered cumulus/stratocumulus clouds with sunlit rims & cool bellies
 */
export function createPhotorealSkyDome(sunDir: THREE.Vector3, variant: CanyonSkyVariant = 'day'): {
  mesh: THREE.Mesh;
  update: (time: number) => void;
  dispose: () => void;
} {
  const pal = SKY_PALETTES[variant];
  const geo = new THREE.SphereGeometry(320, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
      uZenith: { value: pal.zenith.clone() },
      uMidSky: { value: pal.midSky.clone() },
      uHorizonCool: { value: pal.horizonCool.clone() },
      uHorizonWarm: { value: pal.horizonWarm.clone() },
      uSunGlow1: { value: pal.sunGlow1.clone() },
      uSunGlow2: { value: pal.sunGlow2.clone() },
      uSunCore: { value: pal.sunCore.clone() },
      uCShadowCool: { value: pal.cShadowCool.clone() },
      uCShadowWarm: { value: pal.cShadowWarm.clone() },
      uCLitBase: { value: pal.cLitBase.clone() },
      uCLitWarm: { value: pal.cLitWarm.clone() },
      uCRim: { value: pal.cRim.clone() },
      uMistCool: { value: pal.mistCool.clone() },
      uMistWarm: { value: pal.mistWarm.clone() },
      uUnderBounce: { value: pal.underBounce.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uHorizonCool;
      uniform vec3 uHorizonWarm;
      uniform vec3 uSunGlow1;
      uniform vec3 uSunGlow2;
      uniform vec3 uSunCore;
      uniform vec3 uCShadowCool;
      uniform vec3 uCShadowWarm;
      uniform vec3 uCLitBase;
      uniform vec3 uCLitWarm;
      uniform vec3 uCRim;
      uniform vec3 uMistCool;
      uniform vec3 uMistWarm;
      uniform vec3 uUnderBounce;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 6; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(1.7, -1.2);
          a *= 0.49;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        vec3 sDir = normalize(uSunDir);
        float h = clamp(d.y, -0.1, 1.0);

        float sunAzimuth = pow(max(dot(normalize(vec2(d.x, d.z)), normalize(vec2(sDir.x, sDir.z))), 0.0), 2.5);
        vec3 horizonCol = mix(uHorizonCool, uHorizonWarm, 0.25 + 0.75 * sunAzimuth);

        vec3 col = mix(horizonCol, uMidSky, smoothstep(0.0, 0.28, h));
        col = mix(col, uZenith, smoothstep(0.22, 0.76, h));

        // Warm photographic Mie sunrise/sunset scatter over left mountain saddle
        float sunDot = max(dot(d, sDir), 0.0);
        col += uSunGlow1 * pow(sunDot, 5.0) * 0.78;
        col += uSunGlow2 * pow(sunDot, 22.0) * 0.92;
        col += uSunCore * pow(sunDot, 190.0) * 1.45;

        // Distinct sculptural cumulus & stratocumulus cloud banks with bright sunlit tops & cool bases
        if (d.y > -0.02) {
          vec2 uv = d.xz / (max(d.y, 0.04) + 0.20);
          uv *= 1.05;
          uv.x += uTime * 0.0024;

          float macro = fbm(uv * 0.95 + vec2(1.8, -2.1));
          float puffs = fbm(uv * 2.25 - vec2(uTime * 0.0012, 1.3));
          float fine = fbm(uv * 4.8 + vec2(0.4, 2.7));
          float raw = macro * 0.58 + puffs * 0.32 + fine * 0.16;
          float density = smoothstep(0.49, 0.76, raw);
          density *= smoothstep(0.015, 0.14, d.y) * (1.0 - smoothstep(0.76, 1.0, d.y) * 0.18);

          vec2 sunOff = sDir.xz * 0.14;
          float litRaw = fbm((uv + sunOff) * 0.95 + vec2(1.8, -2.1)) * 0.58
                       + fbm((uv + sunOff) * 2.25 - vec2(uTime * 0.0012, 1.3)) * 0.32;
          float selfLight = clamp((raw - litRaw) * 5.2 + 0.52, 0.0, 1.0);

          vec3 cShadow = mix(uCShadowCool, uCShadowWarm, sunAzimuth * 0.52);
          vec3 cLit = mix(uCLitBase, uCLitWarm, 0.28 + sunAzimuth * 0.65);
          vec3 cloudCol = mix(cShadow, cLit, smoothstep(0.18, 0.80, selfLight + pow(sunDot, 2.6) * 0.32));

          // Bright sunlit lining along upper cloud edges
          float rim = (1.0 - smoothstep(0.55, 0.92, density)) * (0.25 + pow(sunDot, 2.4) * 0.75);
          cloudCol += uCRim * rim * 0.48;

          col = mix(col, cloudCol, density * 0.92);
        }

        // Restrained horizon mist band
        float mist = exp(-abs(d.y - 0.015) * 18.0);
        col = mix(col, mix(uMistCool, uMistWarm, sunAzimuth), mist * 0.32);

        // Soft underwater bounce below horizon so mirror edges never go dark
        if (d.y < 0.0) {
          col = mix(col, uUnderBounce, smoothstep(0.0, -0.25, d.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'PhotorealSkyDome';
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
