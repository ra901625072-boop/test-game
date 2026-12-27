import type { DrawTool } from '../core/EventBus.ts';

export type SurfaceId =
  | 'asphalt'
  | 'dirt'
  | 'wet_steel'
  | 'timber'
  | 'ice'
  | 'boost';

export interface SurfaceSpec {
  id: SurfaceId;
  staticFriction: number;
  dynamicFriction: number;
  restitution: number;
  gripScale: number;
  dragScale: number;
  boostAccel: number;
  maxSpeedMps: number;
  colorHex: number;
}

export const SURFACE_SPECS: Record<SurfaceId, SurfaceSpec> = {
  asphalt: {
    id: 'asphalt',
    staticFriction: 0.85,
    dynamicFriction: 0.75,
    restitution: 0.0,
    gripScale: 1.0,
    dragScale: 1.0,
    boostAccel: 0,
    maxSpeedMps: 36,
    colorHex: 0x3a404a,
  },
  dirt: {
    id: 'dirt',
    staticFriction: 0.68,
    dynamicFriction: 0.58,
    restitution: 0.02,
    gripScale: 0.86,
    dragScale: 1.08,
    boostAccel: 0,
    maxSpeedMps: 34,
    colorHex: 0x8d5b3e,
  },
  wet_steel: {
    id: 'wet_steel',
    staticFriction: 0.55,
    dynamicFriction: 0.45,
    restitution: 0.0,
    gripScale: 0.78,
    dragScale: 0.96,
    boostAccel: 0,
    maxSpeedMps: 38,
    colorHex: 0x45525a,
  },
  timber: {
    id: 'timber',
    staticFriction: 0.72,
    dynamicFriction: 0.62,
    restitution: 0.02,
    gripScale: 0.9,
    dragScale: 1.02,
    boostAccel: 0,
    maxSpeedMps: 35,
    colorHex: 0x7b5637,
  },
  ice: {
    id: 'ice',
    staticFriction: 0.04,
    dynamicFriction: 0.02,
    restitution: 0.0,
    gripScale: 0.22,
    dragScale: 0.15,
    boostAccel: 0,
    maxSpeedMps: 45,
    colorHex: 0x82c4e0,
  },
  boost: {
    id: 'boost',
    staticFriction: 0.25,
    dynamicFriction: 0.2,
    restitution: 0.0,
    gripScale: 1.0,
    dragScale: 0.25,
    boostAccel: 28,
    maxSpeedMps: 48,
    colorHex: 0x0ec5dc,
  },
};

export function toolToSurface(tool: DrawTool): SurfaceId {
  if (tool === 'boost') return 'boost';
  if (tool === 'bridge') return 'wet_steel';
  return 'asphalt';
}
