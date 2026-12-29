import type { DrawTool, EventBus, GamePhase, ResultSummary } from '../core/EventBus.ts';
import type { AudioEngine } from '../core/AudioEngine.ts';
import { CAR_SKINS, type VehicleKind } from '../core/CarSkins.ts';
import type { QualityMode, SaveStore } from '../core/SaveStore.ts';
import type { Engine } from '../core/Engine.ts';
import type { GameLoop } from '../gameplay/GameLoop.ts';
import type { GarageCamPreset, GarageScene } from '../world/GarageScene.ts';
import { ALL_LEVELS, PACK_META } from '../world/levels/index.ts';
import { ENVIRONMENTS, type EnvironmentSpec } from '../world/environments/registry.ts';

const ICO = {
  play: '<svg class="svg-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  grid: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>',
  car: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 14l2-5h10l2 5M3 14h18v4H3zM7 18a1.5 1.5 0 100 3 1.5 1.5 0 000-3zm10 0a1.5 1.5 0 100 3 1.5 1.5 0 000-3z"/></svg>',
  gear: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M4.9 4.9l2.1 2.1m10 10l2.1 2.1M2 12h3m14 0h3M4.9 19.1L7 17m10-10l2.1-2.1"/></svg>',
  pause: '<svg class="svg-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>',
  retry: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 103-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  trash: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  star: '<svg class="svg-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l7.1-1.01z"/></svg>',
  coin: '<svg class="svg-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l8.66 5v10L12 22l-8.66-5V7L12 2z"/></svg>',
  flag: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 3v18M5 4h12l-2 4 2 4H5"/></svg>',
  back: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M19 12H5m7-7l-7 7 7 7"/></svg>',
  close: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chevL: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  chevR: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
  volOn: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14"/></svg>',
  volOff: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>',
} as const;

const BIOME_ACCENTS: Record<number, string> = {
  1: '#34d399', // Tropical Rainforest
  2: '#f59e0b', // Hot Desert
  3: '#7dd3fc', // Alpine Mountain
  4: '#d97706', // Savanna Grassland
  5: '#64748b', // Taiga Boreal Forest
  6: '#84cc16', // Freshwater Wetland
  7: '#14b8a6', // Mangrove Forest
  8: '#ef4444', // Volcanic Geothermal
};

const renderStarSvgs = (count: number, total = 3): string =>
  Array.from({ length: total }, (_, i) => {
    const filled = i < count;
    return `<svg class="star-svg ${filled ? 'filled' : 'empty'}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l7.1-1.01z"/></svg>`;
  }).join('');

const hexToCss = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

const VEHICLE_SILHOUETTES: Record<VehicleKind, string> = {
  coupe: '<svg class="veh-sil" viewBox="0 0 64 26" fill="currentColor" aria-hidden="true"><path d="M5 17l3-6h11l7-5h17l8 5 7 2c2 .6 2.5 2 2.5 4v2H54a5 5 0 00-10 0H21a5 5 0 00-10 0H5v-2z"/><circle cx="16" cy="19.5" r="3.6" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="49" cy="19.5" r="3.6" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>',
  sedan: '<svg class="veh-sil" viewBox="0 0 64 26" fill="currentColor" aria-hidden="true"><path d="M4 17l2.5-5.5h10l7-5.5h18l7.5 5.5H57l3 3v4.5h-6a5 5 0 00-10 0H21a5 5 0 00-10 0H4V17z"/><circle cx="16" cy="19.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="49" cy="19.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>',
  supercar: '<svg class="veh-sil" viewBox="0 0 64 26" fill="currentColor" aria-hidden="true"><path d="M3 18l3-5 10-1 9-5h16l7 4 10 1 3 3v4h-6.5a5 5 0 00-10 0H21a5 5 0 00-10 0H3v-1z"/><path d="M4 11h7l-1-3H5z"/><circle cx="16" cy="19.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="49.5" cy="19.5" r="3.7" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>',
  bike: '<svg class="veh-sil" viewBox="0 0 64 26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="16" cy="18.5" r="5"/><circle cx="48" cy="18.5" r="5"/><path d="M16 18.5l8-7h12l7-4 5 11M22 11.5l-4-3h-5M36 11.5l4-5h4M24 18.5h12" fill="none"/></svg>',
  tractor: '<svg class="veh-sil" viewBox="0 0 64 26" fill="currentColor" aria-hidden="true"><path d="M8 15V4h18v11h14l2-6h2v6h10l3 4v1H51a4.5 4.5 0 00-9 0H28a7.5 7.5 0 00-15 0H8v-5z"/><circle cx="20.5" cy="17.5" r="6.2" fill="none" stroke="currentColor" stroke-width="2.3"/><circle cx="46.5" cy="19.5" r="3.8" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>',
  ambulance: '<svg class="veh-sil" viewBox="0 0 64 26" fill="currentColor" aria-hidden="true"><path d="M4 6h33v13h-3.5a4.5 4.5 0 00-9 0H20a4.5 4.5 0 00-9 0H4V6zm34 3h10l7 5v5h-4a4.5 4.5 0 00-9 0h-4V9z"/><path d="M40 5h7v2.5h-7z"/><circle cx="15.5" cy="19.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="46.5" cy="19.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>',
  monster: '<svg class="veh-sil" viewBox="0 0 64 26" fill="currentColor" aria-hidden="true"><path d="M10 11l3-6h24l5 5h12l2 4H10v-3z"/><circle cx="18" cy="18.2" r="5.8" fill="none" stroke="currentColor" stroke-width="2.8"/><circle cx="46" cy="18.2" r="5.8" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M18 12.5V11m28 1.5V11" stroke="currentColor" stroke-width="2.2"/></svg>',
};

const ICO_LOCK = '<svg class="veh-badge-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>';
const ICO_CHECK = '<svg class="veh-badge-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
const ICO_BOLT = '<svg class="svg-ico" style="width:11px;height:11px;" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/></svg>';

type OverlayMode = 'none' | 'environments' | 'levels' | 'pause' | 'garage' | 'settings';

export class UIManager {
  private overlay: OverlayMode = 'none';
  private activePack = 1;
  private selectedEnvId = ENVIRONMENTS[0].id;
  private garageIndex = 0;
  private toastTimer = 0;
  private resetConfirmTimer = 0;
  private resetArmed = false;
  private el = new Map<string, HTMLElement>();
  private lastSpeedKmh = -1;
  private lastIntegrityPct = -1;
  private lastStars = -1;
  private lastCoins = -1;
  private lastTimerStr = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly bus: EventBus,
    private readonly loop: GameLoop,
    private readonly engine: Engine,
    private readonly garage: GarageScene,
    private readonly save: SaveStore,
    private readonly audio: AudioEngine,
  ) {
    this.garageIndex = Math.max(0, CAR_SKINS.findIndex((s) => s.id === this.save.data.equippedSkin));
    this.buildDOM();
    this.bindEvents();
    this.refreshWallet();
    this.syncMuteUI();
  }

  private q(id: string): HTMLElement {
    let found = this.el.get(id);
    if (!found) {
      found = this.root.querySelector<HTMLElement>(`#${id}`)!;
      this.el.set(id, found);
    }
    return found;
  }

  public hasOpenOverlay(): boolean {
    return this.overlay !== 'none';
  }

  public playFromTitle(): void {
    const target = this.getRecommendedLevel();
    this.startLevel(target.id);
  }

  public stepGarage(dir: -1 | 1): void {
    this.garageIndex = (this.garageIndex + dir + CAR_SKINS.length) % CAR_SKINS.length;
    this.audio.playClick();
    this.refreshGarage();
  }

  public selectGarageIndex(idx: number): void {
    this.garageIndex = ((idx % CAR_SKINS.length) + CAR_SKINS.length) % CAR_SKINS.length;
    this.refreshGarage();
  }

  public handleEscape(): void {
    if (this.overlay === 'settings') {
      this.setOverlay(this.loop.getPhase() === 'paused' ? 'pause' : 'none');
    } else if (this.overlay === 'environments' || this.overlay === 'levels') {
      this.setOverlay('none');
    } else if (this.overlay === 'garage') {
      this.closeGarage();
    } else if (this.overlay === 'pause') {
      this.resumeFromPause();
    } else if (this.loop.getPhase() === 'draw' || this.loop.getPhase() === 'run') {
      this.openPause();
    }
  }

  private getRecommendedLevel() {
    const nextUncleared = ALL_LEVELS.find((l) => !this.save.getLevelProgress(l.id).cleared);
    return nextUncleared ?? this.loop.getCurrentLevel() ?? ALL_LEVELS[0];
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div class="cinema-bar" id="cinema-bar-top"></div>
      <div class="cinema-bar" id="cinema-bar-bot"></div>

      <!-- TITLE / LANDING PAGE -->
      <section class="title-screen" id="scr-title" aria-label="Main Menu">
        <header class="title-top">
          <div class="title-stats-row">
            <span class="title-stat-item stat-gold" id="wallet-stars" title="Total Stars">${ICO.star}<span>0/${ALL_LEVELS.length * 3}</span></span>
            <span class="stat-sep" aria-hidden="true"></span>
            <span class="title-stat-item stat-gold" id="wallet-coins" title="Coins">${ICO.coin}<span>0</span></span>
            <span class="stat-sep" aria-hidden="true"></span>
            <span class="title-stat-item" id="wallet-cleared" title="Levels Cleared">${ICO.flag}<span>0/${ALL_LEVELS.length}</span></span>
          </div>
          <div class="title-top-actions">
            <button class="title-top-btn" id="btn-title-mute" aria-label="Toggle mute" title="Mute / Unmute">${ICO.volOn}</button>
            <button class="title-top-btn" id="btn-title-settings">${ICO.gear}<span>Settings</span></button>
          </div>
        </header>

        <main class="title-hero">
          <div class="brand-block">
            <div class="brand-eyebrow"><span class="eyebrow-tick" aria-hidden="true"></span><span>Edition 01 &mdash; Physics Sandbox</span></div>
            <h1 class="brand-title">SKETCH <span class="amp">&amp;</span> WRECK<span class="brand-sub-title">STUNT LAB</span></h1>
            <p class="brand-desc">Draw steel ramps, bridges, and boost pads. Launch hard, smash through, stick the landing.</p>

            <nav class="title-actions" aria-label="Primary actions">
              <button class="btn btn-primary btn-play-main" id="btn-play">${ICO.play}<span id="btn-play-label">Play</span></button>
              <button class="btn btn-secondary" id="btn-environments">${ICO.grid}<span>Environments</span></button>
              <button class="btn btn-secondary" id="btn-levels">Levels</button>
              <button class="btn btn-secondary" id="btn-garage">Garage</button>
            </nav>
          </div>
        </main>

        <footer class="title-footer">
          <nav class="chapter-strip chapter-strip-envs" aria-label="Browse environments">
            ${ENVIRONMENTS.map((env) => `<button class="chapter-link ${env.status === 'active' ? 'is-live' : ''}" data-env="${env.id}"><span class="num">${String(env.order).padStart(2, '0')}</span><span>${env.shortName}</span></button>`).join('')}
          </nav>
          <div class="key-hints">
            <span class="key-hint"><kbd class="kbd">SPACE</kbd><span>Launch</span></span>
            <span class="key-hint"><kbd class="kbd">R</kbd><span>Retry</span></span>
            <span class="key-hint"><kbd class="kbd">V</kbd><span>Camera</span></span>
            <span class="key-hint"><kbd class="kbd">ESC</kbd><span>Menu</span></span>
          </div>
        </footer>
      </section>

      <!-- GAMEPLAY HUD -->
      <div class="hidden" id="scr-hud">
        <div class="top-bar">
          <div class="hud-panel level-badge">
            <button class="btn btn-sm btn-icon" id="btn-pause" aria-label="Pause" title="Pause">${ICO.pause}</button>
            <div>
              <div class="level-tag" id="hud-level-tag">L01 · CANYON</div>
              <div class="level-title" id="hud-level-title">First Jump</div>
            </div>
          </div>

          <div class="hud-panel tool-bar" id="hud-tool-bar">
            <div class="tool-pills" id="hud-tool-pills"></div>
            <div class="ink-meter">
              <div class="ink-label"><span>INK</span><span id="hud-ink-text" class="tabular">0.0 / 20m</span></div>
              <div class="ink-track"><div class="ink-fill" id="hud-ink-fill"></div></div>
            </div>
            <span class="status-chip" id="hud-status-chip">DRAW</span>
          </div>

          <div class="hud-panel stats-bar">
            <span class="metric-chip stat-gold" id="hud-stars">${ICO.star}<span id="hud-stars-val">0/3</span></span>
            <span class="metric-chip stat-gold" id="hud-coins">${ICO.coin}<span id="hud-coins-val">0</span></span>
            <span id="hud-timer">0.0s</span>
          </div>
        </div>

        <div class="hud-panel bottom-left hidden" id="hud-telemetry">
          <div class="speed-gauge-wrap">
            <svg class="speed-gauge-svg" viewBox="0 0 96 54" aria-hidden="true">
              <path d="M 10 48 A 38 38 0 0 1 86 48" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="5" stroke-linecap="round"/>
              <path id="hud-speed-arc" d="M 10 48 A 38 38 0 0 1 86 48" fill="none" stroke="#f09a00" stroke-width="5" stroke-linecap="round" stroke-dasharray="119.4" stroke-dashoffset="119.4"/>
            </svg>
            <div class="speed-gauge-value">
              <span class="speed-num tabular" id="hud-speed">0</span>
              <span class="speed-unit">KM/H</span>
            </div>
          </div>
          <div class="integrity-wrap">
            <div class="ink-label"><span>HULL</span><span id="hud-integrity-text" class="tabular">100%</span></div>
            <div class="ink-track"><div class="ink-fill" id="hud-integrity-fill" style="width:100%;background:#2ecc8f;"></div></div>
          </div>
        </div>

        <div class="bottom-right">
          <button class="btn btn-sm hud-panel" id="btn-cam-mode" title="Switch camera (V)">CAM: CINEMA</button>
          <button class="btn" id="btn-clear">${ICO.trash}<span>Clear</span></button>
          <button class="btn btn-go" id="btn-go" disabled>${ICO.play}<span>GO</span></button>
          <button class="btn hidden" id="btn-retry">${ICO.retry}<span>Retry</span></button>
        </div>
      </div>

      <div class="toast" id="hud-toast" role="status" aria-live="polite"></div>

      <!-- RESULT OVERLAY (Right-side docked so hero car & finish gantry remain 100% visible!) -->
      <div class="result-backdrop hidden" id="ov-result" role="dialog" aria-labelledby="res-heading">
        <div class="modal-card narrow">
          <div class="result-level-tag" id="res-level-tag">L01 · FIRST JUMP</div>
          <h2 id="res-heading" style="font-size:32px;letter-spacing:0.06em;">LEVEL CLEAR</h2>
          <div class="result-stars" id="res-stars"></div>
          <div class="result-grid">
            <div class="result-stat"><div class="result-stat-lbl">SCORE</div><div class="result-stat-val" id="res-score">0</div></div>
            <div class="result-stat"><div class="result-stat-lbl">DISTANCE</div><div class="result-stat-val" id="res-dist">0m</div></div>
            <div class="result-stat"><div class="result-stat-lbl">CRASH BONUS</div><div class="result-stat-val" id="res-crash">0</div></div>
            <div class="result-stat"><div class="result-stat-lbl">COINS</div><div class="result-stat-val stat-gold" id="res-coins">+0</div></div>
          </div>
          <div class="result-actions">
            <button class="btn btn-sm" id="res-home">Levels</button>
            <button class="btn btn-sm" id="res-redraw">Redraw</button>
            <button class="btn btn-sm" id="res-retry">Retry</button>
            <button class="btn btn-primary btn-sm" id="res-next">Next</button>
          </div>
        </div>
      </div>

      <!-- ENVIRONMENTS PAGE (Selected Biome Showcase + 10-Level Ladder + 8-Biome Strip!) -->
      <section class="env-page hidden" id="ov-environments" role="dialog" aria-modal="true" aria-labelledby="env-heading">
        <div class="env-topbar">
          <button class="garage-back" id="btn-env-back">${ICO.back}<span>Back</span></button>
          <div class="env-topbar-center">
            <h2 id="env-heading" class="env-topbar-title">ENVIRONMENTS</h2>
            <span class="env-count-pill">${ENVIRONMENTS.filter((e) => e.status === 'active' || e.status === 'approved').length} / ${ENVIRONMENTS.length} LIVE</span>
          </div>
          <div class="env-topbar-wallet">
            <span class="metric-chip stat-gold" id="env-wallet-stars">${ICO.star}<span>0/${ALL_LEVELS.length * 3}</span></span>
            <span class="metric-chip" id="env-wallet-cleared">${ICO.flag}<span>0/${ALL_LEVELS.length}</span></span>
          </div>
        </div>

        <div class="env-stage">
          <div class="env-hero-card" id="env-hero-card">
            <img class="env-hero-img" id="env-hero-img" src="./assets/ui/environments/01_tropical_rainforest.webp" alt="Selected environment preview" loading="lazy" />
            <div class="env-hero-scrim"></div>
            <div class="env-hero-top">
              <span class="env-status-chip" id="env-status-chip">LIVE &middot; 10 LEVELS</span>
              <span class="env-index-badge" id="env-index-badge">ENV 01 / 08</span>
            </div>
            <div class="env-hero-body">
              <div class="env-tagline" id="env-tagline">Twin Waterfalls &amp; Monsoon Sunbreaks</div>
              <h3 class="env-hero-name" id="env-hero-name">Tropical Rainforest</h3>
              <p class="env-hero-desc" id="env-hero-desc"></p>
              <div class="env-specs" id="env-specs"></div>
              <div class="env-hero-footer">
                <div class="env-progress-box">
                  <div class="ink-label tabular"><span id="env-prog-cleared">0 / 10 CLEARED</span><span class="stat-gold" id="env-prog-stars">0 / 30 &#9733;</span></div>
                  <div class="pack-progress-track"><div class="pack-progress-fill" id="env-prog-fill" style="width:0%;"></div></div>
                </div>
                <button class="btn btn-primary" id="btn-env-play">${ICO.play}<span id="btn-env-play-lbl">Play Environment</span></button>
              </div>
            </div>
          </div>

          <aside class="env-ladder-panel" aria-label="10-Level difficulty escalation">
            <div class="env-ladder-head">
              <div>
                <div class="env-ladder-eyebrow">Progressive Difficulty</div>
                <div class="env-ladder-title">10 Levels &middot; Harder Each Run</div>
              </div>
              <span class="env-ladder-range tabular">L01 &rarr; L10</span>
            </div>
            <div class="env-ladder-list" id="env-ladder-list"></div>
          </aside>
        </div>

        <nav class="env-strip" id="env-strip" aria-label="Select environment"></nav>
      </section>

      <!-- LEVEL SELECT OVERLAY (Open architectural magazine layout!) -->
      <div class="modal-backdrop hidden" id="ov-levels" role="dialog" aria-modal="true" aria-labelledby="levels-heading">
        <div class="modal-card">
          <div class="modal-header">
            <div class="modal-header-left">
              <h2 id="levels-heading">Levels</h2>
              <span class="modal-total-stars" id="levels-total-stars">${ICO.star}<span>0 / ${ALL_LEVELS.length * 3}</span></span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button class="btn btn-sm btn-quiet" id="btn-levels-envs">Environments</button>
              <button class="btn btn-quiet btn-icon" id="btn-levels-close" aria-label="Close level select">${ICO.close}</button>
            </div>
          </div>
          <div class="pack-tabs" id="pack-tabs" role="tablist" aria-label="Level packs"></div>
          <div class="pack-strip" id="pack-banner"></div>
          <div class="level-grid" id="level-grid"></div>
        </div>
      </div>

      <!-- PAUSE OVERLAY -->
      <div class="modal-backdrop hidden" id="ov-pause" role="dialog" aria-modal="true" aria-labelledby="pause-heading">
        <div class="modal-card narrow">
          <div class="pause-level-tag" id="pause-level-pill">L01 · FIRST JUMP</div>
          <h2 id="pause-heading" style="font-size:34px;letter-spacing:0.06em;">PAUSED</h2>
          <div class="pause-stack">
            <button class="btn btn-primary" id="btn-resume">${ICO.play}<span>Resume</span></button>
            <div class="pause-row-2">
              <button class="btn" id="btn-pause-retry">Retry</button>
              <button class="btn" id="btn-pause-levels">Levels</button>
            </div>
            <div class="pause-row-2">
              <button class="btn" id="btn-pause-garage">Garage</button>
              <button class="btn" id="btn-pause-settings">Settings</button>
            </div>
            <button class="btn btn-quiet btn-sm" id="btn-pause-title" style="margin-top:4px;">Back to Title</button>
          </div>
        </div>
      </div>

      <!-- SETTINGS OVERLAY (Flat hardware console aesthetic!) -->
      <div class="modal-backdrop hidden" id="ov-settings" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
        <div class="modal-card narrow">
          <div class="settings-header">
            <h2 id="settings-heading">SETTINGS</h2>
            <button class="btn btn-sm" id="btn-settings-close">Done</button>
          </div>

          <div class="settings-group">
            <div class="settings-group-title">Graphics Quality</div>
            <div class="quality-seg" id="set-quality-seg" role="group" aria-label="Graphics quality">
              <button class="seg-btn" data-q="auto">AUTO</button>
              <button class="seg-btn" data-q="low">LOW</button>
              <button class="seg-btn" data-q="medium">MED</button>
              <button class="seg-btn" data-q="high">HIGH</button>
              <button class="seg-btn" data-q="ultra">ULTRA</button>
            </div>
            <div class="quality-meta" id="set-quality-meta" aria-live="polite"></div>
          </div>

          <div class="settings-divider"></div>

          <div class="settings-group">
            <div class="settings-group-title">Audio Mix</div>
            <div class="settings-row">
              <label for="set-master">Master</label>
              <div class="slider-wrap">
                <input type="range" class="studio-range" id="set-master" min="0" max="1" step="0.05" />
                <span class="slider-val" id="val-master">80%</span>
              </div>
            </div>
            <div class="settings-row">
              <label for="set-music">Ambient</label>
              <div class="slider-wrap">
                <input type="range" class="studio-range" id="set-music" min="0" max="1" step="0.05" />
                <span class="slider-val" id="val-music">45%</span>
              </div>
            </div>
            <div class="settings-row">
              <label for="set-sfx">Effects</label>
              <div class="slider-wrap">
                <input type="range" class="studio-range" id="set-sfx" min="0" max="1" step="0.05" />
                <span class="slider-val" id="val-sfx">85%</span>
              </div>
            </div>
            <div class="settings-row">
              <label for="set-mute">Mute all</label>
              <button class="toggle-switch" id="set-mute" aria-label="Mute all audio" aria-pressed="false"></button>
            </div>
          </div>

          <div class="settings-divider"></div>

          <div class="settings-group" style="display:flex;flex-direction:column;align-items:center;gap:10px;">
            <button class="btn btn-sm btn-danger-text" id="set-reset">${ICO.trash}<span>Reset progress</span></button>
            <div class="settings-credit">3D vehicle bases: vinish.dev (CC BY 4.0)</div>
          </div>
        </div>
      </div>

      <!-- 3D GARAGE SHOWROOM (Full-viewport turntable + sleek motorsport dock!) -->
      <div class="garage-hud hidden" id="ov-garage" aria-label="Vehicle Garage">
        <div class="garage-top">
          <div class="garage-top-left">
            <button class="garage-back" id="btn-garage-back">${ICO.back}<span>Back</span></button>
          </div>
          <div class="garage-index">
            <span class="garage-index-kicker">SHOWROOM</span>
            <span class="garage-index-sep">/</span>
            <span id="gar-index-label" class="tabular">01 OF 07</span>
          </div>
          <div class="garage-top-right">
            <div class="gar-cam-bar" role="group" aria-label="Camera views">
              <button class="gar-cam-btn active" data-preset="hero">3/4</button>
              <button class="gar-cam-btn" data-preset="side">SIDE</button>
              <button class="gar-cam-btn" data-preset="front">FRONT</button>
              <button class="gar-cam-btn" data-preset="rear">REAR</button>
              <button class="gar-cam-btn" data-preset="wheel">WHEEL</button>
              <button class="gar-cam-btn gar-spin-btn active" id="gar-spin-toggle" aria-pressed="true" title="Toggle auto turntable spin">SPIN</button>
            </div>
            <div class="garage-wallet" id="gar-coins">${ICO.coin}<span>0</span></div>
          </div>
        </div>

        <button class="gar-side-arrow gar-side-prev" id="gar-prev" aria-label="Previous vehicle">${ICO.chevL}</button>
        <button class="gar-side-arrow gar-side-next" id="gar-next" aria-label="Next vehicle">${ICO.chevR}</button>

        <div class="garage-dock">
          <div class="garage-meta-left">
            <div class="garage-cat-row">
              <span class="garage-cat" id="gar-cat">Muscle</span>
              <span class="garage-ability-pill" id="gar-ability-pill">${ICO_BOLT}<span id="gar-ability-name">Balanced Drift</span></span>
            </div>
            <div class="garage-name" id="gar-name">Stunt Coupe</div>
            <div class="garage-ability" id="gar-ability">Crisp launch, predictable air pitch &amp; steady landings.</div>
            <div class="garage-paint-row">
              <span class="garage-paint-label">PAINT</span>
              <div class="paint-swatch-row" id="gar-paint-swatches" role="radiogroup" aria-label="Factory paint finish"></div>
              <span class="garage-paint-name" id="gar-paint-name">Burnt Orange</span>
            </div>
          </div>

          <div class="garage-vehicle-strip-wrap">
            <div class="garage-vehicle-strip" id="gar-vehicles" role="tablist" aria-label="Vehicles"></div>
          </div>

          <div class="garage-right-col">
            <div class="garage-stats">
              <div class="gar-stat">
                <span class="gar-stat-lbl">SPD</span>
                <div class="gar-bar"><div class="gar-bar-fill" id="gar-stat-spd"></div></div>
                <span class="gar-stat-val tabular" id="gar-val-spd">68</span>
                <span class="gar-stat-delta tabular" id="gar-dlt-spd"></span>
              </div>
              <div class="gar-stat">
                <span class="gar-stat-lbl">ARM</span>
                <div class="gar-bar"><div class="gar-bar-fill" id="gar-stat-arm"></div></div>
                <span class="gar-stat-val tabular" id="gar-val-arm">52</span>
                <span class="gar-stat-delta tabular" id="gar-dlt-arm"></span>
              </div>
              <div class="gar-stat">
                <span class="gar-stat-lbl">GRP</span>
                <div class="gar-bar"><div class="gar-bar-fill" id="gar-stat-grp"></div></div>
                <span class="gar-stat-val tabular" id="gar-val-grp">64</span>
                <span class="gar-stat-delta tabular" id="gar-dlt-grp"></span>
              </div>
            </div>
            <div class="garage-action-col">
              <button class="btn btn-primary gar-cta-btn" id="gar-action">EQUIPPED</button>
              <div class="garage-hint" id="gar-hint">Drag &middot; Scroll &middot; &larr; &rarr; keys</div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.wireButtons();
  }

  private wireButtons(): void {
    const click = (id: string, fn: () => void) => {
      this.q(id).addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        fn();
      });
    };

    // Title actions
    click('btn-play', () => this.playFromTitle());
    click('btn-environments', () => this.openEnvironments(this.selectedEnvId));
    click('btn-env-back', () => this.setOverlay('none'));
    click('btn-env-play', () => {
      const env = ENVIRONMENTS.find((e) => e.id === this.selectedEnvId) ?? ENVIRONMENTS[0];
      if (env.status === 'queued') {
        this.bus.emit('toast', `${env.shortName.toUpperCase()} UNLOCKS AFTER ENV 01 APPROVAL`);
        return;
      }
      const envLevels = ALL_LEVELS.filter((l) => l.environmentId === env.id);
      const next = envLevels.find((l) => !this.save.getLevelProgress(l.id).cleared) ?? envLevels[0] ?? ALL_LEVELS[0];
      this.startLevel(next.id);
    });
    click('btn-levels', () => this.setOverlay('levels'));
    click('btn-levels-envs', () => this.openEnvironments(this.selectedEnvId));
    click('btn-levels-close', () => this.setOverlay('none'));
    click('btn-garage', () => this.openGarage());
    click('btn-garage-back', () => this.closeGarage());
    click('btn-title-settings', () => this.setOverlay('settings'));
    click('btn-title-mute', () => {
      this.save.data.audio.muted = !this.save.data.audio.muted;
      this.audio.applySettings(this.save.data.audio);
      this.save.save();
      this.syncMuteUI();
    });
    click('btn-settings-close', () => this.setOverlay(this.loop.getPhase() === 'paused' ? 'pause' : 'none'));

    // Quick environment links along bottom edge of Title screen
    this.root.querySelectorAll<HTMLButtonElement>('.chapter-link').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        const envId = chip.dataset.env;
        if (envId) {
          this.openEnvironments(envId);
        } else {
          this.activePack = Number(chip.dataset.pack ?? 1);
          this.setOverlay('levels');
        }
      });
    });

    // Pause actions
    click('btn-pause', () => this.openPause());
    click('btn-resume', () => this.resumeFromPause());
    click('btn-pause-retry', () => {
      this.setOverlay('none');
      this.loop.retry(false);
    });
    click('btn-pause-garage', () => this.openGarage());
    click('btn-pause-levels', () => this.setOverlay('levels'));
    click('btn-pause-settings', () => this.setOverlay('settings'));
    click('btn-pause-title', () => {
      this.setOverlay('none');
      this.loop.setPhase('title');
      this.refreshWallet();
    });

    // HUD & Result actions
    click('btn-cam-mode', () => {
      const m = this.loop.cameraRig.cycleMode();
      this.q('btn-cam-mode').textContent = `CAM: ${m.toUpperCase()}`;
      this.bus.emit('toast', `CAMERA: ${m.toUpperCase()}`);
    });
    click('btn-clear', () => this.loop.clearStroke());
    click('btn-go', () => this.loop.launch());
    click('btn-retry', () => this.loop.retry(false));
    click('res-retry', () => this.loop.retry(false));
    click('res-redraw', () => this.loop.retry(false));
    click('res-home', () => this.setOverlay('levels'));
    click('res-next', () => {
      const cur = this.loop.getCurrentLevel();
      const idx = ALL_LEVELS.findIndex((l) => l.id === cur?.id);
      const next = ALL_LEVELS[(idx + 1) % ALL_LEVELS.length];
      this.startLevel(next.id);
    });

    // Garage actions
    click('gar-prev', () => this.stepGarage(-1));
    click('gar-next', () => this.stepGarage(1));
    this.root.querySelectorAll<HTMLButtonElement>('.gar-cam-btn[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        const preset = btn.dataset.preset as GarageCamPreset;
        this.garage.setCameraPreset(preset, false);
        this.root.querySelectorAll<HTMLButtonElement>('.gar-cam-btn[data-preset]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });
    const spinBtn = this.q('gar-spin-toggle');
    spinBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      const next = !this.garage.isAutoSpin();
      this.garage.setAutoSpin(next);
      spinBtn.classList.toggle('active', next);
      spinBtn.setAttribute('aria-pressed', String(next));
    });
    click('gar-action', () => {
      const skin = CAR_SKINS[this.garageIndex];
      if (this.save.unlockSkin(skin.id, skin.price)) {
        this.loop.vehicle.applySkin(skin, this.save.getVehiclePaint(skin.id));
        const lvl = this.loop.getCurrentLevel();
        if (lvl && (this.loop.getPhase() === 'title' || this.loop.getPhase() === 'draw')) {
          this.loop.vehicle.reset(lvl.spawn.x, lvl.spawn.y - 1.24 + skin.physics.bodyOffsetY, lvl.launchSpeedMps);
        }
        this.refreshGarage();
        this.refreshWallet();
      } else {
        this.bus.emit('toast', `NEED ${skin.price - this.save.data.coins} MORE COINS`);
      }
    });

    // Graphics segmented control (YouTube-style AUTO + manual tier override)
    const segButtons = this.root.querySelectorAll<HTMLButtonElement>('#set-quality-seg .seg-btn');
    this.refreshQualityUI();
    segButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        const mode = btn.dataset.q as QualityMode;
        this.save.data.qualityMode = mode;
        const resolved = this.engine.setQualityMode(mode);
        this.save.data.quality = resolved;
        this.loop.vehicle.applyQualityTier(resolved, this.engine.isMobile);
        this.loop.markShadowDirty();
        this.save.save();
        this.refreshQualityUI();
      });
    });

    // Audio console sliders with live filled track gradient + % readouts
    const bindSlider = (id: string, valId: string, key: 'master' | 'music' | 'sfx') => {
      const el = this.q(id) as HTMLInputElement;
      const valEl = this.q(valId);
      const updateVisual = (v: number) => {
        el.style.setProperty('--fill', `${Math.round(v * 100)}%`);
        valEl.textContent = `${Math.round(v * 100)}%`;
      };
      el.value = String(this.save.data.audio[key]);
      updateVisual(this.save.data.audio[key]);
      el.addEventListener('input', () => {
        const v = Number(el.value);
        this.save.data.audio[key] = v;
        updateVisual(v);
        this.audio.applySettings(this.save.data.audio);
        this.save.save();
      });
    };
    bindSlider('set-master', 'val-master', 'master');
    bindSlider('set-music', 'val-music', 'music');
    bindSlider('set-sfx', 'val-sfx', 'sfx');

    click('set-mute', () => {
      this.save.data.audio.muted = !this.save.data.audio.muted;
      this.audio.applySettings(this.save.data.audio);
      this.save.save();
      this.syncMuteUI();
    });

    // Two-click guarded reset confirmation
    const resetBtn = this.q('set-reset');
    click('set-reset', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        resetBtn.classList.remove('btn-danger-text');
        resetBtn.classList.add('btn-danger-solid');
        resetBtn.innerHTML = `${ICO.trash}<span>Confirm reset?</span>`;
        window.clearTimeout(this.resetConfirmTimer);
        this.resetConfirmTimer = window.setTimeout(() => this.disarmReset(), 3200);
        return;
      }
      this.disarmReset();
      this.save.resetAll();
      this.loop.vehicle.applySkin(CAR_SKINS[0]);
      this.garageIndex = 0;
      this.refreshWallet();
      this.bus.emit('toast', 'PROGRESS RESET');
    });

    // Click outside modal card closes Levels / Settings
    for (const id of ['ov-levels', 'ov-settings']) {
      this.q(id).addEventListener('click', (e) => {
        if (e.target === this.q(id)) {
          this.setOverlay(id === 'ov-settings' && this.loop.getPhase() === 'paused' ? 'pause' : 'none');
        }
      });
    }
  }

  private disarmReset(): void {
    this.resetArmed = false;
    window.clearTimeout(this.resetConfirmTimer);
    const resetBtn = this.q('set-reset');
    resetBtn.classList.add('btn-danger-text');
    resetBtn.classList.remove('btn-danger-solid');
    resetBtn.innerHTML = `${ICO.trash}<span>Reset progress</span>`;
  }

  private syncMuteUI(): void {
    const muted = this.save.data.audio.muted;
    this.q('set-mute').setAttribute('aria-pressed', String(muted));
    this.q('btn-title-mute').innerHTML = muted ? ICO.volOff : ICO.volOn;
    this.q('btn-title-mute').setAttribute('title', muted ? 'Unmute audio' : 'Mute audio');
  }

  private openPause(): void {
    const lvl = this.loop.getCurrentLevel();
    if (lvl) {
      this.q('pause-level-pill').textContent = `L${String(lvl.number).padStart(2, '0')} · ${lvl.title.toUpperCase()}`;
    }
    this.loop.setPhase('paused');
    this.setOverlay('pause');
  }

  private resumeFromPause(): void {
    this.setOverlay('none');
    this.loop.setPhase(this.loop.drawController.hasBuiltTrack() && this.loop.vehicle.getSpeedMps() > 1 ? 'run' : 'draw');
  }

  private bindEvents(): void {
    this.bus.on('levelChange', () => {
      const lvl = this.loop.getCurrentLevel();
      if (!lvl) return;
      this.activePack = lvl.pack;
      const pad = String(lvl.number).padStart(2, '0');
      const diffTxt = lvl.difficultyLabel ? ` · ${lvl.difficultyLabel}` : '';
      this.q('hud-level-tag').textContent = `L${pad} · ${lvl.biome.replace('_', ' ').toUpperCase()}${diffTxt}`;
      this.q('hud-level-title').textContent = lvl.title;
      this.renderToolPills(lvl.allowedTools, this.loop.drawController.getTool());
      this.audio.setBiomeAmbience(lvl.biome === 'alpine', lvl.biome === 'volcanic');
      this.refreshWallet();
    });

    this.bus.on('toolChange', (t) => {
      const lvl = this.loop.getCurrentLevel();
      if (lvl) this.renderToolPills(lvl.allowedTools, t);
    });

    this.bus.on('phaseChange', (p: GamePhase) => {
      this.q('scr-title').classList.toggle('hidden', p !== 'title');
      this.q('scr-hud').classList.toggle('hidden', p === 'title' || this.overlay === 'garage');
      this.q('hud-tool-bar').classList.toggle('hidden', p !== 'draw');
      this.q('btn-clear').classList.toggle('hidden', p !== 'draw');
      this.q('btn-go').classList.toggle('hidden', p !== 'draw');
      this.q('btn-retry').classList.toggle('hidden', p !== 'run');
      this.q('hud-telemetry').classList.toggle('hidden', p !== 'run');
      this.q('ov-result').classList.toggle('hidden', p !== 'result' || this.overlay !== 'none');
      if (p === 'title') this.refreshWallet();
    });

    this.bus.on('validationChange', (v) => {
      const pct = Math.min(100, (v.lengthMeters / Math.max(0.1, v.budgetMeters)) * 100);
      this.q('hud-ink-text').textContent = `${v.lengthMeters.toFixed(1)} / ${v.budgetMeters}m`;
      const fill = this.q('hud-ink-fill');
      fill.style.width = `${pct}%`;
      fill.style.background = v.valid ? (pct > 85 ? '#f09a00' : '#22d3ee') : v.hasStroke ? '#dc4545' : '#22d3ee';

      (this.q('btn-go') as HTMLButtonElement).disabled = !v.valid;
      const chip = this.q('hud-status-chip');
      chip.className = 'status-chip';
      if (v.valid) {
        chip.classList.add('ok');
        chip.textContent = 'READY';
      } else if (v.hasStroke) {
        chip.classList.add('err');
        chip.textContent = v.reason.replace(/_/g, ' ');
      } else {
        chip.textContent = 'DRAW';
      }
    });

    this.bus.on('telemetryUpdate', (t) => {
      if (t.speedKmh !== this.lastSpeedKmh) {
        this.lastSpeedKmh = t.speedKmh;
        this.q('hud-speed').textContent = String(t.speedKmh);
        const arc = this.q('hud-speed-arc');
        const ratio = Math.min(1, t.speedKmh / 155);
        arc.setAttribute('stroke-dashoffset', ((1 - ratio) * 119.4).toFixed(1));
        arc.setAttribute('stroke', t.speedKmh > 110 ? '#22d3ee' : '#f09a00');
      }
      if (t.integrityPct !== this.lastIntegrityPct) {
        this.lastIntegrityPct = t.integrityPct;
        this.q('hud-integrity-text').textContent = `${t.integrityPct}%`;
        const fill = this.q('hud-integrity-fill');
        fill.style.width = `${t.integrityPct}%`;
        fill.style.background = t.integrityPct > 60 ? '#2ecc8f' : t.integrityPct > 30 ? '#f09a00' : '#dc4545';
      }
      if (t.starsCollected !== this.lastStars) {
        this.lastStars = t.starsCollected;
        this.q('hud-stars-val').textContent = `${t.starsCollected}/3`;
      }
      if (t.coinsCollected !== this.lastCoins) {
        this.lastCoins = t.coinsCollected;
        this.q('hud-coins-val').textContent = String(t.coinsCollected);
      }
      const timerStr = `${t.timerSec.toFixed(1)}s`;
      if (timerStr !== this.lastTimerStr) {
        this.lastTimerStr = timerStr;
        this.q('hud-timer').textContent = timerStr;
      }
    });

    this.bus.on('resultReady', (res: ResultSummary) => {
      this.audio.playClear(res.cleared);
      const lvl = this.loop.getCurrentLevel();
      let awarded = res.coinsEarned;
      if (res.cleared && lvl) {
        awarded = this.save.recordLevelClear(
          lvl.id,
          res.stars,
          res.score,
          res.timeSec,
          res.distanceMeters,
          res.coinsEarned,
        );
        this.refreshWallet();
      }
      if (lvl) {
        this.q('res-level-tag').textContent = `L${String(lvl.number).padStart(2, '0')} · ${lvl.title.toUpperCase()}`;
      }
      const h = this.q('res-heading');
      h.textContent = res.cleared ? 'LEVEL CLEAR' : (res.failReason ?? 'WRECKED').toUpperCase();
      h.style.color = res.cleared ? '#2ecc8f' : '#f06464';
      this.q('res-stars').innerHTML = renderStarSvgs(res.stars, 3);
      this.q('res-score').textContent = res.score.toLocaleString();
      this.q('res-dist').textContent = `${res.distanceMeters}m`;
      this.q('res-crash').textContent = String(res.crashBonus);
      this.q('res-coins').textContent = `+${awarded}`;
      this.q('res-next').classList.toggle('hidden', !res.cleared);
    });

    this.bus.on('toast', (msg) => {
      const t = this.q('hud-toast');
      t.textContent = msg;
      t.classList.add('visible');
      window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => t.classList.remove('visible'), 1800);
    });
  }

  private renderToolPills(tools: DrawTool[], active: DrawTool): void {
    const iconSvg: Record<DrawTool, string> = {
      ramp: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M3 19h18L19 6 3 19z"/></svg>',
      bridge: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M2 15h20M4 15v5M20 15v5M4 15l4-5h8l4 5"/></svg>',
      boost: '<svg class="svg-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/></svg>',
    };
    const host = this.q('hud-tool-pills');
    host.innerHTML = '';
    for (const tool of tools) {
      const b = document.createElement('button');
      b.className = `pill ${tool === active ? 'active' : ''}`;
      b.style.display = 'inline-flex';
      b.style.alignItems = 'center';
      b.style.gap = '6px';
      b.innerHTML = `${iconSvg[tool]}<span>${tool.toUpperCase()}</span>`;
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.loop.drawController.setTool(tool);
      });
      host.appendChild(b);
    }
  }

  private openEnvironments(envId: string): void {
    this.selectedEnvId = envId;
    this.setOverlay('environments');
  }

  private setOverlay(mode: OverlayMode): void {
    this.overlay = mode;
    this.q('ov-environments').classList.toggle('hidden', mode !== 'environments');
    this.q('ov-levels').classList.toggle('hidden', mode !== 'levels');
    this.q('ov-pause').classList.toggle('hidden', mode !== 'pause');
    this.q('ov-settings').classList.toggle('hidden', mode !== 'settings');
    this.q('ov-garage').classList.toggle('hidden', mode !== 'garage');
    this.q('ov-result').classList.toggle('hidden', mode !== 'none' || this.loop.getPhase() !== 'result');
    if (mode !== 'settings' && this.resetArmed) this.disarmReset();
    if (mode === 'settings') this.refreshQualityUI();
    if (mode === 'levels') this.renderLevelSelect();
    if (mode === 'environments') this.renderEnvironmentsPage();
  }

  public refreshQualityUI(): void {
    const mode = this.save.data.qualityMode;
    const segButtons = this.root.querySelectorAll<HTMLButtonElement>('#set-quality-seg .seg-btn');
    segButtons.forEach((b) => b.classList.toggle('active', b.dataset.q === mode));
    const meta = this.root.querySelector<HTMLElement>('#set-quality-meta');
    if (!meta) return;
    const info = this.engine.getQualityInfo();
    const tierLbl = info.activeQuality === 'medium' ? 'MED' : info.activeQuality.toUpperCase();
    const modeLbl = info.mode === 'auto' ? 'Auto' : 'Manual';
    const parts: string[] = [
      `Active: ${tierLbl} (${modeLbl})`,
      info.profile.gpuLabel,
      `${info.profile.cores}c`,
    ];
    if (info.profile.memoryGb !== null) parts.push(`${info.profile.memoryGb}GB`);
    if (info.profile.saveData) parts.push('Data Saver');
    parts.push(`~${info.fpsEst} FPS`);
    meta.textContent = parts.join(' · ');
  }

  private renderEnvironmentsPage(): void {
    const env: EnvironmentSpec = ENVIRONMENTS.find((e) => e.id === this.selectedEnvId) ?? ENVIRONMENTS[0];
    const totalStars = this.save.totalStars();
    const totalCleared = this.save.totalCleared();
    this.q('env-wallet-stars').innerHTML = `${ICO.star}<span>${totalStars}/${ALL_LEVELS.length * 3}</span>`;
    this.q('env-wallet-cleared').innerHTML = `${ICO.flag}<span>${totalCleared}/${ALL_LEVELS.length}</span>`;

    const page = this.q('ov-environments');
    page.style.setProperty('--env-accent', env.accentHex);

    const img = this.q('env-hero-img') as HTMLImageElement;
    if (img.getAttribute('src') !== env.previewImage) img.src = env.previewImage;
    img.alt = `${env.name} concept art preview`;

    const isLive = env.status === 'active' || env.status === 'approved';
    const chip = this.q('env-status-chip');
    chip.className = `env-status-chip ${isLive ? 'is-live' : 'is-queued'}`;
    chip.textContent = isLive ? '● LIVE · 10 PLAYABLE LEVELS' : 'QUEUED · NEXT AFTER APPROVAL';

    this.q('env-index-badge').textContent = `ENV ${String(env.order).padStart(2, '0')} / ${String(ENVIRONMENTS.length).padStart(2, '0')}`;
    this.q('env-tagline').textContent = env.tagline;
    this.q('env-hero-name').textContent = env.name;
    this.q('env-hero-desc').textContent = env.description;
    this.q('env-specs').innerHTML = `
      <span class="env-spec-chip"><strong>CLIMATE</strong> ${env.climate}</span>
      <span class="env-spec-chip"><strong>LIGHT</strong> ${env.lightingMood}</span>
      <span class="env-spec-chip"><strong>DECK</strong> ${env.surfaceNote}</span>
      <span class="env-spec-chip"><strong>FX</strong> ${env.weatherFX}</span>
    `;

    const envLevels = ALL_LEVELS.filter((l) => l.environmentId === env.id);
    const clearedCount = envLevels.filter((l) => this.save.getLevelProgress(l.id).cleared).length;
    const starCount = envLevels.reduce((s, l) => s + this.save.getLevelProgress(l.id).stars, 0);
    const pct = Math.round((starCount / (env.plannedLevels.length * 3)) * 100);
    this.q('env-prog-cleared').textContent = isLive ? `${clearedCount} / 10 CLEARED` : '0 / 10 BUILT';
    this.q('env-prog-stars').innerHTML = `${starCount} / 30 &#9733;`;
    this.q('env-prog-fill').style.width = `${pct}%`;

    const playBtn = this.q('btn-env-play') as HTMLButtonElement;
    const playLbl = this.q('btn-env-play-lbl');
    if (isLive) {
      playBtn.disabled = false;
      playBtn.classList.add('btn-primary');
      playLbl.textContent = clearedCount > 0 && clearedCount < 10 ? `Continue L${String(clearedCount + 1).padStart(2, '0')}` : 'Play Environment';
    } else {
      playBtn.disabled = true;
      playBtn.classList.remove('btn-primary');
      playLbl.textContent = 'Coming Soon';
    }

    // 10-Level Progressive Difficulty Ladder
    const ladder = this.q('env-ladder-list');
    ladder.innerHTML = '';
    env.plannedLevels.forEach((plan) => {
      const liveLvl = envLevels.find((l) => l.number === plan.number);
      const prog = liveLvl ? this.save.getLevelProgress(liveLvl.id) : null;
      const item = document.createElement('button');
      item.className = `env-lvl-row ${liveLvl ? 'is-live' : 'is-queued'}`;
      item.disabled = !liveLvl;
      const diffColor = plan.difficulty <= 3 ? '#2ecc8f' : plan.difficulty <= 6 ? '#f09a00' : '#ef4444';
      const pips = Array.from({ length: 10 }, (_, idx) => `<i class="diff-pip ${idx < plan.difficulty ? 'on' : ''}" style="${idx < plan.difficulty ? `background:${diffColor};` : ''}"></i>`).join('');
      item.innerHTML = `
        <span class="env-lvl-num tabular">${String(plan.number).padStart(2, '0')}</span>
        <div class="env-lvl-info">
          <div class="env-lvl-top">
            <span class="env-lvl-name">${plan.title}</span>
            <span class="env-lvl-tools">${plan.tools.join(' / ').toUpperCase()}</span>
          </div>
          <div class="env-lvl-sub">
            <span class="env-lvl-hook">${plan.hook}</span>
            <span class="diff-meter" title="Difficulty ${plan.difficulty}/10">${pips}</span>
          </div>
        </div>
        <div class="env-lvl-right">
          ${liveLvl && prog ? `<span class="env-lvl-stars">${renderStarSvgs(prog.stars, 3)}</span>` : `<span class="env-lvl-lock">SOON</span>`}
        </div>
      `;
      if (liveLvl) {
        item.addEventListener('click', () => {
          this.audio.unlock();
          this.audio.playClick();
          this.startLevel(liveLvl.id);
        });
      }
      ladder.appendChild(item);
    });

    // Bottom 8-Environment Filmstrip Selector
    const strip = this.q('env-strip');
    strip.innerHTML = '';
    ENVIRONMENTS.forEach((item) => {
      const card = document.createElement('button');
      const live = item.status === 'active' || item.status === 'approved';
      const lvls = ALL_LEVELS.filter((l) => l.environmentId === item.id);
      const stars = lvls.reduce((s, l) => s + this.save.getLevelProgress(l.id).stars, 0);
      card.className = `env-thumb ${item.id === env.id ? 'active' : ''} ${live ? 'is-live' : 'is-queued'}`;
      card.style.setProperty('--env-accent', item.accentHex);
      card.innerHTML = `
        <img src="${item.previewImage}" alt="${item.name}" loading="lazy" />
        <div class="env-thumb-scrim"></div>
        <div class="env-thumb-top">
          <span class="tabular">${String(item.order).padStart(2, '0')}</span>
          <span class="env-dot ${live ? 'on' : ''}"></span>
        </div>
        <div class="env-thumb-bot">
          <div class="env-thumb-name">${item.shortName}</div>
          <div class="env-thumb-meta tabular">${live ? `${stars}/30 ★` : 'QUEUED'}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.selectedEnvId = item.id;
        this.renderEnvironmentsPage();
      });
      strip.appendChild(card);
    });
  }

  private renderLevelSelect(): void {
    const totalStars = this.save.totalStars();
    this.q('levels-total-stars').innerHTML = `${ICO.star}<span>${totalStars} / ${ALL_LEVELS.length * 3}</span>`;

    const tabs = this.q('pack-tabs');
    tabs.innerHTML = '';
    for (const meta of PACK_META) {
      const packLevels = ALL_LEVELS.filter((l) => l.pack === meta.pack);
      const packStars = packLevels.reduce((sum, l) => sum + this.save.getLevelProgress(l.id).stars, 0);
      const accent = BIOME_ACCENTS[meta.pack] ?? '#f09a00';
      const btn = document.createElement('button');
      btn.className = `pack-tab ${meta.pack === this.activePack ? 'active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(meta.pack === this.activePack));
      btn.style.setProperty('--biome-accent', accent);
      btn.innerHTML = `
        <div class="pack-tab-meta">
          <span>0${meta.pack}</span>
          <span class="stat-gold tabular">${packStars}/${packLevels.length * 3}</span>
        </div>
        <div class="pack-tab-name">${meta.biomeLabel}</div>
      `;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.activePack = meta.pack;
        this.renderLevelSelect();
      });
      tabs.appendChild(btn);
    }

    const curMeta = PACK_META.find((m) => m.pack === this.activePack) ?? PACK_META[0];
    const packLevels = ALL_LEVELS.filter((l) => l.pack === this.activePack);
    const packCleared = packLevels.filter((l) => this.save.getLevelProgress(l.id).cleared).length;
    const packStars = packLevels.reduce((sum, l) => sum + this.save.getLevelProgress(l.id).stars, 0);
    const pct = Math.round((packStars / (packLevels.length * 3)) * 100);
    const accent = BIOME_ACCENTS[this.activePack] ?? '#f09a00';

    const banner = this.q('pack-banner');
    banner.style.setProperty('--biome-accent', accent);
    banner.innerHTML = `
      <div>
        <div class="pack-strip-sub">Pack ${String(curMeta.pack).padStart(2, '0')} &mdash; ${curMeta.biomeLabel}</div>
        <div class="pack-strip-title">${curMeta.name}</div>
      </div>
      <div class="pack-progress-wrap">
        <div class="ink-label tabular"><span>${packCleared} / ${packLevels.length} CLEARED</span><span class="stat-gold">${packStars} / ${packLevels.length * 3} ★</span></div>
        <div class="pack-progress-track"><div class="pack-progress-fill" style="width:${pct}%;"></div></div>
      </div>
    `;

    const currentId = this.loop.getCurrentLevel()?.id;
    const grid = this.q('level-grid');
    grid.innerHTML = '';
    packLevels.forEach((lvl) => {
      const prog = this.save.getLevelProgress(lvl.id);
      const numStr = String(lvl.number).padStart(2, '0');
      const tile = document.createElement('button');
      tile.className = `level-tile ${lvl.id === currentId ? 'is-current' : ''}`;
      tile.style.setProperty('--biome-accent', accent);
      tile.innerHTML = `
        <span class="level-watermark" aria-hidden="true">${numStr}</span>
        <div>
          <div class="level-tile-tool">${lvl.allowedTools.join(' / ')}${lvl.difficulty ? ` · DIFF ${lvl.difficulty}/10` : ''}</div>
          <div class="level-tile-name">${lvl.title}</div>
          <div class="level-tile-stars">${renderStarSvgs(prog.stars, 3)}</div>
        </div>
        <div class="level-tile-foot">
          <span>${prog.cleared ? `${prog.bestScore.toLocaleString()} · ${prog.bestTime.toFixed(1)}s` : `${lvl.inkBudgetMeters}m ink`}</span>
          <span class="level-tile-cta">${prog.cleared ? 'REPLAY' : 'PLAY'} &rarr;</span>
        </div>
      `;
      tile.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.startLevel(lvl.id);
      });
      grid.appendChild(tile);
    });
  }

  private startLevel(id: string): void {
    const lvl = ALL_LEVELS.find((l) => l.id === id) ?? ALL_LEVELS[0];
    this.setOverlay('none');
    this.garage.setActive(false);
    this.loop.loadLevel(lvl);
  }

  private openGarage(): void {
    this.setOverlay('garage');
    this.q('scr-title').classList.add('hidden');
    this.q('scr-hud').classList.add('hidden');
    this.garage.setActive(true);
    this.refreshGarage();
  }

  private closeGarage(): void {
    this.garage.setActive(false);
    this.loop.markShadowDirty();
    this.setOverlay('none');
    const p = this.loop.getPhase();
    this.q('scr-title').classList.toggle('hidden', p !== 'title');
    this.q('scr-hud').classList.toggle('hidden', p === 'title');
  }

  private refreshGarage(): void {
    const skin = CAR_SKINS[this.garageIndex];
    const equipped = CAR_SKINS.find((s) => s.id === this.save.data.equippedSkin) ?? CAR_SKINS[0];
    const savedPaint = this.save.getVehiclePaint(skin.id);
    const activePaintHex = savedPaint ?? skin.primaryHex;
    this.garage.applySkin(skin, activePaintHex);

    this.q('gar-index-label').textContent = `${String(this.garageIndex + 1).padStart(2, '0')} OF ${String(CAR_SKINS.length).padStart(2, '0')}`;
    this.q('gar-cat').textContent = skin.category;
    this.q('gar-ability-name').textContent = skin.abilityName;
    this.q('gar-name').textContent = skin.name;
    this.q('gar-ability').textContent = skin.abilityDesc;
    this.q('gar-coins').innerHTML = `${ICO.coin}<span>${this.save.data.coins.toLocaleString()}</span>`;

    // Numeric stat bars with live delta vs currently equipped vehicle!
    const setStat = (key: 'spd' | 'arm' | 'grp', val: number, eqVal: number) => {
      this.q(`gar-stat-${key}`).style.width = `${val}%`;
      this.q(`gar-val-${key}`).textContent = String(val);
      const d = val - eqVal;
      const dEl = this.q(`gar-dlt-${key}`);
      if (skin.id === equipped.id || d === 0) {
        dEl.textContent = '';
        dEl.className = 'gar-stat-delta tabular';
      } else {
        dEl.textContent = d > 0 ? `+${d}` : String(d);
        dEl.className = `gar-stat-delta tabular ${d > 0 ? 'pos' : 'neg'}`;
      }
    };
    setStat('spd', skin.ratings.speed, equipped.ratings.speed);
    setStat('arm', skin.ratings.armor, equipped.ratings.armor);
    setStat('grp', skin.ratings.grip, equipped.ratings.grip);

    // Live Factory Paint swatches for the active vehicle
    const paintRow = this.q('gar-paint-swatches');
    paintRow.innerHTML = '';
    const activeSwatch = skin.paintSwatches.find((p) => p.hex === activePaintHex) ?? skin.paintSwatches[0];
    this.q('gar-paint-name').textContent = activeSwatch?.name ?? 'Custom';
    skin.paintSwatches.forEach((sw) => {
      const dot = document.createElement('button');
      const isSelected = sw.hex === activePaintHex;
      dot.className = `paint-dot ${isSelected ? 'active' : ''}`;
      dot.style.background = hexToCss(sw.hex);
      dot.setAttribute('role', 'radio');
      dot.setAttribute('aria-checked', String(isSelected));
      dot.setAttribute('aria-label', `${sw.name} paint`);
      dot.setAttribute('title', sw.name);
      dot.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.save.setVehiclePaint(skin.id, sw.hex);
        this.garage.setPaintOverride(sw.hex);
        if (this.save.data.equippedSkin === skin.id) {
          this.loop.vehicle.applySkin(skin, sw.hex);
        }
        this.q('gar-paint-name').textContent = sw.name;
        paintRow.querySelectorAll('.paint-dot').forEach((el) => {
          const on = el === dot;
          el.classList.toggle('active', on);
          el.setAttribute('aria-checked', String(on));
        });
        // Update matching card accent stripe inside vehicle strip
        const cardStripe = this.root.querySelector<HTMLElement>(`.gar-veh-card[data-idx="${this.garageIndex}"] .gar-veh-stripe`);
        if (cardStripe) cardStripe.style.background = hexToCss(sw.hex);
      });
      paintRow.appendChild(dot);
    });

    // 7-Vehicle silhouette selector strip!
    const strip = this.q('gar-vehicles');
    strip.innerHTML = '';
    CAR_SKINS.forEach((s, idx) => {
      const unlocked = this.save.data.unlockedSkins.includes(s.id);
      const isEq = this.save.data.equippedSkin === s.id;
      const card = document.createElement('button');
      card.className = `gar-veh-card ${idx === this.garageIndex ? 'active' : ''} ${unlocked ? 'unlocked' : 'locked'} ${isEq ? 'equipped' : ''}`;
      card.dataset.idx = String(idx);
      card.setAttribute('role', 'tab');
      card.setAttribute('aria-selected', String(idx === this.garageIndex));
      card.setAttribute('aria-label', s.name);
      const cardPaint = this.save.getVehiclePaint(s.id) ?? s.primaryHex;
      const statusBadge = isEq
        ? `<span class="gar-veh-badge is-eq" title="Equipped">${ICO_CHECK}</span>`
        : unlocked
          ? ''
          : `<span class="gar-veh-badge is-lock" title="Locked · ${s.price} coins">${ICO_LOCK}</span>`;
      card.innerHTML = `
        <span class="gar-veh-stripe" style="background:${hexToCss(cardPaint)};"></span>
        ${statusBadge}
        ${VEHICLE_SILHOUETTES[s.kind]}
        <span class="gar-veh-lbl">${s.shortName}</span>
      `;
      card.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.garageIndex = idx;
        this.refreshGarage();
      });
      strip.appendChild(card);
    });

    // CTA button & affordability note
    const btn = this.q('gar-action') as HTMLButtonElement;
    const hint = this.q('gar-hint');
    const unlocked = this.save.data.unlockedSkins.includes(skin.id);
    btn.classList.remove('btn-primary', 'btn-ok', 'btn-short');
    if (this.save.data.equippedSkin === skin.id) {
      btn.classList.add('btn-ok');
      btn.textContent = 'EQUIPPED';
      btn.disabled = true;
      hint.textContent = 'Drag · Scroll · ← → keys';
    } else if (unlocked) {
      btn.classList.add('btn-primary');
      btn.textContent = 'EQUIP VEHICLE';
      btn.disabled = false;
      hint.textContent = 'Ready · ← → keys';
    } else {
      const canAfford = this.save.data.coins >= skin.price;
      btn.classList.add(canAfford ? 'btn-primary' : 'btn-short');
      btn.innerHTML = `${ICO.coin}<span>UNLOCK &middot; ${skin.price}</span>`;
      btn.disabled = false;
      hint.textContent = canAfford
        ? `${(this.save.data.coins - skin.price).toLocaleString()} coins left`
        : `Need ${(skin.price - this.save.data.coins).toLocaleString()} more coins`;
    }
  }

  private refreshWallet(): void {
    const stars = this.save.totalStars();
    const cleared = this.save.totalCleared();
    this.q('wallet-stars').innerHTML = `${ICO.star}<span>${stars}/${ALL_LEVELS.length * 3}</span>`;
    this.q('wallet-coins').innerHTML = `${ICO.coin}<span>${this.save.data.coins.toLocaleString()}</span>`;
    this.q('wallet-cleared').innerHTML = `${ICO.flag}<span>${cleared}/${ALL_LEVELS.length}</span>`;

    const rec = this.getRecommendedLevel();
    this.q('btn-play-label').textContent = cleared > 0 ? `Play L${String(rec.number).padStart(2, '0')}` : 'Play';
  }
}
