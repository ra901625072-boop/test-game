import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EventBus, FailReason, GamePhase, ResultSummary } from '../core/EventBus.ts';
import type { Engine } from '../core/Engine.ts';
import type { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import { SURFACE_SPECS } from '../physics/SurfaceMaterials.ts';
import type { LevelDefinition } from '../world/levels/types.ts';
import type { AssetLoader } from '../world/AssetLoader.ts';
import { applyArcaneRealism, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import { BiomeBuilder } from '../world/BiomeBuilder.ts';
import { createArcaneSkyDome } from '../shaders/ArcaneSkyDome.ts';
import { createPhotorealSkyDome, type CanyonSkyVariant } from '../shaders/PhotorealSkyDome.ts';
import { createRainforestSkyDome } from '../shaders/RainforestSkyDome.ts';
import { createDesertSkyDome } from '../shaders/DesertSkyDome.ts';
import { createArcaneWater } from '../shaders/ArcaneWaterShader.ts';
import { buildPhotorealCanyon, type PhotorealCanyonResult } from '../world/PhotorealCanyon.ts';
import { buildDesertWorld, type DesertDeckAnchors, type DesertWorldResult } from '../world/DesertWorld.ts';
import {
  buildRainforestWorld,
  createContactAOTexture,
  createSoftFoamTexture,
  createWetConcreteRoughnessMap,
  createWetPlankMaps,
  type RainforestDeckAnchors,
  type RainforestWorldResult,
} from '../world/RainforestWorld.ts';
import { createPlanarPuddleReflector, type PuddleReflectorHandle } from '../shaders/PlanarPuddleReflector.ts';
import { mergeStaticMeshesByMaterial } from '../world/mergeStaticMeshes.ts';
import { ParticleFX } from '../shaders/ParticleFX.ts';
import { DrawController } from './DrawController.ts';
import { DestructibleProps } from './DestructibleProps.ts';
import { StuntCameraRig } from './StuntCameraRig.ts';
import { VehicleRig } from './VehicleRig.ts';

interface StaticDeck {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

export class GameLoop {
  private staticGroup = new THREE.Group();
  private staticDecks: StaticDeck[] = [];
  private envGroup = new THREE.Group();
  private lightsGroup = new THREE.Group();
  private hintGroup = new THREE.Group();
  private currentLevel: LevelDefinition | null = null;
  private currentScript: BiomeColorScript | null = null;
  private phase: GamePhase = 'draw';
  private runTimer = 0;
  private totalTime = 0;
  private telemetryTick = 0;
  private resultPending = false;
  private maxX = -Infinity;
  private hitSpikesFlag = false;
  private lastCleared = false;
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();

  private skyDome: { mesh: THREE.Mesh; update: (t: number) => void; dispose: () => void } | null = null;
  private waterFloor: { mesh: THREE.Mesh; update: (t: number) => void; dispose: () => void } | null = null;
  private photorealCanyon: PhotorealCanyonResult | null = null;
  private rainforestWorld: RainforestWorldResult | null = null;
  private desertWorld: DesertWorldResult | null = null;
  private brushTex: THREE.Texture | null = null;
  private biomeBuilder = new BiomeBuilder();
  private balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  private foamRings: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  private levelDisposables: Array<{ dispose: () => void }> = [];
  private puddleReflectors: PuddleReflectorHandle[] = [];
  private animatedMaterials: THREE.ShaderMaterial[] = [];
  private beaconFlares: THREE.Sprite[] = [];
  private mirrorGuard: { isReflecting: boolean; skipObjects?: THREE.Object3D[]; puddleSkipObjects?: THREE.Object3D[] } = { isReflecting: false };
  private shadowDirty = true;
  private waterSplashTriggered = false;
  // Kinematic cinematic car drive-in entry state (Drive -> Brake Hold -> Full-Frame Zoom-Out)
  private entryActive = false;
  private entryTime = 0;
  private entryStartX = -32;
  private entryTargetX = -16;
  private entryBaseY = 2.34;
  private entryPrevX = -32;
  private entryLaunchX1 = -22;
  private entryShadowTick = 0;
  private entrySmokeTimer = 0;
  private entryBrakePunched = false;
  private entryRevealDone = false;
  private entryStage: 'drive' | 'hold' | 'zoom' | 'done' = 'done';
  private entryStageProgress = 0;
  // Tight, punchy 2.95s cinematic entry (Drive 1.30s -> Brake Settle 0.28s -> Crane Zoom-Out 1.37s)
  private readonly ENTRY_DRIVE_END = 1.30;
  private readonly ENTRY_HOLD_END = 1.58;
  private readonly ENTRY_ZOOM_END = 2.95;
  private chimneyTops: Array<{ x: number; y: number; z: number }> = [];
  private chimneyTimer = 0;
  private lbTopEl: HTMLElement | null = null;
  private lbBotEl: HTMLElement | null = null;
  private hudScrEl: HTMLElement | null = null;
  private lastLetterboxStr = '';
  private lastHudOpacityStr = '';

  public readonly drawController: DrawController;
  public readonly vehicle: VehicleRig;
  public readonly props: DestructibleProps;
  public readonly cameraRig: StuntCameraRig;
  public readonly fx: ParticleFX;

  constructor(
    private readonly engine: Engine,
    private readonly physics: PhysicsWorld,
    private readonly bus: EventBus,
    private readonly loader: AssetLoader,
  ) {
    this.staticGroup.name = 'StaticTrackRoot';
    this.envGroup.name = 'ArcaneEnvRoot';
    this.lightsGroup.name = 'LevelLightsRoot';
    this.hintGroup.name = 'HintArcRoot';
    this.engine.scene.add(this.lightsGroup, this.envGroup, this.staticGroup, this.hintGroup);

    this.drawController = new DrawController(this.engine.canvas, this.engine.camera, this.engine.scene, this.physics, this.bus, this.loader);
    this.vehicle = new VehicleRig(this.engine.scene, this.physics, this.bus);
    this.props = new DestructibleProps(this.engine.scene, this.physics, this.bus);
    this.cameraRig = new StuntCameraRig(this.engine.camera);
    this.fx = new ParticleFX(this.engine.scene);

    this.bus.on('impact', ({ intensity, worldPos, heavy }) => {
      this.cameraRig.triggerImpact(intensity, heavy);
      this.engine.pulseChromaticAberration(heavy ? 0.012 : 0.004);
      this.fx.spawnSparks(worldPos, 0xffd166, heavy ? 16 : 8, heavy ? 14 : 9);
      this.fx.spawnSmoke(worldPos, heavy ? 0x6b7b82 : 0xb59c7f, heavy ? 6 : 3, heavy ? 4.5 : 2.5);
      if (heavy) this.fx.spawnShockwave(worldPos, 0xffbe5c, 5.5);
    });
    this.bus.on('explosion', ({ worldPos }) => {
      this.cameraRig.triggerImpact(1.0, true);
      this.engine.pulseChromaticAberration(0.022);
      this.fx.spawnShockwave(worldPos, 0xff7b29, 11.5);
      this.fx.spawnSparks(worldPos, 0xff9f33, 24, 18);
      this.fx.spawnSmoke(worldPos, 0xff6e2b, 8, 6.5);
      this.fx.spawnSmoke(worldPos, 0x3b4950, 12, 5.0);
    });
    this.bus.on('coinCollect', () => {
      const p = this.vehicle.getPosition(this.tmpPos);
      this.fx.spawnSparks({ x: p.x, y: p.y + 0.6, z: p.z }, 0xffdf6b, 8, 7);
    });
    this.bus.on('starCollect', () => {
      const p = this.vehicle.getPosition(this.tmpPos);
      this.fx.spawnShockwave({ x: p.x, y: p.y + 0.8, z: p.z }, 0xffe066, 4.2);
      this.fx.spawnSparks({ x: p.x, y: p.y + 0.8, z: p.z }, 0xfff0a0, 12, 9);
    });
    this.bus.on('validationChange', (v) => {
      this.hintGroup.visible = this.phase === 'draw' && !v.hasStroke && (!this.entryActive || this.entryRevealDone);
      this.shadowDirty = true;
    });
    // Clicking anywhere while cinematic car entry / zoom-out plays skips cleanly without drawing a stray dot!
    this.drawController.onBeforePointerDown = () => {
      if (this.entryActive || this.cameraRig.isIntroActive()) {
        this.skipEntry();
        return true;
      }
      return false;
    };
  }

  async initAssets(): Promise<void> {
    await this.biomeBuilder.init(this.loader);
    this.brushTex = this.biomeBuilder.getBrushTexture();
    const script = this.engine.applyBiomeEnvironment('industrial');
    await Promise.all([
      this.vehicle.loadHeroModel(this.loader, script, this.brushTex),
      this.props.initAssets(this.loader),
    ]);
  }

  private getCanyonVariant(level: LevelDefinition): CanyonSkyVariant | null {
    if (level.biome === 'canyon_day') return 'day';
    if (level.biome === 'canyon_sunset') return 'sunset';
    if (level.biome === 'canyon_dusk') return 'dusk';
    return null;
  }

  private isPhotorealBiome(level: LevelDefinition): boolean {
    return this.getCanyonVariant(level) !== null || level.biome === 'rainforest' || level.biome === 'hot_desert';
  }

  private setupLighting(script: BiomeColorScript, level: LevelDefinition): void {
    // Clear previous lights
    while (this.lightsGroup.children.length > 0) this.lightsGroup.remove(this.lightsGroup.children[0]);

    const canyonVariant = this.getCanyonVariant(level);
    const isRainforest = level.biome === 'rainforest';
    const isHotDesert = level.biome === 'hot_desert';
    const isPhotoreal = canyonVariant !== null || isRainforest || isHotDesert;
    const isSunset = canyonVariant === 'sunset';
    const isDusk = canyonVariant === 'dusk';

    // Indirect fill: Hot Desert uses low cool twilight indigo-blue sky fill for rich golden-hour shadow contrast!
    if (isHotDesert) {
      const hemi = new THREE.HemisphereLight(0x5674c4, 0x4c2e1c, 0.40);
      this.lightsGroup.add(hemi);
    } else {
      const hemi = new THREE.HemisphereLight(
        isRainforest ? 0x5c7a82 : isDusk ? 0x4c588e : isSunset ? 0x8c78b4 : isPhotoreal ? 0x6ea8dc : script.hemiSky.getHex(),
        isRainforest ? 0x112520 : isDusk ? 0x161a2c : isSunset ? 0x2c202a : isPhotoreal ? 0x223846 : script.hemiGround.getHex(),
        isRainforest ? 0.68 : isDusk ? 0.84 : isSunset ? 0.88 : isPhotoreal ? 0.92 : 0.92,
      );
      this.lightsGroup.add(hemi);
    }

    // Tight high-res PCFSoftShadowMap — rich ~15° golden-hour sunset sun for Hot Desert!
    const key = new THREE.DirectionalLight(
      isHotDesert ? 0xffb466 : isRainforest ? 0xffe096 : isDusk ? 0xf27a44 : isSunset ? 0xff984c : isPhotoreal ? 0xffc878 : script.warmKeyColor.getHex(),
      isHotDesert ? 6.15 : isRainforest ? 4.95 : isDusk ? 3.35 : isSunset ? 4.55 : isPhotoreal ? 4.35 : 3.25,
    );
    const qTier = this.engine.getQuality();
    const isMob = this.engine.isMobile;
    const useLean = this.engine.isLeanProfile();
    const highLights = !useLean && (qTier === 'high' || qTier === 'ultra');
    if (isPhotoreal) {
      const smSize = isMob
        ? (qTier === 'ultra' || qTier === 'high' ? 1024 : 512)
        : (qTier === 'ultra' ? 4096 : qTier === 'high' ? 2048 : 1024);
      if (isRainforest) {
        // Golden monsoon sunbreak streaming diagonally from upper-right!
        key.position.set(56, 42, -20);
      } else if (isHotDesert) {
        // Low golden-hour sunset sun (~15° elevation) casting dramatic long violet-blue shadows!
        key.position.set(-86, 23, 15);
      } else {
        key.position.set(isDusk ? -62 : isSunset ? -58 : -52, isDusk ? 13 : isSunset ? 17 : 24, -14);
      }
      key.shadow.mapSize.set(smSize, smSize);
      key.shadow.radius = isRainforest ? 3.4 : isHotDesert ? 2.8 : 2.1;
      // Fit shadow frustum tightly around spawn -> finish gantry for razor-crisp soft shadows
      const leftPad = Math.min(-28, level.spawn.x - 10);
      const rightPad = Math.max(36, level.finishX + 10);
      key.shadow.camera.left = leftPad;
      key.shadow.camera.right = rightPad;
      key.shadow.camera.top = 18;
      key.shadow.camera.bottom = -13;
      key.shadow.camera.near = 10;
      key.shadow.camera.far = isHotDesert ? 155 : 135;
      key.shadow.bias = isHotDesert ? -0.00042 : -0.00022;
      key.shadow.normalBias = isHotDesert ? 0.032 : 0.016;
    } else {
      key.position.set(-28, 34, 24);
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.radius = 2.6;
      key.shadow.camera.left = -40;
      key.shadow.camera.right = 44;
      key.shadow.camera.top = 26;
      key.shadow.camera.bottom = -16;
      key.shadow.camera.near = 6;
      key.shadow.camera.far = 115;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.025;
    }
    key.castShadow = true;
    this.lightsGroup.add(key);

    // Extra directional fill lights skipped on Hot Desert so single low-angle sun + HDRI IBL drive photoreal contrast!
    if (!isHotDesert) {
      const kicker = new THREE.DirectionalLight(
        isRainforest ? 0x6ea6b5 : isDusk ? 0x5a7ac2 : isSunset ? 0x7ea0d8 : isPhotoreal ? 0xaad0f0 : script.rimColorSecondary.getHex(),
        isRainforest ? 0.68 : isDusk ? 1.15 : isSunset ? 0.95 : isPhotoreal ? 0.85 : 1.35,
      );
      kicker.position.set(isRainforest ? -28 : 26, 20, 26);
      this.lightsGroup.add(kicker);
    }

    if (isPhotoreal) {
      if (!isHotDesert) {
        // 1. Real warm/emerald water-bounce UP-FILL lighting deck underside soffits & H-beam web channels!
        const waterBounce = new THREE.DirectionalLight(
          isRainforest ? 0x389c8a : isDusk ? 0xd96e3c : isSunset ? 0xff9244 : 0xffbe6b,
          isRainforest ? 0.84 : isDusk ? 0.72 : isSunset ? 0.96 : 0.88,
        );
        waterBounce.position.set(isRainforest ? 8 : -18, -14, 16);
        this.lightsGroup.add(waterBounce);

        // 2. Gentle front key-fill for camera-facing pier rivets, crates, abutments & car clearcoat
        const frontFill = new THREE.DirectionalLight(
          isRainforest ? 0xc2deda : isDusk ? 0x9aaad0 : isSunset ? 0xffcca0 : 0xffe0bc,
          isRainforest ? 0.60 : isDusk ? 0.62 : isSunset ? 0.72 : 0.74,
        );
        frontFill.position.set(isRainforest ? 14 : -12, 10, 32);
        this.lightsGroup.add(frontFill);
      }

      // 3. Localized practical cyan glow right at EVERY launch/bridge anchor (high/ultra only; saves mobile fragment cost)
      if (highLights) {
        for (const a of level.anchors) {
          const anchorGlow = new THREE.PointLight(0x28e6ff, isDusk ? 18 : 14, 10.5, 2.0);
          anchorGlow.position.set(a.x, a.y + 0.45, 0.8);
          this.lightsGroup.add(anchorGlow);
        }
      }

      // 4. Local fiery warm glow around Stunt Rings & cool cyan glow over Boost Pads (non-lean desktop only)
      if (!useLean) {
        for (const p of level.props) {
          if (p.kind === 'ring') {
            const ringPt = new THREE.PointLight(0xff7b29, isDusk ? 46 : 26, 18, 1.6);
            ringPt.position.set(p.x, p.y, p.z ?? 0);
            this.lightsGroup.add(ringPt);
          }
        }
        for (const d of level.decks) {
          if (d.isBoostPad) {
            const bp = new THREE.PointLight(0x22e8ff, isDusk ? 30 : 18, 14, 1.7);
            bp.position.set((d.x1 + d.x2) * 0.5, (d.y1 + d.y2) * 0.5 + 1.2, 0);
            this.lightsGroup.add(bp);
          }
        }
      }

      // 5. Twin crimson beacon practical lights & headlight spill (high/ultra tiers)
      if (highLights) {
        for (const bz of [-2.9, 2.9]) {
          const bGlow = new THREE.PointLight(0xff3c28, isDusk ? 24 : 16, 13, 1.8);
          bGlow.position.set(level.finishX, level.finishY + 7.4, bz);
          this.lightsGroup.add(bGlow);
        }

        // 6. Subtle warm headlight spill ahead of the parked hero car on the wet launch deck!
        const headSpill = new THREE.PointLight(0xffdfa2, isDusk ? 18 : 9, isDusk ? 13 : 9, 2.0);
        headSpill.position.set(level.spawn.x + 3.4, level.spawn.y - 0.55, 0);
        this.lightsGroup.add(headSpill);
      }
    }

    if (level.biome === 'industrial') {
      // Sodium-vapor warm practical pools along factory front + gantry glow
      for (const lx of [-18, -4, 14, 24]) {
        const pt = new THREE.PointLight(0xffa64d, 38, 28, 1.5);
        pt.position.set(lx, 6.2, -9.5);
        this.lightsGroup.add(pt);
      }
      // Subtle chemtech cyan glow near the silo gauge
      const cyanPt = new THREE.PointLight(0x36e6e8, 32, 22, 1.6);
      cyanPt.position.set(2.5, 4.5, -10.5);
      this.lightsGroup.add(cyanPt);

      // Finish gantry crimson beacon wash
      const redPt = new THREE.PointLight(0xff4a3a, 24, 16, 1.6);
      redPt.position.set(level.finishX, level.finishY + 7.2, 0.5);
      this.lightsGroup.add(redPt);
    }
  }

  loadLevel(level: LevelDefinition): void {
    this.clearLevel();
    this.engine.resetPostFX();
    this.currentLevel = level;
    this.runTimer = 0;
    this.resultPending = false;
    this.hitSpikesFlag = false;
    this.lastCleared = false;
    this.maxX = level.spawn.x;
    this.physics.setGravityScale(level.gravityScale ?? 1.0);

    const script = this.engine.applyBiomeEnvironment(level.biome);
    this.currentScript = script;
    this.setupLighting(script, level);
    this.buildSkyAndWater(level, script);
    this.buildStaticDecks(level, script);
    this.buildEnvironment(level, script);
    this.buildHintArc(level);
    this.props.load(level.props, script, this.brushTex);
    this.drawController.setLevel(level);
    // Rest tires cleanly flush on deck (plus extra vertical lift for Monster Truck / Tractor!)
    this.vehicle.setBiomeWeathering(level.biome === 'hot_desert' ? 'desert' : 'rainforest');
    const spawnY = level.spawn.y - 1.24 + this.vehicle.getBodyOffsetY();
    this.vehicle.reset(level.spawn.x, spawnY, level.launchSpeedMps);
    this.cameraRig.setLevel(level);
    this.setPhase('draw');
    this.startEntryIfEligible(level, spawnY);
    this.engine.notifyLevelLoaded();
    this.shadowDirty = true;
    this.bus.emit('levelChange', level.id);
    this.emitTelemetry();
  }

  public markShadowDirty(): void {
    this.shadowDirty = true;
  }

  private buildSkyAndWater(level: LevelDefinition, script: BiomeColorScript): void {
    if (level.biome === 'hot_desert') {
      // Environment 02 — Hyper-real Hot Desert canyon grounded directly onto exact deck anchors!
      const launchDeck = level.decks.find((d) => d.id === 'launch') ?? level.decks[0];
      const landingDeck =
        level.decks.find((d) => d.id === 'landing' || d.id === 'trestle') ?? level.decks[level.decks.length - 1];
      const hasSolidLanding =
        landingDeck !== launchDeck &&
        Math.abs(landingDeck.y2 - landingDeck.y1) < 0.05 &&
        landingDeck.id === 'landing';
      const desertAnchors: DesertDeckAnchors = {
        launchX1: launchDeck.x1,
        launchX2: launchDeck.x2,
        launchY: launchDeck.y1,
        landingX1: landingDeck.x1,
        landingX2: landingDeck.x2,
        landingY: landingDeck.y2,
        hasSolidLanding,
      };
      const useLean = this.engine.isLeanProfile();
      this.desertWorld = buildDesertWorld(this.envGroup, this.loader, level.groundY, desertAnchors, useLean);
      this.skyDome = createDesertSkyDome(this.desertWorld.sunDir, useLean);
      this.envGroup.add(this.skyDome.mesh);
      this.engine.scene.fog = new THREE.FogExp2(0xc88d6e, 0.00145);
      this.engine.renderer.toneMappingExposure = 1.02;
      this.engine.bloomPass.strength = 0.22;
      this.engine.bloomPass.threshold = 1.06;
      this.engine.bloomPass.radius = 0.62;
      return;
    }

    if (level.biome === 'rainforest') {
      // Environment 01 — Photorealistic Tropical Rainforest with grounded deck embankments!
      const launchDeck = level.decks.find((d) => d.id === 'launch') ?? level.decks[0];
      const landingDeck =
        level.decks.find((d) => d.id === 'landing' || d.id === 'trestle') ?? level.decks[level.decks.length - 1];
      const deckAnchors: RainforestDeckAnchors = {
        launchX1: launchDeck.x1,
        launchX2: launchDeck.x2,
        launchY: launchDeck.y1,
        landingX1: landingDeck.x1,
        landingX2: landingDeck.x2,
        landingY: landingDeck.y2,
        launchSurface: launchDeck.surface,
        landingSurface: landingDeck.surface,
      };
      const useLean = this.engine.isLeanProfile();
      this.rainforestWorld = buildRainforestWorld(this.envGroup, this.loader, level.groundY, deckAnchors, useLean);
      this.mirrorGuard.skipObjects = this.rainforestWorld.reflectionSkipObjects;
      this.mirrorGuard.puddleSkipObjects = this.rainforestWorld.puddleSkipObjects;
      this.rainforestWorld.setMirrorPassGuard(this.mirrorGuard);
      this.skyDome = createRainforestSkyDome(this.rainforestWorld.sunDir, useLean);
      this.envGroup.add(this.skyDome.mesh);
      this.engine.scene.fog = new THREE.FogExp2(0x4b5f5e, 0.0044);
      this.engine.renderer.toneMappingExposure = 1.04;
      this.engine.bloomPass.strength = 0.28;
      this.engine.bloomPass.threshold = 0.96;
      return;
    }

    const canyonVariant = this.getCanyonVariant(level);
    if (canyonVariant !== null) {
      // Flagship Photorealistic Alpine Lake Canyon across Day (L01–L04), Sunset (L05–L08) & Dusk (L17–L20)!
      this.photorealCanyon = buildPhotorealCanyon(this.envGroup, this.loader, level.groundY, canyonVariant);
      this.skyDome = createPhotorealSkyDome(this.photorealCanyon.sunDir, canyonVariant);
      this.envGroup.add(this.skyDome.mesh);
      if (canyonVariant === 'day') {
        this.engine.scene.fog = new THREE.FogExp2(0x9ea8b2, 0.0020);
        this.engine.renderer.toneMappingExposure = 0.98;
        this.engine.bloomPass.strength = 0.16;
        this.engine.bloomPass.threshold = 1.2;
      } else if (canyonVariant === 'sunset') {
        this.engine.scene.fog = new THREE.FogExp2(0x9a7c82, 0.0022);
        this.engine.renderer.toneMappingExposure = 1.0;
        this.engine.bloomPass.strength = 0.19;
        this.engine.bloomPass.threshold = 1.12;
      } else {
        this.engine.scene.fog = new THREE.FogExp2(0x282b42, 0.0025);
        this.engine.renderer.toneMappingExposure = 1.04;
        this.engine.bloomPass.strength = 0.24;
        this.engine.bloomPass.threshold = 1.02;
      }
      this.balloons = this.photorealCanyon.balloons;
      return;
    }

    this.skyDome = createArcaneSkyDome(script);
    this.envGroup.add(this.skyDome.mesh);

    const isCanyon = level.biome.startsWith('canyon');
    const isFrozen = level.biome === 'frozen';
    const puddleMask = !isCanyon && !isFrozen
      ? this.loader.loadTexture('./assets/textures/l09/T_L09_Yard_PuddleMask.png', false, 1)
      : null;

    this.waterFloor = createArcaneWater({
      width: 320,
      depth: 220,
      mode: isFrozen ? 'ice' : isCanyon ? 'river' : 'puddles',
      baseColor: isFrozen ? 0x62a8cc : isCanyon ? 0x1e6b78 : 0x2c383e,
      shallowColor: isFrozen ? 0xaedcf0 : isCanyon ? 0x3596a3 : 0x3e4b52,
      reflectionTint: isFrozen ? 0xc2ddef : isCanyon ? 0xc99a82 : 0x455f67,
      warmHighlight: isFrozen ? 0xfff0d4 : isCanyon ? 0xffcc88 : 0xffaa52,
      puddleMask,
    });
    this.waterFloor.mesh.position.set(2, level.groundY, -28);
    this.envGroup.add(this.waterFloor.mesh);
  }

  private buildStaticDecks(level: LevelDefinition, script: BiomeColorScript): void {
    const isPhotoreal = this.isPhotorealBiome(level);
    const isRainforest = level.biome === 'rainforest';
    const isHotDesert = level.biome === 'hot_desert';
    const steelTex = this.loader.loadTexture(
      isHotDesert
        ? './assets/textures/desert/T_RustedSteel_Albedo.png'
        : isPhotoreal
          ? './assets/textures/hyper/T_RustSteel_Albedo.png'
          : './assets/textures/l09/T_L09_RustedSteel_Albedo.png',
      true,
      1,
    );
    const steelNorm = this.loader.loadTexture(
      isHotDesert
        ? './assets/textures/desert/T_RustedSteel_Normal.png'
        : isPhotoreal
          ? './assets/textures/hyper/T_RustSteel_Normal.png'
          : './assets/textures/l09/T_L09_RustedSteel_Normal.png',
      false,
      1,
    );
    const hazardTex = this.loader.loadTexture(
      isHotDesert
        ? './assets/textures/desert/T_HazardEdge_Albedo.png'
        : isPhotoreal
          ? './assets/textures/hyper/T_Hazard_Albedo.png'
          : './assets/textures/l09/T_L09_Hazard_Albedo.png',
      true,
      2,
    );
    const hazardNorm = this.loader.loadTexture(
      isHotDesert
        ? './assets/textures/desert/T_HazardEdge_Normal.png'
        : isPhotoreal
          ? './assets/textures/hyper/T_Hazard_Normal.png'
          : './assets/textures/l09/T_L09_Hazard_Normal.png',
      false,
      2,
    );
    const concreteTex = this.loader.loadTexture(
      isHotDesert ? './assets/textures/desert/T_ConcreteDeck_Albedo.png' : './assets/textures/hyper/T_WetConcrete_Albedo.png',
      true,
      1,
    );
    const concreteNorm = this.loader.loadTexture(
      isHotDesert ? './assets/textures/desert/T_ConcreteDeck_Normal.png' : './assets/textures/hyper/T_WetConcrete_Normal.png',
      false,
      1,
    );
    const qTier = this.engine.getQuality();
    const enablePuddleReflections = isRainforest && !this.engine.isLeanProfile() && (qTier === 'high' || qTier === 'ultra');
    const wetWoodMaps = isRainforest ? createWetPlankMaps(512) : null;
    const wetConcRough = isRainforest ? createWetConcreteRoughnessMap(256) : null;
    if (wetWoodMaps) this.levelDisposables.push(wetWoodMaps.map, wetWoodMaps.normalMap, wetWoodMaps.roughnessMap);
    if (wetConcRough) this.levelDisposables.push(wetConcRough);

    const steelMatRaw = new THREE.MeshStandardMaterial({
      color: isPhotoreal ? 0x9b8068 : 0x5c6870,
      map: steelTex,
      normalMap: steelNorm,
      normalScale: new THREE.Vector2(1.75, 1.75),
      roughness: isPhotoreal ? 0.62 : 0.44,
      metalness: isPhotoreal ? 0.42 : 0.78,
      envMapIntensity: isPhotoreal ? 1.35 : 1.0,
    });
    // #1 Realistic weathered rust drips, edge scratches & grime darkening inside joints!
    if (isPhotoreal) {
      steelMatRaw.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
varying vec3 vStWp;
varying vec3 vStWn;`)
          .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 swp = modelMatrix * vec4(transformed, 1.0);
vStWp = swp.xyz;
vStWn = normalize(mat3(modelMatrix) * objectNormal);`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
varying vec3 vStWp;
varying vec3 vStWn;
float stHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float stNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(stHash(i), stHash(i+vec2(1,0)), f.x), mix(stHash(i+vec2(0,1)), stHash(i+vec2(1,1)), f.x), f.y);
}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
{
  // Vertical rust streaks dripping down piers & subtle dark iron wear (zero white dots!)
  float streak = stNoise(vec2(vStWp.x * 3.8 + vStWp.z * 2.1, vStWp.y * 0.45));
  float rustMask = smoothstep(0.46, 0.78, streak);
  float wear = smoothstep(0.72, 0.94, stNoise(vec2(vStWp.x * 9.0, vStWp.y * 1.4 + vStWp.z * 6.0)));
  vec3 rustCol = vec3(0.44, 0.20, 0.10);
  diffuseColor.rgb = mix(diffuseColor.rgb, rustCol, rustMask * 0.46);
  diffuseColor.rgb *= (0.9 + 0.18 * wear);
  ${isRainforest ? `
  // Lush rainforest moss creeping onto damp steel piers & underside girders!
  float mossM = smoothstep(0.32, 0.85, stNoise(vec2(vStWp.x * 2.4 + vStWp.z * 1.9, vStWp.y * 1.3)));
  float mossH = smoothstep(-2.0, 2.2, vStWp.y) * smoothstep(0.15, 0.85, vStWn.y + 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.30, 0.11), mossM * mossH * 0.56);` : ''}
  // Subtle damp dark algae grime rising from lake waterline
  float wet = 1.0 - smoothstep(-10.2, -5.8, vStWp.y);
  diffuseColor.rgb *= (1.0 - wet * 0.32);
}`);
      };
    }
    const steelMat = isPhotoreal
      ? steelMatRaw
      : applyArcaneRealism(steelMatRaw, script, { rimStrength: 0.42, rimPower: 2.9, brushTexture: this.brushTex, shadowTintStrength: 0.2, brushStrength: 0.05 });

    const footingMat = new THREE.MeshStandardMaterial({
      color: 0xbab5aa,
      map: concreteTex,
      normalMap: concreteNorm,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.72,
      metalness: 0.04,
    });
    const softFoamTex = isPhotoreal ? createSoftFoamTexture() : null;
    const foamMat = softFoamTex
      ? new THREE.MeshBasicMaterial({
          map: softFoamTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshBasicMaterial({
          color: 0xeef3f6,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
        });
    if (softFoamTex) this.levelDisposables.push(softFoamTex);

    const hazardMatRaw = new THREE.MeshStandardMaterial({
      color: 0xf0b83a,
      map: hazardTex,
      normalMap: hazardNorm,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.48,
      metalness: 0.28,
    });
    const hazardMat = isPhotoreal
      ? hazardMatRaw
      : applyArcaneRealism(hazardMatRaw, script, { rimStrength: 0.32, brushTexture: this.brushTex, shadowTintStrength: 0.16, brushStrength: 0.05 });
    const boltMat = new THREE.MeshStandardMaterial({ color: 0x8b959c, roughness: 0.28, metalness: 0.92 });
    const laneMat = new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.62, metalness: 0.02 });
    const soffitAOMat = new THREE.MeshBasicMaterial({ color: 0x091119, transparent: true, opacity: 0.38, depthWrite: false });
    const wetSkirtMat = new THREE.MeshStandardMaterial({ color: 0x3f4338, roughness: 0.35, metalness: 0.08 });
    const capPlateGeo = new THREE.BoxGeometry(1.18, 0.16, 1.05);
    const basePlateGeo = new THREE.BoxGeometry(1.22, 0.14, 1.22);
    const anchorBoltGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.16, 6);
    const braceGeo = new THREE.BoxGeometry(2.1, 0.24, 0.24);
    const footGeo = isPhotoreal
      ? new THREE.CylinderGeometry(0.95, 1.48, 1.45, 4)
      : new THREE.BoxGeometry(1.75, 1.28, 1.75);
    if (isPhotoreal) footGeo.rotateY(Math.PI / 4);
    const wetSkirtGeo = new THREE.CylinderGeometry(1.36, 1.62, 0.52, 4);
    wetSkirtGeo.rotateY(Math.PI / 4);
    const footCapGeo = new THREE.BoxGeometry(1.62, 0.18, 1.62);
    const sharedFoamGeo = isPhotoreal ? new THREE.PlaneGeometry(4.4, 4.4) : new THREE.RingGeometry(1.22, 1.56, 20);
    const pierBoulderGeo = new THREE.DodecahedronGeometry(0.68, 1);
    const sharedPierAoTex = isHotDesert ? createContactAOTexture(128) : null;
    const sharedPierAoMat = sharedPierAoTex
      ? new THREE.MeshBasicMaterial({ map: sharedPierAoTex, transparent: true, opacity: 0.78, depthWrite: false })
      : null;
    const sharedPierAoGeo = sharedPierAoTex ? new THREE.PlaneGeometry(3.8, 3.8) : null;
    if (sharedPierAoTex && sharedPierAoMat && sharedPierAoGeo) {
      this.levelDisposables.push(sharedPierAoTex, sharedPierAoMat, sharedPierAoGeo);
    }
    this.levelDisposables.push(
      steelMat, footingMat, foamMat, hazardMat, boltMat, laneMat, soffitAOMat, wetSkirtMat,
      capPlateGeo, basePlateGeo, anchorBoltGeo, braceGeo, footGeo, wetSkirtGeo, footCapGeo, sharedFoamGeo, pierBoulderGeo,
    );

    for (const d of level.decks) {
      const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
      const ang = Math.atan2(d.y2 - d.y1, d.x2 - d.x1);
      const thick = d.thickness ?? 1.0;
      const width = d.width ?? 5.4;
      const mx = (d.x1 + d.x2) * 0.5;
      const my = (d.y1 + d.y2) * 0.5 - thick * 0.5;
      const surf = SURFACE_SPECS[d.surface];

      const repX = Math.max(1, Math.round(len / 7));
      const isIce = d.surface === 'ice';
      const isBoost = d.surface === 'boost';
      const isWetSteel = d.surface === 'wet_steel';
      const isTimber = d.surface === 'timber';
      const isDirt = d.surface === 'dirt';
      const isMonolith = isPhotoreal && d.id === 'pillar';

      if (isMonolith) {
        // Sculpted tapered basalt sea-stack / jungle spire island (L02 — Vine Spire & High Arc!)
        const rockTex = this.loader.loadTexture('./assets/textures/hyper/T_MountainRock_Hyper_Albedo.png', true, 1);
        const rockNorm = this.loader.loadTexture('./assets/textures/hyper/T_MountainRock_Hyper_Normal.png', false, 1);
        const grassAlpha = this.loader.loadTexture('./assets/textures/hyper/T_CliffGrass_Alpha.png', false, 1);
        grassAlpha.wrapS = THREE.ClampToEdgeWrapping;
        grassAlpha.wrapT = THREE.ClampToEdgeWrapping;

        const gY = d.groundY ?? level.groundY;
        const mGeo = new THREE.CylinderGeometry(len * 0.56, len * 1.18, thick, 24, 24, false);
        const mPos = mGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < mPos.count; i++) {
          let lx = mPos.getX(i);
          const ly = mPos.getY(i);
          let lz = mPos.getZ(i);
          const hNorm = Math.max(0, Math.min(1, (ly + thick * 0.5) / thick)); // 0 bottom waterline, 1 top cap
          // Organic wide rocky flared pedestal base narrowing smoothly toward flat plateau top
          const wideBase = 1.0 + Math.pow(1 - hNorm, 2.2) * 0.52;
          const ang = Math.atan2(lz, lx);
          const hexFacet = Math.cos(ang * 6.0 + hNorm * 1.8) * 0.14;
          const strata = Math.sin(ly * 1.75 + lx * 0.45) * 0.28 + Math.cos(ly * 3.1 - lz * 0.8) * 0.14;
          const stepLedge = (hNorm > 0.25 && hNorm < 0.72) ? Math.sin(hNorm * Math.PI * 5.0) * 0.16 : 0;
          const topDamp = hNorm > 0.90 ? 0.08 : 1.0;
          lx = lx * (wideBase + (hexFacet + stepLedge) * topDamp) + strata * topDamp * Math.cos(ang);
          lz = lz * ((width / len) * (wideBase + (hexFacet + stepLedge) * topDamp)) + strata * topDamp * Math.sin(ang);
          mPos.setXYZ(i, lx, ly, lz);
        }
        mGeo.computeVertexNormals();

        const monoMat = new THREE.MeshStandardMaterial({
          color: isRainforest ? 0x414849 : 0xbcb09d,
          map: rockTex,
          normalMap: rockNorm,
          normalScale: new THREE.Vector2(isRainforest ? 1.45 : 2.6, isRainforest ? 1.45 : 2.6),
          roughness: isRainforest ? 0.56 : 0.9,
          metalness: isRainforest ? 0.08 : 0.03,
          envMapIntensity: isRainforest ? 1.05 : 1.0,
        });
        monoMat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
varying vec3 vMonoWp;
varying vec3 vMonoWn;`)
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 mwp = modelMatrix * vec4(transformed, 1.0);
vMonoWp = mwp.xyz;
vMonoWn = normalize(mat3(modelMatrix) * objectNormal);`);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec3 vMonoWp;
varying vec3 vMonoWn;
float mnHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mnNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mnHash(i), mnHash(i+vec2(1,0)), f.x), mix(mnHash(i+vec2(0,1)), mnHash(i+vec2(1,1)), f.x), f.y);
}`)
            .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 mn = normalize(vMonoWn);
  float strata = sin(vMonoWp.y * 2.1 + vMonoWp.x * 0.45) * 0.5 + 0.5;
  float crack = smoothstep(0.68, 0.94, mnNoise(vec2(vMonoWp.x * 1.1, vMonoWp.y * 1.6 + vMonoWp.z * 0.8)));
  diffuseColor.rgb *= (0.60 + 0.42 * strata) * (1.0 - crack * 0.45);
  // Subtle muted deep forest-olive moss clinging to horizontal ledges (matches cliffs seamlessly!)
  float mNoise = mnNoise(vMonoWp.xz * 0.9 + vMonoWp.y * 0.35);
  float moss = smoothstep(0.42, 0.80, mn.y + (mNoise - 0.48) * 0.42) * ${isRainforest ? '0.78' : '0.58'};
  vec3 mossCol = ${isRainforest ? 'mix(vec3(0.025, 0.068, 0.028), vec3(0.082, 0.148, 0.052), mNoise)' : 'vec3(0.30, 0.39, 0.22)'};
  diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, moss);
  // Dark soaked algae waterline collar fading naturally into lagoon
  float wet = 1.0 - smoothstep(-10.1, -5.8, vMonoWp.y);
  diffuseColor.rgb *= (1.0 - wet * 0.52);
}`);
        };
        const monoMesh = new THREE.Mesh(mGeo, monoMat);
        monoMesh.position.set(mx, my, 0);
        monoMesh.castShadow = true;
        monoMesh.receiveShadow = true;
        this.staticGroup.add(monoMesh);
        this.levelDisposables.push(mGeo, monoMat);

        // Recessed weathered bolted steel rock-cap collar (clearly framed flush on the spire crest!)
        const capCollar = new THREE.Mesh(new THREE.BoxGeometry(len + 0.36, 0.32, width * 0.96), steelMat);
        capCollar.position.set(mx, d.y1 - 0.14, 0);
        capCollar.castShadow = true;
        capCollar.receiveShadow = true;
        this.staticGroup.add(capCollar);

        const warnGeo = new THREE.BoxGeometry(len * 0.84, 0.28, 0.14);
        const warnTex = hazardTex.clone();
        warnTex.wrapS = THREE.RepeatWrapping;
        warnTex.wrapT = THREE.RepeatWrapping;
        warnTex.repeat.set(1.3, 0.28);
        if (warnTex.image && (warnTex.image as HTMLImageElement).width > 0) warnTex.needsUpdate = true;
        const warnMat = hazardMat.clone();
        warnMat.map = warnTex;
        const warnBar = new THREE.Mesh(warnGeo, warnMat);
        warnBar.position.set(mx, d.y1 - 0.15, width * 0.56);
        this.staticGroup.add(warnBar);
        this.levelDisposables.push(capCollar.geometry, warnGeo, warnTex, warnMat);

        // Clustered wet mossy boulders grounding the flared spire base into the lagoon!
        for (let bi = 0; bi < 8; bi++) {
          const ang = (bi / 8) * Math.PI * 2 + 0.3;
          const dist = len * 0.92 + (bi % 2) * 0.85;
          const b = new THREE.Mesh(pierBoulderGeo, monoMat);
          const bs = 1.25 + (bi % 3) * 0.55;
          b.scale.set(bs * 1.25, bs * 0.72, bs);
          b.position.set(mx + Math.cos(ang) * dist, gY + 0.2 * bs, Math.sin(ang) * dist * 0.85);
          b.rotation.set(bi * 0.4, ang, bi * 0.2);
          b.castShadow = true;
          b.receiveShadow = true;
          this.staticGroup.add(b);
        }

        // Soft organic feathered water foam around the rocky talus base!
        const mFoamGeo = new THREE.PlaneGeometry(len * 4.4, width * 2.8);
        const mFoam = new THREE.Mesh(mFoamGeo, foamMat);
        mFoam.rotation.x = -Math.PI / 2;
        mFoam.position.set(mx, gY + 0.06, 0);
        this.staticGroup.add(mFoam);
        this.foamRings.push({ mesh: mFoam, phase: mx * 0.5 });
        this.levelDisposables.push(mFoamGeo);

        // Wild cliff grass & lush overhanging vines draping naturally off spire shoulders
        const tuftGeo = new THREE.PlaneGeometry(1.9, 1.3);
        const tuftMat = new THREE.MeshStandardMaterial({
          map: grassAlpha,
          color: isRainforest ? 0x4b7430 : 0x76844b,
          alphaTest: 0.35,
          side: THREE.DoubleSide,
          roughness: 0.82,
        });
        for (const [tx, ty, tz, rot] of [
          [d.x1 - 0.15, d.y1 - 1.4, width * 0.48, 0.2],
          [d.x2 + 0.15, d.y1 - 2.3, width * 0.48, -0.3],
          [mx - 0.6, d.y1 - 5.2, width * 0.58, 0.12],
          [mx + 1.2, d.y1 - 7.8, width * 0.66, -0.25],
          [mx - 1.8, gY + 2.4, width * 0.72, 0.35],
          [mx + 1.6, gY + 1.8, width * 0.74, -0.28],
        ] as Array<[number, number, number, number]>) {
          const tf = new THREE.Mesh(tuftGeo, tuftMat);
          tf.position.set(tx, ty, tz);
          tf.rotation.y = rot;
          this.staticGroup.add(tf);
        }
        this.levelDisposables.push(tuftGeo, tuftMat);

        // Exact static physics collider aligned flush with original blueprint box
        const rb = this.physics.world.createRigidBody(
          this.physics.rapier.RigidBodyDesc.fixed()
            .setTranslation(mx, my, 0)
            .setRotation({ x: 0, y: 0, z: Math.sin(ang * 0.5), w: Math.cos(ang * 0.5) }),
        );
        const col = this.physics.world.createCollider(
          this.physics.rapier.ColliderDesc.cuboid(len * 0.5, thick * 0.5, width * 0.5)
            .setFriction(surf.dynamicFriction)
            .setRestitution(surf.restitution),
          rb,
        );
        this.physics.registerColliderMeta(col, { tag: 'static_track', surface: d.surface });
        this.staticDecks.push({ body: rb, collider: col });
        continue;
      }

      // Grounded wet concrete/road/timber deck top (glossy puddle-like reflection on photoreal Canyon!)
      const useWetPlanks = isTimber && isRainforest && wetWoodMaps !== null;
      const isDesertSolidCliff = isHotDesert && d.id === 'landing' && Math.abs(ang) < 0.02;
      const deckTex = useWetPlanks
        ? wetWoodMaps!.map
        : this.loader.loadTexture(
            isBoost
              ? './assets/textures/pbr/T_BoostStrip_Albedo.png'
              : isIce
                ? './assets/textures/pbr/T_GlacialIce_Albedo.png'
                : isWetSteel
                  ? './assets/textures/l09/T_L09_Yard_Albedo.png'
                  : isHotDesert && isDirt
                    ? './assets/textures/desert/T_PlateauDirt_Albedo.png'
                    : isHotDesert
                      ? './assets/textures/desert/T_ConcreteDeck_Albedo.png'
                      : isTimber && isPhotoreal
                        ? './assets/textures/hyper/T_WoodCrate_Hyper_Albedo.png'
                        : isPhotoreal
                          ? './assets/textures/hyper/T_RoadDeck_Hyper_Albedo.png'
                          : './assets/textures/pbr/T_Asphalt_Albedo.png',
            true,
            repX,
          );
      const deckNorm = useWetPlanks
        ? wetWoodMaps!.normalMap
        : this.loader.loadTexture(
            isBoost
              ? './assets/textures/pbr/T_BoostStrip_Normal.png'
              : isIce
                ? './assets/textures/pbr/T_GlacialIce_Normal.png'
                : isWetSteel
                  ? './assets/textures/l09/T_L09_Yard_Normal.png'
                  : isHotDesert && isDirt
                    ? './assets/textures/desert/T_PlateauDirt_Normal.png'
                    : isHotDesert
                      ? './assets/textures/desert/T_ConcreteDeck_Normal.png'
                      : isTimber && isPhotoreal
                        ? './assets/textures/hyper/T_WoodCrate_Hyper_Normal.png'
                        : isPhotoreal
                          ? './assets/textures/hyper/T_RoadDeck_Hyper_Normal.png'
                          : './assets/textures/pbr/T_Asphalt_Normal.png',
            false,
            repX,
          );
      if (useWetPlanks) {
        deckTex.repeat.set(Math.max(1, Math.round(len / 5.5)), 2);
        deckNorm.repeat.set(Math.max(1, Math.round(len / 5.5)), 2);
        wetWoodMaps!.roughnessMap.repeat.set(Math.max(1, Math.round(len / 5.5)), 2);
      }
      const deckEmissive = isBoost
        ? this.loader.loadTexture('./assets/textures/pbr/T_BoostStrip_Emission.png', true, repX)
        : undefined;
      const deckRoughMap = useWetPlanks
        ? wetWoodMaps!.roughnessMap
        : isRainforest && !isBoost && !isIce && !isWetSteel && !isTimber && wetConcRough
          ? wetConcRough
          : undefined;
      if (deckRoughMap && !useWetPlanks) {
        deckRoughMap.repeat.set(repX, 1);
      }

      const deckMatRaw = new THREE.MeshStandardMaterial({
        color: isIce
          ? 0xc2e6f5
          : isWetSteel
            ? 0x808c94
            : isBoost
              ? 0xffffff
              : useWetPlanks
                ? 0xd6c0a8
                : isHotDesert && isDirt
                  ? 0xe8d0aa
                  : isHotDesert
                    ? 0xd8d0c4
                    : isTimber && isPhotoreal
                      ? 0x9c7b5a
                      : isPhotoreal
                        ? (isRainforest ? 0x868a88 : 0xb4afa8)
                        : 0x9b9da2,
        map: deckTex,
        normalMap: deckNorm,
        normalScale: new THREE.Vector2(isIce ? 1.15 : useWetPlanks ? 1.85 : isHotDesert ? 1.1 : 1.45, isIce ? 1.15 : useWetPlanks ? 1.85 : isHotDesert ? 1.1 : 1.45),
        ...(deckRoughMap ? { roughnessMap: deckRoughMap } : {}),
        ...(deckEmissive ? { emissiveMap: deckEmissive } : {}),
        emissive: isBoost ? new THREE.Color(0x22e8ff) : new THREE.Color(0x000000),
        emissiveIntensity: isBoost ? 1.65 : 0,
        roughness: deckRoughMap ? 1.0 : isIce ? 0.14 : isHotDesert ? (isDirt ? 0.92 : 0.84) : isTimber ? (isRainforest ? 0.34 : 0.78) : isPhotoreal ? (isRainforest ? 0.18 : 0.22) : isWetSteel ? 0.28 : 0.72,
        metalness: isWetSteel ? 0.38 : isBoost ? 0.6 : isHotDesert ? 0.04 : isTimber ? (isRainforest ? 0.10 : 0.05) : isPhotoreal ? (isRainforest ? 0.28 : 0.28) : 0.08,
        envMapIntensity: isHotDesert ? 0.82 : isPhotoreal ? (isTimber ? (isRainforest ? 1.65 : 0.9) : 1.85) : 1.0,
      });
      const deckMat = isPhotoreal
        ? deckMatRaw
        : applyArcaneRealism(deckMatRaw, script, { rimStrength: 0.28, brushTexture: this.brushTex, brushScale: 0.22, brushStrength: 0.04, shadowTintStrength: 0.14 });

      const mesh = new THREE.Mesh(
        isDesertSolidCliff ? new THREE.PlaneGeometry(len + 1.4, width + 1.6, 1, 1) : new THREE.BoxGeometry(len, thick, width),
        deckMat,
      );
      if (isDesertSolidCliff) {
        // Ragged organic desert dirt/concrete landing pad with tire tracks & windblown sand feathering (NO orange sticker box!)
        const padMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: deckTex,
          normalMap: deckNorm,
          normalScale: new THREE.Vector2(1.45, 1.45),
          roughness: 0.94,
          metalness: 0.02,
          transparent: true,
          alphaTest: 0.02,
          depthWrite: true,
          envMapIntensity: 0.52,
        });
        padMat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec2 vPadUv;\nvarying vec3 vPadWp;`)
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\nvPadUv = uv;\nvPadWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec2 vPadUv;\nvarying vec3 vPadWp;\nfloat pdHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat pdNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(pdHash(i),pdHash(i+vec2(1,0)),f.x),mix(pdHash(i+vec2(0,1)),pdHash(i+vec2(1,1)),f.x),f.y);}`)
            .replace('#include <map_fragment>', `#include <map_fragment>
{
  // Weathered dusty grey-tan concrete/packed-earth track surface (never flat orange sticker!)
  float n1 = pdNoise(vPadWp.xz * 0.42);
  float n2 = pdNoise(vPadWp.xz * 1.65 + 4.3);
  vec3 dirtBase = mix(vec3(0.32, 0.24, 0.16), vec3(0.50, 0.39, 0.27), n1 * 0.65 + n2 * 0.35);
  // Subtle drifted golden sand encroaching along the outer rim & patches
  float edgeY = abs(vPadUv.y - 0.5) * 2.0;
  float edgeX = max(0.0, 0.08 - vPadUv.x) / 0.08;
  float sandDrift = clamp(smoothstep(0.45, 0.96, edgeY + (n1 - 0.5) * 0.42) + edgeX * 0.65, 0.0, 1.0);
  vec3 driftedSand = vec3(0.58, 0.43, 0.26);
  // Dual weathered dark rubber/compacted dirt tire tracks heading straight through the finish gantry!
  float trL = exp(-pow((vPadUv.y - 0.34) / 0.068, 2.0));
  float trR = exp(-pow((vPadUv.y - 0.66) / 0.068, 2.0));
  float tracks = (trL + trR) * (0.48 + 0.52 * n2) * smoothstep(0.0, 0.12, vPadUv.x);
  vec3 col = mix(diffuseColor.rgb * 0.55 + dirtBase * 0.45, driftedSand, sandDrift * 0.72);
  col = mix(col, vec3(0.14, 0.11, 0.085), tracks * 0.44);
  // Organic ragged alpha edge fading into the sandstone cliff top (zero sharp rectangular border!)
  float ragMask = 1.0 - smoothstep(0.68, 0.98, edgeY + (n1 - 0.5) * 0.36 + (n2 - 0.5) * 0.14);
  float leftRag = smoothstep(0.0, 0.14, vPadUv.x + (n1 - 0.5) * 0.08);
  diffuseColor.rgb = col;
  diffuseColor.a = clamp(ragMask * leftRag, 0.0, 1.0);
}`);
        };
        padMat.customProgramCacheKey = () => 'desert_ragged_landing_pad_v1';
        mesh.material = padMat;
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(mx, d.y1 + 0.015, 0);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        this.levelDisposables.push(padMat);
      } else {
        mesh.position.set(mx, my, 0);
        mesh.rotation.z = ang;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      this.staticGroup.add(mesh);
      this.levelDisposables.push(mesh.geometry, deckMat);

      // Real-time planar wet puddle reflection overlay (staggered alternating frames + compact RT!)
      if (enablePuddleReflections && Math.abs(ang) < 0.02 && !isBoost && !isIce && len >= 8) {
        const puddle = createPlanarPuddleReflector({
          width: len - 0.6,
          depth: width - 0.5,
          textureWidth: 256,
          textureHeight: 128,
          puddleStrength: isTimber ? 0.78 : 0.90,
          puddleThreshold: isTimber ? 0.36 : 0.30,
          isTimber,
          updateEvery: 2,
          updateOffset: this.puddleReflectors.length,
          mirrorGuard: this.mirrorGuard,
        });
        puddle.mesh.position.set(mx, d.y1 + 0.016, 0);
        puddle.mesh.name = `PlanarPuddle_${d.id}`;
        this.envGroup.add(puddle.mesh);
        this.puddleReflectors.push(puddle);
      }

      // Painted hazard stripe apron on camera-facing lip (+Z) — skip on solid sandstone desert cliff plateau!
      const trimMat = hazardMat.clone();
      const trimTex = hazardTex.clone();
      trimTex.wrapS = THREE.RepeatWrapping;
      trimTex.wrapT = THREE.RepeatWrapping;
      trimTex.repeat.set(Math.max(1, Math.round(len / 1.8)), 0.35);
      if (trimTex.image && (trimTex.image as HTMLImageElement).width > 0) trimTex.needsUpdate = true;
      trimMat.map = trimTex;
      if (!isDesertSolidCliff) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(len, 0.34, 0.14), trimMat);
        trim.position.set(mx, my + thick * 0.26, width * 0.5 + 0.05);
        trim.rotation.z = ang;
        this.staticGroup.add(trim);

        const flange = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.26), steelMat);
        this.levelDisposables.push(trim.geometry, flange.geometry);
        flange.position.set(mx, my - thick * 0.42, width * 0.5 + 0.06);
        flange.rotation.z = ang;
        this.staticGroup.add(flange);
      }
      this.levelDisposables.push(trimMat, trimTex);

      // Bolted rusted-steel end-plate caps sealing the jump lip edges (skip on solid sandstone desert cliff!)
      if (isPhotoreal && !isDesertSolidCliff) {
        const endCapGeo = new THREE.BoxGeometry(0.18, thick + 0.08, width + 0.12);
        const capA = new THREE.Mesh(endCapGeo, steelMat);
        capA.position.set(d.x1 - 0.05, d.y1 - thick * 0.5, 0);
        const capB = new THREE.Mesh(endCapGeo, steelMat);
        capB.position.set(d.x2 + 0.05, d.y2 - thick * 0.5, 0);
        this.staticGroup.add(capA, capB);
        this.levelDisposables.push(endCapGeo);
      }

      // Top corner hazard border apron on RainForest launch deck (matches reference image!)
      if (isRainforest && d.id === 'launch' && len > 8) {
        const edgeHazardGeo = new THREE.PlaneGeometry(len - 0.2, 0.48);
        const edgeHazard = new THREE.Mesh(edgeHazardGeo, trimMat);
        edgeHazard.rotation.x = -Math.PI / 2;
        edgeHazard.position.set(mx, d.y1 + 0.012, width * 0.5 - 0.26);
        edgeHazard.receiveShadow = true;
        this.staticGroup.add(edgeHazard);
        this.levelDisposables.push(edgeHazardGeo);
      }

      // Subtle dashed centerline road markings on asphalt/concrete decks only (keep desert dirt cliff & timber clean!)
      if (!isBoost && !isIce && !isTimber && !isDirt && len > 6) {
        const dashCount = Math.floor(len / 3.5);
        const dashGeo = new THREE.BoxGeometry(1.4, 0.025, 0.18);
        for (let di = 0; di < dashCount; di++) {
          const t = (di + 0.5) / dashCount;
          const dx = THREE.MathUtils.lerp(d.x1 + 1.0, d.x2 - 1.0, t);
          const dy = THREE.MathUtils.lerp(d.y1, d.y2, t) + 0.015;
          const dash = new THREE.Mesh(dashGeo, laneMat);
          dash.position.set(dx, dy, 0);
          dash.rotation.z = ang;
          dash.receiveShadow = true;
          this.staticGroup.add(dash);
        }
      }

      // Rear industrial safety guardrail (-Z edge — skip on solid desert cliff plateau!)
      if (d.id !== 'spike_pit' && d.id !== 'pit' && !isDesertSolidCliff) {
        const railY = (d.y1 + d.y2) * 0.5;
        const railTop = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.09), steelMat);
        railTop.position.set(mx, railY + (isPhotoreal ? 0.92 : 0.55), -width * 0.5 + 0.15);
        railTop.rotation.z = ang;
        this.staticGroup.add(railTop);
        // Guardrail stanchion posts & horizontal pipes cast/receive crisp shadows!
        railTop.castShadow = true;
        railTop.receiveShadow = true;
        if (isPhotoreal) {
          const railMid = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.06), steelMat);
          railMid.position.set(mx, railY + 0.52, -width * 0.5 + 0.15);
          railMid.rotation.z = ang;
          railMid.castShadow = true;
          railMid.receiveShadow = true;
          this.staticGroup.add(railMid);
        }
        // Repeating steel guardrail posts
        const postCount = Math.max(2, Math.floor(len / 4.2));
        for (let pi = 0; pi <= postCount; pi++) {
          const t = pi / postCount;
          const px = THREE.MathUtils.lerp(d.x1 + 0.5, d.x2 - 0.5, t);
          const py = THREE.MathUtils.lerp(d.y1, d.y2, t);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, isPhotoreal ? 0.98 : 0.62, 0.11), boltMat);
          post.position.set(px, py + (isPhotoreal ? 0.48 : 0.3), -width * 0.5 + 0.15);
          post.castShadow = true;
          post.receiveShadow = true;
          this.staticGroup.add(post);
        }
      }

      // Deck flange bolt heads repeating cleanly along camera-facing girder (+Z) via InstancedMesh!
      if (isPhotoreal && !isDesertSolidCliff && len > 6) {
        const boltCount = Math.floor(len / 1.4);
        const boltGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.08, 6);
        boltGeo.rotateX(Math.PI / 2);
        const bolts = new THREE.InstancedMesh(boltGeo, boltMat, boltCount);
        const bDummy = new THREE.Object3D();
        for (let bi = 0; bi < boltCount; bi++) {
          const t = (bi + 0.5) / boltCount;
          bDummy.position.set(
            THREE.MathUtils.lerp(d.x1 + 0.5, d.x2 - 0.5, t),
            my - thick * 0.42,
            width * 0.5 + 0.19,
          );
          bDummy.updateMatrix();
          bolts.setMatrixAt(bi, bDummy.matrix);
        }
        bolts.instanceMatrix.needsUpdate = true;
        this.staticGroup.add(bolts);
        this.levelDisposables.push(boltGeo);
      }

      // Grounded TRUE H-BEAM Steel Piers (skipped when resting directly on solid desert sandstone cliff!)
      const gY = d.groundY ?? level.groundY;
      const pierCount = isDesertSolidCliff ? 0 : Math.max(2, Math.floor(len / 8.5) + 1);
      for (let i = 0; i < pierCount; i++) {
        const t = i / (pierCount - 1);
        const px = THREE.MathUtils.lerp(d.x1 + 1.2, d.x2 - 1.2, t);
        const topY = THREE.MathUtils.lerp(d.y1, d.y2, t) - thick;
        const h = Math.max(0.5, topY - gY);

        if (isPhotoreal) {
          // Transverse steel cross-tie + diagonal X-bracing connecting front & rear pier columns!
          const tie = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, width * 0.84), steelMat);
          tie.position.set(px, topY - 1.35, 0);
          tie.castShadow = true;
          tie.receiveShadow = true;
          this.staticGroup.add(tie);
          const lowTie = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, width * 0.84), steelMat);
          lowTie.position.set(px, gY + Math.min(2.6, h * 0.28), 0);
          this.staticGroup.add(lowTie);
          if (h > 4.5) {
            const diagLen = Math.hypot(width * 0.82, h * 0.56);
            const diagAng = Math.atan2(h * 0.56, width * 0.82);
            const dGeo = new THREE.BoxGeometry(0.14, 0.16, diagLen);
            const dA = new THREE.Mesh(dGeo, steelMat);
            dA.position.set(px, gY + h * 0.52, 0);
            dA.rotation.x = diagAng;
            const dB = new THREE.Mesh(dGeo, steelMat);
            dB.position.set(px, gY + h * 0.52, 0);
            dB.rotation.x = -diagAng;
            this.staticGroup.add(dA, dB);
            this.levelDisposables.push(dGeo);
          }
          // Soffit AO crease shadow strip right where deck overhang shades the upper piers!
          const soffitAO = new THREE.Mesh(
            new THREE.BoxGeometry(1.18, 0.55, width * 0.92),
            soffitAOMat,
          );
          soffitAO.position.set(px, topY - 0.24, 0);
          this.staticGroup.add(soffitAO);
        }

        for (const zSide of [-width * 0.42, width * 0.42]) {
          if (isPhotoreal) {
            // Authentic 3-part H-Beam column (outer flange + recessed web + inner flange)
            const web = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.72), steelMat);
            web.position.set(px, gY + h * 0.5, zSide);
            web.castShadow = true;
            web.receiveShadow = true;
            const flL = new THREE.Mesh(new THREE.BoxGeometry(0.84, h, 0.14), steelMat);
            flL.position.set(px, gY + h * 0.5, zSide - 0.34);
            flL.castShadow = true;
            const flR = new THREE.Mesh(new THREE.BoxGeometry(0.84, h, 0.14), steelMat);
            flR.position.set(px, gY + h * 0.5, zSide + 0.34);
            flR.castShadow = true;
            this.staticGroup.add(web, flL, flR);

            // Riveted steel gusset cap + base plate with 4 corner anchor bolts
            const capPlate = new THREE.Mesh(capPlateGeo, boltMat);
            capPlate.position.set(px, topY - 0.08, zSide);
            const basePlate = new THREE.Mesh(basePlateGeo, boltMat);
            basePlate.position.set(px, gY + 1.06, zSide);
            this.staticGroup.add(capPlate, basePlate);
            for (const [bx, bz] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) {
              const ab = new THREE.Mesh(anchorBoltGeo, boltMat);
              ab.position.set(px + bx, gY + 1.15, zSide + bz);
              this.staticGroup.add(ab);
            }
          } else {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(0.84, h, 0.84), steelMat);
            pier.position.set(px, gY + h * 0.5, zSide);
            pier.castShadow = true;
            pier.receiveShadow = true;
            this.staticGroup.add(pier);
          }

          // Diagonal gusset brace near top of pier (authentic steel truss silhouette!)
          const brace = new THREE.Mesh(braceGeo, steelMat);
          brace.position.set(px + (i === pierCount - 1 ? -0.82 : 0.82), topY - 0.92, zSide);
          brace.rotation.z = i === pierCount - 1 ? -0.68 : 0.68;
          brace.castShadow = true;
          brace.receiveShadow = true;
          this.staticGroup.add(brace);

          // Weathered concrete footing block + darker wet waterline staining collar + chamfered cap!
          const foot = new THREE.Mesh(footGeo, isPhotoreal ? footingMat : hazardMat);
          foot.position.set(px, gY + 0.36, zSide);
          foot.castShadow = true;
          foot.receiveShadow = true;
          this.staticGroup.add(foot);

          if (isPhotoreal && !isHotDesert) {
            // Sloped battered concrete pedestal + damp algae waterline skirt + boulders + soft ripple foam (water biomes only!)
            const wetSkirt = new THREE.Mesh(wetSkirtGeo, wetSkirtMat);
            wetSkirt.position.set(px, gY + 0.16, zSide);
            this.staticGroup.add(wetSkirt);

            const cap = new THREE.Mesh(footCapGeo, footingMat);
            cap.position.set(px, gY + 1.02, zSide);
            cap.receiveShadow = true;
            this.staticGroup.add(cap);

            // Wet mossy river boulders clustering organically around submerged pier bases
            for (const [ox, oz, sc] of [[-0.95, 0.65, 0.85], [0.85, 0.72, 0.72], [0.15, -1.05, 0.78]]) {
              const rb = new THREE.Mesh(pierBoulderGeo, wetSkirtMat);
              rb.position.set(px + ox, gY + 0.12 * sc, zSide + oz);
              rb.scale.set(sc * 1.25, sc * 0.65, sc);
              rb.rotation.set(ox, oz * 2, 0.3);
              this.staticGroup.add(rb);
            }

            const foam = new THREE.Mesh(sharedFoamGeo, foamMat);
            foam.rotation.x = -Math.PI / 2;
            foam.position.set(px, gY + 0.05, zSide);
            this.staticGroup.add(foam);
            this.foamRings.push({ mesh: foam, phase: px * 0.7 + zSide });
          } else if (isHotDesert && sharedPierAoGeo && sharedPierAoMat) {
            // Clean dry desert concrete pedestal plinth + shared instanced-friendly Contact AO decal!
            const cap = new THREE.Mesh(footCapGeo, footingMat);
            cap.position.set(px, gY + 1.00, zSide);
            cap.castShadow = true;
            cap.receiveShadow = true;
            this.staticGroup.add(cap);
            const pAo = new THREE.Mesh(sharedPierAoGeo, sharedPierAoMat);
            pAo.rotation.x = -Math.PI / 2;
            pAo.position.set(px, gY + 0.04, zSide);
            pAo.userData.skipGTAO = true;
            this.staticGroup.add(pAo);
          }
        }
      }

      // Physics static box collider aligned flush with top driving face
      const rb = this.physics.world.createRigidBody(
        this.physics.rapier.RigidBodyDesc.fixed()
          .setTranslation(mx, my, 0)
          .setRotation({ x: 0, y: 0, z: Math.sin(ang * 0.5), w: Math.cos(ang * 0.5) }),
      );
      const col = this.physics.world.createCollider(
        this.physics.rapier.ColliderDesc.cuboid(len * 0.5, thick * 0.5, width * 0.5)
          .setFriction(surf.dynamicFriction)
          .setRestitution(surf.restitution),
        rb,
      );
      this.physics.registerColliderMeta(col, { tag: 'static_track', surface: d.surface });
      this.staticDecks.push({ body: rb, collider: col });
    }

    // Finish Gantry Arch: use hero riveted steel gantry on Industrial AND all photoreal Canyon levels!
    const heroGantry = this.biomeBuilder.getHeroGantry();
    if ((level.biome === 'industrial' || isPhotoreal) && heroGantry) {
      const gClone = heroGantry.clone(true);
      this.biomeBuilder.styleL09Materials(gClone, script);
      gClone.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) if (m) this.levelDisposables.push(m);
        }
      });
      gClone.position.set(level.finishX, level.finishY, 0);
      gClone.scale.setScalar(1.0);
      this.staticGroup.add(gClone);
      // Grounded soft radial Contact AO shadow under both finish gantry plinths!
      const gAoTex = createContactAOTexture(128);
      const gAoMat = new THREE.MeshBasicMaterial({ map: gAoTex, transparent: true, opacity: 0.92, depthWrite: false });
      const gAoGeo = new THREE.PlaneGeometry(3.2, 3.2);
      this.levelDisposables.push(gAoTex, gAoMat, gAoGeo);
      for (const gz of [-2.85, 2.85]) {
        const gAo = new THREE.Mesh(gAoGeo, gAoMat);
        gAo.rotation.x = -Math.PI / 2;
        gAo.position.set(level.finishX, level.finishY + 0.02, gz);
        gAo.userData.skipGTAO = true;
        this.staticGroup.add(gAo);
      }
      // Animated rippling checkered cloth banner + additive crimson beacon lens flares on Rainforest & Hot Desert!
      if (isRainforest || isHotDesert) {
        gClone.updateMatrixWorld(true);
        const bannerReplacers: Array<{ old: THREE.Mesh; box: THREE.Box3; mat: THREE.Material }> = [];
        const beaconPositions: THREE.Vector3[] = [];
        gClone.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const m = o.material;
          if (m instanceof THREE.MeshStandardMaterial) {
            if (m.name.includes('Banner')) {
              const b = new THREE.Box3().setFromObject(o);
              bannerReplacers.push({ old: o, box: b, mat: m });
            } else if (m.name.includes('RedBeacon')) {
              m.emissive.setHex(0xff2c1a);
              m.emissiveIntensity = 5.4;
              const b = new THREE.Box3().setFromObject(o);
              beaconPositions.push(b.getCenter(new THREE.Vector3()));
            }
          }
        });
        const checkerTex = this.loader.loadTexture('./assets/textures/pbr/T_CheckerBanner_Hyper_Albedo.png', true, 1);
        for (const br of bannerReplacers) {
          br.old.visible = false;
          const sz = br.box.getSize(new THREE.Vector3());
          const ctr = br.box.getCenter(new THREE.Vector3());
          const spanZ = Math.max(sz.z, sz.x, 4.4);
          const spanY = Math.max(sz.y, 1.15);
          const clothGeo = new THREE.PlaneGeometry(spanZ, spanY, 20, 8);
          clothGeo.rotateY(Math.PI / 2);
          const clothMat = new THREE.ShaderMaterial({
            side: THREE.DoubleSide,
            uniforms: {
              uMap: { value: checkerTex },
              uTime: { value: 0 },
              uHalfY: { value: spanY * 0.5 },
            },
            vertexShader: /* glsl */ `
              uniform float uTime;
              uniform float uHalfY;
              varying vec2 vUv;
              varying float vWave;
              void main() {
                vUv = uv;
                vec3 p = position;
                float hang = clamp((uHalfY - p.y) / max(0.01, uHalfY * 2.0), 0.0, 1.0);
                float w = sin(p.z * 2.4 + uTime * 4.2) * 0.18 + sin(p.y * 3.8 - uTime * 5.6) * 0.07;
                p.x += w * (0.25 + hang * 0.95);
                vWave = w;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
              }
            `,
            fragmentShader: /* glsl */ `
              uniform sampler2D uMap;
              varying vec2 vUv;
              varying float vWave;
              void main() {
                vec3 c = texture2D(uMap, vUv).rgb * (0.82 + vWave * 0.85);
                gl_FragColor = vec4(c, 1.0);
              }
            `,
          });
          const cloth = new THREE.Mesh(clothGeo, clothMat);
          cloth.position.copy(ctr);
          cloth.castShadow = true;
          this.envGroup.add(cloth);
          this.animatedMaterials.push(clothMat);
          this.levelDisposables.push(clothGeo, clothMat);
        }

        // Additive crimson glass beacon lens-flare glow sprites matching reference!
        const flareCanvas = document.createElement('canvas');
        flareCanvas.width = 128;
        flareCanvas.height = 128;
        const fCtx = flareCanvas.getContext('2d')!;
        const fg = fCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
        fg.addColorStop(0, 'rgba(255,220,210,1.0)');
        fg.addColorStop(0.22, 'rgba(255,60,40,0.85)');
        fg.addColorStop(0.60, 'rgba(255,28,16,0.20)');
        fg.addColorStop(1, 'rgba(255,10,10,0.0)');
        fCtx.fillStyle = fg;
        fCtx.fillRect(0, 0, 128, 128);
        const flareTex = new THREE.CanvasTexture(flareCanvas);
        flareTex.colorSpace = THREE.SRGBColorSpace;
        const flareMat = new THREE.SpriteMaterial({
          map: flareTex,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const targets = beaconPositions.length > 0
          ? beaconPositions
          : [new THREE.Vector3(level.finishX, level.finishY + 7.25, -2.85), new THREE.Vector3(level.finishX, level.finishY + 7.25, 2.85)];
        for (const bp of targets) {
          const sp = new THREE.Sprite(flareMat);
          sp.position.copy(bp);
          sp.scale.set(1.55, 1.55, 1);
          this.envGroup.add(sp);
          this.beaconFlares.push(sp);
        }
        this.levelDisposables.push(flareTex, flareMat);

        // Coiled dock rope props beside the right gantry plinth (matches reference image!)
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0x826a48, roughness: 0.92, metalness: 0.02 });
        const ropeGeo = new THREE.TorusGeometry(0.42, 0.09, 8, 20);
        this.levelDisposables.push(ropeMat, ropeGeo);
        for (const [rx, ry, rz] of [
          [level.finishX - 2.2, level.finishY + 0.09, 2.1],
          [level.finishX - 2.2, level.finishY + 0.22, 2.1],
          [level.finishX + 1.8, level.finishY + 0.09, -1.9],
        ] as Array<[number, number, number]>) {
          const coil = new THREE.Mesh(ropeGeo, ropeMat);
          coil.rotation.x = Math.PI / 2;
          coil.scale.setScalar(ry > level.finishY + 0.15 ? 0.78 : 1.0);
          coil.position.set(rx, ry, rz);
          coil.castShadow = true;
          coil.receiveShadow = true;
          this.staticGroup.add(coil);
        }
      }
    } else {
      const gantry = new THREE.Group();
      gantry.position.set(level.finishX, level.finishY, 0);
      const pylonGeo = new THREE.BoxGeometry(0.6, 6.6, 0.6);
      for (const zSide of [-2.85, 2.85]) {
        const pylon = new THREE.Mesh(pylonGeo, steelMat);
        pylon.position.set(0, 3.3, zSide);
        pylon.castShadow = true;
        gantry.add(pylon);
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.36, 14, 14),
          new THREE.MeshStandardMaterial({
            color: 0xff4d3d,
            emissive: new THREE.Color(0xff4d3d),
            emissiveIntensity: 3.2,
          }),
        );
        beacon.position.set(0, 6.85, zSide);
        gantry.add(beacon);
      }
      const header = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.95, 6.6), hazardMat);
      header.position.set(0, 6.0, 0);
      header.castShadow = true;
      gantry.add(header);
      const checkerTex = this.loader.loadTexture('./assets/textures/pbr/T_CheckerBanner_Hyper_Albedo.png', true, 1);
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 1.25, 5.2),
        new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.65 }),
      );
      banner.position.set(0, 4.9, 0);
      gantry.add(banner);
      this.staticGroup.add(gantry);
    }

    // Batch static decks, H-beams, cross-ties, braces, guardrails, footings & ropes to slash draw calls!
    const foamSet = new Set<THREE.Object3D>(this.foamRings.map((f) => f.mesh));
    mergeStaticMeshesByMaterial(
      this.staticGroup,
      (obj) =>
        obj instanceof THREE.InstancedMesh ||
        foamSet.has(obj) ||
        obj.name.includes('FinishGantry') ||
        (obj instanceof THREE.Mesh && !Array.isArray(obj.material) && obj.material.transparent),
      true,
    );
    this.staticGroup.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
        this.levelDisposables.push(o.geometry);
      }
    });
  }

  private buildEnvironment(level: LevelDefinition, script: BiomeColorScript): void {
    if (this.photorealCanyon || this.rainforestWorld || this.desertWorld) return; // Handled directly by dedicated world builders!
    const built = this.biomeBuilder.build(level, script, this.envGroup, this.fx, this.loader);
    this.chimneyTops = built.chimneyTops;
    this.balloons = built.balloons;
  }

  private buildHintArc(level: LevelDefinition): void {
    if (!level.hintArc || level.hintArc.length < 2) return;
    const dotGeo = new THREE.SphereGeometry(0.32, 12, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x36e6ff, transparent: true, opacity: 0.92 });
    const curve = new THREE.CatmullRomCurve3(level.hintArc.map((p) => new THREE.Vector3(p.x, p.y, 0.35)));
    // Batch hint arc dots into 1 InstancedMesh instead of 12 draw calls!
    const pts = curve.getPoints(11);
    const inst = new THREE.InstancedMesh(dotGeo, dotMat, pts.length);
    const dObj = new THREE.Object3D();
    for (let i = 0; i < pts.length; i++) {
      dObj.position.copy(pts[i]);
      dObj.updateMatrix();
      inst.setMatrixAt(i, dObj.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.hintGroup.add(inst);
    this.levelDisposables.push(dotGeo, dotMat);
  }

  private startEntryIfEligible(level: LevelDefinition, spawnY: number): void {
    const launchDeck = level.decks.find((d) => d.id === 'launch') ?? level.decks[0];
    const flatLaunch = launchDeck && Math.abs(launchDeck.y2 - launchDeck.y1) < 0.05;
    if ((level.biome === 'rainforest' || level.biome === 'hot_desert') && flatLaunch) {
      this.entryActive = true;
      this.entryTime = 0;
      this.entryTargetX = level.spawn.x;
      this.entryStartX = level.spawn.x - 16.5;
      this.entryLaunchX1 = launchDeck.x1;
      this.entryBaseY = spawnY;
      this.entryPrevX = this.entryStartX;
      this.entryShadowTick = 0;
      this.entrySmokeTimer = 0;
      this.entryBrakePunched = false;
      this.entryRevealDone = false;
      this.entryStage = 'drive';
      this.entryStageProgress = 0;
      this.hintGroup.visible = false;
      this.drawController.setAnchorsVisible(false);
      this.vehicle.setEntryPose(this.entryStartX, spawnY, 0.012, 0, 0.25, 0.32, 0.0, 1.85, false, 0.016);
      this.cameraRig.startEntryCamera(this.entryStartX, spawnY);
    } else {
      this.entryActive = false;
      this.entryStage = 'done';
      this.entryRevealDone = true;
      this.drawController.setAnchorsVisible(true);
    }
  }

  skipEntry(): void {
    if (!this.entryActive && !this.cameraRig.isIntroActive()) return;
    this.entryActive = false;
    this.entryStage = 'done';
    this.entryRevealDone = true;
    this.vehicle.finishEntry();
    this.cameraRig.skipIntro(true);
    this.drawController.setAnchorsVisible(true);
    this.hintGroup.visible = this.phase === 'draw' && !this.drawController.getValidation().hasStroke;
    if (this.hudScrEl) {
      this.lastHudOpacityStr = '1.00';
      this.hudScrEl.style.opacity = '1.00';
    }
    this.lastLetterboxStr = '0.00vh';
    if (this.lbTopEl && this.lbBotEl) {
      this.lbTopEl.style.height = '0.00vh';
      this.lbBotEl.style.height = '0.00vh';
    }
    this.shadowDirty = true;
  }

  isEntryActive(): boolean {
    return this.entryActive;
  }

  setPhase(next: GamePhase): void {
    if (next === 'title' || next === 'run') {
      this.entryActive = false;
      this.entryStage = 'done';
      this.entryRevealDone = true;
      this.vehicle.finishEntry();
      this.drawController.setAnchorsVisible(false);
    }
    this.phase = next;
    this.drawController.setEnabled(next === 'draw');
    this.cameraRig.setPhase(next);
    if (next !== 'draw' && this.hudScrEl) {
      this.lastHudOpacityStr = '1.00';
      this.hudScrEl.style.opacity = '1.00';
    }
    this.hintGroup.visible = next === 'draw' && !this.drawController.getValidation().hasStroke && !this.entryActive;
    this.bus.emit('phaseChange', next);
  }

  launch(): void {
    if (!this.currentLevel || this.phase !== 'draw') return;
    if (!this.drawController.hasBuiltTrack()) {
      this.bus.emit('toast', 'DRAW A VALID TRACK FIRST');
      return;
    }
    this.runTimer = 0;
    this.maxX = this.currentLevel.spawn.x;
    this.resultPending = false;
    this.hitSpikesFlag = false;
    this.lastCleared = false;
    this.waterSplashTriggered = false;
    this.setPhase('run');
    this.vehicle.startDrive();
  }

  retry(keepStroke = false): void {
    if (!this.currentLevel) return;
    this.physics.resetAccumulator();
    this.props.reset();
    this.vehicle.reset(this.currentLevel.spawn.x, this.currentLevel.spawn.y - 1.24 + this.vehicle.getBodyOffsetY(), this.currentLevel.launchSpeedMps);
    this.runTimer = 0;
    this.resultPending = false;
    this.hitSpikesFlag = false;
    this.lastCleared = false;
    this.waterSplashTriggered = false;
    this.entryActive = false;
    this.entryStage = 'done';
    this.entryRevealDone = true;
    this.drawController.setAnchorsVisible(true);
    if (!keepStroke) this.drawController.clearStroke();
    this.engine.resetPostFX();
    this.setPhase('draw');
    this.emitTelemetry();
  }

  clearStroke(): void {
    this.drawController.clearStroke();
  }

  getPhase(): GamePhase {
    return this.phase;
  }

  getCurrentLevel(): LevelDefinition | null {
    return this.currentLevel;
  }

  update(dt: number): void {
    if (!this.currentLevel) return;
    this.totalTime += dt;
    this.skyDome?.update(this.totalTime);
    this.waterFloor?.update(this.totalTime);
    this.photorealCanyon?.update(this.totalTime);
    this.rainforestWorld?.update(this.totalTime);
    this.desertWorld?.update(this.totalTime);
    for (const pr of this.puddleReflectors) pr.update(this.totalTime);
    for (const mat of this.animatedMaterials) mat.uniforms.uTime.value = this.totalTime;
    for (let i = 0; i < this.beaconFlares.length; i++) {
      const pulse = 1.4 + Math.sin(this.totalTime * 6.0 + i * Math.PI) * 0.32;
      this.beaconFlares[i].scale.set(pulse, pulse, 1);
    }
    this.drawController.update(dt);
    this.fx.update(dt);

    // Emit rising Arcane painted smoke puffs from industrial smokestacks
    if (this.chimneyTops.length > 0) {
      this.chimneyTimer += dt;
      if (this.chimneyTimer >= 0.35) {
        this.chimneyTimer = 0;
        const c = this.chimneyTops[Math.floor(Math.random() * this.chimneyTops.length)];
        this.fx.spawnSmoke(c, 0x8ea0a4, 1, 1.8);
      }
    }

    // Gently pulse shoreline foam rings around submerged pier footings!
    for (const fr of this.foamRings) {
      const s = 0.96 + Math.sin(this.totalTime * 1.9 + fr.phase) * 0.08;
      fr.mesh.scale.set(s, s, 1);
    }

    // Gently bob Canyon hot-air balloons
    for (const b of this.balloons) {
      b.obj.position.y = b.baseY + Math.sin(this.totalTime * 0.55 + b.phase) * 1.4;
    }

    if (this.phase === 'paused') return;

    // Advance kinematic cinematic car drive-in entry (Drive -> Brake Settle -> Crane Zoom-Out)
    if (this.entryActive && this.phase === 'draw') {
      this.entryTime += dt;
      if (this.entryTime <= this.ENTRY_DRIVE_END) {
        // Throttle full-scene shadow map updates during drive-in (every 2nd frame cuts shadow GPU cost ~50%!)
        this.entryShadowTick++;
        if (this.entryShadowTick % 2 === 0 || this.entryShadowTick === 1) this.shadowDirty = true;

        const u = Math.min(1, this.entryTime / this.ENTRY_DRIVE_END);
        // Snappy deceleration braking curve: rockets in cleanly, halts flush at spawn.x!
        const eased = 1 - Math.pow(1 - u, 2.35);
        const x = THREE.MathUtils.lerp(this.entryStartX, this.entryTargetX, eased);
        const deltaDist = x - this.entryPrevX;
        this.entryPrevX = x;
        const speedApprox = dt > 1e-4 ? deltaDist / dt : 0;

        // Subtle approach-road expansion-joint bump at launchDeck.x1 (cached, zero per-frame .find()!)
        const seamDist = Math.abs(x - this.entryLaunchX1);
        const seamBump = seamDist < 1.2 ? Math.sin((1 - seamDist / 1.2) * Math.PI) * 0.045 : 0;
        const y = this.entryBaseY + seamBump;

        // Realistic weight transfer: subtle accel nose-lift -> firm brake nose-dive!
        let pitchZ = 0.014;
        let frontComp = 0.24;
        let rearComp = 0.36;
        let brakeGlow = 0.0;
        if (u > 0.28) {
          const bU = (u - 0.28) / 0.72;
          const bCurve = Math.sin(bU * Math.PI * 0.94);
          pitchZ = THREE.MathUtils.lerp(0.014, -0.046, bCurve);
          frontComp = 0.24 + bCurve * 0.36;
          rearComp = 0.36 - bCurve * 0.14;
          brakeGlow = Math.min(1, bU * 2.4);
        }
        const exhaustPop = (u > 0.44 && u < 0.53) || (u > 0.60 && u < 0.68);
        const headMult = THREE.MathUtils.lerp(2.1, 1.5, u);
        this.vehicle.setEntryPose(x, y, pitchZ, deltaDist, frontComp, rearComp, brakeGlow, headMult, exhaustPop, dt);

        // Deterministic time-stepped tire dust/spray ribbon (smooth at ANY FPS, zero clumping!)
        this.entrySmokeTimer += dt;
        const smokeStep = u > 0.42 ? 0.036 : 0.055;
        if (speedApprox > 2.2 && this.entrySmokeTimer >= smokeStep) {
          this.entrySmokeTimer = 0;
          const isDesertEntry = this.currentLevel?.biome === 'hot_desert';
          const sprayCol = isDesertEntry ? 0xe5c792 : 0xd7eae6;
          this.fx.spawnSmoke({ x: x - 1.55, y: y - 0.42, z: 0.78 }, sprayCol, 1, isDesertEntry ? 2.9 : 2.3);
          this.fx.spawnSmoke({ x: x - 1.55, y: y - 0.42, z: -0.78 }, sprayCol, 1, isDesertEntry ? 2.5 : 2.0);
          if (u > 0.55) {
            this.fx.spawnSmoke({ x: x + 1.25, y: y - 0.48, z: 0.85 }, sprayCol, 1, isDesertEntry ? 2.1 : 1.6);
          }
        }
        this.entryStage = 'drive';
        this.entryStageProgress = u;
      } else if (this.entryTime <= this.ENTRY_HOLD_END) {
        if (!this.entryBrakePunched) {
          this.entryBrakePunched = true;
          this.shadowDirty = true; // Bake 1 final razor shadow map at stopped spawn.x, then cache through hold + zoom!
          this.cameraRig.triggerBrakeSettle();
          this.engine.pulseChromaticAberration(0.008);
          const isDesertBrake = this.currentLevel?.biome === 'hot_desert';
          const bCol = isDesertBrake ? 0xe2c088 : 0xd8ece8;
          this.fx.spawnSmoke({ x: this.entryTargetX + 1.4, y: this.entryBaseY - 0.48, z: 0.72 }, bCol, 3, isDesertBrake ? 2.4 : 1.9);
          this.fx.spawnSmoke({ x: this.entryTargetX - 1.5, y: this.entryBaseY - 0.45, z: 0.72 }, bCol, 2, isDesertBrake ? 2.1 : 1.6);
        }
        const u = Math.min(1, (this.entryTime - this.ENTRY_DRIVE_END) / (this.ENTRY_HOLD_END - this.ENTRY_DRIVE_END));
        // Crisp damped coilover brake rebound settling level at 0!
        const pitchZ = -0.046 * Math.exp(-u * 6.5) * Math.cos(u * Math.PI * 2.1);
        const frontComp = 0.24 + 0.34 * Math.exp(-u * 5.8) * Math.cos(u * Math.PI * 1.9);
        const brakeGlow = THREE.MathUtils.lerp(1.0, 0.35, u);
        this.vehicle.setEntryPose(this.entryTargetX, this.entryBaseY, pitchZ, 0, Math.max(0.05, frontComp), 0.25, brakeGlow, 1.5, false, dt);
        this.entryStage = 'hold';
        this.entryStageProgress = u;
      } else if (this.entryTime <= this.ENTRY_ZOOM_END) {
        // ZERO shadow-map re-renders during zoom-out since car is parked solidly!
        const u = Math.min(1, (this.entryTime - this.ENTRY_HOLD_END) / (this.ENTRY_ZOOM_END - this.ENTRY_HOLD_END));
        const brakeGlow = Math.max(0, (1 - u * 1.8) * 0.35);
        const headMult = THREE.MathUtils.lerp(1.5, 1.0, Math.min(1, u * 1.3));
        this.vehicle.setEntryPose(this.entryTargetX, this.entryBaseY, 0, 0, 0.16, 0.2, brakeGlow, headMult, false, dt);
        if (!this.entryRevealDone && u >= 0.68) {
          this.entryRevealDone = true;
          this.drawController.setAnchorsVisible(true);
          this.hintGroup.visible = this.phase === 'draw' && !this.drawController.getValidation().hasStroke;
        }
        this.entryStage = 'zoom';
        this.entryStageProgress = u;
      } else {
        this.entryActive = false;
        this.entryStage = 'done';
        this.entryRevealDone = true;
        this.vehicle.finishEntry();
        this.cameraRig.skipIntro(false);
        this.drawController.setAnchorsVisible(true);
        this.hintGroup.visible = this.phase === 'draw' && !this.drawController.getValidation().hasStroke;
        this.shadowDirty = true;
      }
    }

    // Smart Shadow Map caching: only re-render shadows during active physics/animation OR when dirty!
    // On mobile/lean profiles, throttle run-phase shadow updates to every 2nd frame for smooth frame pacing.
    const updateRunShadow = !this.engine.isLeanProfile() || (this.entryShadowTick++ % 2 === 0);
    if ((this.phase === 'run' && updateRunShadow) || this.phase === 'result' || this.shadowDirty) {
      this.engine.renderer.shadowMap.autoUpdate = false;
      this.engine.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    } else {
      this.engine.renderer.shadowMap.autoUpdate = false;
    }

    if (this.phase === 'run' || this.phase === 'result') {
      const timeScale = this.cameraRig.getTimeScale(dt, {
        grounded: this.vehicle.getGroundedCount(),
        carPos: this.vehicle.getPosition(this.tmpPos),
        carVel: this.vehicle.getVelocity(this.tmpVel),
      });
      this.physics.step(dt, timeScale, (subDt) => this.vehicle.physicsStep(subDt));
      this.vehicle.syncVisuals(dt * timeScale);
      const { hitSpikes } = this.props.update(dt * timeScale, this.vehicle, this.phase === 'run');
      if (hitSpikes) this.hitSpikesFlag = true;

      const isDesert = this.currentLevel?.biome === 'hot_desert';
      // Painted tire dust / wet rain spray wake while accelerating
      if (this.phase === 'run' && this.vehicle.getGroundedCount() > 0 && this.vehicle.getSpeedMps() > 5) {
        if (Math.random() < dt * (this.currentLevel.biome === 'rainforest' ? 28 : isDesert ? 34 : 16)) {
          const vp = this.vehicle.getPosition(this.tmpPos);
          const isRF = this.currentLevel.biome === 'rainforest';
          const sprayCol = isRF ? 0xd9ece8 : isDesert ? 0xe6c896 : 0xc2b59f;
          this.fx.spawnSmoke({ x: vp.x - 1.6, y: vp.y - 0.35, z: vp.z + 0.6 }, sprayCol, isRF || isDesert ? 2 : 1, isRF ? 2.8 : isDesert ? 3.4 : 1.4);
          if (isRF || isDesert) {
            this.fx.spawnSmoke({ x: vp.x - 1.6, y: vp.y - 0.35, z: vp.z - 0.6 }, sprayCol, 1, isDesert ? 3.0 : 2.5);
          }
        }
      }

      // Dramatic lagoon plunge splash (water biomes) OR dry sand dust crater puff (Hot Desert)!
      if (!this.waterSplashTriggered && this.vehicle.getPosition(this.tmpPos).y <= this.currentLevel.groundY + 0.6) {
        this.waterSplashTriggered = true;
        const sp = this.vehicle.getPosition(this.tmpPos);
        if (isDesert) {
          this.fx.spawnSmoke({ x: sp.x, y: this.currentLevel.groundY + 0.6, z: sp.z }, 0xdcb985, 16, 8.2);
          this.fx.spawnSparks({ x: sp.x, y: this.currentLevel.groundY + 0.4, z: sp.z }, 0xd8a86a, 12, 9);
          this.fx.spawnShockwave({ x: sp.x, y: this.currentLevel.groundY + 0.3, z: sp.z }, 0xe0c08a, 7.5);
        } else {
          this.fx.spawnSmoke({ x: sp.x, y: this.currentLevel.groundY + 0.5, z: sp.z }, 0xe4f5f2, 14, 7.5);
          this.fx.spawnSparks({ x: sp.x, y: this.currentLevel.groundY + 0.5, z: sp.z }, 0xbef2eb, 18, 12);
          this.fx.spawnShockwave({ x: sp.x, y: this.currentLevel.groundY + 0.25, z: sp.z }, 0xc2f2ee, 8.5);
        }
      }

      if (this.phase === 'run') {
        this.runTimer += dt;
        const pos = this.vehicle.getPosition(this.tmpPos);
        if (pos.x > this.maxX) this.maxX = pos.x;

        if (!this.resultPending) {
          if (pos.x >= this.currentLevel.finishX && !this.vehicle.isWrecked()) {
            this.finishRun(true);
          } else if (pos.y < this.currentLevel.killY) {
            this.finishRun(false, 'oob');
          } else if (this.hitSpikesFlag) {
            this.finishRun(false, 'spikes');
          } else if (this.vehicle.isWrecked()) {
            this.finishRun(false, 'wrecked');
          } else if (this.vehicle.isStuckOrFlipped()) {
            this.finishRun(false, 'stuck');
          } else if (this.runTimer > 18) {
            this.finishRun(false, 'timeout');
          }
        }
      }
    } else {
      this.props.update(dt, this.vehicle, false);
    }

    this.engine.updatePostFX(dt, this.totalTime, this.vehicle.isBoostActive());
    const camCarPos = this.vehicle.getPosition(this.tmpPos);
    this.cameraRig.update(dt, {
      carPos: camCarPos,
      carVel: this.vehicle.getVelocity(this.tmpVel),
      speedMps: this.vehicle.getSpeedMps(),
      grounded: this.vehicle.getGroundedCount(),
      boostActive: this.vehicle.isBoostActive(),
      isDrawing: this.drawController.isDrawingActive(),
      cleared: this.lastCleared,
      entryCarX: this.entryActive ? camCarPos.x : undefined,
      entryCarY: this.entryActive ? camCarPos.y : undefined,
      entryStage: this.entryActive ? this.entryStage : 'done',
      entryProgress: this.entryActive ? this.entryStageProgress : 1,
    });
    // Drive ultra-sleek anamorphic cinema letterbox bars smoothly (cached refs, zero thrashing!)
    if (!this.lbTopEl) this.lbTopEl = document.getElementById('cinema-bar-top');
    if (!this.lbBotEl) this.lbBotEl = document.getElementById('cinema-bar-bot');
    const lb = this.cameraRig.getLetterboxAmount();
    const h = `${(lb * 6.8).toFixed(2)}vh`;
    if (h !== this.lastLetterboxStr && this.lbTopEl && this.lbBotEl) {
      this.lastLetterboxStr = h;
      this.lbTopEl.style.height = h;
      this.lbBotEl.style.height = h;
    }
    // Keep HUD unobtrusive during close-up car drive-in; fade smoothly in during zoom-out reveal!
    if (!this.hudScrEl) this.hudScrEl = document.getElementById('scr-hud');
    if (this.hudScrEl) {
      let targetHudOp = 1;
      if (this.entryActive && this.phase === 'draw') {
        targetHudOp = this.entryStage === 'zoom' ? Math.max(0, Math.min(1, (this.entryStageProgress - 0.55) / 0.42)) : 0;
      }
      const opStr = targetHudOp.toFixed(2);
      if (opStr !== this.lastHudOpacityStr) {
        this.lastHudOpacityStr = opStr;
        this.hudScrEl.style.opacity = opStr;
      }
    }

    this.telemetryTick += dt;
    if (this.telemetryTick >= 0.08) {
      this.telemetryTick = 0;
      this.emitTelemetry();
    }
  }

  private finishRun(cleared: boolean, failReason?: FailReason): void {
    if (!this.currentLevel) return;
    this.resultPending = true;
    this.lastCleared = cleared;
    if (cleared) this.vehicle.applyFinishBrake();
    const rawStars = this.props.getStars();
    const crashBonus = this.props.getCrashBonus();
    const coinsCollected = this.props.getCoins();
    let stars = 0;
    if (cleared) {
      stars = 1;
      if (rawStars >= 2) stars = 2;
      if (
        rawStars >= 3 ||
        (this.currentLevel.demoCrashTarget && rawStars >= 2 && crashBonus >= this.currentLevel.demoCrashTarget)
      ) {
        stars = 3;
      }
    }
    const distanceMeters = Math.max(0, Math.round(this.maxX - this.currentLevel.spawn.x));
    const timeBonus = cleared ? Math.max(0, Math.round((10 - this.runTimer) * 50)) : 0;
    const score = cleared ? stars * 1000 + crashBonus * 10 + distanceMeters + timeBonus : distanceMeters;
    const coinsEarned = cleared ? 50 + stars * 25 + coinsCollected * 10 + crashBonus * 5 : 0;

    const summary: ResultSummary = {
      cleared,
      failReason,
      stars,
      coinsEarned,
      crashBonus,
      distanceMeters,
      timeSec: Number(this.runTimer.toFixed(2)),
      score,
      integrityPct: this.vehicle.getIntegrityPct(),
    };
    this.setPhase('result');
    this.bus.emit('resultReady', summary);
  }

  private emitTelemetry(): void {
    if (!this.currentLevel) return;
    this.bus.emit('telemetryUpdate', {
      speedKmh: Math.round(this.vehicle.getSpeedMps() * 3.6),
      integrityPct: this.vehicle.getIntegrityPct(),
      starsCollected: this.props.getStars(),
      coinsCollected: this.props.getCoins(),
      crashBonus: this.props.getCrashBonus(),
      timerSec: this.runTimer,
      distanceMeters: Math.max(0, Math.round(this.vehicle.getPosition(this.tmpPos).x - this.currentLevel.spawn.x)),
    });
  }

  getScript(): BiomeColorScript | null {
    return this.currentScript;
  }

  private clearLevel(): void {
    this.skyDome?.dispose();
    this.skyDome = null;
    this.waterFloor?.dispose();
    this.waterFloor = null;
    this.photorealCanyon?.dispose();
    this.photorealCanyon = null;
    this.rainforestWorld?.dispose();
    this.rainforestWorld = null;
    this.desertWorld?.dispose();
    this.desertWorld = null;
    for (const pr of this.puddleReflectors) pr.dispose();
    this.puddleReflectors = [];
    this.animatedMaterials = [];
    this.beaconFlares = [];
    this.entryActive = false;
    this.entryStage = 'done';
    this.mirrorGuard.isReflecting = false;
    this.mirrorGuard.skipObjects = undefined;
    this.mirrorGuard.puddleSkipObjects = undefined;
    this.balloons = [];
    this.foamRings = [];
    this.chimneyTops = [];
    for (const d of this.levelDisposables) d.dispose();
    this.levelDisposables = [];
    for (const d of this.staticDecks) {
      this.physics.unregisterColliderMeta(d.collider);
      this.physics.world.removeRigidBody(d.body);
    }
    this.staticDecks = [];
    for (const g of [this.staticGroup, this.envGroup, this.hintGroup]) {
      while (g.children.length > 0) g.remove(g.children[0]);
    }
  }

  dispose(): void {
    this.clearLevel();
    this.fx.dispose();
    this.drawController.dispose();
    this.vehicle.dispose();
    this.props.dispose();
    this.engine.scene.remove(this.lightsGroup, this.envGroup, this.staticGroup, this.hintGroup);
  }
}
