import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EventBus, FailReason, GamePhase, ResultSummary } from '../core/EventBus.ts';
import type { Engine } from '../core/Engine.ts';
import type { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import { SURFACE_SPECS } from '../physics/SurfaceMaterials.ts';
import type { LevelDefinition } from '../world/levels/types.ts';
import type { AssetLoader } from '../world/AssetLoader.ts';
import { applyArcaneRealism, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import {
  createContactAOTexture,
  createSoftFoamTexture,
  createWetConcreteRoughnessMap,
  createWetPlankMaps,
} from '../world/DeckSurfaceMaps.ts';
import {
  BIOME_BACKDROPS,
  buildCycloramaBackdropWorld,
  type BackdropDeckAnchors,
  type CycloramaBackdropResult,
} from '../world/CycloramaBackdropWorld.ts';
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

  private cycloramaWorld: CycloramaBackdropResult | null = null;
  private bounceLight: THREE.DirectionalLight | null = null;
  private brushTex: THREE.Texture | null = null;
  private heroGantry: THREE.Object3D | null = null;
  private flareTex: THREE.CanvasTexture | null = null;
  private levelDisposables: Array<{ dispose: () => void }> = [];
  private animatedTimeUniforms: Array<{ value: number }> = [];
  private animatedGustUniforms: Array<{ value: number }> = [];
  private beaconFlares: THREE.Sprite[] = [];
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
  private lbTopEl: HTMLElement | null = null;
  private lbBotEl: HTMLElement | null = null;
  private hudScrEl: HTMLElement | null = null;
  private lastLetterboxStr = '';
  private lastHudOpacityStr = '';
  private readonly tmpFxPos = { x: 0, y: 0, z: 0 };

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
    this.fx = new ParticleFX(this.engine.scene, this.engine.isMobile);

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
    this.brushTex = this.loader.loadTexture('./assets/textures/arcane/T_Arcane_BrushDetail_Gray.png', false, 1);
    const script = this.engine.applyBiomeEnvironment('rainforest');
    const [, , factoryRes] = await Promise.allSettled([
      this.vehicle.loadHeroModel(this.loader, script, this.brushTex),
      this.props.initAssets(this.loader),
      this.loader.loadGLTF('./assets/models/l09_factory_kit.glb'),
    ]);
    if (factoryRes.status === 'fulfilled') {
      factoryRes.value.scene.traverse((child) => {
        if (!this.heroGantry && (child.name === 'SM_L09_FinishGantry_Hero' || child.name.startsWith('SM_L09_FinishGantry_Hero'))) {
          this.heroGantry = child;
        }
      });
    } else {
      console.warn('l09_factory_kit.glb failed to load:', factoryRes.reason);
    }
  }

  private styleGantryMaterials(root: THREE.Object3D, script: BiomeColorScript): void {
    const clonedByUuid = new Map<string, THREE.MeshStandardMaterial>();
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.material instanceof THREE.MeshStandardMaterial) {
        let cloned = clonedByUuid.get(obj.material.uuid);
        if (!cloned) {
          cloned = obj.material.clone();
          applyArcaneRealism(cloned, script, {
            rimStrength: 0.34,
            rimPower: 3.0,
            shadowTintStrength: 0.2,
            brushTexture: this.brushTex,
            brushStrength: 0.05,
          });
          clonedByUuid.set(obj.material.uuid, cloned);
          this.levelDisposables.push(cloned);
        }
        obj.material = cloned;
      }
    });
  }

  private isPhotorealBiome(_level: LevelDefinition): boolean {
    return true;
  }

  private disposeLights(): void {
    this.bounceLight = null;
    while (this.lightsGroup.children.length > 0) {
      const child = this.lightsGroup.children[0];
      this.lightsGroup.remove(child);
      if (child instanceof THREE.Light) {
        if (child instanceof THREE.DirectionalLight || child instanceof THREE.SpotLight) {
          child.shadow.dispose();
        }
        child.dispose();
      }
    }
  }

  private setupLighting(_script: BiomeColorScript, level: LevelDefinition): void {
    this.disposeLights();

    const bp = BIOME_BACKDROPS[level.biome];
    const hemi = new THREE.HemisphereLight(bp.hemiSkyHex, bp.hemiGroundHex, bp.hemiIntensity);
    this.lightsGroup.add(hemi);

    const key = new THREE.DirectionalLight(bp.keyHex, bp.keyIntensity);
    const qTier = this.engine.getQuality();
    const isMob = this.engine.isMobile;
    const useLean = this.engine.isLeanProfile();
    const highLights = !useLean && (qTier === 'high' || qTier === 'ultra');
    const smSize = isMob
      ? (qTier === 'ultra' || qTier === 'high' ? 1024 : 512)
      : (qTier === 'ultra' ? 2048 : qTier === 'high' ? 2048 : 1024);

    key.position.set(bp.sunDir[0] * 86, Math.max(22, bp.sunDir[1] * 68), bp.sunDir[2] * 32);
    key.shadow.mapSize.set(smSize, smSize);
    // Crisp sunlit penumbra on arid/alpine/coastal biomes; diffused wide soft shadows on overcast taiga/wetland
    key.shadow.radius =
      level.biome === 'taiga' || level.biome === 'wetland'
        ? 4.2
        : level.biome === 'rainforest'
          ? 2.8
          : 1.8;
    const leftPad = Math.min(-26, level.spawn.x - 9);
    const rightPad = Math.max(32, level.finishX + 8);
    let minShadowY = Math.min(level.spawn.y - 4, level.finishY - 3);
    let maxShadowY = Math.max(level.spawn.y + 8, level.finishY + 10);
    for (const d of level.decks) {
      minShadowY = Math.min(minShadowY, d.y1 - 4, d.y2 - 4);
      maxShadowY = Math.max(maxShadowY, d.y1 + 8, d.y2 + 8);
    }
    key.shadow.camera.left = leftPad;
    key.shadow.camera.right = rightPad;
    key.shadow.camera.top = maxShadowY + 6;
    key.shadow.camera.bottom = minShadowY - 6;
    key.shadow.camera.near = 12;
    key.shadow.camera.far = 148;
    key.shadow.bias = -0.00025;
    key.shadow.normalBias = 0.020;
    key.castShadow = true;
    this.lightsGroup.add(key);

    // Physically grounded sky-kicker, terrain bounce & front ambient sky-wrap (eliminates pitch-black front piers!)
    const isArid = level.biome === 'hot_desert' || level.biome === 'savanna';
    const isGlacial = level.biome === 'alpine';
    const isLagoon = level.biome === 'mangrove';
    const kicker = new THREE.DirectionalLight(bp.hemiSkyHex, isArid ? 0.85 : isGlacial ? 0.92 : 0.72);
    kicker.position.set(-bp.sunDir[0] * 36, 20, 28);
    this.lightsGroup.add(kicker);

    const bounce = new THREE.DirectionalLight(
      bp.iblBounceHex,
      isLagoon ? 1.15 : isArid ? 1.25 : isGlacial ? 0.98 : 0.86,
    );
    bounce.position.set(isArid ? -6 : 8, -14, 22);
    this.bounceLight = bounce;
    this.lightsGroup.add(bounce);

    const frontFillHex = isArid ? 0xf5dec0 : isGlacial ? 0xdcebf8 : isLagoon ? 0xd0efec : 0xdde6e4;
    const frontFill = new THREE.DirectionalLight(frontFillHex, isArid ? 1.05 : isGlacial ? 0.90 : 0.82);
    frontFill.position.set(-bp.sunDir[0] * 14, 11, 34);
    this.lightsGroup.add(frontFill);

    if (highLights) {
      for (const a of level.anchors) {
        const anchorGlow = new THREE.PointLight(0x28e6ff, 14, 10.5, 2.0);
        anchorGlow.position.set(a.x, a.y + 0.45, 0.8);
        this.lightsGroup.add(anchorGlow);
      }
      for (const bz of [-2.22, 2.22]) {
        const bGlow = new THREE.PointLight(0xff3c28, 14, 12, 1.8);
        bGlow.position.set(level.finishX, level.finishY + 5.8, bz);
        this.lightsGroup.add(bGlow);
      }
      const headSpill = new THREE.PointLight(0xffdfa2, 9, 9, 2.0);
      headSpill.position.set(level.spawn.x + 3.4, level.spawn.y - 0.55, 0);
      this.lightsGroup.add(headSpill);
    }

    if (!useLean) {
      for (const p of level.props) {
        if (p.kind === 'ring') {
          const ringPt = new THREE.PointLight(0xff7b29, 26, 18, 1.6);
          ringPt.position.set(p.x, p.y, p.z ?? 0);
          this.lightsGroup.add(ringPt);
        }
      }
      for (const d of level.decks) {
        if (d.isBoostPad) {
          const bpPt = new THREE.PointLight(0x22e8ff, 18, 14, 1.7);
          bpPt.position.set((d.x1 + d.x2) * 0.5, (d.y1 + d.y2) * 0.5 + 1.2, 0);
          this.lightsGroup.add(bpPt);
        }
      }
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
    // Rest tires cleanly flush on deck (plus biome-matched weathering across all 8 environments!)
    this.vehicle.setBiomeWeathering(level.biome);
    const spawnY = level.spawn.y - 1.24 + this.vehicle.getBodyOffsetY();
    this.vehicle.reset(level.spawn.x, spawnY, level.launchSpeedMps);
    this.cameraRig.setLevel(level);
    this.cycloramaWorld?.syncCamera(this.engine.camera);
    this.setPhase('draw');
    this.startEntryIfEligible(level, spawnY);
    this.cycloramaWorld?.syncCamera(this.engine.camera);
    this.engine.notifyLevelLoaded();
    this.shadowDirty = true;
    this.bus.emit('levelChange', level.id);
    this.emitTelemetry();
  }

  public markShadowDirty(): void {
    this.shadowDirty = true;
  }

  private buildSkyAndWater(level: LevelDefinition, _script: BiomeColorScript): void {
    const launchDeck = level.decks.find((d) => d.id === 'launch') ?? level.decks[0];
    const landingDeck =
      level.decks.find((d) => d.id === 'landing' || d.id === 'trestle') ?? level.decks[level.decks.length - 1];
    const anchors: BackdropDeckAnchors = {
      launchX1: launchDeck.x1,
      launchX2: launchDeck.x2,
      launchY: launchDeck.y1,
      landingX1: landingDeck.x1,
      landingX2: landingDeck.x2,
      landingY: landingDeck.y2,
      launchWidth: launchDeck.width ?? 4.7,
      landingWidth: landingDeck.width ?? 4.7,
      deckThickness: launchDeck.thickness ?? 0.98,
      launchSurface: launchDeck.surface,
      landingSurface: landingDeck.surface,
      centerX: (launchDeck.x2 + landingDeck.x1) * 0.5 - 1.5,
    };
    const bp = BIOME_BACKDROPS[level.biome];
    this.cycloramaWorld = buildCycloramaBackdropWorld(
      level.biome,
      this.envGroup,
      this.loader,
      level.groundY,
      anchors,
      this.engine.isLeanProfile(),
      this.engine.getToneMappingState(),
      this.getWeatherQualityScale(),
    );
    this.engine.scene.fog = new THREE.FogExp2(bp.fogHex, bp.fogDensity);
    this.engine.renderer.toneMappingExposure = bp.exposure;
    this.engine.bloomPass.strength = bp.bloomStrength;
    this.engine.bloomPass.threshold = bp.bloomThreshold;
    this.cycloramaWorld.setToneMappingState(this.engine.getToneMappingState().isNeutral, bp.exposure);
  }

  private buildStaticDecks(level: LevelDefinition, script: BiomeColorScript): void {
    const isPhotoreal = this.isPhotorealBiome(level);
    const isBackdropRF = true;
    const isRainforest = level.biome === 'rainforest' || level.biome === 'wetland' || level.biome === 'mangrove' || level.biome === 'taiga';
    const isAlpine = level.biome === 'alpine';
    const isVolcanic = level.biome === 'volcanic';
    const isHotDesert = level.biome === 'hot_desert' || level.biome === 'savanna';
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
    const wetWoodMaps = isRainforest ? createWetPlankMaps(256) : null;
    const wetConcRough = isRainforest ? createWetConcreteRoughnessMap(256) : null;
    // Cached globally in DeckSurfaceMaps — never dispose per level switch!

    const steelOrm = this.loader.loadORM(
      isHotDesert ? './assets/textures/desert/T_RustedSteel_ORM.webp' : './assets/textures/hyper/T_RustSteel_ORM.webp',
      1,
    );
    const steelMatRaw = new THREE.MeshStandardMaterial({
      color: isPhotoreal ? 0xa68c74 : 0x5c6870,
      map: steelTex,
      normalMap: steelNorm,
      normalScale: new THREE.Vector2(1.75, 1.75),
      aoMap: steelOrm,
      aoMapIntensity: 0.65,
      roughnessMap: steelOrm,
      metalnessMap: steelOrm,
      roughness: 1.0,
      metalness: isPhotoreal ? 0.92 : 0.95,
      envMapIntensity: isPhotoreal ? 1.42 : 1.0,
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
  // Lush rainforest/taiga moss creeping onto damp steel piers & underside girders!
  float mossM = smoothstep(0.32, 0.85, stNoise(vec2(vStWp.x * 2.4 + vStWp.z * 1.9, vStWp.y * 1.3)));
  float mossH = smoothstep(-2.0, 2.2, vStWp.y) * smoothstep(0.15, 0.85, vStWn.y + 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.30, 0.11), mossM * mossH * 0.56);` : isAlpine ? `
  // Crisp alpine frost & wind-packed snow dusting on upper girder faces!
  float frostM = smoothstep(0.38, 0.82, stNoise(vec2(vStWp.x * 2.2, vStWp.z * 2.6 + vStWp.y * 1.1)));
  float frostH = smoothstep(0.32, 0.88, vStWn.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.90, 0.95), frostM * frostH * 0.55);` : isHotDesert ? `
  // Dry windblown ochre silt dusting horizontal ledges & lower steel flanges
  float siltM = smoothstep(0.34, 0.84, stNoise(vec2(vStWp.x * 2.1 + vStWp.z * 1.7, vStWp.y * 0.9)));
  float siltH = smoothstep(0.25, 0.85, vStWn.y + 0.25);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.68, 0.51, 0.33), siltM * siltH * 0.44);` : isVolcanic ? `
  // Scorched ash & heat-darkened soot coating exposed steel girders
  float sootM = smoothstep(0.30, 0.80, stNoise(vec2(vStWp.x * 2.4, vStWp.y * 1.4)));
  diffuseColor.rgb *= (1.0 - sootM * 0.42);` : ''}
  ${isRainforest ? `
  // Damp dark waterline algae grime ONLY on wet water-fed biomes (never hot_desert/savanna/alpine!)
  float wet = 1.0 - smoothstep(-10.2, -5.8, vStWp.y);
  diffuseColor.rgb *= (1.0 - wet * 0.32);` : ''}
}`);
      };
      steelMatRaw.customProgramCacheKey = () => `deck_steel_rust_${level.biome}_v2`;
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
    // softFoamTex is cached globally in DeckSurfaceMaps — do not dispose per level!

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
    if (sharedPierAoMat && sharedPierAoGeo) {
      this.levelDisposables.push(sharedPierAoMat, sharedPierAoGeo);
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
        monoMat.customProgramCacheKey = () => `spire_monolith_${isRainforest ? 'rf' : 'dry'}_v1`;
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
        const wImg = warnTex.image as HTMLImageElement | undefined;
        if (wImg && wImg.complete && wImg.naturalWidth > 0) warnTex.needsUpdate = true;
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
      const isDesertSolidCliff = false;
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
      const isDeckOrm = !useWetPlanks && !isBoost && !isIce && !isWetSteel && !isTimber && (isHotDesert || !(isRainforest && wetConcRough));
      const deckRoughMap = useWetPlanks
        ? wetWoodMaps!.roughnessMap
        : !isBoost && !isIce && !isWetSteel && !isTimber && isHotDesert
          ? this.loader.loadORM('./assets/textures/desert/T_ConcreteDeck_ORM.webp', repX)
          : isRainforest && !isBoost && !isIce && !isWetSteel && !isTimber && wetConcRough
            ? wetConcRough
            : !isBoost && !isIce && !isWetSteel && !isTimber && isPhotoreal
              ? this.loader.loadORM('./assets/textures/hyper/T_RoadDeck_Hyper_ORM.webp', repX)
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
                      ? (isAlpine ? 0x9fa3a6 : 0x9c7b5a)
                      : isPhotoreal
                        ? (isRainforest ? 0x868a88 : 0xb4afa8)
                        : 0x9b9da2,
        map: deckTex,
        normalMap: deckNorm,
        normalScale: new THREE.Vector2(isIce ? 1.15 : useWetPlanks ? 1.85 : isHotDesert ? 1.1 : 1.45, isIce ? 1.15 : useWetPlanks ? 1.85 : isHotDesert ? 1.1 : 1.45),
        ...(deckRoughMap ? { roughnessMap: deckRoughMap } : {}),
        ...(deckRoughMap && isDeckOrm ? { aoMap: deckRoughMap, aoMapIntensity: 0.65 } : {}),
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

      // Painted hazard stripe apron on camera-facing lip (+Z) — skip on solid sandstone desert cliff plateau!
      const trimMat = hazardMat.clone();
      const trimTex = hazardTex.clone();
      trimTex.wrapS = THREE.RepeatWrapping;
      trimTex.wrapT = THREE.RepeatWrapping;
      trimTex.repeat.set(Math.max(1, Math.round(len / 1.8)), 0.35);
      const tImg = trimTex.image as HTMLImageElement | undefined;
      if (tImg && tImg.complete && tImg.naturalWidth > 0) trimTex.needsUpdate = true;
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
        this.levelDisposables.push(dashGeo);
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
        const railTopGeo = new THREE.BoxGeometry(len, 0.09, 0.09);
        const railTop = new THREE.Mesh(railTopGeo, steelMat);
        railTop.position.set(mx, railY + (isPhotoreal ? 0.92 : 0.55), -width * 0.5 + 0.15);
        railTop.rotation.z = ang;
        this.staticGroup.add(railTop);
        this.levelDisposables.push(railTopGeo);
        // Guardrail stanchion posts & horizontal pipes cast/receive crisp shadows!
        railTop.castShadow = true;
        railTop.receiveShadow = true;
        if (isPhotoreal) {
          const railMidGeo = new THREE.BoxGeometry(len, 0.06, 0.06);
          const railMid = new THREE.Mesh(railMidGeo, steelMat);
          railMid.position.set(mx, railY + 0.52, -width * 0.5 + 0.15);
          railMid.rotation.z = ang;
          railMid.castShadow = true;
          railMid.receiveShadow = true;
          this.staticGroup.add(railMid);
          this.levelDisposables.push(railMidGeo);
        }
        // Repeating steel guardrail posts (shared geometry!)
        const postCount = Math.max(2, Math.floor(len / 4.2));
        const postGeo = new THREE.BoxGeometry(0.11, isPhotoreal ? 0.98 : 0.62, 0.11);
        this.levelDisposables.push(postGeo);
        for (let pi = 0; pi <= postCount; pi++) {
          const t = pi / postCount;
          const px = THREE.MathUtils.lerp(d.x1 + 0.5, d.x2 - 0.5, t);
          const py = THREE.MathUtils.lerp(d.y1, d.y2, t);
          const post = new THREE.Mesh(postGeo, boltMat);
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
        this.levelDisposables.push(boltGeo, bolts);
      }

      // Grounded TRUE H-BEAM Steel Piers extending deeply below viewport (-44m) so portrait mobile
      // (390x844) and ultrawide views NEVER expose floating truncated pier bottoms or base plates!
      const gY = isBackdropRF ? Math.min(d.groundY ?? level.groundY, -44.0) : (d.groundY ?? level.groundY);
      const pierCount = isDesertSolidCliff ? 0 : Math.max(2, Math.floor(len / 8.5) + 1);
      const soffitPositions: Array<[number, number]> = [];
      for (let i = 0; i < pierCount; i++) {
        const t = i / (pierCount - 1);
        const px = THREE.MathUtils.lerp(d.x1 + 1.2, d.x2 - 1.2, t);
        const topY = THREE.MathUtils.lerp(d.y1, d.y2, t) - thick;
        const h = Math.max(0.5, topY - gY);

        if (isPhotoreal) {
          // Transverse steel cross-tie + diagonal X-bracing connecting front & rear pier columns!
          const tieGeo = new THREE.BoxGeometry(0.26, 0.28, width * 0.84);
          const tie = new THREE.Mesh(tieGeo, steelMat);
          tie.position.set(px, topY - 1.35, 0);
          tie.castShadow = true;
          tie.receiveShadow = true;
          this.staticGroup.add(tie);
          const lowTieGeo = new THREE.BoxGeometry(0.24, 0.24, width * 0.84);
          const lowTie = new THREE.Mesh(lowTieGeo, steelMat);
          lowTie.position.set(px, gY + Math.min(2.6, h * 0.28), 0);
          this.staticGroup.add(lowTie);
          this.levelDisposables.push(tieGeo, lowTieGeo);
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
          soffitPositions.push([px, topY - 0.24]);
        }

        for (const zSide of [-width * 0.42, width * 0.42]) {
          if (isPhotoreal) {
            // Authentic 3-part H-Beam column (outer flange + recessed web + inner flange)
            const webGeo = new THREE.BoxGeometry(0.18, h, 0.72);
            const web = new THREE.Mesh(webGeo, steelMat);
            web.position.set(px, gY + h * 0.5, zSide);
            web.castShadow = true;
            web.receiveShadow = true;
            const flangeColGeo = new THREE.BoxGeometry(0.84, h, 0.14);
            const flL = new THREE.Mesh(flangeColGeo, steelMat);
            flL.position.set(px, gY + h * 0.5, zSide - 0.34);
            flL.castShadow = true;
            const flR = new THREE.Mesh(flangeColGeo, steelMat);
            flR.position.set(px, gY + h * 0.5, zSide + 0.34);
            flR.castShadow = true;
            this.staticGroup.add(web, flL, flR);
            this.levelDisposables.push(webGeo, flangeColGeo);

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
            const pierGeo = new THREE.BoxGeometry(0.84, h, 0.84);
            const pier = new THREE.Mesh(pierGeo, steelMat);
            pier.position.set(px, gY + h * 0.5, zSide);
            pier.castShadow = true;
            pier.receiveShadow = true;
            this.staticGroup.add(pier);
            this.levelDisposables.push(pierGeo);
          }

          // Diagonal gusset brace near top of pier (authentic steel truss silhouette!)
          const brace = new THREE.Mesh(braceGeo, steelMat);
          brace.position.set(px + (i === pierCount - 1 ? -0.82 : 0.82), topY - 0.92, zSide);
          brace.rotation.z = i === pierCount - 1 ? -0.68 : 0.68;
          brace.castShadow = true;
          brace.receiveShadow = true;
          this.staticGroup.add(brace);

          // Weathered concrete footing block + darker wet waterline staining collar + chamfered cap!
          if (!isBackdropRF) {
            const foot = new THREE.Mesh(footGeo, isPhotoreal ? footingMat : hazardMat);
            foot.position.set(px, gY + 0.36, zSide);
            foot.castShadow = true;
            foot.receiveShadow = true;
            this.staticGroup.add(foot);
          }

          if (isPhotoreal && !isHotDesert && !isBackdropRF) {
            // Legacy waterline skirt skipped on unified cyclorama decks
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

      // Batch all pier soffit AO strips for this deck into 1 InstancedMesh!
      if (soffitPositions.length > 0) {
        const sGeo = new THREE.BoxGeometry(1.18, 0.55, width * 0.92);
        const sInst = new THREE.InstancedMesh(sGeo, soffitAOMat, soffitPositions.length);
        const sDummy = new THREE.Object3D();
        for (let si = 0; si < soffitPositions.length; si++) {
          sDummy.position.set(soffitPositions[si][0], soffitPositions[si][1], 0);
          sDummy.updateMatrix();
          sInst.setMatrixAt(si, sDummy.matrix);
        }
        sInst.instanceMatrix.needsUpdate = true;
        this.staticGroup.add(sInst);
        this.levelDisposables.push(sGeo, sInst);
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

    // Finish Gantry Arch: hero riveted steel gantry across all environments
    const heroGantry = this.heroGantry;
    if (heroGantry) {
      const gClone = heroGantry.clone(true);
      this.styleGantryMaterials(gClone, script);
      gClone.position.set(level.finishX, level.finishY, 0);
      gClone.scale.setScalar(0.78);
      this.staticGroup.add(gClone);
      const gAoTex = createContactAOTexture(128);
      const gAoMat = new THREE.MeshBasicMaterial({ map: gAoTex, transparent: true, opacity: 0.92, depthWrite: false });
      const gAoGeo = new THREE.PlaneGeometry(3.2, 3.2);
      this.levelDisposables.push(gAoMat, gAoGeo);
      for (const gz of [-2.22, 2.22]) {
        const gAo = new THREE.Mesh(gAoGeo, gAoMat);
        gAo.rotation.x = -Math.PI / 2;
        gAo.position.set(level.finishX, level.finishY + 0.02, gz);
        gAo.userData.skipGTAO = true;
        this.staticGroup.add(gAo);
      }
      if (true) {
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
        // Merge non-banner/non-beacon gantry sub-meshes by material (preserves beacon center calc above!)
        mergeStaticMeshesByMaterial(
          gClone,
          (o) =>
            o instanceof THREE.Mesh &&
            o.material instanceof THREE.MeshStandardMaterial &&
            o.material.name.includes('Banner'),
          false,
        );
        gClone.traverse((o) => {
          if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
            this.levelDisposables.push(o.geometry);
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
          // Lit, shadow-receiving, fog-participating double-sided PBR cloth banner with sheen & wind wave!
          const windTimeU = { value: 0 };
          const gustU = { value: 0.4 };
          const clothMat = new THREE.MeshPhysicalMaterial({
            map: checkerTex,
            color: 0xf2f0eb,
            side: THREE.DoubleSide,
            roughness: 0.84,
            metalness: 0.0,
            sheen: 0.45,
            sheenRoughness: 0.68,
            sheenColor: new THREE.Color(0xe6e4de),
            envMapIntensity: 0.9,
          });
          const ws = Math.max(0.45, this.cycloramaWorld?.windSpeed ?? 1.2);
          const halfY = spanY * 0.5;
          clothMat.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = windTimeU;
            shader.uniforms.uGust = gustU;
            shader.uniforms.uHalfY = { value: halfY };
            shader.uniforms.uWindSpeed = { value: ws };
            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>\nuniform float uTime;\nuniform float uGust;\nuniform float uHalfY;\nuniform float uWindSpeed;`,
              )
              .replace(
                '#include <beginnormal_vertex>',
                `#include <beginnormal_vertex>
float clHangN = clamp((uHalfY - position.y) / max(0.01, uHalfY * 2.0), 0.0, 1.0);
float clGustN = 0.72 + uGust * 0.78;
float dwdz = cos(position.z * 2.4 + uTime * 3.8 * uWindSpeed) * 2.4 * (0.11 + 0.06 * uWindSpeed) * clGustN * (0.20 + clHangN * 0.92);
objectNormal = normalize(objectNormal + vec3(0.0, 0.0, -dwdz * 0.45));`,
              )
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
float clHang = clamp((uHalfY - position.y) / max(0.01, uHalfY * 2.0), 0.0, 1.0);
float clGust = 0.72 + uGust * 0.78;
float clW = sin(position.z * 2.4 + uTime * 3.8 * uWindSpeed) * (0.11 + 0.06 * uWindSpeed) + sin(position.y * 3.8 - uTime * 5.0 * uWindSpeed) * (0.035 + 0.025 * uWindSpeed);
transformed.x += clW * clGust * (0.20 + clHang * 0.92);`,
              );
          };
          clothMat.customProgramCacheKey = () => `gantry_pbr_cloth_v2_${ws.toFixed(2)}`;
          const cloth = new THREE.Mesh(clothGeo, clothMat);
          cloth.position.copy(ctr);
          cloth.castShadow = true;
          cloth.receiveShadow = true;
          this.envGroup.add(cloth);
          this.animatedTimeUniforms.push(windTimeU);
          this.animatedGustUniforms.push(gustU);
          this.levelDisposables.push(clothGeo, clothMat);
        }

        // Additive crimson glass beacon lens-flare glow sprites matching reference (cached texture!)
        if (!this.flareTex) {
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
          this.flareTex = new THREE.CanvasTexture(flareCanvas);
          this.flareTex.colorSpace = THREE.SRGBColorSpace;
        }
        const flareMat = new THREE.SpriteMaterial({
          map: this.flareTex,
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
        this.levelDisposables.push(flareMat);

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
    mergeStaticMeshesByMaterial(
      this.staticGroup,
      (obj) =>
        obj instanceof THREE.InstancedMesh ||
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

  private buildEnvironment(_level: LevelDefinition, _script: BiomeColorScript): void {
    // Handled by CycloramaBackdropWorld across all environments.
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
    this.levelDisposables.push(dotGeo, dotMat, inst);
  }

  private startEntryIfEligible(level: LevelDefinition, spawnY: number): void {
    const launchDeck = level.decks.find((d) => d.id === 'launch') ?? level.decks[0];
    const flatLaunch = launchDeck && Math.abs(launchDeck.y2 - launchDeck.y1) < 0.05;
    if (flatLaunch) {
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
    this.lastLetterboxStr = 'scaleY(0)';
    if (this.lbTopEl && this.lbBotEl) {
      this.lbTopEl.style.transform = 'scaleY(0)';
      this.lbBotEl.style.transform = 'scaleY(0)';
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

  private getWeatherQualityScale(): number {
    const q = this.engine.getQuality();
    return q === 'low' ? 0.48 : q === 'medium' ? 0.72 : 1.0;
  }

  getWindState(): { currentWind: number; gustEnvelope: number; stormFactor: number } {
    const cw = this.cycloramaWorld;
    return {
      currentWind: cw?.currentWind ?? 0.6,
      gustEnvelope: cw?.gustEnvelope ?? 0.0,
      stormFactor: cw?.stormFactor ?? 0.2,
    };
  }

  update(dt: number): void {
    if (!this.currentLevel) return;
    this.totalTime += dt;
    this.cycloramaWorld?.update(this.totalTime, this.engine.camera, this.getWeatherQualityScale());
    if (this.bounceLight && this.currentLevel.biome === 'mangrove' && this.cycloramaWorld) {
      // Shimmering turquoise water-caustic bounce light on pier undersides (0 extra draw calls!)
      this.bounceLight.intensity = 0.96 + this.cycloramaWorld.causticPulse * 0.42;
    }
    const liveGust = this.cycloramaWorld?.gustEnvelope ?? 0.4;
    for (const u of this.animatedTimeUniforms) u.value = this.totalTime;
    for (const g of this.animatedGustUniforms) g.value = liveGust;
    for (let i = 0; i < this.beaconFlares.length; i++) {
      // Alternating subtle strobe beacon glow synced across the gantry towers
      const pulse = 1.38 + Math.sin(this.totalTime * 5.4 + i * Math.PI) * 0.34;
      this.beaconFlares[i].scale.set(pulse, pulse, 1);
    }
    this.drawController.update(dt);
    this.fx.update(dt);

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
          const sprayCol = this.cycloramaWorld?.sprayHex ?? 0xd7eae6;
          const isDryGust = this.currentLevel?.biome === 'hot_desert' || this.currentLevel?.biome === 'savanna';
          this.fx.spawnSmoke({ x: x - 1.55, y: y - 0.42, z: 0.78 }, sprayCol, 1, isDryGust ? 2.9 : 2.3);
          this.fx.spawnSmoke({ x: x - 1.55, y: y - 0.42, z: -0.78 }, sprayCol, 1, isDryGust ? 2.5 : 2.0);
          if (u > 0.55) {
            this.fx.spawnSmoke({ x: x + 1.25, y: y - 0.48, z: 0.85 }, sprayCol, 1, isDryGust ? 2.1 : 1.6);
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
          const bCol = this.cycloramaWorld?.sprayHex ?? 0xd8ece8;
          const isDesertBrake = this.currentLevel?.biome === 'hot_desert' || this.currentLevel?.biome === 'savanna';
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

      const isDry = this.currentLevel?.biome === 'hot_desert' || this.currentLevel?.biome === 'savanna';
      const isSnow = this.currentLevel?.biome === 'alpine';
      if (this.phase === 'run' && this.vehicle.getGroundedCount() > 0 && this.vehicle.getSpeedMps() > 5) {
        const isWet = this.currentLevel.biome === 'rainforest' || this.currentLevel.biome === 'wetland' || this.currentLevel.biome === 'mangrove' || this.currentLevel.biome === 'taiga';
        if (Math.random() < dt * (isWet ? 26 : isDry || isSnow ? 32 : 16)) {
          const vp = this.vehicle.getPosition(this.tmpPos);
          const sprayCol = this.cycloramaWorld?.sprayHex ?? 0xd9ece8;
          this.tmpFxPos.x = vp.x - 1.6;
          this.tmpFxPos.y = vp.y - 0.35;
          this.tmpFxPos.z = vp.z + 0.6;
          this.fx.spawnSmoke(this.tmpFxPos, sprayCol, isWet || isDry || isSnow ? 2 : 1, isDry ? 3.2 : 2.6);
          if (isWet || isDry || isSnow) {
            this.tmpFxPos.z = vp.z - 0.6;
            this.fx.spawnSmoke(this.tmpFxPos, sprayCol, 1, isDry ? 2.8 : 2.3);
          }
        }
      }

      if (!this.waterSplashTriggered && this.vehicle.getPosition(this.tmpPos).y <= this.currentLevel.groundY + 0.6) {
        this.waterSplashTriggered = true;
        const sp = this.vehicle.getPosition(this.tmpPos);
        if (isDry) {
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
    // Zero-lag lock: sync sky dome center to camera AFTER cameraRig updates position!
    this.cycloramaWorld?.syncCamera(this.engine.camera);
    // Drive ultra-sleek anamorphic cinema letterbox bars on the GPU compositor via scaleY (zero layout reflow!)
    if (!this.lbTopEl) this.lbTopEl = document.getElementById('cinema-bar-top');
    if (!this.lbBotEl) this.lbBotEl = document.getElementById('cinema-bar-bot');
    const lb = this.cameraRig.getLetterboxAmount();
    const tr = `scaleY(${lb.toFixed(3)})`;
    if (tr !== this.lastLetterboxStr && this.lbTopEl && this.lbBotEl) {
      this.lastLetterboxStr = tr;
      this.lbTopEl.style.transform = tr;
      this.lbBotEl.style.transform = tr;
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

  setParityNeutral(enabled: boolean): void {
    const tm = this.engine.getToneMappingState();
    this.cycloramaWorld?.setParityNeutral(enabled);
    this.cycloramaWorld?.setToneMappingState(tm.isNeutral, tm.exposure);
  }

  getScript(): BiomeColorScript | null {
    return this.currentScript;
  }

  private clearLevel(): void {
    this.cycloramaWorld?.dispose();
    this.cycloramaWorld = null;
    this.animatedTimeUniforms = [];
    this.animatedGustUniforms = [];
    this.beaconFlares = [];
    this.entryActive = false;
    this.entryStage = 'done';
    for (const d of this.levelDisposables) d.dispose();
    this.levelDisposables = [];
    for (const d of this.staticDecks) {
      this.physics.unregisterColliderMeta(d.collider);
      this.physics.world.removeRigidBody(d.body);
    }
    this.staticDecks = [];
    this.disposeLights();
    for (const g of [this.staticGroup, this.envGroup, this.hintGroup]) {
      while (g.children.length > 0) g.remove(g.children[0]);
    }
  }

  dispose(): void {
    this.clearLevel();
    this.flareTex?.dispose();
    this.flareTex = null;
    this.fx.dispose();
    this.drawController.dispose();
    this.vehicle.dispose();
    this.props.dispose();
    this.engine.scene.remove(this.lightsGroup, this.envGroup, this.staticGroup, this.hintGroup);
  }
}
