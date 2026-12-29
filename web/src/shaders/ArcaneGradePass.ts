import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { BiomeColorScript } from './ArcaneRealismMaterial.ts';

/**
 * Neutral-first filmic color grading pass (runs on ALL quality tiers & mobile inside EffectComposer
 * immediately before AgX/Neutral OutputPass — zero mid-session color-grade disappearance!):
 *  - Alpha channel carries layer identity from RenderPass (a < 0.5 = inverse-tonemapped backdrop dome,
 *    a >= 0.5 = foreground 3D PBR assets & particles).
 *  - Foreground receives restrained lift/gamma/gain balance, subtle warm/cool cohesion tint,
 *    and luma-preserving saturation matched to the plate's true exposure — NO heavy stacked linear S-curve!
 *  - Backdrop dome receives only minimal cohesion bias & vignette so already-graded plates remain 1:1 faithful.
 *  - Event-driven chromatic aberration strictly on Boost / Heavy Crash (baseCA = 0.0, clamped <= 0.0014).
 *  - Outputs solid alpha = 1.0 for OutputPass.
 */
export function createArcaneGradePass(script: BiomeColorScript): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uExposure: { value: 1.0 },
      uToneMappingMode: { value: 0.0 },
      uBypass: { value: 0.0 },
      uSplitShadow: { value: script.splitShadow.clone() },
      uSplitHighlight: { value: script.splitHighlight.clone() },
      uVignetteColor: { value: script.vignetteColor.clone() },
      uVignetteIntensity: { value: 0.14 },
      uGrain: { value: 0.0 },
      uContrast: { value: 0.05 },
      uSaturation: { value: 1.03 },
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
      uniform float uExposure;
      uniform float uToneMappingMode;
      uniform float uBypass;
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

      float safeCh(float v) {
        return (v >= 0.0 && v <= 16.0) ? v : (v > 16.0 && v < 1e6 ? 16.0 : 0.0);
      }

      void main() {
        vec2 centered = vUv - 0.5;
        float dist = length(centered);
        vec2 caOffset = centered * dist * min(uCA, 0.0014) * 1.5;

        vec4 sC = texture2D(tDiffuse, vUv);
        if (uBypass > 0.5) {
          // Parity Neutral bypass: preserve exact linear HDR RGB while writing opaque alpha=1.0 for OutputPass!
          gl_FragColor = vec4(safeCh(sC.r), safeCh(sC.g), safeCh(sC.b), 1.0);
          return;
        }
        float isForeground = smoothstep(0.35, 0.65, sC.a);

        float r = sC.r;
        float g = sC.g;
        float b = sC.b;
        if (uCA > 0.00005) {
          r = texture2D(tDiffuse, vUv + caOffset).r;
          b = texture2D(tDiffuse, vUv - caOffset).b;
        }
        vec3 col = vec3(safeCh(r), safeCh(g), safeCh(b));

        // 1. Neutral-first subtle warm/cool cohesion tint (foreground full, dome 0% so inverse-AgX plates stay true!)
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float shadowW = (1.0 - smoothstep(0.015, 0.24, luma)) * 0.14 * isForeground;
        float hiW = smoothstep(0.28, 1.15, luma) * 0.08 * isForeground;
        vec3 shadowBias = mix(vec3(1.0), clamp(uSplitShadow * 2.4 + vec3(0.45), vec3(0.75), vec3(1.22)), 0.35);
        vec3 hiBias = mix(vec3(1.0), clamp(uSplitHighlight * 1.05, vec3(0.88), vec3(1.12)), 0.30);
        col *= mix(vec3(1.0), shadowBias, shadowW);
        col *= mix(vec3(1.0), hiBias, hiW);

        // 2. Gentle linear-space midtone pivot contrast (preserves HDR highlights for AgX shoulder!)
        float pivot = 0.18;
        float cPow = 1.0 + clamp(uContrast, 0.0, 0.20) * 0.65 * isForeground;
        vec3 ratio = max(col / pivot, vec3(0.0));
        col = mix(col, pivot * pow(max(ratio, vec3(1e-5)), vec3(cPow)), 0.45 * isForeground);

        // 3. Restrained luma-preserving saturation / vibrance on foreground only
        float gLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
        float targetSat = mix(1.0, clamp(uSaturation, 0.94, 1.10), isForeground);
        float vibFactor = mix(targetSat, 1.0, smoothstep(0.45, 0.90, sat) * 0.60);
        col = max(mix(vec3(gLuma), col, vibFactor), vec3(0.0));

        // 4. Optional optical micro-grain (disabled by default: uGrain = 0.0)
        if (uGrain > 0.0001) {
          float grain = (hash(vUv * 1024.0 + fract(uTime * 12.0)) - 0.5) * uGrain;
          col = max(col + grain, vec3(0.0));
        }

        // 5. Subtle multiplicative corner vignette (preserves HDR dome & sky exposure!)
        float vig = smoothstep(0.42, 1.02, dist * 1.32) * clamp(uVignetteIntensity, 0.0, 0.22);
        vec3 vigTint = mix(vec3(1.0), clamp(uVignetteColor * 2.2 + vec3(0.32), vec3(0.18), vec3(0.85)), vig);
        col *= vigTint;

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(16.0)), 1.0);
      }
    `,
  });
}
