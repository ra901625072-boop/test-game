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

/**
 * Authoritative per-biome color & key-light scripts synced 1:1 with the visible
 * sunbreak / shadow direction inside each dual-plate cyclorama backdrop.
 */
export const BIOME_SCRIPTS: Record<BiomeId, BiomeColorScript> = {
  rainforest: {
    shadowTint: new THREE.Color(0x132826),
    rimColorPrimary: new THREE.Color(0xffe6a6),
    rimDirPrimary: new THREE.Vector3(0.54, 0.46, -0.70).normalize(),
    rimColorSecondary: new THREE.Color(0x4a9c8e),
    rimDirSecondary: new THREE.Vector3(-0.62, 0.28, -0.73).normalize(),
    warmKeyColor: new THREE.Color(0xffe29c),
    hemiSky: new THREE.Color(0x7c9492),
    hemiGround: new THREE.Color(0x1c3024),
    fogColor: new THREE.Color(0x425856),
    fogDensity: 0.0016,
    skyZenith: new THREE.Color(0x283438),
    skyMid: new THREE.Color(0x586b66),
    skyHorizon: new THREE.Color(0xd5d2b8),
    sunColor: new THREE.Color(0xffe7aa),
    sunDir: new THREE.Vector3(0.54, 0.46, -0.70).normalize(),
    exposure: 1.04,
    bloomStrength: 0.17,
    splitShadow: new THREE.Color(0x112525),
    splitHighlight: new THREE.Color(0xffe8b4),
    vignetteColor: new THREE.Color(0x071210),
  },
  hot_desert: {
    shadowTint: new THREE.Color(0x4f3627),
    rimColorPrimary: new THREE.Color(0xffe5b8),
    rimDirPrimary: new THREE.Vector3(-0.64, 0.62, -0.45).normalize(),
    rimColorSecondary: new THREE.Color(0x88b4e2),
    rimDirSecondary: new THREE.Vector3(0.66, 0.44, -0.60).normalize(),
    warmKeyColor: new THREE.Color(0xffe6bc),
    hemiSky: new THREE.Color(0x90bce6),
    hemiGround: new THREE.Color(0x8c5e38),
    fogColor: new THREE.Color(0xdcb98e),
    fogDensity: 0.0011,
    skyZenith: new THREE.Color(0x3a77b8),
    skyMid: new THREE.Color(0x94b8dc),
    skyHorizon: new THREE.Color(0xedd6b4),
    sunColor: new THREE.Color(0xffe8bc),
    sunDir: new THREE.Vector3(-0.64, 0.62, -0.45).normalize(),
    exposure: 1.02,
    bloomStrength: 0.14,
    splitShadow: new THREE.Color(0x3e2d24),
    splitHighlight: new THREE.Color(0xffebc4),
    vignetteColor: new THREE.Color(0x22170e),
  },
  alpine: {
    // Painted sunbreak & lit peak faces are TOP-RIGHT (u=0.86, v=0.90)
    shadowTint: new THREE.Color(0x284360),
    rimColorPrimary: new THREE.Color(0xfff4de),
    rimDirPrimary: new THREE.Vector3(0.62, 0.54, -0.57).normalize(),
    rimColorSecondary: new THREE.Color(0x96c4ec),
    rimDirSecondary: new THREE.Vector3(-0.64, 0.42, -0.64).normalize(),
    warmKeyColor: new THREE.Color(0xfff2da),
    hemiSky: new THREE.Color(0xaad0f2),
    hemiGround: new THREE.Color(0x527494),
    fogColor: new THREE.Color(0xc4d8ea),
    fogDensity: 0.0014,
    skyZenith: new THREE.Color(0x6690ba),
    skyMid: new THREE.Color(0xaec8e0),
    skyHorizon: new THREE.Color(0xeaf2f8),
    sunColor: new THREE.Color(0xfff5e0),
    sunDir: new THREE.Vector3(0.62, 0.54, -0.57).normalize(),
    exposure: 1.00,
    bloomStrength: 0.15,
    splitShadow: new THREE.Color(0x223a54),
    splitHighlight: new THREE.Color(0xfff4e2),
    vignetteColor: new THREE.Color(0x132230),
  },
  savanna: {
    // Golden-hour sunset glow is FAR-RIGHT (u=0.95, v=0.72)
    shadowTint: new THREE.Color(0x42311f),
    rimColorPrimary: new THREE.Color(0xffd690),
    rimDirPrimary: new THREE.Vector3(0.76, 0.38, -0.52).normalize(),
    rimColorSecondary: new THREE.Color(0x9ab4cc),
    rimDirSecondary: new THREE.Vector3(-0.68, 0.44, -0.58).normalize(),
    warmKeyColor: new THREE.Color(0xffd894),
    hemiSky: new THREE.Color(0xa6bdd0),
    hemiGround: new THREE.Color(0x745428),
    fogColor: new THREE.Color(0xe0c092),
    fogDensity: 0.0012,
    skyZenith: new THREE.Color(0x7e9cb6),
    skyMid: new THREE.Color(0xc8c5ba),
    skyHorizon: new THREE.Color(0xf0d6a8),
    sunColor: new THREE.Color(0xffdc98),
    sunDir: new THREE.Vector3(0.76, 0.38, -0.52).normalize(),
    exposure: 1.02,
    bloomStrength: 0.16,
    splitShadow: new THREE.Color(0x36271b),
    splitHighlight: new THREE.Color(0xffe0a6),
    vignetteColor: new THREE.Color(0x1e150c),
  },
  taiga: {
    shadowTint: new THREE.Color(0x1e2c32),
    rimColorPrimary: new THREE.Color(0xe2ecf4),
    rimDirPrimary: new THREE.Vector3(-0.10, 0.80, -0.59).normalize(),
    rimColorSecondary: new THREE.Color(0x7a96a6),
    rimDirSecondary: new THREE.Vector3(0.66, 0.40, -0.64).normalize(),
    warmKeyColor: new THREE.Color(0xe2ecf4),
    hemiSky: new THREE.Color(0x9eb2be),
    hemiGround: new THREE.Color(0x3b4f42),
    fogColor: new THREE.Color(0x8c9da8),
    fogDensity: 0.0020,
    skyZenith: new THREE.Color(0x7c909c),
    skyMid: new THREE.Color(0xa8b8c0),
    skyHorizon: new THREE.Color(0xd2dce2),
    sunColor: new THREE.Color(0xe8f0f6),
    sunDir: new THREE.Vector3(-0.10, 0.80, -0.59).normalize(),
    exposure: 1.03,
    bloomStrength: 0.11,
    splitShadow: new THREE.Color(0x1c2830),
    splitHighlight: new THREE.Color(0xeaf1f6),
    vignetteColor: new THREE.Color(0x0f181c),
  },
  wetland: {
    // Plate-verified morning pearl-gold sunbreak sits upper-left (u=0.22, v=0.88)
    shadowTint: new THREE.Color(0x26301b),
    rimColorPrimary: new THREE.Color(0xfff0c0),
    rimDirPrimary: new THREE.Vector3(-0.48, 0.38, -0.79).normalize(),
    rimColorSecondary: new THREE.Color(0x9eac88),
    rimDirSecondary: new THREE.Vector3(0.68, 0.38, -0.62).normalize(),
    warmKeyColor: new THREE.Color(0xffefc0),
    hemiSky: new THREE.Color(0xc0c6ac),
    hemiGround: new THREE.Color(0x45542e),
    fogColor: new THREE.Color(0xbfc0a4),
    fogDensity: 0.0020,
    skyZenith: new THREE.Color(0xaeb29c),
    skyMid: new THREE.Color(0xd6d5bc),
    skyHorizon: new THREE.Color(0xf0e9c8),
    sunColor: new THREE.Color(0xfff2ca),
    sunDir: new THREE.Vector3(-0.48, 0.38, -0.79).normalize(),
    exposure: 1.03,
    bloomStrength: 0.16,
    splitShadow: new THREE.Color(0x222a19),
    splitHighlight: new THREE.Color(0xfff0cc),
    vignetteColor: new THREE.Color(0x14180e),
  },
  mangrove: {
    // Plate-verified sea-breeze sun sits high center-left (u=0.38, v=0.86)
    shadowTint: new THREE.Color(0x193f40),
    rimColorPrimary: new THREE.Color(0xfff3d4),
    rimDirPrimary: new THREE.Vector3(-0.36, 0.68, -0.64).normalize(),
    rimColorSecondary: new THREE.Color(0x64d0c8),
    rimDirSecondary: new THREE.Vector3(0.64, 0.36, -0.68).normalize(),
    warmKeyColor: new THREE.Color(0xfff2d2),
    hemiSky: new THREE.Color(0x88c8ea),
    hemiGround: new THREE.Color(0x34877e),
    fogColor: new THREE.Color(0xa4ced4),
    fogDensity: 0.0010,
    skyZenith: new THREE.Color(0x4a92cf),
    skyMid: new THREE.Color(0x94cae8),
    skyHorizon: new THREE.Color(0xdcf2f4),
    sunColor: new THREE.Color(0xfff6d8),
    sunDir: new THREE.Vector3(-0.36, 0.68, -0.64).normalize(),
    exposure: 1.01,
    bloomStrength: 0.15,
    splitShadow: new THREE.Color(0x14383a),
    splitHighlight: new THREE.Color(0xfff5dc),
    vignetteColor: new THREE.Color(0x0b2224),
  },
  volcanic: {
    shadowTint: new THREE.Color(0x241c24),
    rimColorPrimary: new THREE.Color(0xff8e42),
    rimDirPrimary: new THREE.Vector3(-0.42, 0.36, -0.83).normalize(),
    rimColorSecondary: new THREE.Color(0x52b8b6), // Sulfur geyser teal bounce on right!
    rimDirSecondary: new THREE.Vector3(0.68, 0.28, -0.68).normalize(),
    warmKeyColor: new THREE.Color(0xff924c),
    hemiSky: new THREE.Color(0x5e6a7e),
    hemiGround: new THREE.Color(0x7c2a10),
    fogColor: new THREE.Color(0x3d2e2b),
    fogDensity: 0.0018,
    skyZenith: new THREE.Color(0x1a1c24),
    skyMid: new THREE.Color(0x3d3032),
    skyHorizon: new THREE.Color(0xc44c1e),
    sunColor: new THREE.Color(0xff9648),
    sunDir: new THREE.Vector3(-0.42, 0.36, -0.83).normalize(),
    exposure: 1.06,
    bloomStrength: 0.24,
    splitShadow: new THREE.Color(0x1d1a24),
    splitHighlight: new THREE.Color(0xffa462),
    vignetteColor: new THREE.Color(0x100b0a),
  },
};

export interface ArcaneRealismOptions {
  rimStrength?: number;
  rimPower?: number;
  shadowTintStrength?: number;
  brushScale?: number;
  brushStrength?: number;
  brushTexture?: THREE.Texture | null;
}

/**
 * Lightweight, mobile-safe PBR shader enhancement adding warm/cool key-vs-shadow
 * rim separation and subtle micro-grain detail for foreground 3D assets.
 */
export function applyArcaneRealism(
  material: THREE.MeshStandardMaterial,
  script: BiomeColorScript,
  opts: ArcaneRealismOptions = {},
): THREE.MeshStandardMaterial {
  const rimStrength = opts.rimStrength ?? 0.35;
  const rimPower = opts.rimPower ?? 3.0;
  const shadowTintStrength = opts.shadowTintStrength ?? 0.20;
  const brushScale = opts.brushScale ?? 0.25;
  const brushStrength = opts.brushStrength ?? 0.04;
  const hasBrush = Boolean(opts.brushTexture);

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uShadowTint = { value: script.shadowTint.clone() };
    shader.uniforms.uRimColorA = { value: script.rimColorPrimary.clone() };
    shader.uniforms.uRimDirA = { value: script.rimDirPrimary.clone() };
    shader.uniforms.uRimColorB = { value: script.rimColorSecondary.clone() };
    shader.uniforms.uRimDirB = { value: script.rimDirSecondary.clone() };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uShadowTintStrength = { value: shadowTintStrength };
    shader.uniforms.uBrushScale = { value: brushScale };
    shader.uniforms.uBrushStrength = { value: hasBrush ? brushStrength : 0.0 };
    if (hasBrush) {
      shader.uniforms.uBrushMap = { value: opts.brushTexture };
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vArcWorldPos;
varying vec3 vArcWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 arcWp = modelMatrix * vec4(transformed, 1.0);
vArcWorldPos = arcWp.xyz;
vArcWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uShadowTint;
uniform vec3 uRimColorA;
uniform vec3 uRimDirA;
uniform vec3 uRimColorB;
uniform vec3 uRimDirB;
uniform float uRimStrength;
uniform float uRimPower;
uniform float uShadowTintStrength;
uniform float uBrushScale;
uniform float uBrushStrength;
${hasBrush ? 'uniform sampler2D uBrushMap;' : ''}
varying vec3 vArcWorldPos;
varying vec3 vArcWorldNormal;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  vec3 arcN = normalize(vArcWorldNormal + vec3(0.0, 1e-4, 0.0));
  vec3 arcV = normalize(cameraPosition - vArcWorldPos + vec3(0.0, 0.0, 1e-4));
  float arcFres = pow(clamp(1.0 - max(dot(arcN, arcV), 0.0), 0.0, 1.0), uRimPower);
  float arcMaskA = smoothstep(-0.15, 0.85, dot(arcN, normalize(uRimDirA)));
  float arcMaskB = smoothstep(-0.15, 0.85, dot(arcN, normalize(uRimDirB)));
  gl_FragColor.rgb += (uRimColorA * arcMaskA + uRimColorB * arcMaskB * 0.72) * arcFres * uRimStrength;
  float arcLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float arcDark = 1.0 - smoothstep(0.02, 0.28, arcLuma);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, max(gl_FragColor.rgb, uShadowTint * 0.92), arcDark * uShadowTintStrength);
  ${hasBrush ? `
  vec2 bUv = vArcWorldPos.xy * uBrushScale + vArcWorldPos.z * 0.07;
  float bVal = texture2D(uBrushMap, bUv).r - 0.5;
  gl_FragColor.rgb *= (1.0 + bVal * uBrushStrength);` : ''}
}
#include <dithering_fragment>`,
      );
  };
  material.customProgramCacheKey = () =>
    `arcane_realism_v2_${hasBrush ? 1 : 0}_${rimStrength.toFixed(2)}_${shadowTintStrength.toFixed(2)}`;
  return material;
}
