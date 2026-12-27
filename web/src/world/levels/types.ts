import type { BiomeId, DrawTool } from '../../core/EventBus.ts';
import type { SurfaceId } from '../../physics/SurfaceMaterials.ts';

export type AnchorRole = 'start' | 'bridgeA' | 'bridgeB' | 'end' | 'any';

export interface AnchorDef {
  id: string;
  role: AnchorRole;
  x: number;
  y: number;
  snapRadius?: number;
}

export interface DeckDef {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness?: number;
  width?: number;
  surface: SurfaceId;
  hasWalls?: boolean;
  /** Optional pier bottom Y so support columns always ground cleanly. */
  groundY?: number;
  isBoostPad?: boolean;
}

export type PropKind =
  | 'crate'
  | 'drum'
  | 'barrier'
  | 'cone'
  | 'spikes'
  | 'coin'
  | 'star'
  | 'ring'
  | 'wrecking_ball'
  | 'glass';

export interface PropPlacement {
  id: string;
  kind: PropKind;
  x: number;
  y: number;
  z?: number;
  scale?: number;
}

export interface LevelDefinition {
  id: string;
  pack: number;
  number: number;
  title: string;
  biome: BiomeId;
  allowedTools: DrawTool[];
  inkBudgetMeters: number;
  launchSpeedMps: number;
  gravityScale?: number;
  killY: number;
  groundY: number;
  spawn: { x: number; y: number };
  finishX: number;
  finishY: number;
  drawBounds: { minX: number; maxX: number; minY: number; maxY: number };
  anchors: AnchorDef[];
  decks: DeckDef[];
  props: PropPlacement[];
  hintArc?: Array<{ x: number; y: number }>;
  demoCrashTarget?: number;
  /** 1..10 progressive difficulty tier inside its environment. */
  difficulty?: number;
  difficultyLabel?: string;
  environmentId?: string;
}
