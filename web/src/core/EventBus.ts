export type GamePhase = 'title' | 'draw' | 'run' | 'paused' | 'result';
export type DrawTool = 'ramp' | 'bridge' | 'boost';
export type BiomeId =
  | 'rainforest'
  | 'hot_desert'
  | 'canyon_day'
  | 'canyon_sunset'
  | 'industrial'
  | 'frozen'
  | 'canyon_dusk';
export type FailReason = 'wrecked' | 'oob' | 'stuck' | 'spikes' | 'explosion' | 'timeout';

export interface DrawValidationState {
  valid: boolean;
  reason: '' | 'NO_ANCHOR' | 'TOO_SHORT' | 'TOO_STEEP' | 'OVER_BUDGET' | 'NEED_END_ANCHOR' | 'BELOW_FLOOR';
  lengthMeters: number;
  budgetMeters: number;
  hasStroke: boolean;
}

export interface RunTelemetry {
  speedKmh: number;
  integrityPct: number;
  starsCollected: number;
  coinsCollected: number;
  crashBonus: number;
  timerSec: number;
  distanceMeters: number;
}

export interface ResultSummary {
  cleared: boolean;
  failReason?: FailReason;
  stars: number;
  coinsEarned: number;
  crashBonus: number;
  distanceMeters: number;
  timeSec: number;
  score: number;
  integrityPct: number;
}

export interface GameEvents {
  phaseChange: GamePhase;
  toolChange: DrawTool;
  validationChange: DrawValidationState;
  telemetryUpdate: RunTelemetry;
  resultReady: ResultSummary;
  levelChange: string;
  impact: { intensity: number; worldPos: { x: number; y: number; z: number }; heavy: boolean };
  explosion: { worldPos: { x: number; y: number; z: number }; radius: number };
  coinCollect: { count: number };
  starCollect: { count: number };
  toast: string;
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Handler<unknown>>>();

  on<K extends keyof GameEvents>(event: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Handler<unknown>);
    return () => set!.delete(handler as Handler<unknown>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const h of set) {
      (h as Handler<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
