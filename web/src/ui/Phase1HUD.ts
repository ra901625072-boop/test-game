import type { EventBus, GamePhase, ResultSummary } from '../core/EventBus.ts';
import type { GameLoop } from '../gameplay/GameLoop.ts';
import type { LevelDefinition } from '../world/levels/types.ts';

/**
 * Clean Phase 1 HUD (upgraded to full 9-screen AAA/Arcane UI in Phase 3).
 * Stays 100% razor-sharp above the WebGL canvas.
 */
export class Phase1HUD {
  private levelTag!: HTMLElement;
  private levelTitle!: HTMLElement;
  private toolBar!: HTMLElement;
  private inkText!: HTMLElement;
  private inkFill!: HTMLElement;
  private statusChip!: HTMLElement;
  private starsText!: HTMLElement;
  private coinsText!: HTMLElement;
  private timerText!: HTMLElement;
  private speedNum!: HTMLElement;
  private integrityText!: HTMLElement;
  private integrityFill!: HTMLElement;
  private telemetryPanel!: HTMLElement;
  private btnClear!: HTMLButtonElement;
  private btnGo!: HTMLButtonElement;
  private btnRetry!: HTMLButtonElement;
  private toastEl!: HTMLElement;
  private resultOverlay!: HTMLElement;
  private toastTimer = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly bus: EventBus,
    private readonly loop: GameLoop,
    private readonly levels: LevelDefinition[],
  ) {
    this.buildDOM();
    this.bindEvents();
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div class="top-bar">
        <div class="hud-panel level-badge">
          <div>
            <div class="level-tag" id="hud-level-tag">L09 · INDUSTRIAL</div>
            <div class="level-title" id="hud-level-title">Blast Off</div>
          </div>
          <button class="btn btn-sm" id="btn-switch-level" title="Switch greybox level">L05 / L09</button>
        </div>

        <div class="hud-panel tool-bar" id="hud-tool-bar">
          <button class="pill active" id="pill-tool">RAMP</button>
          <div class="ink-meter">
            <div class="ink-label"><span>INK</span><span id="hud-ink-text">0.0 / 16m</span></div>
            <div class="ink-track"><div class="ink-fill" id="hud-ink-fill"></div></div>
          </div>
          <span class="status-chip" id="hud-status-chip">DRAW</span>
        </div>

        <div class="hud-panel stats-bar">
          <span class="stat-gold" id="hud-stars">★ 0/3</span>
          <span class="stat-gold" id="hud-coins">● 0</span>
          <span id="hud-timer">0.0s</span>
        </div>
      </div>

      <div class="toast" id="hud-toast"></div>

      <div class="hud-panel bottom-left hidden" id="hud-telemetry">
        <div class="speed-readout">
          <span class="speed-num" id="hud-speed">0</span>
          <span class="speed-unit">KM/H</span>
        </div>
        <div class="integrity-wrap">
          <div class="ink-label"><span>HULL</span><span id="hud-integrity-text">100%</span></div>
          <div class="ink-track"><div class="ink-fill" id="hud-integrity-fill" style="width:100%;background:#34d399;"></div></div>
        </div>
      </div>

      <div class="bottom-right">
        <button class="btn" id="btn-clear">Clear</button>
        <button class="btn btn-go" id="btn-go" disabled>GO</button>
        <button class="btn hidden" id="btn-retry">Retry</button>
      </div>

      <div class="result-overlay hidden" id="hud-result">
        <div class="result-card">
          <div class="result-heading" id="res-heading">LEVEL CLEAR</div>
          <div class="result-stars" id="res-stars">★★★</div>
          <div class="result-grid">
            <div class="result-stat"><div style="color:#a6b2bd;font-size:11px;">SCORE</div><div id="res-score">0</div></div>
            <div class="result-stat"><div style="color:#a6b2bd;font-size:11px;">DISTANCE</div><div id="res-dist">0m</div></div>
            <div class="result-stat"><div style="color:#a6b2bd;font-size:11px;">CRASH BONUS</div><div id="res-crash">0</div></div>
            <div class="result-stat"><div style="color:#a6b2bd;font-size:11px;">COINS</div><div class="stat-gold" id="res-coins">+0</div></div>
          </div>
          <div class="result-actions">
            <button class="btn" id="res-redraw">Redraw</button>
            <button class="btn btn-go" id="res-retry">Retry</button>
          </div>
        </div>
      </div>
    `;

    this.levelTag = this.root.querySelector('#hud-level-tag')!;
    this.levelTitle = this.root.querySelector('#hud-level-title')!;
    this.toolBar = this.root.querySelector('#hud-tool-bar')!;
    this.inkText = this.root.querySelector('#hud-ink-text')!;
    this.inkFill = this.root.querySelector('#hud-ink-fill')!;
    this.statusChip = this.root.querySelector('#hud-status-chip')!;
    this.starsText = this.root.querySelector('#hud-stars')!;
    this.coinsText = this.root.querySelector('#hud-coins')!;
    this.timerText = this.root.querySelector('#hud-timer')!;
    this.speedNum = this.root.querySelector('#hud-speed')!;
    this.integrityText = this.root.querySelector('#hud-integrity-text')!;
    this.integrityFill = this.root.querySelector('#hud-integrity-fill')!;
    this.telemetryPanel = this.root.querySelector('#hud-telemetry')!;
    this.btnClear = this.root.querySelector('#btn-clear')!;
    this.btnGo = this.root.querySelector('#btn-go')!;
    this.btnRetry = this.root.querySelector('#btn-retry')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.resultOverlay = this.root.querySelector('#hud-result')!;

    this.btnClear.addEventListener('click', () => this.loop.clearStroke());
    this.btnGo.addEventListener('click', () => this.loop.launch());
    this.btnRetry.addEventListener('click', () => this.loop.retry(false));
    this.root.querySelector('#res-retry')!.addEventListener('click', () => this.loop.retry(false));
    this.root.querySelector('#res-redraw')!.addEventListener('click', () => this.loop.retry(false));

    this.root.querySelector('#btn-switch-level')!.addEventListener('click', () => {
      const cur = this.loop.getCurrentLevel()?.id;
      const next = this.levels.find((l) => l.id !== cur) ?? this.levels[0];
      this.loop.loadLevel(next);
    });
  }

  private bindEvents(): void {
    this.bus.on('levelChange', () => {
      const lvl = this.loop.getCurrentLevel();
      if (!lvl) return;
      const pad = String(lvl.number).padStart(2, '0');
      this.levelTag.textContent = `L${pad} · ${lvl.biome.replace('_', ' ').toUpperCase()}`;
      this.levelTitle.textContent = lvl.title;
      const pill = this.root.querySelector('#pill-tool')!;
      pill.textContent = lvl.allowedTools[0].toUpperCase();
    });

    this.bus.on('phaseChange', (p: GamePhase) => {
      this.toolBar.classList.toggle('hidden', p !== 'draw');
      this.btnClear.classList.toggle('hidden', p !== 'draw');
      this.btnGo.classList.toggle('hidden', p !== 'draw');
      this.btnRetry.classList.toggle('hidden', p !== 'run');
      this.telemetryPanel.classList.toggle('hidden', p !== 'run');
      this.resultOverlay.classList.toggle('hidden', p !== 'result');
    });

    this.bus.on('validationChange', (v) => {
      const pct = Math.min(100, (v.lengthMeters / Math.max(0.1, v.budgetMeters)) * 100);
      this.inkText.textContent = `${v.lengthMeters.toFixed(1)} / ${v.budgetMeters}m`;
      this.inkFill.style.width = `${pct}%`;
      this.inkFill.style.background = v.valid
        ? pct > 85
          ? '#f59e0b'
          : '#22f2e2'
        : v.hasStroke
          ? '#ef4444'
          : '#22f2e2';

      this.btnGo.disabled = !v.valid;
      this.statusChip.className = 'status-chip';
      if (v.valid) {
        this.statusChip.classList.add('ok');
        this.statusChip.textContent = 'READY';
      } else if (v.hasStroke) {
        this.statusChip.classList.add('err');
        this.statusChip.textContent = v.reason.replace(/_/g, ' ');
      } else {
        this.statusChip.textContent = 'DRAW';
      }
    });

    this.bus.on('telemetryUpdate', (t) => {
      this.speedNum.textContent = String(t.speedKmh);
      this.integrityText.textContent = `${t.integrityPct}%`;
      this.integrityFill.style.width = `${t.integrityPct}%`;
      this.integrityFill.style.background =
        t.integrityPct > 60 ? '#34d399' : t.integrityPct > 30 ? '#f59e0b' : '#ef4444';
      this.starsText.textContent = `★ ${t.starsCollected}/3`;
      this.coinsText.textContent = `● ${t.coinsCollected}`;
      this.timerText.textContent = `${t.timerSec.toFixed(1)}s`;
    });

    this.bus.on('resultReady', (res: ResultSummary) => {
      const heading = this.root.querySelector('#res-heading')!;
      heading.textContent = res.cleared ? 'LEVEL CLEAR' : (res.failReason ?? 'WRECKED').toUpperCase();
      (heading as HTMLElement).style.color = res.cleared ? '#34d399' : '#ef4444';
      this.root.querySelector('#res-stars')!.textContent =
        '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
      this.root.querySelector('#res-score')!.textContent = res.score.toLocaleString();
      this.root.querySelector('#res-dist')!.textContent = `${res.distanceMeters}m`;
      this.root.querySelector('#res-crash')!.textContent = String(res.crashBonus);
      this.root.querySelector('#res-coins')!.textContent = `+${res.coinsEarned}`;
    });

    this.bus.on('toast', (msg) => {
      this.toastEl.textContent = msg;
      this.toastEl.classList.add('visible');
      window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('visible'), 1800);
    });
  }
}
