import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { BiomeColorScript } from './ArcaneRealismMaterial.ts';

/**
 * Cinema-grade post-process color grading pass (applied ONLY to the 3D WebGL canvas — HTML HUD stays 100% razor-sharp):
 *  - Filmic lift/gamma/gain warm-sunlight vs. cool-slate shadow split toning
 *  - Luma-preserving S-curve contrast & subtle selective vibrance for rich foliage/paint
 *  - Gentle highlight shoulder roll-off so sunbreak, flames & beacons stay creamy (zero clipped neon)
 *  - Fine optical sensor micro-grain & biome-tinted cinema vignette
 *  - Event-driven chromatic aberration spike strictly on Boost / Heavy Crash (baseCA = 0.0 at rest)
 */
export function createArcaneGradePass(script: BiomeColorScript): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uSplitShadow: { value: script.splitShadow.clone() },
      uSplitHighlight: { value: script.splitHighlight.clone() },
      uVignetteColor: { value: script.vignetteColor.clone() },
      uVignetteIntensity: { value: 0.24 },
      uGrain: { value: 0.0045 },
      uContrast: { value: 0.22 },
      uSaturation: { value: 1.08 },
      uCA: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec3 uSplitShadow;
      uniform vec3 uSplitHighlight;
      uniform vec3 uVignetteColor;
      uniform float uVignetteIntensity;
      uniform float uGrain;
      uniform float uContrast;
      uniform float uSaturation;
      uniform float uCA;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
      }

      void main() {
        vec2 centered = vUv - 0.5;
        float dist = length(centered);
        vec2 caOffset = centered * dist * min(uCA, 0.0014) * 1.5;

        float r = texture2D(tDiffuse, vUv + caOffset).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, vUv - caOffset).b;
        r = (r >= 0.0 && r <= 12.0) ? r : 0.0;
        g = (g >= 0.0 && g <= 12.0) ? g : 0.0;
        b = (b >= 0.0 && b <= 12.0) ? b : 0.0;
        vec3 col = vec3(r, g, b);

        // 1. Filmic warm/cool split toning (rich cool slate/indigo shadows -> warm creamy golden highlights)
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float shadowW = (1.0 - smoothstep(0.02, 0.40, luma)) * 0.24;
        float midHiW = smoothstep(0.32, 1.05, luma) * 0.20;
        col = mix(col, col * mix(vec3(1.0), uSplitShadow * 2.2 + vec3(0.14), 0.48), shadowW);
        col = mix(col, col * mix(vec3(1.0), uSplitHighlight * 1.18, 0.46), midHiW);

        // 2. Subtle cinema S-curve contrast with creamy highlight shoulder roll-off
        vec3 softClip = col / (1.0 + col * 0.10);
        vec3 cNorm = clamp(softClip, vec3(0.0), vec3(1.0));
        vec3 sCurve = cNorm * cNorm * (3.0 - 2.0 * cNorm);
        col = mix(col, sCurve * (1.0 + max(0.0, luma - 1.0) * 0.42), uContrast);

        // 3. Selective vibrance (lifts rich terracotta, sunset gold & paint without clipping skies!)
        float gLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
        float vibFactor = mix(uSaturation, 1.0, smoothstep(0.42, 0.88, sat) * 0.58);
        col = mix(vec3(gLuma), col, vibFactor);

        // 3b. Gentle golden-hour highlight sheen (preserves cool shadow tint!)
        float warmLift = smoothstep(0.50, 1.10, gLuma) * 0.035;
        col += uSplitHighlight * warmLift;

        // 4. Ultra-fine optical sensor grain
        float grain = (hash(vUv * 1024.0 + fract(uTime * 12.0)) - 0.5) * uGrain;
        col += grain;

        // 5. Biome-tinted cinematic corner vignette
        float vig = smoothstep(0.34, 0.96, dist * 1.36);
        col = mix(col, uVignetteColor, vig * uVignetteIntensity);

        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
  });
}
