import type { BiomeId, DrawTool } from '../../core/EventBus.ts';

export type EnvironmentStatus = 'active' | 'approved' | 'queued';

export interface PlannedLevelPreview {
  number: number;
  title: string;
  difficulty: number;
  tools: DrawTool[];
  hook: string;
}

export interface EnvironmentSpec {
  id: string;
  order: number;
  pack: number;
  name: string;
  shortName: string;
  biome: BiomeId;
  status: EnvironmentStatus;
  platesReady?: boolean;
  accentHex: string;
  previewImage: string;
  tagline: string;
  description: string;
  climate: string;
  lightingMood: string;
  surfaceNote: string;
  weatherFX: string;
  plannedLevels: PlannedLevelPreview[];
}

export const ENVIRONMENTS: EnvironmentSpec[] = [
  {
    id: 'env_rainforest',
    order: 1,
    pack: 1,
    name: 'Tropical Rainforest',
    shortName: 'Rainforest',
    biome: 'rainforest',
    status: 'active',
    accentHex: '#34d399',
    previewImage: './assets/ui/environments/01_tropical_rainforest.webp',
    tagline: 'Twin Waterfalls & Monsoon Sunbreaks',
    description:
      'Slick moss-draped steel piers span a deep equatorial canyon fed by cascading twin waterfalls. Golden sunbeams pierce storm clouds through falling rain onto wet concrete and planked timber decks.',
    climate: 'Equatorial · Wet',
    lightingMood: 'Golden Monsoon Break',
    surfaceNote: 'Rain-Slick Concrete & Timber',
    weatherFX: 'Monsoon Rain · Plunge Mist',
    plannedLevels: [
      { number: 1, title: 'Canopy Leap', difficulty: 1, tools: ['ramp'], hook: '14m twin-waterfall jump' },
      { number: 2, title: 'Vine Spire', difficulty: 2, tools: ['ramp'], hook: 'Clear mossy basalt monolith' },
      { number: 3, title: 'Slippery Timber', difficulty: 3, tools: ['ramp'], hook: 'Downhill wet trestle crash' },
      { number: 4, title: 'Double Cascade', difficulty: 4, tools: ['ramp'], hook: 'Two-step river island jump' },
      { number: 5, title: 'Ravine Span', difficulty: 5, tools: ['bridge'], hook: '18m steel truss bridge' },
      { number: 6, title: 'Monsoon Dip', difficulty: 6, tools: ['bridge'], hook: 'Steep drop into oil drums' },
      { number: 7, title: 'Spike Gorge', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Dual-path over spike pit' },
      { number: 8, title: 'Pendulum Falls', difficulty: 8, tools: ['ramp'], hook: 'Swinging wrecking ball arc' },
      { number: 9, title: 'Thunder Surge', difficulty: 9, tools: ['boost', 'bridge'], hook: 'Boosted leap & stunt ring' },
      { number: 10, title: 'Stormbreaker', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Multi-stage monsoon finale' },
    ],
  },
  {
    id: 'env_desert',
    order: 2,
    pack: 2,
    name: 'Hot Desert',
    shortName: 'Desert',
    biome: 'hot_desert',
    status: 'active',
    accentHex: '#f59e0b',
    previewImage: './assets/ui/environments/02_hot_desert.webp',
    tagline: 'Sun-Baked Dunes & Dry Arroyo Cliffs',
    description:
      'Scorching golden sand dunes and layered terracotta mesas frame dusty steel viaducts drifting with dry alkali silt under harsh midday sunlight and billowing sand plumes.',
    climate: 'Arid · Hyper-Dry',
    lightingMood: 'Crisp Midday Heat Haze',
    surfaceNote: 'Sand-Drifted Concrete',
    weatherFX: 'Sand Plumes · Heat Shimmer',
    plannedLevels: [
      { number: 1, title: 'Dune Launch', difficulty: 1, tools: ['ramp'], hook: 'Dry arroyo canyon clear' },
      { number: 2, title: 'Red Butte', difficulty: 2, tools: ['ramp'], hook: 'High sandstone spire jump' },
      { number: 3, title: 'Dust Bowl', difficulty: 3, tools: ['ramp'], hook: 'Crate & barrel demolition' },
      { number: 4, title: 'Mesa Hop', difficulty: 4, tools: ['ramp'], hook: 'Two-mesa stepping gap' },
      { number: 5, title: 'Canyon Truss', difficulty: 5, tools: ['bridge'], hook: 'Long catenary heat span' },
      { number: 6, title: 'Arroyo Drop', difficulty: 6, tools: ['bridge'], hook: 'Drop bridge speed build' },
      { number: 7, title: 'Scorpion Pit', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Split spike canyon route' },
      { number: 8, title: 'Sun Pendulum', difficulty: 8, tools: ['ramp'], hook: 'Wrecking ball ridge run' },
      { number: 9, title: 'Mirage Boost', difficulty: 9, tools: ['boost'], hook: 'Dual ring desert flight' },
      { number: 10, title: 'Duststorm Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Full mesa gauntlet' },
    ],
  },
  {
    id: 'env_alpine',
    order: 3,
    pack: 3,
    name: 'Alpine Mountain',
    shortName: 'Alpine',
    biome: 'alpine',
    status: 'active',
    accentHex: '#7dd3fc',
    previewImage: './assets/ui/environments/03_alpine_mountain.webp',
    tagline: 'Jagged Granite Peaks & Glacial Crevasses',
    description:
      'High-altitude snow-laden rock decks dangle above translucent cobalt glacier walls. Hanging icicles, low-friction packed ice approaches, and sparkling drifting snow reward precision momentum.',
    climate: 'High-Altitude · Glacial',
    lightingMood: 'Crisp Pale-Gold Sun',
    surfaceNote: 'Iced Concrete & Timber',
    weatherFX: 'Snowfall · Ice Crystals',
    plannedLevels: [
      { number: 1, title: 'Crevasse Jump', difficulty: 1, tools: ['ramp'], hook: 'Glacier gap introduction' },
      { number: 2, title: 'Serac Tower', difficulty: 2, tools: ['ramp'], hook: 'Arc over sheer ice wall' },
      { number: 3, title: 'Frost Slide', difficulty: 3, tools: ['ramp'], hook: 'Low-friction downhill deck' },
      { number: 4, title: 'Twin Ridges', difficulty: 4, tools: ['ramp'], hook: 'Ice-shelf double jump' },
      { number: 5, title: 'Glacier Truss', difficulty: 5, tools: ['bridge'], hook: 'Frozen chasm truss bridge' },
      { number: 6, title: 'Ice Catch', difficulty: 6, tools: ['bridge'], hook: 'Momentum rebound bridge' },
      { number: 7, title: 'Icicle Trench', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Ice spikes & alternate arc' },
      { number: 8, title: 'Avalanche Ball', difficulty: 8, tools: ['ramp'], hook: 'Pendulum over deep abyss' },
      { number: 9, title: 'Summit Boost', difficulty: 9, tools: ['boost'], hook: 'Boosted peak-to-peak ring' },
      { number: 10, title: 'Whiteout Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Extreme alpine descent' },
    ],
  },
  {
    id: 'env_savanna',
    order: 4,
    pack: 4,
    name: 'Savanna Grassland',
    shortName: 'Savanna',
    biome: 'savanna',
    status: 'active',
    accentHex: '#d97706',
    previewImage: './assets/ui/environments/04_savanna_grassland.webp',
    tagline: 'Golden Plains & Umbrella Acacias',
    description:
      'Endless wind-swept amber wheatgrass stretches toward a warm late-afternoon horizon dotted with flat-topped acacia trees and distant herds across dusty creekbed crossings.',
    climate: 'Subtropical · Dry',
    lightingMood: 'Warm Golden-Hour Cross',
    surfaceNote: 'Dusty Timber & Earth',
    weatherFX: 'Golden Chaff · Dust Motes',
    plannedLevels: [
      { number: 1, title: 'Creekbed Leap', difficulty: 1, tools: ['ramp'], hook: 'Open savanna jump' },
      { number: 2, title: 'Acacia Clear', difficulty: 2, tools: ['ramp'], hook: 'Elevated ridge obstacle' },
      { number: 3, title: 'Stampede Run', difficulty: 3, tools: ['ramp'], hook: 'Long crate/barrier run' },
      { number: 4, title: 'Kopje Step', difficulty: 4, tools: ['ramp'], hook: 'Rocky outcrop double step' },
      { number: 5, title: 'Dry Crossing', difficulty: 5, tools: ['bridge'], hook: 'Wide timber-steel span' },
      { number: 6, title: 'Sienna Dip', difficulty: 6, tools: ['bridge'], hook: 'Fast dip into drums' },
      { number: 7, title: 'Thorny Ditch', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Two-path spike ravine' },
      { number: 8, title: 'Timber Swing', difficulty: 8, tools: ['ramp'], hook: 'High-speed ball clear' },
      { number: 9, title: 'Horizon Turbo', difficulty: 9, tools: ['boost'], hook: 'Long flatland ring jump' },
      { number: 10, title: 'Serengeti Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Endless plains gauntlet' },
    ],
  },
  {
    id: 'env_taiga',
    order: 5,
    pack: 5,
    name: 'Taiga Boreal Forest',
    shortName: 'Taiga',
    biome: 'taiga',
    status: 'active',
    accentHex: '#64748b',
    previewImage: './assets/ui/environments/05_taiga_boreal_forest.webp',
    tagline: 'Misty Spruce Ridges & Cold Rapids',
    description:
      'Dense dark evergreen spruce and Scots pine walls tower over a rushing slate-blue river laced with frost. Silver-blue northern overcast light makes the orange car and crimson beacons pop sharply.',
    climate: 'Sub-Arctic · Damp',
    lightingMood: 'Cool Silver Overcast',
    surfaceNote: 'Damp Timber & Granite',
    weatherFX: 'Cold Valley Fog · Steam',
    plannedLevels: [
      { number: 1, title: 'Rapids Jump', difficulty: 1, tools: ['ramp'], hook: 'Cold river launch' },
      { number: 2, title: 'Pine Rock', difficulty: 2, tools: ['ramp'], hook: 'Granite boulder vault' },
      { number: 3, title: 'Logging Mill', difficulty: 3, tools: ['ramp'], hook: 'Damp plank demolition' },
      { number: 4, title: 'Forked Creek', difficulty: 4, tools: ['ramp'], hook: 'Mid-river timber island' },
      { number: 5, title: 'Timber Span', difficulty: 5, tools: ['bridge'], hook: 'Overcast ravine bridge' },
      { number: 6, title: 'Mist Plunge', difficulty: 6, tools: ['bridge'], hook: 'Foggy drop-angle span' },
      { number: 7, title: 'Sawmill Pit', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Spike pit route choice' },
      { number: 8, title: 'Iron Pendulum', difficulty: 8, tools: ['ramp'], hook: 'Timber-yard ball swing' },
      { number: 9, title: 'Boreal Surge', difficulty: 9, tools: ['boost'], hook: 'Boost through misty ring' },
      { number: 10, title: 'Northern Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Full taiga river run' },
    ],
  },
  {
    id: 'env_wetland',
    order: 6,
    pack: 6,
    name: 'Freshwater Wetland',
    shortName: 'Wetland',
    biome: 'wetland',
    status: 'active',
    accentHex: '#84cc16',
    previewImage: './assets/ui/environments/06_freshwater_wetland.webp',
    tagline: 'Cypress Swamps & Mirror Peatlands',
    description:
      'Waterlogged timber levees wade through glassy tea-stained delta pools packed with cattails, lily pads, duckweed, and gnarled bald cypress trees draped in silvery Spanish moss.',
    climate: 'Humid · Flooded',
    lightingMood: 'Pearl-Gold Morning Mist',
    surfaceNote: 'Mud-Slick Dock Timber',
    weatherFX: 'Dense Marsh Fog · Splash',
    plannedLevels: [
      { number: 1, title: 'Bayou Hop', difficulty: 1, tools: ['ramp'], hook: 'Still marsh channel jump' },
      { number: 2, title: 'Cypress Stump', difficulty: 2, tools: ['ramp'], hook: 'Clear mossy snag mound' },
      { number: 3, title: 'Levee Crash', difficulty: 3, tools: ['ramp'], hook: 'Soggy dock crate smash' },
      { number: 4, title: 'Reed Islands', difficulty: 4, tools: ['ramp'], hook: 'Marsh piling double hop' },
      { number: 5, title: 'Delta Span', difficulty: 5, tools: ['bridge'], hook: 'Peatland truss bridge' },
      { number: 6, title: 'Sunken Dip', difficulty: 6, tools: ['bridge'], hook: 'Low swamp catch bridge' },
      { number: 7, title: 'Brine Spikes', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Half-sunk spike channel' },
      { number: 8, title: 'Dock Crane', difficulty: 8, tools: ['ramp'], hook: 'Swinging levee wreckball' },
      { number: 9, title: 'Fog Turbo', difficulty: 9, tools: ['boost'], hook: 'Blind mist ring launch' },
      { number: 10, title: 'Delta Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Full wetland gauntlet' },
    ],
  },
  {
    id: 'env_mangrove',
    order: 7,
    pack: 7,
    name: 'Mangrove Forest',
    shortName: 'Mangrove',
    biome: 'mangrove',
    status: 'active',
    accentHex: '#14b8a6',
    previewImage: './assets/ui/environments/07_mangrove_forest.webp',
    tagline: 'Coastal Tidal Stilt-Root Lagoon',
    description:
      'Crystal-clear emerald-teal shallows weave through dramatic knotted webs of arched mangrove prop roots. Barnacle-crusted tidal piers launch over sunlit golden sandbars toward the open sea.',
    climate: 'Coastal Tropical · Tidal',
    lightingMood: 'Bright Sea-Breeze Sun',
    surfaceNote: 'Salt-Bleached Timber',
    weatherFX: 'Salt Spray · Rippling Sand',
    plannedLevels: [
      { number: 1, title: 'Lagoon Clear', difficulty: 1, tools: ['ramp'], hook: 'Shallow tidal inlet jump' },
      { number: 2, title: 'Root Arch', difficulty: 2, tools: ['ramp'], hook: 'High arc over prop roots' },
      { number: 3, title: 'Pier Smash', difficulty: 3, tools: ['ramp'], hook: 'Salt-dock demolition run' },
      { number: 4, title: 'Sandbar Step', difficulty: 4, tools: ['ramp'], hook: 'Two-inlet sandbar hop' },
      { number: 5, title: 'Tidal Truss', difficulty: 5, tools: ['bridge'], hook: 'Barnacle pier span' },
      { number: 6, title: 'Ebb Tide Dip', difficulty: 6, tools: ['bridge'], hook: 'Fast sloping coastal span' },
      { number: 7, title: 'Reef Spikes', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Dual-path hazard bay' },
      { number: 8, title: 'Buoy Swing', difficulty: 8, tools: ['ramp'], hook: 'Swinging harbor ball' },
      { number: 9, title: 'Riptide Boost', difficulty: 9, tools: ['boost'], hook: 'Boosted island ring jump' },
      { number: 10, title: 'Atoll Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Coastal stunt climax' },
    ],
  },
  {
    id: 'env_volcanic',
    order: 8,
    pack: 8,
    name: 'Volcanic Geothermal',
    shortName: 'Volcanic',
    biome: 'volcanic',
    status: 'queued',
    platesReady: false,
    accentHex: '#ef4444',
    previewImage: './assets/ui/environments/08_volcanic_geothermal.webp',
    tagline: 'Molten Lava Rift & Boiling Geyser',
    description:
      'Charred hexagonal basalt cliffs frame a split geothermal abyss where glowing orange lava rivers meet sulfur-rimmed turquoise hot springs and an erupting superheated white steam geyser.',
    climate: 'Active Caldera · Extreme',
    lightingMood: 'Twilight Magma Underglow',
    surfaceNote: 'Scorched Heat-Shield Steel',
    weatherFX: 'Embers · Steam Geyser',
    plannedLevels: [
      { number: 1, title: 'Magma Leap', difficulty: 1, tools: ['ramp'], hook: 'Lava & geyser chasm jump' },
      { number: 2, title: 'Basalt Spire', difficulty: 2, tools: ['ramp'], hook: 'High hexagonal column arc' },
      { number: 3, title: 'Blast Barrier', difficulty: 3, tools: ['ramp'], hook: 'Explosive drum detonation' },
      { number: 4, title: 'Sulfur Step', difficulty: 4, tools: ['ramp'], hook: 'Hot-spring island hop' },
      { number: 5, title: 'Obsidian Span', difficulty: 5, tools: ['bridge'], hook: 'Tension bridge over magma' },
      { number: 6, title: 'Caldera Drop', difficulty: 6, tools: ['bridge'], hook: 'Steep lava-rim dive' },
      { number: 7, title: 'Ash Spike Pit', difficulty: 7, tools: ['bridge', 'ramp'], hook: 'Risky molten shortcut' },
      { number: 8, title: 'Cinder Ball', difficulty: 8, tools: ['ramp'], hook: 'Swinging scorched ball' },
      { number: 9, title: 'Geyser Turbo', difficulty: 9, tools: ['boost'], hook: 'Boost through fiery ring' },
      { number: 10, title: 'Eruption Finale', difficulty: 10, tools: ['ramp', 'boost'], hook: 'Ultimate volcanic climax' },
    ],
  },
];

export function getEnvironmentById(id: string): EnvironmentSpec {
  return ENVIRONMENTS.find((e) => e.id === id) ?? ENVIRONMENTS[0];
}
