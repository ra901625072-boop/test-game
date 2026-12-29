export type GraphicsQuality = 'ultra' | 'high' | 'medium' | 'low';
export type QualityMode = 'auto' | GraphicsQuality;

export interface LevelProgress {
  cleared: boolean;
  stars: number;
  bestScore: number;
  bestTime: number;
  bestDistance: number;
}

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
}

export interface SaveData {
  version: number;
  coins: number;
  unlockedSkins: string[];
  equippedSkin: string;
  vehiclePaints: Record<string, number>;
  levels: Record<string, LevelProgress>;
  quality: GraphicsQuality;
  qualityMode: QualityMode;
  audio: AudioSettings;
  haptics: boolean;
  onboardingSeen: boolean;
}

const STORAGE_KEY = 'sketch_wreck_stunt_lab_save_v1';

export function createDefaultSave(): SaveData {
  const isMob =
    typeof window !== 'undefined' &&
    ((window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false) ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
  return {
    version: 1,
    coins: 0,
    unlockedSkins: ['blaze_muscle'],
    equippedSkin: 'blaze_muscle',
    vehiclePaints: {},
    levels: {},
    quality: isMob ? 'medium' : 'high',
    qualityMode: 'auto',
    audio: { master: 0.8, music: 0.45, sfx: 0.85, muted: false },
    haptics: true,
    onboardingSeen: false,
  };
}

export class SaveStore {
  public data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultSave();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      // Migrate older saves seamlessly to YouTube-style 'auto' mode so phones never stay stuck on old 'high'
      const validMode: QualityMode =
        parsed.qualityMode === 'auto' ||
        parsed.qualityMode === 'low' ||
        parsed.qualityMode === 'medium' ||
        parsed.qualityMode === 'high' ||
        parsed.qualityMode === 'ultra'
          ? parsed.qualityMode
          : 'auto';
      return {
        ...createDefaultSave(),
        ...parsed,
        qualityMode: validMode,
        audio: { ...createDefaultSave().audio, ...(parsed.audio ?? {}) },
        levels: parsed.levels ?? {},
        vehiclePaints: parsed.vehiclePaints && typeof parsed.vehiclePaints === 'object' ? parsed.vehiclePaints : {},
        unlockedSkins: Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
          ? parsed.unlockedSkins
          : ['blaze_muscle'],
      };
    } catch {
      return createDefaultSave();
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  getLevelProgress(levelId: string): LevelProgress {
    return this.data.levels[levelId] ?? {
      cleared: false,
      stars: 0,
      bestScore: 0,
      bestTime: 0,
      bestDistance: 0,
    };
  }

  recordLevelClear(
    levelId: string,
    stars: number,
    score: number,
    timeSec: number,
    distanceMeters: number,
    baseBonusCoins: number,
  ): number {
    const prev = this.getLevelProgress(levelId);
    const newlyEarnedStars = Math.max(0, stars - prev.stars);
    const coinsToAdd = prev.cleared
      ? newlyEarnedStars * 25 + Math.floor(baseBonusCoins * 0.4)
      : baseBonusCoins;

    this.data.coins += coinsToAdd;
    this.data.levels[levelId] = {
      cleared: true,
      stars: Math.max(prev.stars, stars),
      bestScore: Math.max(prev.bestScore, score),
      bestTime: prev.bestTime === 0 ? timeSec : Math.min(prev.bestTime, timeSec),
      bestDistance: Math.max(prev.bestDistance, distanceMeters),
    };
    this.save();
    return coinsToAdd;
  }

  isLevelUnlocked(levelNumber: number, orderedIds: string[]): boolean {
    if (levelNumber <= 1) return true;
    const prevId = orderedIds[levelNumber - 2];
    if (!prevId) return true;
    return this.getLevelProgress(prevId).cleared || levelNumber <= 5; // Pack 1 + L05 open early for discovery!
  }

  totalStars(): number {
    let sum = 0;
    for (const lp of Object.values(this.data.levels)) sum += lp.stars;
    return sum;
  }

  totalCleared(): number {
    let count = 0;
    for (const lp of Object.values(this.data.levels)) {
      if (lp.cleared) count++;
    }
    return count;
  }

  unlockSkin(id: string, price: number): boolean {
    if (this.data.unlockedSkins.includes(id)) {
      this.data.equippedSkin = id;
      this.save();
      return true;
    }
    if (this.data.coins < price) return false;
    this.data.coins -= price;
    this.data.unlockedSkins.push(id);
    this.data.equippedSkin = id;
    this.save();
    return true;
  }

  equipSkin(id: string): void {
    if (!this.data.unlockedSkins.includes(id)) return;
    this.data.equippedSkin = id;
    this.save();
  }

  getVehiclePaint(id: string): number | null {
    const val = this.data.vehiclePaints[id];
    return typeof val === 'number' ? val : null;
  }

  setVehiclePaint(id: string, hex: number): void {
    this.data.vehiclePaints[id] = hex;
    this.save();
  }

  resetAll(): void {
    this.data = createDefaultSave();
    this.save();
  }
}
