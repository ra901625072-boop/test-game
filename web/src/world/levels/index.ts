import type { LevelDefinition } from './types.ts';
import { ENV_01_RAINFOREST } from './env01_rainforest.ts';
import { ENV_02_DESERT } from './env02_desert.ts';

export const PACK_META = [
  { pack: 1, name: 'Tropical Rainforest', biomeLabel: 'Rainforest · Env 01' },
  { pack: 2, name: 'Hot Desert', biomeLabel: 'Hot Desert · Env 02' },
] as const;

export const ALL_LEVELS: LevelDefinition[] = [
  ...ENV_01_RAINFOREST,
  ...ENV_02_DESERT,
];

export const ALL_LEVEL_IDS = ALL_LEVELS.map((l) => l.id);

export function getLevelById(id: string): LevelDefinition {
  return ALL_LEVELS.find((l) => l.id === id) ?? ALL_LEVELS[0];
}
