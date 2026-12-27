import * as THREE from 'three';
import type { BiomeId } from '../core/EventBus.ts';

export interface BiomeColorScript {
  shadowTint: THREE.Color;
  rimColorPrimary: THREE.Color;
  rimDirPrimary: THREE.Vector3;
  rimColorSecondary: THREE.Color;
  rimDirSecondary: THREE.Vector3;
  warmKeyColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  skyZenith: THREE.Color;
  skyMid: THREE.Color;
  skyHorizon: THREE.Color;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  exposure: number;
  bloomStrength: number;
  splitShadow: THREE.Color;
  splitHighlight: THREE.Color;
  vignetteColor: THREE.Color;
}

export const BIOME_SCRIPTS: Record<BiomeId, BiomeColorScript> = {
  hot_desert: {
    shadowTint: new THREE.Color(0x28345c), // Cool twilight indigo-blue desert shadow
    rimColorPrimary: new THREE.Color(0xffb866), // Rich golden sunset key rim
    rimDirPrimary: new THREE.Vector3(-0.94, 0.26, 0.16).normalize(),
    rimColorSecondary: new THREE.Color(0x6c82c8), // Soft twilight lavender-blue sky rim
    rimDirSecondary: new THREE.Vector3(0.72, 0.48, -0.50).normalize(),
    warmKeyColor: new THREE.Color(0xffb466),
    hemiSky: new THREE.Color(0x5674c4),
    hemiGround: new THREE.Color(0x4c2e1c),
    fogColor: new THREE.Color(0xc88d6e),
    fogDensity: 0.00145,
    skyZenith: new THREE.Color(0x13285e),
    skyMid: new THREE.Color(0x5e587e),
    skyHorizon: new THREE.Color(0xf29f60),
    sunColor: new THREE.Color(0xffcc80),
    sunDir: new THREE.Vector3(-0.94, 0.26, 0.16).normalize(),
    exposure: 1.02,
    bloomStrength: 0.24,
    splitShadow: new THREE.Color(0x243054),
    splitHighlight: new THREE.Color(0xffd598),
    vignetteColor: new THREE.Color(0x16121b),
  },
  rainforest: {
    shadowTint: new THREE.Color(0x0d1f20), // Deep moody storm-teal jungle shadow
    rimColorPrimary: new THREE.Color(0xffe19c), // Golden monsoon sunbreak kicker
    rimDirPrimary: new THREE.Vector3(0.56, 0.44, -0.70).normalize(),
    rimColorSecondary: new THREE.Color(0x3ba898), // Misty emerald lagoon bounce
    rimDirSecondary: new THREE.Vector3(-0.62, 0.25, -0.74).normalize(),
    warmKeyColor: new THREE.Color(0xffde98),
    hemiSky: new THREE.Color(0x637d82),
    hemiGround: new THREE.Color(0x13241f),
    fogColor: new THREE.Color(0x566967),
    fogDensity: 0.0046,
    skyZenith: new THREE.Color(0x222e32),
    skyMid: new THREE.Color(0x526462),
    skyHorizon: new THREE.Color(0xc2c5ad),
    sunColor: new THREE.Color(0xffe5a2),
    sunDir: new THREE.Vector3(0.56, 0.42, -0.71).normalize(),
    exposure: 1.04,
    bloomStrength: 0.30,
    splitShadow: new THREE.Color(0x0f2526),
    splitHighlight: new THREE.Color(0xffe4a0),
    vignetteColor: new THREE.Color(0x071110),
  },
  industrial: {
    shadowTint: new THREE.Color(0x1f3640), // Zaun emerald-slate (never pitch black!)
    rimColorPrimary: new THREE.Color(0xffcf86), // Sodium-amber warm kicker
    rimDirPrimary: new THREE.Vector3(-0.65, 0.55, -0.52).normalize(),
    rimColorSecondary: new THREE.Color(0x4ad5d8), // Chemtech cyan opposing rim
    rimDirSecondary: new THREE.Vector3(0.7, 0.35, -0.62).normalize(),
    warmKeyColor: new THREE.Color(0xffbe73),
    hemiSky: new THREE.Color(0x4c7382),
    hemiGround: new THREE.Color(0x1f2e34),
    fogColor: new THREE.Color(0x3a5259),
    fogDensity: 0.0082,
    skyZenith: new THREE.Color(0x1b303a),
    skyMid: new THREE.Color(0x3e5c63),
    skyHorizon: new THREE.Color(0xc98a52),
    sunColor: new THREE.Color(0xffc97e),
    sunDir: new THREE.Vector3(-0.52, 0.34, -0.78).normalize(),
    exposure: 1.08,
    bloomStrength: 0.48,
    splitShadow: new THREE.Color(0x1b323b),
    splitHighlight: new THREE.Color(0xffcc88),
    vignetteColor: new THREE.Color(0x0d1920),
  },
  canyon_day: {
    shadowTint: new THREE.Color(0x344468),
    rimColorPrimary: new THREE.Color(0xffe1aa),
    rimDirPrimary: new THREE.Vector3(-0.5, 0.65, -0.55).normalize(),
    rimColorSecondary: new THREE.Color(0x6bb4d4),
    rimDirSecondary: new THREE.Vector3(0.75, 0.4, -0.5).normalize(),
    warmKeyColor: new THREE.Color(0xffd79e),
    hemiSky: new THREE.Color(0x8ec3de),
    hemiGround: new THREE.Color(0x6d4232),
    fogColor: new THREE.Color(0xc8a38d),
    fogDensity: 0.006,
    skyZenith: new THREE.Color(0x3d6fa8),
    skyMid: new THREE.Color(0x87b3cc),
    skyHorizon: new THREE.Color(0xf4c79a),
    sunColor: new THREE.Color(0xffe2ad),
    sunDir: new THREE.Vector3(-0.4, 0.45, -0.78).normalize(),
    exposure: 1.05,
    bloomStrength: 0.35,
    splitShadow: new THREE.Color(0x283552),
    splitHighlight: new THREE.Color(0xffdfb0),
    vignetteColor: new THREE.Color(0x241c24),
  },
  canyon_sunset: {
    shadowTint: new THREE.Color(0x2d3556),
    rimColorPrimary: new THREE.Color(0xffdca0),
    rimDirPrimary: new THREE.Vector3(-0.6, 0.48, -0.64).normalize(),
    rimColorSecondary: new THREE.Color(0x5589b0),
    rimDirSecondary: new THREE.Vector3(0.7, 0.4, -0.58).normalize(),
    warmKeyColor: new THREE.Color(0xffc57a),
    hemiSky: new THREE.Color(0x869ab8),
    hemiGround: new THREE.Color(0x5a332b),
    fogColor: new THREE.Color(0xc78a74),
    fogDensity: 0.0068,
    skyZenith: new THREE.Color(0x415f94),
    skyMid: new THREE.Color(0xa67980),
    skyHorizon: new THREE.Color(0xf4b57e),
    sunColor: new THREE.Color(0xffd088),
    sunDir: new THREE.Vector3(-0.5, 0.3, -0.82).normalize(),
    exposure: 1.06,
    bloomStrength: 0.42,
    splitShadow: new THREE.Color(0x293252),
    splitHighlight: new THREE.Color(0xffc882),
    vignetteColor: new THREE.Color(0x1f1726),
  },
  frozen: {
    shadowTint: new THREE.Color(0x243f68),
    rimColorPrimary: new THREE.Color(0xffe7b8),
    rimDirPrimary: new THREE.Vector3(-0.58, 0.56, -0.58).normalize(),
    rimColorSecondary: new THREE.Color(0x88dcff),
    rimDirSecondary: new THREE.Vector3(0.72, 0.38, -0.55).normalize(),
    warmKeyColor: new THREE.Color(0xfff0d4),
    hemiSky: new THREE.Color(0x98c2e0),
    hemiGround: new THREE.Color(0x2d4e75),
    fogColor: new THREE.Color(0x88b1cf),
    fogDensity: 0.0044,
    skyZenith: new THREE.Color(0x3a6499),
    skyMid: new THREE.Color(0x7ca7cb),
    skyHorizon: new THREE.Color(0xdceaf2),
    sunColor: new THREE.Color(0xfff0d4),
    sunDir: new THREE.Vector3(-0.52, 0.42, -0.74).normalize(),
    exposure: 1.04,
    bloomStrength: 0.36,
    splitShadow: new THREE.Color(0x1d355a),
    splitHighlight: new THREE.Color(0xfff0cf),
    vignetteColor: new THREE.Color(0x16263d),
  },
  canyon_dusk: {
    shadowTint: new THREE.Color(0x222645),
    rimColorPrimary: new THREE.Color(0xff9e66),
    rimDirPrimary: new THREE.Vector3(-0.62, 0.44, -0.65).normalize(),
    rimColorSecondary: new THREE.Color(0x28d6e8),
    rimDirSecondary: new THREE.Vector3(0.72, 0.35, -0.58).normalize(),
    warmKeyColor: new THREE.Color(0xff9f5c),
    hemiSky: new THREE.Color(0x465282),
    hemiGround: new THREE.Color(0x2e2130),
    fogColor: new THREE.Color(0x52405e),
    fogDensity: 0.008,
    skyZenith: new THREE.Color(0x1a1e38),
    skyMid: new THREE.Color(0x523c63),
    skyHorizon: new THREE.Color(0xde7a54),
    sunColor: new THREE.Color(0xffa666),
    sunDir: new THREE.Vector3(-0.58, 0.22, -0.78).normalize(),
    exposure: 1.1,
    bloomStrength: 0.55,
    splitShadow: new THREE.Color(0x1c2042),
    splitHighlight: new THREE.Color(0xffa86a),
    vignetteColor: new THREE.Color(0x110e1c),
  },
};

export interface ArcaneOptions {
  rimStrength?: number;
  rimPower?: number;
  shadowTintStrength?: number;
  brushStrength?: number;
  brushScale?: number;
  brushTexture?: THREE.Texture | null;
}

/**
 * Patches a MeshStandardMaterial or MeshPhysicalMaterial via onBeforeCompile
 * to fuse real-life PBR reflections/normals/clearcoat with Fortiche Arcane stylization:
 *  - Subtle impasto brushstroke pigment breakup
 *  - Chromatic warm/cool shadow tinting (zero dead grey/black shadows)
 *  - Dual directional Fresnel rim/kicker lights for cinematic silhouette pop
 *  - Crisp edge specular lift on chamfered surfaces
 */
export function applyArcaneRealism<T extends THREE.MeshStandardMaterial>(
  material: T,
  script: BiomeColorScript,
  opts: ArcaneOptions = {},
): T {
  const rimStrength = opts.rimStrength ?? 0.36;
  const rimPower = opts.rimPower ?? 3.1;
  const shadowTintStrength = opts.shadowTintStrength ?? 0.18;
  const brushStrength = opts.brushStrength ?? 0.06;
  const brushScale = opts.brushScale ?? 0.18;
  const hasBrush = Boolean(opts.brushTexture);

  material.customProgramCacheKey = () =>
    `arcane_realism_v1_${hasBrush ? 1 : 0}_${rimStrength.toFixed(2)}_${shadowTintStrength.toFixed(2)}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uArcaneShadowTint = { value: script.shadowTint.clone() };
    shader.uniforms.uArcaneShadowStrength = { value: shadowTintStrength };
    shader.uniforms.uArcaneRimCol1 = { value: script.rimColorPrimary.clone() };
    shader.uniforms.uArcaneRimDir1 = { value: script.rimDirPrimary.clone() };
    shader.uniforms.uArcaneRimCol2 = { value: script.rimColorSecondary.clone() };
    shader.uniforms.uArcaneRimDir2 = { value: script.rimDirSecondary.clone() };
    shader.uniforms.uArcaneRimStrength = { value: rimStrength };
    shader.uniforms.uArcaneRimPower = { value: rimPower };
    shader.uniforms.uArcaneBrushStrength = { value: brushStrength };
    shader.uniforms.uArcaneBrushScale = { value: brushScale };
    if (opts.brushTexture) {
      shader.uniforms.uArcaneBrushTex = { value: opts.brushTexture };
    }

    // Pass world position + world normal to fragment shader
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vArcaneWorldPos;
varying vec3 vArcaneWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 arcaneWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  arcaneWp = instanceMatrix * arcaneWp;
#endif
arcaneWp = modelMatrix * arcaneWp;
vArcaneWorldPos = arcaneWp.xyz;
mat3 arcaneNormalMat = mat3( modelMatrix );
#ifdef USE_INSTANCING
  arcaneNormalMat = arcaneNormalMat * mat3( instanceMatrix );
#endif
vArcaneWorldNormal = normalize( arcaneNormalMat * objectNormal );`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uArcaneShadowTint;
uniform float uArcaneShadowStrength;
uniform vec3 uArcaneRimCol1;
uniform vec3 uArcaneRimDir1;
uniform vec3 uArcaneRimCol2;
uniform vec3 uArcaneRimDir2;
uniform float uArcaneRimStrength;
uniform float uArcaneRimPower;
uniform float uArcaneBrushStrength;
uniform float uArcaneBrushScale;
${hasBrush ? 'uniform sampler2D uArcaneBrushTex;' : ''}
varying vec3 vArcaneWorldPos;
varying vec3 vArcaneWorldNormal;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `
{
  vec3 arcaneN = normalize( vArcaneWorldNormal );
  vec3 arcaneV = normalize( cameraPosition - vArcaneWorldPos );

  // 1. Subtle world-space painterly gouache brushstroke pigment drift (triplanar blend)
  ${
    hasBrush
      ? `
  vec3 blendW = pow( max( abs( arcaneN ), vec3( 1e-4 ) ), vec3( 4.0 ) );
  blendW /= max( blendW.x + blendW.y + blendW.z, 1e-4 );
  float bx = texture2D( uArcaneBrushTex, vArcaneWorldPos.yz * uArcaneBrushScale ).r;
  float by = texture2D( uArcaneBrushTex, vArcaneWorldPos.xz * uArcaneBrushScale ).r;
  float bz = texture2D( uArcaneBrushTex, vArcaneWorldPos.xy * uArcaneBrushScale ).r;
  float brush = bx * blendW.x + by * blendW.y + bz * blendW.z;
  float brushDrift = ( brush - 0.5 ) * uArcaneBrushStrength;
  gl_FragColor.rgb *= ( 1.0 + brushDrift );
  // Subtle warm peak / cool trough pigment shift
  gl_FragColor.rgb += mix( uArcaneShadowTint * 0.06, uArcaneRimCol1 * 0.05, smoothstep( 0.25, 0.78, brush ) ) * uArcaneBrushStrength * 2.0;
  `
      : ''
  }

  // 2. Subtle chromatic shadow richness (preserves hyper-real PBR shadow depth while preventing dead black)
  float luma = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float shadowMask = 1.0 - smoothstep( 0.01, 0.22, luma );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, max( gl_FragColor.rgb, uArcaneShadowTint * ( 0.22 + luma * 1.15 ) ), shadowMask * uArcaneShadowStrength );

  // 3. Crisp physical-feeling Fresnel Rim / Kicker highlights
  float ndv = clamp( dot( arcaneN, arcaneV ), 0.0, 1.0 );
  float fresnel = pow( max( 1.0 - ndv, 1e-4 ), uArcaneRimPower );
  float rimSoft = smoothstep( 0.28, 0.85, fresnel );
  float bias1 = smoothstep( -0.25, 0.75, dot( arcaneN, uArcaneRimDir1 ) );
  float bias2 = smoothstep( -0.15, 0.75, dot( arcaneN, uArcaneRimDir2 ) );
  vec3 rimAccum = uArcaneRimCol1 * bias1 * 0.75 + uArcaneRimCol2 * bias2 * 0.42;
  gl_FragColor.rgb += rimAccum * rimSoft * uArcaneRimStrength;
}
#include <dithering_fragment>`,
      );
  };

  return material;
}
