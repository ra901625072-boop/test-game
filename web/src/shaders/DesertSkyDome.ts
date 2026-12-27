import * as THREE from 'three';

export interface DesertSkyHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update: (time: number) => void;
  dispose: () => void;
}

/**
 * Shared GLSL desert sky shader for BOTH the live sky dome AND Engine PMREM HDRI IBL bake.
 * Matches Environment 2 (Hot Desert / 02_hot_desert.jpg):
 *   - Crisp deep cerulean-blue upper zenith
 *   - Warm sunlit pale-cyan-to-golden horizon heat haze
 *   - High blazing afternoon sun disc streaming from upper-left (-X, +Y, +Z)
 *   - Delicate wispy cirrus cloud streaks
 *   - Warm golden desert-sand lower hemisphere for authentic PBR under-fill bounce
 */
export function createDesertSkyMaterial(sunDir: THREE.Vector3, forIBL = false, isMobile = false): THREE.ShaderMaterial {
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
        for (int i = 0; i < ${isMobile ? 3 : 5}; i++) {
          v += a * noise(p);
          p = rot * p * 2.05 + vec2(2.3, 7.1);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float elev = max(d.y, 0.0);
        vec3 sunN = normalize(uSunDir);
        float sunDot = max(dot(d, sunN), 0.0);
        float sD = max(sunDot, 1e-4);

        // Dramatic Golden-Hour Sunset Sky: deep indigo zenith -> lavender/rose mid -> blazing apricot-gold horizon!
        vec3 zenithCol = vec3(0.045, 0.12, 0.36);
        vec3 upperMidCol = vec3(0.18, 0.24, 0.48);
        vec3 roseBeltCol = vec3(0.68, 0.34, 0.28);
        vec3 horizonCool = vec3(0.56, 0.46, 0.56);
        vec3 horizonWarm = vec3(1.0, 0.58, 0.22);
        vec3 horizonCol = mix(horizonCool, horizonWarm, pow(sD, 1.15) * 0.88 + 0.12);

        vec3 sky = mix(horizonCol, roseBeltCol, smoothstep(0.005, 0.09, elev));
        sky = mix(sky, upperMidCol, smoothstep(0.07, 0.22, elev));
        sky = mix(sky, zenithCol, smoothstep(0.18, 0.52, elev));

        // Subtle warm golden sunset glow band wrapping softly across the horizon
        float sunsetBand = exp(-elev * 9.0) * (0.28 + 0.72 * pow(sD, 1.4));
        sky += vec3(0.95, 0.48, 0.18) * sunsetBand * 0.42;

        // Blazing low golden-hour sun disc + layered atmospheric amber aureole
        float iblBoost = mix(1.0, 2.3, uForIBL);
        float broadGlow = pow(sD, 3.0) * 0.34;
        float tightHalo = pow(sD, 20.0) * 0.85;
        float sunDisc = smoothstep(0.9968, 0.9992, sunDot) * 5.8 * iblBoost;
        sky += vec3(1.0, 0.62, 0.24) * broadGlow;
        sky += vec3(1.0, 0.78, 0.42) * tightHalo;
        sky += vec3(1.0, 0.92, 0.68) * sunDisc;

        // Lit sunset stratocumulus & wispy cirrus ribbons (fiery gold-coral bellies, dusty violet-indigo tops!)
        if (d.y > 0.015) {
          vec2 cUV = d.xz / max(0.14, d.y + 0.16);
          float drift = uTime * 0.0045;
          vec2 stretched = vec2(cUV.x * 0.68 + drift, cUV.y * 2.5 - drift * 0.25);
          float c1 = fbm(stretched * 1.15 + vec2(4.2, -1.7));
          float c2 = fbm(stretched * 2.8 + vec2(-2.1, 3.8));
          float density = c1 * 0.68 + c2 * 0.38;
          float cloudMask = smoothstep(0.49, 0.82, density);
          float rimMask = smoothstep(0.46, 0.64, density) * (1.0 - smoothstep(0.68, 0.88, density));
          float fadeHor = smoothstep(0.025, 0.11, d.y) * smoothstep(0.94, 0.26, d.y);
          vec3 cloudTop = mix(vec3(0.28, 0.22, 0.34), vec3(0.56, 0.32, 0.30), pow(sD, 1.3));
          vec3 cloudLit = mix(vec3(0.95, 0.56, 0.32), vec3(1.0, 0.84, 0.48), pow(sD, 1.6));
          vec3 cloudCol = mix(cloudTop, cloudLit, clamp(rimMask * 1.8 + pow(sD, 1.8) * 0.65, 0.0, 1.0));
          sky = mix(sky, cloudCol, cloudMask * fadeHor * 0.68);
        }

        // Warm peach-rose-to-lavender desert sunset haze hugging the mesa skyline
        float haze = 1.0 - smoothstep(-0.01, 0.10, elev);
        vec3 hazeTint = mix(vec3(0.64, 0.50, 0.52), vec3(0.98, 0.62, 0.34), pow(sD, 1.25) * 0.82);
        sky = mix(sky, hazeTint, haze * 0.48);

        // Restrained warm terracotta ground bounce (keeps shadowed rock & dunes crisp twilight violet-blue!)
        vec3 sandBounce = vec3(0.22, 0.13, 0.09);
        vec3 deepShadow = vec3(0.08, 0.07, 0.10);
        vec3 lower = mix(deepShadow, sandBounce, smoothstep(-0.7, -0.02, d.y));
        sky = mix(lower, sky, smoothstep(-0.10, 0.02, d.y));

        gl_FragColor = vec4(clamp(sky, vec3(0.0), vec3(10.0)), 1.0);
      }
    `,
  });
}

export function createDesertSkyDome(sunDir: THREE.Vector3, isMobile = false): DesertSkyHandle {
  const geo = new THREE.SphereGeometry(1400, isMobile ? 28 : 48, isMobile ? 16 : 28);
  const mat = createDesertSkyMaterial(sunDir, false, isMobile);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'DesertSkyDome';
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
