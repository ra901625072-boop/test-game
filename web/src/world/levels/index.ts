import type { LevelDefinition } from './types.ts';
import { ENV_01_RAINFOREST } from './env01_rainforest.ts';
import { ENV_02_DESERT } from './env02_desert.ts';
import {
  ENV_03_ALPINE,
  ENV_04_SAVANNA,
  ENV_05_TAIGA,
  ENV_06_WETLAND,
  ENV_07_MANGROVE,
} from './env03_07_biomes.ts';

export const PACK_META = [
  { pack: 1, name: 'Tropical Rainforest', biomeLabel: 'Rainforest · Env 01' },
  { pack: 2, name: 'Hot Desert', biomeLabel: 'Hot Desert · Env 02' },
  { pack: 3, name: 'Alpine Mountain', biomeLabel: 'Alpine · Env 03' },
  { pack: 4, name: 'Savanna Grassland', biomeLabel: 'Savanna · Env 04' },
  { pack: 5, name: 'Taiga Boreal Forest', biomeLabel: 'Taiga · Env 05' },
  { pack: 6, name: 'Freshwater Wetland', biomeLabel: 'Wetland · Env 06' },
  { pack: 7, name: 'Mangrove Forest', biomeLabel: 'Mangrove · Env 07' },
] as const;

export const ALL_LEVELS: LevelDefinition[] = [
  ...ENV_01_RAINFOREST,
  ...ENV_02_DESERT,
  ...ENV_03_ALPINE,
  ...ENV_04_SAVANNA,
  ...ENV_05_TAIGA,
  ...ENV_06_WETLAND,
  ...ENV_07_MANGROVE,
];

export const ALL_LEVEL_IDS = ALL_LEVELS.map((l) => l.id);

export function getLevelById(id: string): LevelDefinition {
  return ALL_LEVELS.find((l) => l.id === id) ?? ALL_LEVELS[0];
}
