import * as THREE from 'three';
import type { BiomeId } from '../core/EventBus.ts';
import type { AssetLoader } from './AssetLoader.ts';
import {
  createWetConcreteRoughnessMap,
  createWetPlankMaps,
} from './DeckSurfaceMaps.ts';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshes.ts';
import { buildWeatherDirector, type WeatherMode } from './WeatherDirector.ts';

export interface BackdropDeckAnchors {
  launchX1: number;
  launchX2: number;
  launchY: number;
  landingX1: number;
  landingX2: number;
  landingY: number;
  launchWidth: number;
  landingWidth: number;
  deckThickness: number;
  launchSurface: string;
  landingSurface: string;
  centerX?: number;
}

export interface CycloramaBackdropResult {
  sunDir: THREE.Vector3;
  windSpeed: number;
  gustEnvelope: number;
  currentWind: number;
  stormFactor: number;
  sprayHex: number;
  causticPulse: number;
  update: (time: number, camera: THREE.PerspectiveCamera, qualityScale?: number) => void;
  syncCamera: (camera: THREE.PerspectiveCamera) => void;
  setParityNeutral: (enabled: boolean) => void;
  setToneMappingState: (isNeutral: boolean, exposure: number) => void;
  dispose: () => void;
}

/** Feature flag: flip to true once vl_center_caldera.webp & vl_side_basalt.webp ship on disk. */
export const VOLCANIC_PLATES_READY = false;

export interface BiomeBackdropConfig {
  centerUrl: string;
  sideUrl: string;
  weather: WeatherMode;
  sunDir: [number, number, number];
  /** Sky cloud/zenith color for smooth fade past ELEV_MAX. */
  skyTopHex: number;
  /** Sun-side tint blended into zenith near sun azimuth. */
  skySunHex: number;
  /** Deep abyss/floor color for smooth fade past ELEV_MIN. */
  abyssHex: number;
  /** Ambient side-plate tint match toward center plate tone. */
  sideTintLow: [number, number, number];
  sideTintHigh: [number, number, number];
  sideSat: number;
  sideGain: number;
  /** Vertical elevation span (rad) preserving 16:9 center aspect cleanly. */
  elevMin: number;
  elevMax: number;
  /** Per-biome vertical pitch offset (rad) locking painted horizon to road/gap eye-line. */
  horizonOffsetY: number;
  centerThetaOffset: number;
  sideBlendStart: number;
  sideBlendEnd: number;
  sideSpan: number;
  /** Optional crop fraction at bottom of side plate (avoids corner marks if any). */
  sideVCropMin: number;
  /** Foreground cliff rock tint + top moss/snow/dust blend color + rock roughness. */
  rockHex: number;
  capHex: number;
  capStrength: number;
  rockRoughness: number;
  rockEnvIntensity: number;
  hasFerns: boolean;
  fernHex: number;
  mistHex: number;
  mistOpacity: number;
  /** Left & right approach road surface style. */
  roadStyle: 'wet_concrete' | 'dry_concrete' | 'iced_concrete' | 'damp_timber' | 'scorched_steel';
  /** Fog density & color for subtle foreground depth cue only (dome ignores fog). */
  fogHex: number;
  fogDensity: number;
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
  /** ArcaneGradePass filmic balance per biome. */
  gradeContrast: number;
  gradeSaturation: number;
  gradeVignette: number;
  /** Subtle shader animation mask flags: 0=none, 1=waterfalls, 2=rapids/water, 3=heat shimmer, 4=volcanic geyser/lava, 5=mangrove caustics */
  animKind: number;
  /** Centerplate sun origin UV for subtle god-ray shimmer (set strength 0 to disable). */
  sunUv: [number, number];
  godRayStrength: number;
  godRayColor: [number, number, number];
  /** Key/hemi/IBL colors matching the generated plate 1:1. */
  keyHex: number;
  keyIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  iblTopHex: number;
  iblSunHex: number;
  iblBounceHex: number;
  iblIntensity: number;
  /** Wind speed scalar (syncs cloth banner, foliage sway & weather drift). */
  windSpeed: number;
  /** Tire dust / water spray / snow powder color matching the biome floor. */
  sprayHex: number;
}

export const BIOME_BACKDROPS: Record<BiomeId, BiomeBackdropConfig> = {
  rainforest: {
    centerUrl: './assets/textures/backdrops/rf_center_ravine.webp',
    sideUrl: './assets/textures/backdrops/rf_side_jungle.webp',
    weather: 'rainforest',
    sunDir: [0.54, 0.46, -0.70],
    skyTopHex: 0x6f756a,
    skySunHex: 0xc2b99e,
    abyssHex: 0x0b1f20,
    sideTintLow: [0.76, 0.88, 0.88],
    sideTintHigh: [0.95, 0.94, 0.86],
    sideSat: 0.88,
    sideGain: 0.86,
    elevMin: -0.52,
    elevMax: 0.52,
    horizonOffsetY: -0.02,
    centerThetaOffset: 0.025,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.96,
    sideSpan: 1.44,
    sideVCropMin: 0.115,
    rockHex: 0x2b312f,
    capHex: 0x183816,
    capStrength: 0.90,
    rockRoughness: 0.58,
    rockEnvIntensity: 0.95,
    hasFerns: true,
    fernHex: 0x6c8d56,
    mistHex: 0xc2d8d4,
    mistOpacity: 0.18,
    roadStyle: 'wet_concrete',
    fogHex: 0x425856,
    fogDensity: 0.0016,
    exposure: 1.00,
    bloomStrength: 0.14,
    bloomThreshold: 1.24,
    gradeContrast: 0.05,
    gradeSaturation: 1.03,
    gradeVignette: 0.14,
    animKind: 1,
    sunUv: [0.74, 0.94],
    godRayStrength: 0.10,
    godRayColor: [1.0, 0.78, 0.36],
    keyHex: 0xffe29c,
    keyIntensity: 4.6,
    hemiSkyHex: 0x7c9492,
    hemiGroundHex: 0x1c3024,
    hemiIntensity: 0.68,
    iblTopHex: 0x3a4a4e,
    iblSunHex: 0xffe6a6,
    iblBounceHex: 0x5c8070,
    iblIntensity: 1.52,
    windSpeed: 1.25,
    sprayHex: 0xd9ece8,
  },
  hot_desert: {
    centerUrl: './assets/textures/backdrops/ds_center_arroyo.webp',
    sideUrl: './assets/textures/backdrops/ds_side_dunes.webp',
    weather: 'desert',
    sunDir: [-0.64, 0.62, -0.45],
    skyTopHex: 0x87b0d6,
    skySunHex: 0xffe4b8,
    abyssHex: 0x875f3c,
    sideTintLow: [0.98, 0.94, 0.89],
    sideTintHigh: [0.98, 0.98, 0.99],
    sideSat: 0.99,
    sideGain: 0.99,
    elevMin: -0.50,
    elevMax: 0.48,
    horizonOffsetY: -0.04,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0xb87f52,
    capHex: 0xdcb47e,
    capStrength: 0.58,
    rockRoughness: 0.90,
    rockEnvIntensity: 0.65,
    hasFerns: false,
    fernHex: 0x808050,
    mistHex: 0xe6caa0,
    mistOpacity: 0.14,
    roadStyle: 'dry_concrete',
    fogHex: 0xdcb98e,
    fogDensity: 0.0011,
    exposure: 1.00,
    bloomStrength: 0.12,
    bloomThreshold: 1.28,
    gradeContrast: 0.05,
    gradeSaturation: 1.03,
    gradeVignette: 0.10,
    animKind: 3,
    sunUv: [0.16, 0.88],
    godRayStrength: 0.045,
    godRayColor: [1.0, 0.90, 0.68],
    keyHex: 0xffe6bc,
    keyIntensity: 5.0,
    hemiSkyHex: 0x90bce6,
    hemiGroundHex: 0x8c5e38,
    hemiIntensity: 0.68,
    iblTopHex: 0x5c8fc8,
    iblSunHex: 0xffe6b8,
    iblBounceHex: 0xdca46c,
    iblIntensity: 0.96,
    windSpeed: 1.65,
    sprayHex: 0xe6c896,
  },
  alpine: {
    centerUrl: './assets/textures/backdrops/al_center_glacier.webp',
    sideUrl: './assets/textures/backdrops/al_side_peaks.webp',
    weather: 'alpine',
    // Fixed: painted sunbreak & lit granite peak faces are TOP-RIGHT (u=0.86, v=0.90)!
    sunDir: [0.62, 0.54, -0.57],
    skyTopHex: 0x75a0cb,
    skySunHex: 0xf6f0e2,
    abyssHex: 0x204560,
    sideTintLow: [0.92, 0.96, 1.0],
    sideTintHigh: [0.98, 0.99, 1.0],
    sideSat: 0.97,
    sideGain: 0.98,
    elevMin: -0.50,
    elevMax: 0.54,
    horizonOffsetY: -0.02,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0x556270,
    capHex: 0xe8f0f8,
    capStrength: 0.88,
    rockRoughness: 0.52,
    rockEnvIntensity: 1.05,
    hasFerns: false,
    fernHex: 0x6c887c,
    mistHex: 0xe8f2fa,
    mistOpacity: 0.18,
    roadStyle: 'iced_concrete',
    fogHex: 0xc4d8ea,
    fogDensity: 0.0014,
    exposure: 1.00,
    bloomStrength: 0.12,
    bloomThreshold: 1.28,
    gradeContrast: 0.04,
    gradeSaturation: 1.02,
    gradeVignette: 0.12,
    animKind: 0,
    sunUv: [0.86, 0.90],
    godRayStrength: 0.065,
    godRayColor: [1.0, 0.95, 0.84],
    keyHex: 0xfff2da,
    keyIntensity: 4.8,
    hemiSkyHex: 0xaad0f2,
    hemiGroundHex: 0x527494,
    hemiIntensity: 0.78,
    iblTopHex: 0x90b6d6,
    iblSunHex: 0xfff4dc,
    iblBounceHex: 0x9ac0de,
    iblIntensity: 0.84,
    windSpeed: 1.55,
    sprayHex: 0xecf4fc,
  },
  savanna: {
    centerUrl: './assets/textures/backdrops/sv_center_creek.webp',
    sideUrl: './assets/textures/backdrops/sv_side_plains.webp',
    weather: 'savanna',
    // Fixed: painted golden sunset glow is FAR-RIGHT (u=0.95, v=0.72)!
    sunDir: [0.76, 0.38, -0.52],
    skyTopHex: 0xbcc0c0,
    skySunHex: 0xffd592,
    abyssHex: 0x7a542f,
    sideTintLow: [0.98, 0.94, 0.88],
    sideTintHigh: [1.0, 0.97, 0.92],
    sideSat: 0.97,
    sideGain: 0.98,
    elevMin: -0.48,
    elevMax: 0.48,
    horizonOffsetY: -0.03,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0xba8854,
    capHex: 0xcca862,
    capStrength: 0.58,
    rockRoughness: 0.88,
    rockEnvIntensity: 0.68,
    hasFerns: false,
    fernHex: 0xa89248,
    mistHex: 0xf0d8ac,
    mistOpacity: 0.11,
    roadStyle: 'dry_concrete',
    fogHex: 0xe0c092,
    fogDensity: 0.0012,
    exposure: 1.00,
    bloomStrength: 0.13,
    bloomThreshold: 1.26,
    gradeContrast: 0.05,
    gradeSaturation: 1.03,
    gradeVignette: 0.12,
    animKind: 3,
    sunUv: [0.95, 0.72],
    godRayStrength: 0.075,
    godRayColor: [1.0, 0.82, 0.44],
    keyHex: 0xffd894,
    keyIntensity: 5.0,
    hemiSkyHex: 0xa6bdd0,
    hemiGroundHex: 0x745428,
    hemiIntensity: 0.66,
    iblTopHex: 0x7c96ad,
    iblSunHex: 0xffd78e,
    iblBounceHex: 0xc99c5e,
    iblIntensity: 1.08,
    windSpeed: 1.40,
    sprayHex: 0xe2c48c,
  },
  taiga: {
    centerUrl: './assets/textures/backdrops/tg_center_rapids.webp',
    sideUrl: './assets/textures/backdrops/tg_side_spruce.webp',
    weather: 'taiga',
    sunDir: [-0.10, 0.80, -0.59],
    skyTopHex: 0x91a1ac,
    skySunHex: 0xcad6de,
    abyssHex: 0x1e2c2a,
    sideTintLow: [0.90, 0.94, 0.96],
    sideTintHigh: [0.96, 0.98, 1.0],
    sideSat: 0.93,
    sideGain: 0.96,
    elevMin: -0.46,
    elevMax: 0.56,
    horizonOffsetY: 0.02,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0x555e63,
    capHex: 0x2f432f,
    capStrength: 0.74,
    rockRoughness: 0.62,
    rockEnvIntensity: 0.86,
    hasFerns: false,
    fernHex: 0x3b5239,
    mistHex: 0xc8d8e0,
    mistOpacity: 0.21,
    roadStyle: 'damp_timber',
    fogHex: 0x8c9da8,
    fogDensity: 0.0020,
    exposure: 1.00,
    bloomStrength: 0.10,
    bloomThreshold: 1.28,
    gradeContrast: 0.04,
    gradeSaturation: 1.01,
    gradeVignette: 0.14,
    animKind: 2,
    sunUv: [0.54, 0.90],
    godRayStrength: 0.03,
    godRayColor: [0.84, 0.90, 0.95],
    keyHex: 0xe2ecf4,
    keyIntensity: 3.1,
    hemiSkyHex: 0x9eb2be,
    hemiGroundHex: 0x3b4f42,
    hemiIntensity: 1.05,
    iblTopHex: 0x8fa4b0,
    iblSunHex: 0xe6edf2,
    iblBounceHex: 0x5e7872,
    iblIntensity: 1.24,
    windSpeed: 1.05,
    sprayHex: 0xd0e0e4,
  },
  wetland: {
    centerUrl: './assets/textures/backdrops/wl_center_bayou.webp',
    sideUrl: './assets/textures/backdrops/wl_side_swamp.webp',
    weather: 'wetland',
    // Plate-verified morning pearl-gold sunbreak sits upper-left (u=0.22, v=0.88)
    sunDir: [-0.48, 0.38, -0.79],
    skyTopHex: 0xbdb6a3,
    skySunHex: 0xffebb8,
    abyssHex: 0x262e22,
    sideTintLow: [0.92, 0.95, 0.88],
    sideTintHigh: [0.98, 0.96, 0.90],
    sideSat: 0.93,
    sideGain: 0.96,
    elevMin: -0.46,
    elevMax: 0.56,
    horizonOffsetY: 0.02,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0x544e3c,
    capHex: 0x485e2a,
    capStrength: 0.82,
    rockRoughness: 0.60,
    rockEnvIntensity: 0.88,
    hasFerns: false,
    fernHex: 0x5b703d,
    mistHex: 0xe8e6ce,
    mistOpacity: 0.22,
    roadStyle: 'damp_timber',
    fogHex: 0xbfc0a4,
    fogDensity: 0.0020,
    exposure: 1.00,
    bloomStrength: 0.12,
    bloomThreshold: 1.26,
    gradeContrast: 0.04,
    gradeSaturation: 1.02,
    gradeVignette: 0.13,
    animKind: 2,
    sunUv: [0.22, 0.88],
    godRayStrength: 0.068,
    godRayColor: [1.0, 0.90, 0.64],
    keyHex: 0xffefc0,
    keyIntensity: 3.9,
    hemiSkyHex: 0xc0c6ac,
    hemiGroundHex: 0x45542e,
    hemiIntensity: 0.92,
    iblTopHex: 0xadb49a,
    iblSunHex: 0xfff0c2,
    iblBounceHex: 0x738254,
    iblIntensity: 1.22,
    windSpeed: 0.68,
    sprayHex: 0xd6ddc8,
  },
  mangrove: {
    centerUrl: './assets/textures/backdrops/mg_center_lagoon.webp',
    sideUrl: './assets/textures/backdrops/mg_side_mangrove.webp',
    weather: 'mangrove',
    // Plate-verified sea-breeze sun sits high center-left (u=0.38, v=0.86)
    sunDir: [-0.36, 0.68, -0.64],
    skyTopHex: 0x8ab8dc,
    skySunHex: 0xfff4d4,
    abyssHex: 0x225a52,
    sideTintLow: [0.92, 0.98, 0.96],
    sideTintHigh: [0.98, 1.0, 0.98],
    sideSat: 0.97,
    sideGain: 0.98,
    elevMin: -0.48,
    elevMax: 0.54,
    horizonOffsetY: 0.0,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0x9b8e72,
    capHex: 0x4c7a36,
    capStrength: 0.76,
    rockRoughness: 0.68,
    rockEnvIntensity: 0.95,
    hasFerns: true,
    fernHex: 0x5c8c42,
    mistHex: 0xe2f6f4,
    mistOpacity: 0.11,
    roadStyle: 'damp_timber',
    fogHex: 0xa4ced4,
    fogDensity: 0.0010,
    exposure: 1.00,
    bloomStrength: 0.12,
    bloomThreshold: 1.26,
    gradeContrast: 0.04,
    gradeSaturation: 1.03,
    gradeVignette: 0.10,
    animKind: 5, // Lagoon shimmer + sunlit turquoise caustics!
    sunUv: [0.38, 0.86],
    godRayStrength: 0.052,
    godRayColor: [1.0, 0.95, 0.78],
    keyHex: 0xfff2d2,
    keyIntensity: 4.6,
    hemiSkyHex: 0x88c8ea,
    hemiGroundHex: 0x34877e,
    hemiIntensity: 0.88,
    iblTopHex: 0x68aad8,
    iblSunHex: 0xfff4d2,
    iblBounceHex: 0x34bfb4,
    iblIntensity: 1.02,
    windSpeed: 1.18,
    sprayHex: 0xe4f5f4,
  },
  volcanic: {
    centerUrl: './assets/textures/backdrops/vl_center_caldera.webp',
    sideUrl: './assets/textures/backdrops/vl_side_basalt.webp',
    weather: 'volcanic',
    sunDir: [-0.42, 0.36, -0.83],
    skyTopHex: 0x1a1c24,
    skySunHex: 0xc44c1e,
    abyssHex: 0x260c04,
    sideTintLow: [0.96, 0.84, 0.78],
    sideTintHigh: [0.90, 0.88, 0.92],
    sideSat: 0.94,
    sideGain: 0.92,
    elevMin: -0.50,
    elevMax: 0.52,
    horizonOffsetY: -0.02,
    centerThetaOffset: 0.0,
    sideBlendStart: 0.68,
    sideBlendEnd: 0.98,
    sideSpan: 1.44,
    sideVCropMin: 0.04,
    rockHex: 0x2e2f34,
    capHex: 0x4d402c,
    capStrength: 0.56,
    rockRoughness: 0.78,
    rockEnvIntensity: 0.82,
    hasFerns: false,
    fernHex: 0x404040,
    mistHex: 0xd4dad6,
    mistOpacity: 0.22,
    roadStyle: 'scorched_steel',
    fogHex: 0x3d2e2b,
    fogDensity: 0.0018,
    exposure: 1.00,
    bloomStrength: 0.20,
    bloomThreshold: 1.18,
    gradeContrast: 0.06,
    gradeSaturation: 1.05,
    gradeVignette: 0.16,
    animKind: 4,
    sunUv: [0.36, 0.58],
    godRayStrength: 0.065,
    godRayColor: [1.0, 0.42, 0.14],
    keyHex: 0xff924c,
    keyIntensity: 4.2,
    hemiSkyHex: 0x5e6a7e,
    hemiGroundHex: 0x7c2a10,
    hemiIntensity: 0.64,
    iblTopHex: 0x2e3642,
    iblSunHex: 0xff7830,
    iblBounceHex: 0x8a2c0e,
    iblIntensity: 1.24,
    windSpeed: 1.30,
    sprayHex: 0x4a423e,
  },
};

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const mistSpriteCache = new Map<number, THREE.CanvasTexture>();

export function disposeCachedBackdropTextures(): void {
  for (const t of mistSpriteCache.values()) t.dispose();
  mistSpriteCache.clear();
}

/** Soft billowing cloud-like mist sprite texture for depth haze. Cached per size. */
function createMistSpriteTexture(size = 128): THREE.CanvasTexture {
  const hit = mistSpriteCache.get(size);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  for (let i = 0; i < 6; i++) {
    const ox = (hash2(i, 1.7) - 0.5) * size * 0.34;
    const oy = (hash2(i, 3.1) - 0.5) * size * 0.24;
    const rad = size * (0.26 + hash2(i, 5.3) * 0.18);
    const g = ctx.createRadialGradient(half + ox, half + oy, 2, half + ox, half + oy, rad);
    g.addColorStop(0.0, 'rgba(232, 238, 238, 0.28)');
    g.addColorStop(0.5, 'rgba(200, 212, 214, 0.11)');
    g.addColorStop(1.0, 'rgba(200, 212, 214, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  mistSpriteCache.set(size, tex);
  return tex;
}

/** Surface-matched approach road material so extension decks blend 1:1 with zero vertical seam! */
function createMatchedExtensionMaterial(
  surface: string,
  biome: BiomeId,
  loader: AssetLoader,
  repX: number,
  wetWood: ReturnType<typeof createWetPlankMaps>,
  wetConcreteRough: THREE.DataTexture,
): THREE.MeshStandardMaterial {
  const isRainforest = biome === 'rainforest' || biome === 'wetland' || biome === 'mangrove';
  const isTaiga = biome === 'taiga';
  const isHotDesert = biome === 'hot_desert' || biome === 'savanna';
  const isIce = surface === 'ice';
  const isBoost = surface === 'boost';
  const isWetSteel = surface === 'wet_steel';
  const isTimber = surface === 'timber';
  const isDirt = surface === 'dirt';
  const useWetPlanks = isTimber && (isRainforest || isTaiga);

  const map = useWetPlanks
    ? wetWood.map
    : loader.loadTexture(
        isBoost
          ? './assets/textures/pbr/T_BoostStrip_Albedo.png'
          : isIce
            ? './assets/textures/pbr/T_GlacialIce_Albedo.png'
            : isWetSteel
              ? './assets/textures/l09/T_L09_Yard_Albedo.png'
              : isHotDesert && isDirt
                ? './assets/textures/desert/T_PlateauDirt_Albedo.png'
                : isHotDesert
                  ? './assets/textures/desert/T_ConcreteDeck_Albedo.png'
                  : isTimber
                    ? './assets/textures/hyper/T_WoodCrate_Hyper_Albedo.png'
                    : './assets/textures/hyper/T_RoadDeck_Hyper_Albedo.png',
        true,
        repX,
      );
  const normalMap = useWetPlanks
    ? wetWood.normalMap
    : loader.loadTexture(
        isBoost
          ? './assets/textures/pbr/T_BoostStrip_Normal.png'
          : isIce
            ? './assets/textures/pbr/T_GlacialIce_Normal.png'
            : isWetSteel
              ? './assets/textures/l09/T_L09_Yard_Normal.png'
              : isHotDesert && isDirt
                ? './assets/textures/desert/T_PlateauDirt_Normal.png'
                : isHotDesert
                  ? './assets/textures/desert/T_ConcreteDeck_Normal.png'
                  : isTimber
                    ? './assets/textures/hyper/T_WoodCrate_Hyper_Normal.png'
                    : './assets/textures/hyper/T_RoadDeck_Hyper_Normal.png',
        false,
        repX,
      );
  const roughMap = useWetPlanks
    ? wetWood.roughnessMap
    : (isRainforest || isTaiga) && !isBoost && !isIce && !isWetSteel && !isTimber
      ? wetConcreteRough
      : undefined;

  const isWet = isRainforest || isTaiga;
  const colorHex = isIce
    ? 0xc2e6f5
    : isWetSteel
      ? 0x808c94
      : isBoost
        ? 0xffffff
        : useWetPlanks
          ? 0xd6c0a8
          : isHotDesert && isDirt
            ? 0xe8d0aa
            : isHotDesert
              ? 0xd8d0c4
              : isTimber
                ? 0x9c7b5a
                : biome === 'volcanic'
                  ? 0x45494f
                  : isWet
                    ? 0x868a88
                    : 0xb4afa8;

  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map,
    normalMap,
    normalScale: new THREE.Vector2(isIce ? 1.15 : useWetPlanks ? 1.85 : isHotDesert ? 1.1 : 1.45, isIce ? 1.15 : useWetPlanks ? 1.85 : isHotDesert ? 1.1 : 1.45),
    ...(roughMap ? { roughnessMap: roughMap } : {}),
    roughness: roughMap ? 1.0 : isIce ? 0.14 : isHotDesert ? (isDirt ? 0.92 : 0.84) : isTimber ? (isWet ? 0.34 : 0.78) : 0.22,
    metalness: isWetSteel ? 0.38 : isHotDesert ? 0.04 : isTimber ? (isWet ? 0.10 : 0.05) : biome === 'volcanic' ? 0.44 : 0.28,
    envMapIntensity: isHotDesert ? 0.82 : isTimber ? (isWet ? 1.55 : 0.9) : 1.65,
  });
}

/**
 * Unified Ultra-Fast True-3D Dual-Plate Cyclorama Backdrop Engine:
 * Powers ALL 8 environments using ONE shared spherical shader dome (1 draw call)
 * paired with smooth-shaded biome-matched cliff shoulders, seamless surface-matched
 * road approach extensions, and full 8-biome GPU-instanced weather FX (1–2 draw calls).
 */
function createVolcanicStubTexture(): THREE.DataTexture {
  const h = 128;
  const w = 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const r = t < 0.35 ? 110 + (t / 0.35) * 90 : t < 0.65 ? 200 - ((t - 0.35) / 0.3) * 140 : 60 - ((t - 0.65) / 0.35) * 34;
    const g = t < 0.35 ? 24 + (t / 0.35) * 58 : t < 0.65 ? 82 - ((t - 0.35) / 0.3) * 36 : 46 - ((t - 0.65) / 0.35) * 18;
    const b = t < 0.35 ? 12 + (t / 0.35) * 20 : t < 0.65 ? 32 + ((t - 0.35) / 0.3) * 16 : 48 - ((t - 0.65) / 0.35) * 12;
    const i = y * 4;
    data[i] = Math.round(r);
    data[i + 1] = Math.round(g);
    data[i + 2] = Math.round(b);
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildCycloramaBackdropWorld(
  biome: BiomeId,
  envGroup: THREE.Group,
  loader: AssetLoader,
  groundY: number,
  anchors: BackdropDeckAnchors,
  isMobile = false,
  initialToneMapping: { isNeutral: boolean; exposure: number } = { isNeutral: false, exposure: 1.0 },
  initialQualityScale = 1.0,
): CycloramaBackdropResult {
  const cfg = BIOME_BACKDROPS[biome];
  const sunDir = new THREE.Vector3(...cfg.sunDir).normalize();
  const root = new THREE.Group();
  root.name = `CycloramaBackdrop_${biome}`;
  envGroup.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const animatedShaders: THREE.ShaderMaterial[] = [];

  const MOBILE_BACKDROPS = new Set([
    './assets/textures/backdrops/rf_center_ravine.webp',
    './assets/textures/backdrops/rf_side_jungle.webp',
    './assets/textures/backdrops/mg_side_mangrove.webp',
    './assets/textures/backdrops/wl_side_swamp.webp',
  ]);
  const resolveBackdropUrl = (url: string) =>
    isMobile && MOBILE_BACKDROPS.has(url) ? url.replace(/\.webp$/i, '_mob.webp') : url;

  let centerTex: THREE.Texture;
  let sideTex: THREE.Texture;
  if (biome === 'volcanic' && !VOLCANIC_PLATES_READY) {
    console.warn('[CycloramaBackdropWorld] env_volcanic plates (vl_*.webp) are not staged yet; using procedural caldera stub.');
    const stub = createVolcanicStubTexture();
    centerTex = stub;
    sideTex = stub;
    disposables.push(stub);
  } else {
    centerTex = loader.loadTexture(resolveBackdropUrl(cfg.centerUrl), true, 1);
    centerTex.wrapS = THREE.ClampToEdgeWrapping;
    centerTex.wrapT = THREE.ClampToEdgeWrapping;
    centerTex.minFilter = THREE.LinearFilter;
    centerTex.magFilter = THREE.LinearFilter;
    centerTex.generateMipmaps = false;

    sideTex = loader.loadTexture(resolveBackdropUrl(cfg.sideUrl), true, 1);
    sideTex.wrapS = THREE.MirroredRepeatWrapping;
    sideTex.wrapT = THREE.ClampToEdgeWrapping;
    sideTex.minFilter = THREE.LinearFilter;
    sideTex.magFilter = THREE.LinearFilter;
    sideTex.generateMipmaps = false;
  }

  // Center dome horizontally on gap midpoint & vertically on deck midpoint so sloped levels stay grounded!
  const midX = anchors.centerX ?? ((anchors.launchX2 + anchors.landingX1) * 0.5 - 1.5);
  const deckMidY = (anchors.launchY + anchors.landingY) * 0.5;
  const domeCenterY = deckMidY + 1.25;
  const elevSpan = cfg.elevMax - cfg.elevMin;
  const centerHalfTheta = elevSpan * (16 / 9) * 0.5;

  // ------------------------------------------------------------------
  // 1. CAMERA-LOCKED 3D DUAL-PLATE CYCLORAMA DOME (420m, 1 Draw Call!)
  // Dynamically centered on camera.position every frame -> mathematically
  // impossible to clip on 16:9, ultrawide 21:9, or portrait 9:19.5 mobile!
  // ------------------------------------------------------------------
  const domeGeo = new THREE.SphereGeometry(420.0, 64, 32);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
    fog: false,
    // Handled explicitly via inverse AgX/Neutral pre-compensation + OutputPass (alpha=0.0 skips bloom pyramid!).
    toneMapped: false,
    uniforms: {
      uCenterMap: { value: centerTex },
      uSideMap: { value: sideTex },
      uTime: { value: 0 },
      uParityNeutral: { value: initialToneMapping.isNeutral ? 1.0 : 0.0 },
      uToneMappingMode: { value: initialToneMapping.isNeutral ? 1.0 : 0.0 },
      uExposure: { value: Math.max(0.1, initialToneMapping.exposure) },
      uElevMin: { value: cfg.elevMin },
      uElevMax: { value: cfg.elevMax },
      uHorizonOffsetY: { value: cfg.horizonOffsetY },
      uHorizonShift: { value: 0.0 },
      uCenterHalfTheta: { value: centerHalfTheta },
      uCenterThetaOffset: { value: cfg.centerThetaOffset },
      uSideBlendStart: { value: cfg.sideBlendStart },
      uSideBlendEnd: { value: cfg.sideBlendEnd },
      uSideSpan: { value: cfg.sideSpan },
      uSideVCropMin: { value: cfg.sideVCropMin },
      uSideTintLow: { value: new THREE.Vector3(...cfg.sideTintLow) },
      uSideTintHigh: { value: new THREE.Vector3(...cfg.sideTintHigh) },
      uSideSat: { value: cfg.sideSat },
      uSideGain: { value: cfg.sideGain },
      uSkyTop: { value: new THREE.Color(cfg.skyTopHex) },
      uSkySun: { value: new THREE.Color(cfg.skySunHex) },
      uAbyss: { value: new THREE.Color(cfg.abyssHex) },
      uAnimKind: { value: cfg.animKind },
      uSunUv: { value: new THREE.Vector2(...cfg.sunUv) },
      uGodRayStrength: { value: cfg.godRayStrength },
      uGodRayColor: { value: new THREE.Vector3(...cfg.godRayColor) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCenterMap;
      uniform sampler2D uSideMap;
      uniform float uTime;
      uniform float uParityNeutral;
      uniform float uToneMappingMode;
      uniform float uExposure;
      uniform float uElevMin;
      uniform float uElevMax;
      uniform float uHorizonOffsetY;
      uniform float uHorizonShift;
      uniform float uCenterHalfTheta;
      uniform float uCenterThetaOffset;
      uniform float uSideBlendStart;
      uniform float uSideBlendEnd;
      uniform float uSideSpan;
      uniform float uSideVCropMin;
      uniform vec3 uSideTintLow;
      uniform vec3 uSideTintHigh;
      uniform float uSideSat;
      uniform float uSideGain;
      uniform vec3 uSkyTop;
      uniform vec3 uSkySun;
      uniform vec3 uAbyss;
      uniform float uAnimKind;
      uniform vec2 uSunUv;
      uniform float uGodRayStrength;
      uniform vec3 uGodRayColor;
      varying vec3 vLocalPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm3(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p *= 2.06;
          a *= 0.5;
        }
        return v;
      }

      // Exact Three.js 0.172 AgX inverse (5-iter Newton-Raphson on agxDefaultContrastApprox -> max err < 1e-5)
      // so already-tone-mapped LDR sRGB plates round-trip 1:1 through EffectComposer + AgX OutputPass!
      vec3 agxPoly(vec3 x) {
        vec3 x2 = x * x;
        vec3 x4 = x2 * x2;
        return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
      }

      vec3 agxPolyDeriv(vec3 x) {
        vec3 x2 = x * x;
        vec3 x4 = x2 * x2;
        return max(93.0 * x4 * x - 200.7 * x4 + 127.84 * x2 * x - 20.604 * x2 + 0.8596 * x + 0.1191, vec3(0.08));
      }

      vec3 inverseAgX(vec3 rgb, float exposure) {
        const mat3 LIN_SRGB_TO_2020 = mat3(
          vec3(0.6274, 0.0691, 0.0164),
          vec3(0.3293, 0.9195, 0.0880),
          vec3(0.0433, 0.0113, 0.8956)
        );
        const mat3 LIN_2020_TO_SRGB = mat3(
          vec3(1.6605, -0.1246, -0.0182),
          vec3(-0.5876, 1.1329, -0.1006),
          vec3(-0.0728, -0.0083, 1.1187)
        );
        const mat3 AGX_INSET_INV = mat3(
          vec3(1.19744108, -0.19647463, -0.14655742),
          vec3(-0.14426151, 1.35409513, -0.10828406),
          vec3(-0.05317956, -0.15762051, 1.25484148)
        );
        const mat3 AGX_OUTSET_INV = mat3(
          vec3(0.89979696, 0.11142099, 0.11142099),
          vec3(0.08719962, 0.87557559, 0.08719962),
          vec3(0.01300342, 0.01300342, 0.80137939)
        );
        const float AgxMinEv = -12.47393;
        const float AgxMaxEv = 4.026069;

        vec3 c = max(LIN_SRGB_TO_2020 * clamp(rgb, vec3(0.0), vec3(0.96)), vec3(0.0));
        c = pow(c, vec3(1.0 / 2.2));
        c = AGX_OUTSET_INV * c;
        vec3 y = clamp(c, vec3(0.0), vec3(0.99));
        vec3 x = clamp(0.18 + 0.72 * pow(max(y, vec3(1e-5)), vec3(0.42)) - 0.08 * (1.0 - y), vec3(0.02), vec3(0.99));
        for (int i = 0; i < 5; i++) {
          x = clamp(x - (agxPoly(x) - y) / agxPolyDeriv(x), vec3(0.0), vec3(1.0));
        }
        c = exp2(x * (AgxMaxEv - AgxMinEv) + AgxMinEv);
        c = AGX_INSET_INV * c;
        return clamp((LIN_2020_TO_SRGB * c) / max(exposure, 0.05), vec3(0.0), vec3(12.0));
      }

      // Exact Three.js 0.172 Khronos PBR Neutral inverse for parityNeutral mode!
      vec3 inverseNeutral(vec3 rgb, float exposure) {
        const float StartCompression = 0.76;
        const float d = 1.0 - StartCompression;
        vec3 c = clamp(rgb, vec3(0.0), vec3(0.985));
        float peak = max(c.r, max(c.g, c.b));
        float invPeak = peak;
        if (peak >= StartCompression) {
          invPeak = (d * d) / max(1.0 - peak, 0.015) - d + StartCompression;
          float g = 1.0 - 1.0 / (0.15 * (invPeak - peak) + 1.0);
          vec3 unDesat = (c - vec3(peak) * g) / max(1.0 - g, 0.05);
          c = max(unDesat, vec3(0.0)) * (invPeak / max(peak, 1e-4));
        }
        // Invert toe offset: y = x - offset (approx exact for x >= 0.08 -> +0.04)
        float m = min(c.r, min(c.g, c.b));
        float off = m < 0.04 ? (0.04 * smoothstep(0.0, 0.04, m)) : 0.04;
        return clamp((c + vec3(off)) / max(exposure, 0.05), vec3(0.0), vec3(12.0));
      }

      void main() {
        vec3 dir = normalize(vLocalPos);
        float theta = atan(dir.x, -dir.z);
        float elev = atan(dir.y, max(0.0001, length(dir.xz))) + uHorizonOffsetY + uHorizonShift;

        float elevSpan = max(0.1, uElevMax - uElevMin);
        float vNorm = (elev - uElevMin) / elevSpan;
        float vSafe = clamp(vNorm, 0.004, 0.996);

        float uCenter = 0.5 + (theta - uCenterThetaOffset) / (uCenterHalfTheta * 2.0);
        vec2 cUv = vec2(clamp(uCenter, 0.003, 0.997), vSafe);

        // Biome-specific living surface ripple inside the center plate (0 extra draw calls!)
        float wfMask = 0.0;
        float causticMask = 0.0;
        if (uAnimKind > 0.5 && uAnimKind < 1.5) {
          // Rainforest twin waterfalls pouring ripple
          vec2 wfL = (cUv - vec2(0.456, 0.255)) / vec2(0.036, 0.145);
          vec2 wfR = (cUv - vec2(0.578, 0.295)) / vec2(0.024, 0.120);
          wfMask = max(smoothstep(1.0, 0.20, length(wfL)), smoothstep(1.0, 0.20, length(wfR)));
          if (wfMask > 0.005) {
            float flow = fbm3(vec2(cUv.x * 150.0, cUv.y * 28.0 + uTime * 2.1));
            cUv.x += (flow - 0.5) * 0.0020 * wfMask;
          }
        } else if (uAnimKind > 1.5 && uAnimKind < 2.5) {
          // River rapids / swamp gentle water shimmer
          float waterMask = smoothstep(0.46, 0.10, cUv.y) * smoothstep(0.16, 0.40, cUv.x) * smoothstep(0.84, 0.60, cUv.x);
          if (waterMask > 0.005) {
            float r = sin(cUv.y * 140.0 + uTime * 2.4 + vnoise(cUv * 24.0) * 5.0) * 0.0012;
            cUv.x += r * waterMask;
          }
        } else if (uAnimKind > 2.5 && uAnimKind < 3.5) {
          // Desert / Savanna subtle horizon heat-haze shimmer
          float heatMask = smoothstep(0.14, 0.0, abs(cUv.y - 0.52));
          cUv.x += sin(cUv.y * 130.0 + uTime * 3.2 + cUv.x * 14.0) * 0.00075 * heatMask;
          cUv.y += cos(cUv.x * 95.0 - uTime * 2.2) * 0.0003 * heatMask;
        } else if (uAnimKind > 3.5 && uAnimKind < 4.5) {
          // Volcanic lava pulse & rising steam geyser heat distortion
          float geyser = smoothstep(1.0, 0.18, length((cUv - vec2(0.60, 0.46)) / vec2(0.10, 0.28)));
          cUv.x += (vnoise(vec2(cUv.x * 64.0, cUv.y * 24.0 - uTime * 2.1)) - 0.5) * 0.0022 * geyser;
        } else if (uAnimKind > 4.5) {
          // Mangrove lagoon turquoise water ripple + sunlit caustic dance!
          causticMask = smoothstep(0.39, 0.06, cUv.y) * smoothstep(0.14, 0.36, cUv.x) * smoothstep(0.88, 0.64, cUv.x);
          if (causticMask > 0.005) {
            float rip = sin(cUv.y * 155.0 + uTime * 2.6 + vnoise(cUv * 28.0) * 6.0) * 0.0012;
            cUv.x += rip * causticMask;
          }
        }

        vec3 centerCol = texture2D(uCenterMap, cUv).rgb;

        if (uParityNeutral < 0.5) {
          if (wfMask > 0.005) {
            float foamLuma = dot(centerCol, vec3(0.299, 0.587, 0.114));
            float ripple = fbm3(vec2(cUv.x * 125.0, cUv.y * 24.0 + uTime * 2.35));
            centerCol += vec3(0.08, 0.11, 0.11) * smoothstep(0.20, 0.72, foamLuma) * wfMask * smoothstep(0.36, 0.84, ripple);
          } else if (causticMask > 0.005) {
            // Subtle sunlit coastal water-caustic sparkles on mangrove sandbars!
            float c1 = sin(cUv.x * 92.0 + uTime * 1.4 + vnoise(cUv * 32.0 + uTime * 0.25) * 5.0);
            float c2 = cos(cUv.y * 110.0 - uTime * 1.7 + vnoise(cUv * 24.0 - uTime * 0.2) * 5.0);
            float caus = pow(max(0.0, c1 * c2), 2.0);
            centerCol += vec3(0.08, 0.19, 0.16) * caus * causticMask * 0.55;
          } else if (uAnimKind > 3.5 && uAnimKind < 4.5) {
            // Molten lava gentle breathing glow!
            float ember = max(0.0, centerCol.r - max(centerCol.g, centerCol.b) * 1.12);
            centerCol += vec3(0.30, 0.09, 0.01) * ember * (0.5 + 0.5 * sin(uTime * 1.8 + vnoise(cUv * 14.0) * 6.0));
          }
        }

        // Seamless SIDE flank mapping (mirrored on left wing so sun direction points toward center!)
        float vSide = mix(uSideVCropMin, 0.992, vSafe);
        float thetaAbs = abs(theta);
        float uSideLocal = max(0.0, thetaAbs - uSideBlendStart) / max(0.1, uSideSpan);
        float uSideMirror = 1.0 - abs(mod(uSideLocal, 2.0) - 1.0);
        float uSide = theta < 0.0 ? (1.0 - uSideMirror) : uSideMirror;
        vec3 sideCol = texture2D(uSideMap, vec2(uSide, vSide)).rgb;

        float sideLuma = dot(sideCol, vec3(0.2126, 0.7152, 0.0722));
        sideCol = mix(vec3(sideLuma), sideCol, uSideSat);
        sideCol *= mix(uSideTintLow, uSideTintHigh, vSafe) * uSideGain;

        // Skip fbm3 noise evaluation on ~80% of sky pixels firmly inside center plate or outer side flank!
        float absTheta = abs(theta);
        float blendNoise = 0.0;
        if (absTheta > uSideBlendStart - 0.06 && absTheta < uSideBlendEnd + 0.06) {
          blendNoise = (fbm3(vec2(theta * 6.0, elev * 10.0)) - 0.5) * 0.08;
        }
        float rightBlend = smoothstep(uSideBlendStart, uSideBlendEnd, theta + blendNoise);
        float leftBlend = smoothstep(uSideBlendStart, uSideBlendEnd, -theta + blendNoise);
        float sideWeight = max(rightBlend, leftBlend);
        vec3 col = mix(centerCol, sideCol, sideWeight);

        // Smooth spherical zenith/abyss extension starting gently at 0.90 / 0.10
        // (eliminates UV barcode smearing completely on tall 390x844 portrait mobile!)
        if (vNorm > 0.90) {
          float tTop = smoothstep(0.90, 1.06, vNorm);
          vec3 skyFill = mix(uSkyTop, uSkySun, smoothstep(0.75, 0.08, abs(theta - (uSunUv.x - 0.5) * 1.4)));
          col = mix(col, skyFill, tTop);
        } else if (vNorm < 0.10) {
          float tBot = smoothstep(0.10, -0.06, vNorm);
          col = mix(col, uAbyss, tBot);
        }

        // Subtle atmospheric sunbeams matched to each biome's real sun origin
        if (uParityNeutral < 0.5 && uGodRayStrength > 0.001) {
          float centerZone = 1.0 - sideWeight;
          if (centerZone > 0.004) {
            vec2 toSun = cUv - uSunUv;
            float ang = atan(toSun.y, toSun.x * 1.4);
            float dist = length(toSun);
            float rb = max(0.0, sin(ang * 12.0 + sin(uTime * 0.22) * 0.5) * 0.5 + 0.5);
            rb = rb * rb;
            float rayBand = rb * rb;
            float rayFalloff = smoothstep(1.15, 0.08, dist) * smoothstep(0.14, 0.88, cUv.y) * centerZone;
            float rayPulse = 0.76 + 0.24 * sin(uTime * 0.42 + ang * 2.0);
            col += uGodRayColor * uGodRayStrength * rayBand * rayFalloff * rayPulse;
          }
        }

        // Round-trip already-tone-mapped LDR plate cleanly through OutputPass (AgX or Khronos PBR Neutral)
        // without double-grading or gain/saturation inflation! Alpha=0.0 keeps dome out of UnrealBloomPass.
        col = uToneMappingMode > 0.5 ? inverseNeutral(col, uExposure) : inverseAgX(col, uExposure);
        gl_FragColor = vec4(col, 0.0);
      }
    `,
  });
  domeMat.customProgramCacheKey = () => 'cyclorama_dual_plate_dome_v7_camlock';
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = `CycloramaDome_${biome}`;
  domeMesh.position.set(midX, domeCenterY, 44.0);
  domeMesh.frustumCulled = false;
  domeMesh.renderOrder = -1000;
  domeMesh.userData.skipGTAO = true;
  root.add(domeMesh);
  animatedShaders.push(domeMat);
  disposables.push(domeGeo, domeMat);

  // ------------------------------------------------------------------
  // 2. SEAMLESS STEEL/CONCRETE VIADUCT APPROACH EXTENSIONS
  // (Low-poly cliff wedge blocks removed so H-beam steel viaducts span
  // cleanly over the uninterrupted photoreal painted vistas!)
  // ------------------------------------------------------------------
  const steelTex = loader.loadTexture(
    cfg.weather === 'desert' || cfg.weather === 'savanna'
      ? './assets/textures/desert/T_RustedSteel_Albedo.png'
      : './assets/textures/hyper/T_RustSteel_Albedo.png',
    true,
    1,
  );
  const steelNorm = loader.loadTexture(
    cfg.weather === 'desert' || cfg.weather === 'savanna'
      ? './assets/textures/desert/T_RustedSteel_Normal.png'
      : './assets/textures/hyper/T_RustSteel_Normal.png',
    false,
    1,
  );
  const hazardTex = loader.loadTexture(
    cfg.weather === 'desert' || cfg.weather === 'savanna'
      ? './assets/textures/desert/T_HazardEdge_Albedo.png'
      : './assets/textures/hyper/T_Hazard_Albedo.png',
    true,
    18,
  );
  hazardTex.repeat.set(18, 0.35);
  const hazardNorm = loader.loadTexture(
    cfg.weather === 'desert' || cfg.weather === 'savanna'
      ? './assets/textures/desert/T_HazardEdge_Normal.png'
      : './assets/textures/hyper/T_Hazard_Normal.png',
    false,
    18,
  );
  hazardNorm.repeat.set(18, 0.35);

  // Cached shared procedural textures — never disposed per level switch!
  const wetWood = createWetPlankMaps(256);
  const wetConcreteRough = createWetConcreteRoughnessMap(256);
  const mistTex = createMistSpriteTexture(128);
  const isMangrove = cfg.weather === 'mangrove';
  const lX1 = anchors.launchX1;
  const lY = anchors.launchY;
  const rX2 = anchors.landingX2;
  const rY = anchors.landingY;

  // Seamless surface-matched approach road extensions (68m covers 21:9 ultrawide + portrait mobile!)
  const extLen = 68;
  const extRepX = Math.max(1, Math.round(extLen / 7));
  const extRoadMat = createMatchedExtensionMaterial(anchors.launchSurface, biome, loader, extRepX, wetWood, wetConcreteRough);
  const extLandMat = createMatchedExtensionMaterial(anchors.landingSurface, biome, loader, extRepX, wetWood, wetConcreteRough);
  const extSteelMat = new THREE.MeshStandardMaterial({
    color: cfg.weather === 'desert' || cfg.weather === 'savanna' ? 0x9b8068 : 0x766c62,
    map: steelTex,
    normalMap: steelNorm,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.62,
    metalness: 0.42,
    envMapIntensity: 1.0,
  });
  const extHazardMat = new THREE.MeshStandardMaterial({
    color: 0xf0b83a,
    map: hazardTex,
    normalMap: hazardNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.48,
    metalness: 0.28,
  });

  const extRoadLGeo = new THREE.BoxGeometry(extLen, anchors.deckThickness, anchors.launchWidth);
  const extRoadL = new THREE.Mesh(extRoadLGeo, extRoadMat);
  extRoadL.position.set(lX1 - extLen * 0.5, lY - anchors.deckThickness * 0.5, 0);
  extRoadL.receiveShadow = true;
  root.add(extRoadL);

  const extRoadRGeo = new THREE.BoxGeometry(extLen, anchors.deckThickness, anchors.landingWidth);
  const extRoadR = new THREE.Mesh(extRoadRGeo, extLandMat);
  extRoadR.position.set(rX2 + extLen * 0.5, rY - anchors.deckThickness * 0.5, 0);
  extRoadR.receiveShadow = true;
  root.add(extRoadR);

  // Matching camera-facing hazard lip & flange + continuous rear steel guardrail (zero seam!)
  const trimLGeo = new THREE.BoxGeometry(extLen, 0.34, 0.14);
  const trimL = new THREE.Mesh(trimLGeo, extHazardMat);
  trimL.position.set(lX1 - extLen * 0.5, lY - anchors.deckThickness * 0.24, anchors.launchWidth * 0.5 + 0.05);
  const trimR = new THREE.Mesh(trimLGeo, extHazardMat);
  trimR.position.set(rX2 + extLen * 0.5, rY - anchors.deckThickness * 0.24, anchors.landingWidth * 0.5 + 0.05);
  const flangeGeo = new THREE.BoxGeometry(extLen, 0.14, 0.26);
  const flangeL = new THREE.Mesh(flangeGeo, extSteelMat);
  flangeL.position.set(lX1 - extLen * 0.5, lY - anchors.deckThickness * 0.92, anchors.launchWidth * 0.5 + 0.06);
  const flangeR = new THREE.Mesh(flangeGeo, extSteelMat);
  flangeR.position.set(rX2 + extLen * 0.5, rY - anchors.deckThickness * 0.92, anchors.landingWidth * 0.5 + 0.06);
  const railGeo = new THREE.BoxGeometry(extLen, 0.09, 0.09);
  const railL = new THREE.Mesh(railGeo, extSteelMat);
  railL.position.set(lX1 - extLen * 0.5, lY + 0.92, -anchors.launchWidth * 0.5 + 0.15);
  const railR = new THREE.Mesh(railGeo, extSteelMat);
  railR.position.set(rX2 + extLen * 0.5, rY + 0.92, -anchors.landingWidth * 0.5 + 0.15);
  const railMidGeo = new THREE.BoxGeometry(extLen, 0.06, 0.06);
  const railMidL = new THREE.Mesh(railMidGeo, extSteelMat);
  railMidL.position.set(lX1 - extLen * 0.5, lY + 0.52, -anchors.launchWidth * 0.5 + 0.15);
  const railMidR = new THREE.Mesh(railMidGeo, extSteelMat);
  railMidR.position.set(rX2 + extLen * 0.5, rY + 0.52, -anchors.landingWidth * 0.5 + 0.15);
  const extTrimGroup = new THREE.Group();
  extTrimGroup.add(trimL, trimR, flangeL, flangeR, railL, railR, railMidL, railMidR);
  mergeStaticMeshesByMaterial(extTrimGroup, undefined, false);
  extTrimGroup.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
      disposables.push(o.geometry);
    }
  });
  root.add(extTrimGroup);

  disposables.push(
    extRoadMat, extLandMat, extSteelMat, extHazardMat,
    extRoadLGeo, extRoadRGeo, trimLGeo, flangeGeo, railGeo, railMidGeo,
  );

  // Biome-grounded deck-edge snowbanks / icicles (alpine) & sand-drift fillets (desert/savanna)
  if (cfg.weather === 'alpine') {
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xe6f0f8,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.9,
    });
    const driftGeo = new THREE.BoxGeometry(1, 0.14, 0.52);
    const lSpan = (anchors.launchX2 - (lX1 - extLen));
    const rSpan = ((rX2 + extLen) - anchors.landingX1);
    const sGroup = new THREE.Group();
    const sRearL = new THREE.Mesh(driftGeo, snowMat);
    sRearL.scale.set(lSpan, 1.3, 1.1);
    sRearL.position.set(anchors.launchX2 - lSpan * 0.5, lY + 0.06, -anchors.launchWidth * 0.5 + 0.28);
    const sRearR = new THREE.Mesh(driftGeo, snowMat);
    sRearR.scale.set(rSpan, 1.2, 1.15);
    sRearR.position.set(anchors.landingX1 + rSpan * 0.5, rY + 0.055, -anchors.landingWidth * 0.5 + 0.30);
    const sFrontL = new THREE.Mesh(driftGeo, snowMat);
    sFrontL.scale.set(lSpan * 0.85, 0.75, 0.55);
    sFrontL.position.set(anchors.launchX2 - lSpan * 0.45, lY + 0.025, anchors.launchWidth * 0.5 - 0.22);
    const sFrontR = new THREE.Mesh(driftGeo, snowMat);
    sFrontR.scale.set(rSpan * 0.78, 0.7, 0.52);
    sFrontR.position.set(anchors.landingX1 + rSpan * 0.42, rY + 0.022, anchors.landingWidth * 0.5 - 0.24);
    sGroup.add(sRearL, sRearR, sFrontL, sFrontR);
    mergeStaticMeshesByMaterial(sGroup, undefined, false);
    sGroup.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
        o.receiveShadow = true;
        disposables.push(o.geometry);
      }
    });
    root.add(sGroup);

    // Translucent hanging icicle teeth along left glacier launch deck lip (1 draw call!)
    const icicleGeo = new THREE.ConeGeometry(0.08, 0.85, 5);
    icicleGeo.rotateX(Math.PI);
    const icicleMat = new THREE.MeshStandardMaterial({
      color: 0xcbe8f8,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.82,
      envMapIntensity: 1.5,
    });
    const icCount = 14;
    const icInst = new THREE.InstancedMesh(icicleGeo, icicleMat, icCount);
    const iDummy = new THREE.Object3D();
    for (let i = 0; i < icCount; i++) {
      const ix = anchors.launchX2 - 0.6 - i * 1.15 - (hash2(i, 2.3) * 0.4);
      const is = 0.55 + hash2(i, 7.1) * 1.05;
      iDummy.position.set(ix, lY - anchors.deckThickness - 0.35 * is, anchors.launchWidth * 0.5 + 0.05);
      iDummy.scale.set(0.8 + hash2(i, 4.4) * 0.5, is, 0.8);
      iDummy.updateMatrix();
      icInst.setMatrixAt(i, iDummy.matrix);
    }
    icInst.instanceMatrix.needsUpdate = true;
    root.add(icInst);
    disposables.push(snowMat, driftGeo, icicleGeo, icicleMat, icInst);
  } else if (cfg.weather === 'desert' || cfg.weather === 'savanna') {
    const sandMat = new THREE.MeshStandardMaterial({
      color: cfg.weather === 'desert' ? 0xcfa36c : 0xc09b5e,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.55,
    });
    const sandGeo = new THREE.BoxGeometry(1, 0.11, 0.58);
    const lSpan = anchors.launchX2 - (lX1 - extLen);
    const rSpan = (rX2 + extLen) - anchors.landingX1;
    const dGroup = new THREE.Group();
    const dRearL = new THREE.Mesh(sandGeo, sandMat);
    dRearL.scale.set(lSpan, 1.0, 1.05);
    dRearL.position.set(anchors.launchX2 - lSpan * 0.5, lY + 0.03, -anchors.launchWidth * 0.5 + 0.28);
    const dRearR = new THREE.Mesh(sandGeo, sandMat);
    dRearR.scale.set(rSpan, 1.15, 1.15);
    dRearR.position.set(anchors.landingX1 + rSpan * 0.5, rY + 0.038, -anchors.landingWidth * 0.5 + 0.32);
    dGroup.add(dRearL, dRearR);
    mergeStaticMeshesByMaterial(dGroup, undefined, false);
    dGroup.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
        o.receiveShadow = true;
        disposables.push(o.geometry);
      }
    });
    root.add(dGroup);
    disposables.push(sandMat, sandGeo);
  }

  // ------------------------------------------------------------------
  // 3. UNIFIED GPU-INSTANCED WEATHER DIRECTOR (All 8 Biomes!)
  // ------------------------------------------------------------------
  const snowTex = loader.loadTexture('./assets/textures/vfx/T_VFX_Snowflake.png', true, 1);
  const weatherDirector = buildWeatherDirector(root, {
    biome,
    weather: cfg.weather,
    midX,
    groundY,
    deckMidY,
    anchors,
    sunDir,
    keyHex: cfg.keyHex,
    mistHex: cfg.mistHex,
    mistOpacity: cfg.mistOpacity,
    mistTex,
    snowTex,
    windSpeed: cfg.windSpeed,
    isMobile,
    qualityScale: initialQualityScale,
  });

  const syncDomeToCamera = (camera: THREE.PerspectiveCamera) => {
    domeMesh.position.copy(camera.position);
    domeMat.uniforms.uHorizonShift.value = THREE.MathUtils.clamp((camera.position.y - domeCenterY) * 0.0022, -0.04, 0.04);
  };

  const result: CycloramaBackdropResult = {
    sunDir,
    windSpeed: cfg.windSpeed,
    gustEnvelope: weatherDirector.gustEnvelope,
    currentWind: weatherDirector.currentWind,
    stormFactor: weatherDirector.stormFactor,
    sprayHex: cfg.sprayHex,
    causticPulse: 0,
    update(time: number, camera: THREE.PerspectiveCamera, qualityScale = 1.0) {
      syncDomeToCamera(camera);
      weatherDirector.update(time, camera, qualityScale);
      result.gustEnvelope = weatherDirector.gustEnvelope;
      result.currentWind = weatherDirector.currentWind;
      result.causticPulse = isMangrove ? 0.5 + 0.5 * Math.sin(time * 2.2) : 0;
      for (let i = 0; i < animatedShaders.length; i++) {
        animatedShaders[i].uniforms.uTime.value = time;
      }
    },
    syncCamera: syncDomeToCamera,
    setParityNeutral(enabled: boolean) {
      domeMat.uniforms.uParityNeutral.value = enabled ? 1.0 : 0.0;
      domeMat.uniforms.uToneMappingMode.value = enabled ? 1.0 : 0.0;
      weatherDirector.setParityNeutral(enabled);
    },
    setToneMappingState(isNeutral: boolean, exposure: number) {
      domeMat.uniforms.uToneMappingMode.value = isNeutral ? 1.0 : 0.0;
      domeMat.uniforms.uExposure.value = Math.max(0.05, exposure);
    },
    dispose() {
      weatherDirector.dispose();
      envGroup.remove(root);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
  return result;
}
