import * as THREE from 'three';

export interface WaterOptions {
  width: number;
  depth: number;
  mode: 'puddles' | 'river' | 'ice';
  baseColor: number;
  shallowColor: number;
  reflectionTint: number;
  warmHighlight: number;
  puddleMask?: THREE.Texture | null;
}

/**
 * High-detail physical water / wet concrete puddles / glacial ice sheet shader.
 * Combines multi-octave directional ripples, analytic bump normals, Fresnel sky/cliff
 * reflections, sun specular sparkle, and crisp depth shading.
 */
export function createArcaneWater(opts: WaterOptions): {
  mesh: THREE.Mesh;
  update: (time: number) => void;
  dispose: () => void;
} {
  const geo = new THREE.PlaneGeometry(opts.width, opts.depth, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const hasMask = Boolean(opts.puddleMask);
  const modeId = opts.mode === 'puddles' ? 0 : opts.mode === 'river' ? 1 : 2;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMode: { value: modeId },
      uBaseColor: { value: new THREE.Color(opts.baseColor) },
      uShallowColor: { value: new THREE.Color(opts.shallowColor) },
      uReflTint: { value: new THREE.Color(opts.reflectionTint) },
      uWarmGlow: { value: new THREE.Color(opts.warmHighlight) },
      uHasMask: { value: hasMask ? 1.0 : 0.0 },
      uMaskTex: { value: opts.puddleMask ?? null },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uMode;
      uniform vec3 uBaseColor;
      uniform vec3 uShallowColor;
      uniform vec3 uReflTint;
      uniform vec3 uWarmGlow;
      uniform float uHasMask;
      uniform sampler2D uMaskTex;
      varying vec2 vUv;
      varying vec3 vWorldPos;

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
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.05;
          a *= 0.48;
        }
        return v;
      }

      float waveHeight(vec2 p, float t) {
        float w1 = sin(p.x * 0.45 + p.y * 0.22 - t * 1.15) * 0.35;
        float w2 = fbm(p * vec2(0.28, 0.62) + vec2(-t * 0.35, t * 0.08));
        float w3 = noise(p * 1.35 + vec2(-t * 0.72, -t * 0.25)) * 0.28;
        return w1 * 0.25 + w2 * 0.55 + w3 * 0.2;
      }

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(V.y, 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 3.6);
        vec2 p = vWorldPos.xz;

        // Analytic perturbed normal for crisp physical specular reflections
        float eps = 0.16;
        float hC = waveHeight(p, uTime);
        float hX = waveHeight(p + vec2(eps, 0.0), uTime);
        float hZ = waveHeight(p + vec2(0.0, eps), uTime);
        vec3 N = normalize(vec3((hC - hX) * 2.2, 1.0, (hC - hZ) * 2.2));
        vec3 sunDir = normalize(vec3(-0.35, 0.34, -0.88));
        vec3 H = normalize(sunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 160.0);
        float specBroad = pow(max(dot(N, H), 0.0), 22.0);

        vec3 col = uBaseColor;

        if (uMode < 0.5) {
          // Industrial wet asphalt/concrete yard with realistic mirror-like rain puddles
          float puddleField = fbm(p * 0.095 + vec2(1.3, -2.7));
          float wetMask = smoothstep(0.42, 0.60, puddleField);
          if (uHasMask > 0.5) {
            wetMask = mix(wetMask, texture2D(uMaskTex, vUv * 4.5).r, 0.45);
          }

          // Expansion joints + subtle concrete aggregate variation
          float nDet = fbm(p * 0.55);
          float jointX = smoothstep(0.975, 1.0, abs(sin(p.x * 0.48)));
          float jointZ = smoothstep(0.975, 1.0, abs(sin(p.y * 0.48)));
          col = mix(uBaseColor * 0.85, uShallowColor * 0.92, nDet * 0.55);
          col *= (1.0 - clamp(jointX + jointZ, 0.0, 0.42));

          // Puddle reflections of amber factory windows + sky + chemtech silo
          float ripple = fbm(p * vec2(0.4, 0.9) + vec2(0.0, uTime * 0.09));
          vec3 refl = mix(uReflTint * 0.72, uWarmGlow * 0.88, smoothstep(0.38, 0.86, ripple) * 0.48);

          float lampPool = exp(-pow((p.x + 12.0) * 0.08, 2.0))
                         + exp(-pow((p.x - 14.0) * 0.08, 2.0))
                         + exp(-pow((p.x - 2.0) * 0.12, 2.0));
          float lampStreak = smoothstep(0.3, 0.78, noise(vec2(p.x * 0.45, p.y * 0.14 + uTime * 0.06)));
          refl += uWarmGlow * clamp(lampPool, 0.0, 1.0) * lampStreak * 0.55;

          float cyanPool = exp(-pow((p.x - 3.0) * 0.17, 2.0)) * smoothstep(-28.0, 6.0, p.y);
          refl += vec3(0.22, 0.85, 0.9) * cyanPool * 0.28;

          col = mix(col, mix(col * 0.42, refl, 0.58 + fresnel * 0.38), wetMask);
          col += uWarmGlow * (spec * 1.4 + specBroad * 0.18) * wetMask;
        } else if (uMode < 1.5) {
          // Hyper-real deep turquoise/slate canyon river with crisp directional ripples & shimmering sun path
          float micro = fbm(p * 0.85 - vec2(uTime * 0.42, 0.0));
          float depthGrad = smoothstep(-75.0, 12.0, p.y);
          vec3 deepCol = uBaseColor * 0.48;
          vec3 midCol = mix(uBaseColor * 0.85, uShallowColor * 0.78, smoothstep(0.28, 0.76, hC));
          col = mix(deepCol, midCol, 0.4 + depthGrad * 0.45);

          // Crisp sky reflection biased by Fresnel + perturbed wave normal
          float rf = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.4);
          col = mix(col, mix(uReflTint * 0.65, uWarmGlow * 0.55, 0.35), clamp(rf * 0.72, 0.0, 0.78));

          // Delicate flowing foam wisps only along crests (never blotchy white spots!)
          float foamCrest = smoothstep(0.76, 0.94, hC * 0.7 + micro * 0.42) * smoothstep(-50.0, -5.0, p.y);
          col = mix(col, vec3(0.84, 0.91, 0.93), foamCrest * 0.22);

          // Realistic golden sun sparkle path dancing across wavelets
          col += uWarmGlow * (spec * 1.85 + specBroad * 0.22);
        } else {
          // Crisp crystalline frozen lake / snowpack
          float snowDrift = fbm(p * 0.12);
          float iceCrack = smoothstep(0.91, 0.98, 1.0 - abs(fbm(p * 0.48) - 0.5) * 4.0);
          float windRipple = fbm(p * vec2(0.35, 1.1));
          vec3 snowCol = vec3(0.76, 0.87, 0.94);
          vec3 iceCol = mix(uBaseColor * 0.85, uShallowColor * 0.9, windRipple);
          col = mix(iceCol, snowCol, smoothstep(0.38, 0.68, snowDrift));
          col = mix(col, uReflTint * 0.85, fresnel * 0.42);
          col += vec3(0.78, 0.94, 1.0) * iceCrack * 0.38;
          col += uWarmGlow * spec * 0.95;
        }

        // Smooth atmospheric horizon blend
        float dist = length(cameraPosition - vWorldPos);
        float fogAmt = 1.0 - exp(-pow(dist * 0.0058, 2.0));
        col = mix(col, uReflTint * 0.78, clamp(fogAmt * 0.72, 0.0, 0.82));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `ArcaneWater_${opts.mode}`;
  mesh.receiveShadow = true;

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
