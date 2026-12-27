import * as THREE from 'three';

export interface RainforestSkyHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update: (time: number) => void;
  dispose: () => void;
}

/**
 * Shared GLSL sky shader factory so BOTH the live sky dome AND the Engine's
 * PMREMGenerator HDRI bake render the exact same dramatic monsoon sky:
 * dark stormy slate rainclouds on the upper-left breaking into a warm golden
 * sunlit opening in the upper-right, emerald mist along the jungle horizon.
 */
export function createRainforestSkyMaterial(sunDir: THREE.Vector3, forIBL = false, isMobile = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
      uForIBL: { value: forIBL ? 1.0 : 0.0 },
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
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uForIBL;
      varying vec3 vWorldDir;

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
        float a = 0.52;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < ${isMobile ? 3 : 6}; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.50;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float elev = max(d.y, 0.0);
        vec3 sunN = normalize(uSunDir);
        float sunDot = max(dot(d, sunN), 0.0);

    // Deep dramatic storm-slate zenith breaking to misty humid sage-gold near horizon
        vec3 stormZenith = vec3(0.055, 0.085, 0.105);
        vec3 stormMid = vec3(0.145, 0.195, 0.215);
        vec3 humidHorizon = vec3(0.42, 0.48, 0.43);
        vec3 sky = mix(humidHorizon, stormMid, smoothstep(0.02, 0.28, elev));
        sky = mix(sky, stormZenith, smoothstep(0.18, 0.68, elev));

        // Heavy rain-laden cloud deck pooling across upper-left (d.x < 0)
        float leftStorm = smoothstep(0.36, -0.46, d.x) * smoothstep(0.04, 0.52, elev);
        sky = mix(sky, vec3(0.075, 0.10, 0.12), leftStorm * 0.84);

        // Radiant warm golden monsoon break opening in upper-right! (clamp base >= 1e-4 for safe GLSL ES pow!)
        float iblBoost = mix(1.0, 2.25, uForIBL);
        float sD = max(sunDot, 1e-4);
        float broadBreak = pow(sD, 2.4) * 0.58;
        float midBreak = pow(sD, 11.0) * 1.15;
        float coreBreak = pow(sD, 52.0) * 2.25 * iblBoost;
        vec3 breakWarm = vec3(1.0, 0.90, 0.64);
        vec3 breakHot = vec3(1.0, 0.96, 0.84);
        sky += breakWarm * (broadBreak + midBreak) * (0.35 + 0.65 * smoothstep(0.0, 0.25, elev));
        sky += breakHot * coreBreak;

        // Multi-layer billowing storm clouds with warm golden backlit silver-lining rims!
        if (d.y > -0.05) {
          vec2 cUV = d.xz / max(0.16, d.y + 0.24);
          float drift = uTime * 0.006;

          // Layer 1: High bright hazy cirrus veil catching golden sunlight
          float veil = fbm(cUV * 1.45 + vec2(drift * 0.5, -drift * 0.2) + vec2(6.2, 1.4));
          vec3 veilCol = mix(vec3(0.46, 0.52, 0.50), vec3(1.0, 0.92, 0.72), pow(sD, 1.8));
          sky = mix(sky, veilCol, smoothstep(0.35, 0.82, veil) * smoothstep(-0.04, 0.14, d.y) * 0.34);

          // Layer 2: Dramatic billowing volumetric raincloud deck with directional self-shadowing
          vec2 baseUv = cUV * 1.05 + vec2(drift, -drift * 0.35);
          float nMacro = fbm(baseUv);
          float nDetail = fbm(baseUv * 2.45 + vec2(-drift * 0.7, drift * 0.4) + 3.7);
          float density = nMacro * 0.70 + nDetail * 0.38;

          // Carve an authentic opening right around the upper-right sunbreak so rays feel real!
          float sunHole = smoothstep(0.76, 0.985, sunDot) * 0.34;
          float cloudMask = smoothstep(0.33, 0.74, density - sunHole);
          float fadeHor = smoothstep(-0.05, 0.15, d.y);

          vec2 sunStep = normalize(sunN.xz + vec2(0.0001)) * 0.16;
          float nLit = fbm(baseUv + sunStep);
          float ridgeLight = clamp((nMacro - nLit) * 3.1 + 0.52, 0.0, 1.0);
          float edgeRim = smoothstep(0.68, 0.30, density) * smoothstep(0.18, 0.82, sunDot);

          // Left storm belly dark charcoal-slate; right rim warm creamy gold!
          vec3 cloudBelly = vec3(0.12, 0.15, 0.165);
          vec3 cloudMid = vec3(0.34, 0.38, 0.38);
          vec3 cloudRim = vec3(1.0, 0.91, 0.68);
          vec3 cloudCol = mix(cloudBelly, cloudMid, ridgeLight);
          cloudCol = mix(cloudCol, cloudRim, clamp(pow(sD, 2.2) * ridgeLight * 1.05 + edgeRim * 0.88, 0.0, 1.0));
          cloudCol *= (1.0 - smoothstep(0.12, -0.58, d.x) * 0.32);

          // Soft rain-curtain virga shafts descending under dark left clouds
          float virga = smoothstep(0.45, 0.78, fbm(vec2(d.x * 8.5 + d.z * 2.0, d.y * 1.4))) *
                        leftStorm * (1.0 - smoothstep(0.02, 0.34, elev));
          sky = mix(sky, vec3(0.19, 0.24, 0.25), virga * 0.42);
          sky = mix(sky, cloudCol, cloudMask * fadeHor * 0.90);
        }

        // Low misty valley horizon glow so far jungle ridges dissolve softly into humid air
        float lowMist = 1.0 - smoothstep(-0.02, 0.14, elev);
        vec3 mistLeft = vec3(0.42, 0.49, 0.46);
        vec3 mistRight = vec3(0.95, 0.89, 0.68);
        sky = mix(sky, mix(mistLeft, mistRight, pow(sD, 1.8) * 0.88), lowMist * 0.62);

        // Deep emerald-teal jungle canopy & lagoon bounce hemisphere below horizon (for true HDRI IBL!)
        vec3 lowerCanopy = vec3(0.055, 0.125, 0.085);
        vec3 lowerLagoon = vec3(0.06, 0.18, 0.165);
        vec3 lowerCol = mix(lowerLagoon, lowerCanopy, smoothstep(-0.65, -0.04, d.y));
        sky = mix(lowerCol, sky, smoothstep(-0.18, 0.02, d.y));

        gl_FragColor = vec4(clamp(sky, vec3(0.0), vec3(8.0)), 1.0);
      }
    `,
  });
}

export function createRainforestSkyDome(sunDir: THREE.Vector3, isMobile = false): RainforestSkyHandle {
  const geo = new THREE.SphereGeometry(285, isMobile ? 28 : 56, isMobile ? 16 : 36);
  const mat = createRainforestSkyMaterial(sunDir, false, isMobile);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'RainforestSkyDome';
  mesh.frustumCulled = false;

  return {
    mesh,
    material: mat,
    update(time: number) {
      mat.uniforms.uTime.value = time;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
