import './ui/styles.css';
import { Engine } from './core/Engine.ts';
import { EventBus } from './core/EventBus.ts';
import { SaveStore } from './core/SaveStore.ts';
import { AudioEngine } from './core/AudioEngine.ts';
import { getCarSkin } from './core/CarSkins.ts';
import { PhysicsWorld } from './physics/PhysicsWorld.ts';
import { AssetLoader } from './world/AssetLoader.ts';
import { disposeCachedBackdropTextures } from './world/CycloramaBackdropWorld.ts';
import { disposeCachedDeckSurfaceMaps } from './world/DeckSurfaceMaps.ts';
import { GarageScene } from './world/GarageScene.ts';
import { GameLoop } from './gameplay/GameLoop.ts';
import { UIManager } from './ui/UIManager.ts';
import { ALL_LEVELS } from './world/levels/index.ts';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  const bus = new EventBus();
  const save = new SaveStore();
  const audio = new AudioEngine();
  audio.applySettings(save.data.audio);

  const engine = new Engine(canvas);
  const initialQuality = engine.setQualityMode(save.data.qualityMode);
  save.data.quality = initialQuality;

  // Expose read-only stats, device-adaptive quality info & M0 Gate 4 Neutral parity toggle
  (window as unknown as Record<string, unknown>).__pipelineDebug = {
    getStats: () => engine.getRenderStats(),
    getQualityInfo: () => ({ ...engine.getQualityInfo(), mobileTextures: loader.isUsingMobileTextures() }),
    setParityNeutral: (enabled: boolean) => {
      engine.setParityNeutral(enabled);
      gameLoop.setParityNeutral(enabled);
    },
    loadLevel: (id: string) => {
      const target = ALL_LEVELS.find((l) => l.id === id) ?? ALL_LEVELS[0];
      gameLoop.loadLevel(target);
      return target.id;
    },
    setCameraMode: (mode: 'cinema' | 'chase' | 'side') => {
      gameLoop.cameraRig.setMode(mode);
      return mode;
    },
    setPhase: (phase: 'title' | 'draw' | 'run' | 'paused' | 'result') => {
      gameLoop.setPhase(phase);
      return phase;
    },
    setCameraDebug: (pos: [number, number, number], look: [number, number, number], fov = 45) => {
      engine.camera.position.set(pos[0], pos[1], pos[2]);
      engine.camera.fov = fov;
      engine.camera.lookAt(look[0], look[1], look[2]);
      engine.camera.updateProjectionMatrix();
      engine.render();
    },
    setQualityMode: (mode: typeof save.data.qualityMode) => {
      save.data.qualityMode = mode;
      const q = engine.setQualityMode(mode);
      save.data.quality = q;
      save.save();
      loader.setAnisotropy(engine.getRecommendedAnisotropy());
      gameLoop.vehicle.applyQualityTier(q, engine.isMobile);
      gameLoop.markShadowDirty();
      ui.refreshQualityUI();
      return q;
    },
    setQuality: (q: typeof save.data.quality) => {
      save.data.qualityMode = q;
      engine.setQualityMode(q);
      save.data.quality = q;
      save.save();
      loader.setAnisotropy(engine.getRecommendedAnisotropy());
      gameLoop.vehicle.applyQualityTier(q, engine.isMobile);
      gameLoop.markShadowDirty();
      ui.refreshQualityUI();
    },
    skipEntry: () => gameLoop.skipEntry(),
    preloadBiomeEnv: (b: typeof heroLevel.biome) => engine.preloadBiomeEnvironment(b),
    openGarage: (open: boolean) => {
      const ov = document.getElementById('ov-garage');
      const title = document.getElementById('scr-title');
      const hud = document.getElementById('scr-hud');
      garage.setActive(open);
      if (ov) ov.classList.toggle('hidden', !open);
      if (open) {
        title?.classList.add('hidden');
        hud?.classList.add('hidden');
        ui.selectGarageIndex(0);
      } else {
        gameLoop.markShadowDirty();
        const p = gameLoop.getPhase();
        title?.classList.toggle('hidden', p !== 'title');
        hud?.classList.toggle('hidden', p === 'title');
      }
    },
    selectGarageIndex: (idx: number) => ui.selectGarageIndex(idx),
    setGaragePreset: (preset: 'hero' | 'side' | 'front' | 'rear' | 'wheel', immediate = true) => {
      garage.setCameraPreset(preset, immediate);
    },
    setGarageSpin: (enabled: boolean) => garage.setAutoSpin(enabled),
    getEntryState: () => ({
      phase: gameLoop.getPhase(),
      entryActive: gameLoop.isEntryActive(),
      introActive: gameLoop.cameraRig.isIntroActive(),
      letterbox: Number(gameLoop.cameraRig.getLetterboxAmount().toFixed(2)),
      camPos: engine.camera.position.toArray().map((v) => Number(v.toFixed(2))),
      camFov: Number(engine.camera.fov.toFixed(2)),
    }),
  };

  const loader = new AssetLoader();
  loader.attachRenderer(engine.renderer);
  loader.setUseMobileTextures(engine.isLeanProfile());
  loader.setAnisotropy(engine.getRecommendedAnisotropy());
  const physics = new PhysicsWorld();
  await physics.init();
  physics.setSolverProfile(engine.isLeanProfile());

  const gameLoop = new GameLoop(engine, physics, bus, loader);
  await gameLoop.initAssets();
  const equippedSkin = getCarSkin(save.data.equippedSkin);
  const equippedPaint = save.getVehiclePaint(equippedSkin.id);
  gameLoop.vehicle.applySkin(equippedSkin, equippedPaint);
  gameLoop.vehicle.applyQualityTier(engine.getQuality(), engine.isMobile);

  const garage = new GarageScene(canvas, engine.getEnvironmentTexture(), engine.isMobile);
  await garage.init(loader, equippedSkin, equippedPaint);

  const ui = new UIManager(hudRoot, bus, gameLoop, engine, garage, save, audio);

  engine.onQualityChange = (q, mode, autoChanged) => {
    save.data.quality = q;
    physics.setSolverProfile(engine.isLeanProfile());
    loader.setAnisotropy(engine.getRecommendedAnisotropy());
    gameLoop.vehicle.applyQualityTier(q, engine.isMobile);
    gameLoop.markShadowDirty();
    ui.refreshQualityUI();
    if (autoChanged) {
      const label = q === 'medium' ? 'MED' : q.toUpperCase();
      bus.emit('toast', mode === 'auto' ? `QUALITY: AUTO (${label})` : `QUALITY: ${label}`);
    }
  };

  // Wire WebAudio gameplay events
  bus.on('impact', ({ intensity, heavy }) => audio.playImpact(intensity, heavy));
  bus.on('explosion', () => audio.playExplosion());
  bus.on('coinCollect', () => audio.playCoin());
  bus.on('starCollect', () => audio.playStar());

  // Boot onto Level 1 Rainforest cyclorama (override with ?level=ds_01, al_01, sv_01, tg_01, wl_01, mg_01!)
  const requestedLevel = new URLSearchParams(window.location.search).get('level');
  const heroLevel =
    (requestedLevel ? ALL_LEVELS.find((l) => l.id === requestedLevel) : undefined) ??
    ALL_LEVELS.find((l) => l.id === 'rf_01') ??
    ALL_LEVELS[0];
  // Await real equirectangular HDRI probe for initial biome so Frame 0 already renders with true IBL!
  await engine.preloadBiomeEnvironment(heroLevel.biome).catch(() => {});
  gameLoop.loadLevel(heroLevel);
  gameLoop.setPhase('title');

  const onResize = () => garage.resize(window.innerWidth / Math.max(1, window.innerHeight));
  window.addEventListener('resize', onResize);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape') {
      ui.handleEscape();
      return;
    }
    if (garage.isActive()) {
      if (e.code === 'ArrowLeft') ui.stepGarage(-1);
      else if (e.code === 'ArrowRight') ui.stepGarage(1);
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      if (gameLoop.isEntryActive()) {
        gameLoop.skipEntry();
        return;
      }
      if (gameLoop.getPhase() === 'draw') gameLoop.launch();
      else if (gameLoop.getPhase() === 'title' && !ui.hasOpenOverlay()) ui.playFromTitle();
    } else if (e.code === 'KeyR') {
      if (gameLoop.getPhase() === 'run' || gameLoop.getPhase() === 'result') gameLoop.retry(false);
    } else if (e.code === 'KeyC') {
      if (gameLoop.getPhase() === 'draw') gameLoop.clearStroke();
    } else if (e.code === 'KeyV') {
      const m = gameLoop.cameraRig.cycleMode();
      const btn = document.getElementById('btn-cam-mode');
      if (btn) btn.textContent = `CAM: ${m.toUpperCase()}`;
      bus.emit('toast', `CAMERA: ${m.toUpperCase()}`);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Unlock WebAudio & skip intro crane fly-in immediately on first click/drag
  const unlockOnce = () => {
    audio.unlock();
    gameLoop.skipEntry();
    window.removeEventListener('pointerdown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce);

  // Opt-in read-only perf badge (ONLY visible when URL contains ?perf=1 — zero overhead otherwise!)
  const showPerf = new URLSearchParams(window.location.search).has('perf');
  let perfBadge: HTMLDivElement | null = null;
  const perfSamples: number[] = [];
  let perfLastUpdate = performance.now();
  if (showPerf) {
    perfBadge = document.createElement('div');
    perfBadge.id = 'perf-telemetry';
    perfBadge.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9999;padding:6px 10px;border-radius:6px;background:rgba(10,14,18,0.86);color:#7ef9c8;font:600 11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre;border:1px solid rgba(126,249,200,0.35);';
    document.body.appendChild(perfBadge);
  }

  let rafId = 0;
  let lastTime = performance.now();
  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const rawMs = now - lastTime;
    const dt = Math.min(0.05, rawMs / 1000);
    lastTime = now;
    engine.recordFrame(dt, gameLoop.getPhase() === 'paused');

    if (perfBadge) {
      if (rawMs > 0 && rawMs < 250) {
        perfSamples.push(rawMs);
        if (perfSamples.length > 60) perfSamples.shift();
      }
      if (now - perfLastUpdate >= 250 && perfSamples.length > 0) {
        perfLastUpdate = now;
        const st = engine.getRenderStats();
        const sorted = perfSamples.slice().sort((a, b) => a - b);
        const avg = perfSamples.reduce((a, b) => a + b, 0) / perfSamples.length;
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
        perfBadge.textContent = `calls:${st.calls} tris:${st.triangles} geom:${st.geometries} tex:${st.textures}\ndpr:${st.pixelRatio} q:${st.quality} avg:${avg.toFixed(1)}ms p95:${p95.toFixed(1)}ms fps:${Math.round(1000 / Math.max(0.1, avg))}`;
      }
    }

    if (garage.isActive()) {
      garage.update(dt);
      audio.updateEngine(false, 0, false);
      audio.updateWind(false, 0, 0, 0);
      if (!engine.isContextLost()) {
        engine.renderer.info.reset();
        garage.render(engine.renderer);
      }
    } else {
      gameLoop.update(dt);
      audio.updateEngine(
        gameLoop.getPhase() === 'run',
        gameLoop.vehicle.getSpeedMps(),
        gameLoop.vehicle.isBoostActive(),
      );
      const wind = gameLoop.getWindState();
      audio.updateWind(true, wind.currentWind, wind.gustEnvelope, wind.stormFactor);
      engine.render();
    }
  };
  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    garage.dispose();
    gameLoop.dispose();
    disposeCachedBackdropTextures();
    disposeCachedDeckSurfaceMaps();
    loader.dispose();
    physics.dispose();
    audio.dispose();
    engine.dispose();
    bus.clear();
  });
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap Sketch & Wreck: Stunt Lab', err);
});
