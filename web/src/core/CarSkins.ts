export type VehicleKind =
  | 'coupe'
  | 'sedan'
  | 'supercar'
  | 'bike'
  | 'tractor'
  | 'ambulance'
  | 'monster';

export interface WheelSpec {
  name: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  front: boolean;
}

export interface PaintSwatch {
  name: string;
  hex: number;
}

export interface VehiclePhysicsStats {
  mass: number;
  maxHP: number;
  speedMult: number;
  torqueMult: number;
  gripMult: number;
  landingDmgMult: number;
  autoBoostPower: number;    // >0 gives periodic/air nitro burst!
  hullRegenPerSec: number;   // Ambulance self-repair armor!
  crashBonusMult: number;    // Monster truck 2x wreck bonus!
  airLiftForce: number;      // Stunt bike light-weight hang time!
  suspRest: number;
  suspTravel: number;
  springK: number;
  damperC: number;
  bodyOffsetY: number;       // Extra vertical spawn lift for tall rigs (monster/tractor)
  hasSiren?: boolean;
}

export interface CarSkinSpec {
  id: string;
  name: string;
  shortName: string;
  category: string;
  kind: VehicleKind;
  modelPath: string;
  desc: string;
  abilityName: string;
  abilityDesc: string;
  price: number;
  primaryHex: number;
  stripeHex: number;
  trimHex: number;
  rimHex: number;
  accentHex: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  /** Exact material names inside the vehicle GLB that receive live paint recoloring */
  paintMatNames: string[];
  /** Optional flashing emergency beacon material names inside the GLB */
  sirenRedMatNames?: string[];
  sirenBlueMatNames?: string[];
  /** Factory paint finish swatches shown in the Garage showroom */
  paintSwatches: PaintSwatch[];
  /** 0..100 visual rating bars shown in Garage showroom dock */
  ratings: { speed: number; armor: number; grip: number };
  wheels: WheelSpec[];
  physics: VehiclePhysicsStats;
}

/**
 * 7 distinct high-detail 3D stunt vehicles adapted from CC BY 4.0 models (vinish.dev),
 * normalized to +X forward / +Y up with exact centered wheel pivots.
 */
export const CAR_SKINS: CarSkinSpec[] = [
  {
    id: 'blaze_muscle',
    name: 'Stunt Coupe',
    shortName: 'Coupe',
    category: 'Muscle',
    kind: 'coupe',
    modelPath: './assets/models/stunt_car_hero.glb',
    desc: 'V8 fastback muscle coupe with hood scoop, twin stripes & halo lamps.',
    abilityName: 'Balanced Drift',
    abilityDesc: 'Crisp launch, predictable air pitch & steady landings.',
    price: 0,
    primaryHex: 0xd44b15,
    stripeHex: 0x16191e,
    trimHex: 0x121519,
    rimHex: 0x3b424a,
    accentHex: 0xf09a00,
    metalness: 0.62,
    roughness: 0.20,
    clearcoat: 1.0,
    paintMatNames: ['Paint_Orange', 'CarPaint_Primary'],
    paintSwatches: [
      { name: 'Burnt Orange', hex: 0xd44b15 },
      { name: 'Electric Blue', hex: 0x1d68c4 },
      { name: 'Crimson Red', hex: 0xb81d24 },
      { name: 'Sunburst Gold', hex: 0xdba012 },
      { name: 'Emerald', hex: 0x167844 },
      { name: 'Pearl White', hex: 0xdce1e8 },
      { name: 'Obsidian', hex: 0x20252c },
    ],
    ratings: { speed: 68, armor: 52, grip: 64 },
    wheels: [
      { name: 'Wheel_FL', x: 1.3928, y: -0.2894, z: -0.7509, radius: 0.3306, front: true },
      { name: 'Wheel_FR', x: 1.3928, y: -0.2894, z: 0.7509, radius: 0.3306, front: true },
      { name: 'Wheel_RL', x: -1.2426, y: -0.2800, z: -0.7557, radius: 0.3400, front: false },
      { name: 'Wheel_RR', x: -1.2426, y: -0.2800, z: 0.7557, radius: 0.3400, front: false },
    ],
    physics: {
      mass: 1380,
      maxHP: 100,
      speedMult: 1.0,
      torqueMult: 1.0,
      gripMult: 1.0,
      landingDmgMult: 1.0,
      autoBoostPower: 0,
      hullRegenPerSec: 0,
      crashBonusMult: 1.0,
      airLiftForce: 0,
      suspRest: 0.44,
      suspTravel: 0.28,
      springK: 42000,
      damperC: 4800,
      bodyOffsetY: 0.08,
    },
  },
  {
    id: 'cobalt_rally',
    name: 'City Sedan',
    shortName: 'Sedan',
    category: 'Sport Touring',
    kind: 'sedan',
    modelPath: './assets/models/veh_sedan.glb',
    desc: '4-door sport touring sedan with red leather cabin & balanced chassis.',
    abilityName: 'Soft Suspension',
    abilityDesc: '35% less landing impact damage & smooth shock absorption.',
    price: 150,
    primaryHex: 0x265fa8,
    stripeHex: 0xecf0f5,
    trimHex: 0x1e242b,
    rimHex: 0x9aa4b0,
    accentHex: 0xffd447,
    metalness: 0.58,
    roughness: 0.20,
    clearcoat: 1.0,
    paintMatNames: ['Paint_Grey', 'CarPaint_Primary'],
    paintSwatches: [
      { name: 'Cobalt Blue', hex: 0x265fa8 },
      { name: 'Slate Grey', hex: 0x4b5563 },
      { name: 'Pearl Silver', hex: 0xd0d6de },
      { name: 'Burgundy', hex: 0x7c1f2c },
      { name: 'British Green', hex: 0x1a4d36 },
      { name: 'Jet Black', hex: 0x191d23 },
    ],
    ratings: { speed: 58, armor: 64, grip: 72 },
    wheels: [
      { name: 'Wheel_FL', x: 1.4377, y: -0.2901, z: -0.7649, radius: 0.3299, front: true },
      { name: 'Wheel_FR', x: 1.4377, y: -0.2901, z: 0.7649, radius: 0.3299, front: true },
      { name: 'Wheel_RL', x: -1.2969, y: -0.2901, z: -0.7649, radius: 0.3299, front: false },
      { name: 'Wheel_RR', x: -1.2969, y: -0.2901, z: 0.7649, radius: 0.3299, front: false },
    ],
    physics: {
      mass: 1460,
      maxHP: 120,
      speedMult: 0.94,
      torqueMult: 0.98,
      gripMult: 1.08,
      landingDmgMult: 0.65,
      autoBoostPower: 0,
      hullRegenPerSec: 0,
      crashBonusMult: 1.0,
      airLiftForce: 0,
      suspRest: 0.45,
      suspTravel: 0.34,
      springK: 39000,
      damperC: 5400,
      bodyOffsetY: 0,
    },
  },
  {
    id: 'crimson_gt',
    name: 'Hyper Supercar',
    shortName: 'Hyper GT',
    category: 'GT Racecar',
    kind: 'supercar',
    modelPath: './assets/models/veh_supercar.glb',
    desc: 'Mid-engine GT exotic with carbon rear wing, dive canards & aero deck.',
    abilityName: 'Nitro Overdrive',
    abilityDesc: '+28% top speed & automatic turbo surge off ramps.',
    price: 300,
    primaryHex: 0xe2e6ec,
    stripeHex: 0xc81e2d,
    trimHex: 0x12151a,
    rimHex: 0xd0d6de,
    accentHex: 0x22f2e2,
    metalness: 0.28,
    roughness: 0.16,
    clearcoat: 1.0,
    paintMatNames: ['Paint_Race_White', 'CarPaint_Primary'],
    paintSwatches: [
      { name: 'Track White', hex: 0xe2e6ec },
      { name: 'Rosso Corsa', hex: 0xc81e2d },
      { name: 'Solar Yellow', hex: 0xe8b614 },
      { name: 'Papaya Orange', hex: 0xe06012 },
      { name: 'Sapphire Blue', hex: 0x184ea8 },
      { name: 'Stealth Carbon', hex: 0x1f242b },
    ],
    ratings: { speed: 98, armor: 40, grip: 78 },
    wheels: [
      { name: 'Wheel_FL', x: 1.3202, y: -0.2541, z: -0.8198, radius: 0.3259, front: true },
      { name: 'Wheel_FR', x: 1.3202, y: -0.2541, z: 0.8198, radius: 0.3259, front: true },
      { name: 'Wheel_RL', x: -1.2873, y: -0.2294, z: -0.8149, radius: 0.3506, front: false },
      { name: 'Wheel_RR', x: -1.2873, y: -0.2294, z: 0.8149, radius: 0.3506, front: false },
    ],
    physics: {
      mass: 1220,
      maxHP: 85,
      speedMult: 1.28,
      torqueMult: 1.22,
      gripMult: 1.15,
      landingDmgMult: 1.1,
      autoBoostPower: 1.65,
      hullRegenPerSec: 0,
      crashBonusMult: 1.0,
      airLiftForce: 0,
      suspRest: 0.40,
      suspTravel: 0.25,
      springK: 48000,
      damperC: 5200,
      bodyOffsetY: 0,
    },
  },
  {
    id: 'volt_supercar',
    name: 'Stunt Bike',
    shortName: 'Sport Bike',
    category: 'Motorcycle',
    kind: 'bike',
    modelPath: './assets/models/veh_bike.glb',
    desc: 'Full-fairing sportbike with USD gold forks, carbon hugger & red calipers.',
    abilityName: 'Air Glide',
    abilityDesc: 'Ultra-light frame glides +22% farther over massive gaps.',
    price: 500,
    primaryHex: 0xebedf2,
    stripeHex: 0xcf1d26,
    trimHex: 0x16191e,
    rimHex: 0xc8a438,
    accentHex: 0x22f2e2,
    metalness: 0.24,
    roughness: 0.16,
    clearcoat: 1.0,
    paintMatNames: ['Paint_White', 'CarPaint_Primary'],
    paintSwatches: [
      { name: 'Track Pearl', hex: 0xebedf2 },
      { name: 'Volt Yellow', hex: 0xe6b819 },
      { name: 'Ducati Red', hex: 0xc81822 },
      { name: 'Team Blue', hex: 0x1b5bc4 },
      { name: 'Acid Lime', hex: 0x45b828 },
      { name: 'Graphite', hex: 0x2b313a },
    ],
    ratings: { speed: 84, armor: 30, grip: 68 },
    wheels: [
      { name: 'Wheel_F', x: 0.8365, y: -0.2665, z: 0.0037, radius: 0.3535, front: true },
      { name: 'Wheel_R', x: -0.8130, y: -0.2430, z: 0.0000, radius: 0.3770, front: false },
    ],
    physics: {
      mass: 740,
      maxHP: 70,
      speedMult: 1.15,
      torqueMult: 1.32,
      gripMult: 1.04,
      landingDmgMult: 0.85,
      autoBoostPower: 0.95,
      hullRegenPerSec: 0,
      crashBonusMult: 0.9,
      airLiftForce: 1.45,
      suspRest: 0.42,
      suspTravel: 0.30,
      springK: 28000,
      damperC: 3600,
      bodyOffsetY: 0,
    },
  },
  {
    id: 'neon_tuner',
    name: 'Farm Tractor',
    shortName: 'Tractor',
    category: 'Heavy Utility',
    kind: 'tractor',
    modelPath: './assets/models/veh_tractor.glb',
    desc: 'Diesel glass-cab utility tractor with deep-lug rear drive wheels & stack.',
    abilityName: 'Crawler Torque',
    abilityDesc: '+55% hill-climb torque & 2× traction on ice or dirt.',
    price: 650,
    primaryHex: 0x226e38,
    stripeHex: 0xe6b41c,
    trimHex: 0x1f2226,
    rimHex: 0xe6b41c,
    accentHex: 0xf2c926,
    metalness: 0.38,
    roughness: 0.26,
    clearcoat: 0.78,
    paintMatNames: ['Paint_Teal', 'CarPaint_Primary'],
    paintSwatches: [
      { name: 'Field Green', hex: 0x226e38 },
      { name: 'Harvest Red', hex: 0xb8261e },
      { name: 'Work Amber', hex: 0xd99212 },
      { name: 'Heritage Teal', hex: 0x1c6b68 },
      { name: 'Industrial Blue', hex: 0x214f94 },
    ],
    ratings: { speed: 44, armor: 82, grip: 100 },
    wheels: [
      { name: 'Wheel_FL', x: 1.0359, y: -0.2037, z: -0.7058, radius: 0.4563, front: true },
      { name: 'Wheel_FR', x: 1.0359, y: -0.2037, z: 0.7058, radius: 0.4563, front: true },
      { name: 'Wheel_RL', x: -0.9496, y: 0.0587, z: -0.7337, radius: 0.7186, front: false },
      { name: 'Wheel_RR', x: -0.9496, y: 0.0587, z: 0.7337, radius: 0.7186, front: false },
    ],
    physics: {
      mass: 2150,
      maxHP: 180,
      speedMult: 0.80,
      torqueMult: 1.55,
      gripMult: 2.0,
      landingDmgMult: 0.6,
      autoBoostPower: 0,
      hullRegenPerSec: 0,
      crashBonusMult: 1.45,
      airLiftForce: 0,
      suspRest: 0.42,
      suspTravel: 0.28,
      springK: 64000,
      damperC: 7200,
      bodyOffsetY: 0.14,
    },
  },
  {
    id: 'stunt_taxi',
    name: 'Rescue Ambulance',
    shortName: 'Ambulance',
    category: 'Emergency',
    kind: 'ambulance',
    modelPath: './assets/models/veh_ambulance.glb',
    desc: 'Heavy medical box unit with dual rear tires, cot & flashing lightbar.',
    abilityName: 'Self-Repair Hull',
    abilityDesc: '180 HP armor + passive +8 HP/s hull regeneration & siren.',
    price: 800,
    primaryHex: 0xe6eaf0,
    stripeHex: 0xd9481a,
    trimHex: 0x1b2026,
    rimHex: 0x8a929b,
    accentHex: 0xef4444,
    metalness: 0.18,
    roughness: 0.24,
    clearcoat: 0.88,
    paintMatNames: ['Paint_White', 'Box_White', 'CarPaint_Primary'],
    sirenRedMatNames: ['Em_Red', 'CarSiren_Red'],
    sirenBlueMatNames: ['Em_Blue', 'CarSiren_Blue'],
    paintSwatches: [
      { name: 'Rescue White', hex: 0xe6eaf0 },
      { name: 'Safety Yellow', hex: 0xe5b822 },
      { name: 'Arctic Silver', hex: 0xbac3ce },
      { name: 'Tactical Slate', hex: 0x3b444f },
    ],
    ratings: { speed: 56, armor: 86, grip: 68 },
    wheels: [
      { name: 'Wheel_FL', x: 1.6401, y: -0.2740, z: -0.8344, radius: 0.3460, front: true },
      { name: 'Wheel_FR', x: 1.6401, y: -0.2740, z: 0.8344, radius: 0.3460, front: true },
      { name: 'Wheel_RL', x: -0.8149, y: -0.2740, z: -0.7044, radius: 0.3460, front: false },
      { name: 'Wheel_RR', x: -0.8149, y: -0.2740, z: 0.7043, radius: 0.3460, front: false },
    ],
    physics: {
      mass: 2280,
      maxHP: 180,
      speedMult: 0.90,
      torqueMult: 1.18,
      gripMult: 1.12,
      landingDmgMult: 0.55,
      autoBoostPower: 0,
      hullRegenPerSec: 8,
      crashBonusMult: 1.35,
      airLiftForce: 0,
      suspRest: 0.46,
      suspTravel: 0.30,
      springK: 68000,
      damperC: 7600,
      bodyOffsetY: 0.08,
      hasSiren: true,
    },
  },
  {
    id: 'monster_truck',
    name: 'Titan Monster',
    shortName: 'Monster',
    category: 'Monster Truck',
    kind: 'monster',
    modelPath: './assets/models/veh_monster.glb',
    desc: 'Lifted 4x4 crusher with red exo-cage, snorkel & 0.71m deep-lug tires.',
    abilityName: 'Heavy Crusher',
    abilityDesc: '260 HP armor, smashes obstacles effortlessly & 2× crash bonus.',
    price: 1000,
    primaryHex: 0x1d4ca8,
    stripeHex: 0xc81e2d,
    trimHex: 0x262a31,
    rimHex: 0x1c2026,
    accentHex: 0xf09a00,
    metalness: 0.58,
    roughness: 0.22,
    clearcoat: 0.95,
    paintMatNames: ['Mx_Blue', 'CarPaint_Primary'],
    paintSwatches: [
      { name: 'Cobalt Crusher', hex: 0x1d4ca8 },
      { name: 'Inferno Red', hex: 0xb81e22 },
      { name: 'Toxic Green', hex: 0x268e32 },
      { name: 'Solar Amber', hex: 0xd9860c },
      { name: 'Stealth Black', hex: 0x20252c },
    ],
    ratings: { speed: 62, armor: 100, grip: 92 },
    wheels: [
      { name: 'Wheel_FL', x: 1.1862, y: -0.2476, z: -1.0975, radius: 0.7124, front: true },
      { name: 'Wheel_FR', x: 1.1862, y: -0.2476, z: 1.0975, radius: 0.7124, front: true },
      { name: 'Wheel_RL', x: -1.2284, y: -0.2476, z: -1.0975, radius: 0.7124, front: false },
      { name: 'Wheel_RR', x: -1.2284, y: -0.2476, z: 1.0975, radius: 0.7124, front: false },
    ],
    physics: {
      mass: 2650,
      maxHP: 260,
      speedMult: 0.96,
      torqueMult: 1.48,
      gripMult: 1.55,
      landingDmgMult: 0.35,
      autoBoostPower: 0,
      hullRegenPerSec: 0,
      crashBonusMult: 2.0,
      airLiftForce: 0,
      suspRest: 0.62,
      suspTravel: 0.44,
      springK: 88000,
      damperC: 9400,
      bodyOffsetY: 0.38,
    },
  },
];

export function getCarSkin(id: string): CarSkinSpec {
  return CAR_SKINS.find((s) => s.id === id) ?? CAR_SKINS[0];
}
