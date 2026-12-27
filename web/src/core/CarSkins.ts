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
  /** 0..100 visual rating bars shown in Garage showroom dock */
  ratings: { speed: number; armor: number; grip: number };
  wheels: WheelSpec[];
  physics: VehiclePhysicsStats;
}

const STANDARD_WHEELS: WheelSpec[] = [
  { name: 'Wheel_FL', x: 1.34, y: -0.22, z: -0.88, radius: 0.44, front: true },
  { name: 'Wheel_FR', x: 1.34, y: -0.22, z: 0.88, radius: 0.44, front: true },
  { name: 'Wheel_RL', x: -1.34, y: -0.22, z: -0.88, radius: 0.44, front: false },
  { name: 'Wheel_RR', x: -1.34, y: -0.22, z: 0.88, radius: 0.44, front: false },
];

/**
 * 7 distinct sculpted 3D stunt vehicles with unique Blender GLB models,
 * authentic wheel geometry, physics handling, and signature special abilities.
 */
export const CAR_SKINS: CarSkinSpec[] = [
  {
    id: 'blaze_muscle',
    name: 'Stunt Coupe',
    category: 'Muscle',
    kind: 'coupe',
    modelPath: './assets/models/stunt_car_hero.glb',
    desc: 'Off-road widebody fastback muscle coupe built for wet jungle jumps.',
    abilityName: 'Balanced Drift',
    abilityDesc: 'Crisp launch, predictable air pitch & steady landings.',
    price: 0,
    primaryHex: 0xcf4a16,
    stripeHex: 0xebe3d5,
    trimHex: 0x121519,
    rimHex: 0x3b424a,
    accentHex: 0x22f2e2,
    metalness: 0.72,
    roughness: 0.16,
    clearcoat: 1.0,
    ratings: { speed: 68, armor: 52, grip: 64 },
    wheels: STANDARD_WHEELS,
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
      suspRest: 0.46,
      suspTravel: 0.30,
      springK: 42000,
      damperC: 4800,
      bodyOffsetY: 0.08,
    },
  },
  {
    id: 'cobalt_rally',
    name: 'City Sedan',
    category: 'Normal Car',
    kind: 'sedan',
    modelPath: './assets/models/veh_sedan.glb',
    desc: '4-door touring sedan tuned for forgiving everyday jumps.',
    abilityName: 'Soft Suspension',
    abilityDesc: '35% less landing impact damage & smooth shock absorption.',
    price: 150,
    primaryHex: 0x2b6cb0,
    stripeHex: 0xecf0f5,
    trimHex: 0x1e242b,
    rimHex: 0x9aa4b0,
    accentHex: 0xffd447,
    metalness: 0.52,
    roughness: 0.24,
    clearcoat: 0.9,
    ratings: { speed: 58, armor: 64, grip: 72 },
    wheels: STANDARD_WHEELS,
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
      suspRest: 0.46,
      suspTravel: 0.36,
      springK: 39000,
      damperC: 5400,
      bodyOffsetY: 0,
    },
  },
  {
    id: 'crimson_gt',
    name: 'Hyper Supercar',
    category: 'Sports Car',
    kind: 'supercar',
    modelPath: './assets/models/veh_supercar.glb',
    desc: 'Low-slung V12 wedge exotic with active aero & quad exhaust.',
    abilityName: 'Nitro Overdrive',
    abilityDesc: '+28% top speed & automatic turbo surge off ramps.',
    price: 300,
    primaryHex: 0xc81e2d,
    stripeHex: 0x14171c,
    trimHex: 0x12151a,
    rimHex: 0xd0d6de,
    accentHex: 0x22f2e2,
    metalness: 0.78,
    roughness: 0.14,
    clearcoat: 1.0,
    ratings: { speed: 98, armor: 40, grip: 78 },
    wheels: [
      { name: 'Wheel_FL', x: 1.38, y: -0.22, z: -0.88, radius: 0.35, front: true },
      { name: 'Wheel_FR', x: 1.38, y: -0.22, z: 0.88, radius: 0.35, front: true },
      { name: 'Wheel_RL', x: -1.32, y: -0.22, z: -0.92, radius: 0.37, front: false },
      { name: 'Wheel_RR', x: -1.32, y: -0.22, z: 0.92, radius: 0.37, front: false },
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
      suspTravel: 0.26,
      springK: 48000,
      damperC: 5200,
      bodyOffsetY: 0,
    },
  },
  {
    id: 'volt_supercar',
    name: 'Stunt Bike',
    category: 'Motorcycle',
    kind: 'bike',
    modelPath: './assets/models/veh_bike.glb',
    desc: 'Featherweight 2-wheel sport stunt bike with high-rev exhaust.',
    abilityName: 'Air Glide',
    abilityDesc: 'Ultra-light frame glides +22% farther over massive gaps.',
    price: 500,
    primaryHex: 0xe6b819,
    stripeHex: 0x16191e,
    trimHex: 0x16191e,
    rimHex: 0x3b4048,
    accentHex: 0x22f2e2,
    metalness: 0.58,
    roughness: 0.22,
    clearcoat: 0.95,
    ratings: { speed: 84, armor: 30, grip: 68 },
    wheels: [
      { name: 'Wheel_F', x: 0.98, y: -0.28, z: 0, radius: 0.34, front: true },
      { name: 'Wheel_R', x: -0.98, y: -0.28, z: 0, radius: 0.34, front: false },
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
      suspTravel: 0.32,
      springK: 28000,
      damperC: 3600,
      bodyOffsetY: 0,
    },
  },
  {
    id: 'neon_tuner',
    name: 'Farm Tractor',
    category: 'Heavy Utility',
    kind: 'tractor',
    modelPath: './assets/models/veh_tractor.glb',
    desc: 'Diesel utility tractor with massive lugged rear drive wheels.',
    abilityName: 'Crawler Torque',
    abilityDesc: '+50% hill-climb torque & 2× traction on ice or dirt.',
    price: 650,
    primaryHex: 0x2e8b3c,
    stripeHex: 0xf2c926,
    trimHex: 0x1f2226,
    rimHex: 0xe6b822,
    accentHex: 0xf2c926,
    metalness: 0.32,
    roughness: 0.42,
    clearcoat: 0.55,
    ratings: { speed: 44, armor: 82, grip: 100 },
    wheels: [
      { name: 'Wheel_FL', x: 1.24, y: -0.34, z: -0.78, radius: 0.30, front: true },
      { name: 'Wheel_FR', x: 1.24, y: -0.34, z: 0.78, radius: 0.30, front: true },
      { name: 'Wheel_RL', x: -1.04, y: -0.06, z: -0.96, radius: 0.58, front: false },
      { name: 'Wheel_RR', x: -1.04, y: -0.06, z: 0.96, radius: 0.58, front: false },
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
      bodyOffsetY: 0.08,
    },
  },
  {
    id: 'stunt_taxi',
    name: 'Rescue Ambulance',
    category: 'Emergency',
    kind: 'ambulance',
    modelPath: './assets/models/veh_ambulance.glb',
    desc: 'Armored medical box van with flashing red/blue roof beacons.',
    abilityName: 'Self-Repair Hull',
    abilityDesc: '180 HP armor + passive +8 HP/s hull regeneration & siren.',
    price: 800,
    primaryHex: 0xebeef2,
    stripeHex: 0xd92626,
    trimHex: 0x1b2026,
    rimHex: 0x8a929b,
    accentHex: 0xef4444,
    metalness: 0.28,
    roughness: 0.32,
    clearcoat: 0.85,
    ratings: { speed: 56, armor: 86, grip: 68 },
    wheels: [
      { name: 'Wheel_FL', x: 1.52, y: -0.24, z: -0.92, radius: 0.38, front: true },
      { name: 'Wheel_FR', x: 1.52, y: -0.24, z: 0.92, radius: 0.38, front: true },
      { name: 'Wheel_RL', x: -1.48, y: -0.24, z: -0.92, radius: 0.38, front: false },
      { name: 'Wheel_RR', x: -1.48, y: -0.24, z: 0.92, radius: 0.38, front: false },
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
      bodyOffsetY: 0.06,
      hasSiren: true,
    },
  },
  {
    id: 'monster_truck',
    name: 'Titan Monster',
    category: 'Monster Truck',
    kind: 'monster',
    modelPath: './assets/models/veh_monster.glb',
    desc: 'Lifted pickup crusher towering on massive 0.66m knobby tires.',
    abilityName: 'Heavy Crusher',
    abilityDesc: '260 HP armor, smashes obstacles effortlessly & 2× crash bonus.',
    price: 1000,
    primaryHex: 0x2a303a,
    stripeHex: 0xf09a00,
    trimHex: 0x262a31,
    rimHex: 0xe0a11b,
    accentHex: 0xf09a00,
    metalness: 0.48,
    roughness: 0.28,
    clearcoat: 0.8,
    ratings: { speed: 62, armor: 100, grip: 92 },
    wheels: [
      { name: 'Wheel_FL', x: 1.48, y: -0.34, z: -1.22, radius: 0.66, front: true },
      { name: 'Wheel_FR', x: 1.48, y: -0.34, z: 1.22, radius: 0.66, front: true },
      { name: 'Wheel_RL', x: -1.48, y: -0.34, z: -1.22, radius: 0.66, front: false },
      { name: 'Wheel_RR', x: -1.48, y: -0.34, z: 1.22, radius: 0.66, front: false },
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
