import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BIOME_SCRIPTS, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import { createArcaneGradePass } from '../shaders/ArcaneGradePass.ts';
import { createRainforestSkyMaterial } from '../shaders/RainforestSkyDome.ts';
import { createDesertSkyMaterial } from '../shaders/DesertSkyDome.ts';
import type { BiomeId } from './EventBus.ts';
import type { GraphicsQuality, QualityMode } from './SaveStore.ts';
import { detectIsMobile, probeDeviceProfile, type DeviceProfile } from './DeviceProfiler.ts';

export { detectIsMobile as isMobileDevice };

const QUALITY_ORDER: readonly GraphicsQuality[] = ['low', 'medium', 'high', 'ultra'];

export interface QualityInfo {
  mode: QualityMode;
  activeQuality: GraphicsQuality;
  profile: DeviceProfile;
  avgMs: number;
  p95Ms: number;
  fpsEst: number;
  pixelRatio: number;
  useComposer: boolean;
  shadowEnabled: boolean;
  demotions: number;
  healthyStreak: number;
}

export class Engine {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;
  public readonly gtaoPass: GTAOPass;
  public readonly bloomPass: UnrealBloomPass;
  public readonly gradePass: ShaderPass;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private contextLost = false;
  private currentBiome: BiomeId = 'industrial';
  private parityNeutral = false;
  private savedToneMapping: THREE.ToneMapping = THREE.AgXToneMapping;
  private savedGradeEnabled = true;
  private savedGtaoEnabled = false;
  private readonly frameTimesMs: number[] = [];
  private readonly sortedTimesMs: number[] = [];
  private healthyStreak = 0;
  private demotionCount = 0;
  private bootTime = performance.now();
  private levelWarmupUntil = performance.now() + 3500;
  private lastQualitySwitchAt = performance.now();
  private lastDprStepAt = performance.now();
  private lastAvgMs = 16.6;
  private lastP95Ms = 16.6;
  private activeDprCap = 1.5;
  private caPulse = 0;
  private quality: GraphicsQuality = 'high';
  private qualityMode: QualityMode = 'auto';
  public readonly deviceProfile: DeviceProfile;
  public readonly isMobile: boolean;
  private useComposer = true;
  public onQualityChange: ((q: GraphicsQuality, mode: QualityMode, autoChanged: boolean) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isMobile = detectIsMobile();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // Skip costly MSAA tile resolve on high-DPI mobile TBDR GPUs!
      antialias: !this.isMobile,
      powerPreference: 'high-performance',
    });
    this.deviceProfile = probeDeviceProfile(this.renderer.getContext());
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 1.0 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    // Faster 4-tap PCFShadowMap on mobile vs 9-tap PCFSoftShadowMap on desktop
    this.renderer.shadowMap.type = this.isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.25, 1800);
    this.camera.position.set(4, 8, 34);

    // Post-processing pipeline (Render -> GTAO on Ultra -> Selective HDR Bloom -> Film Grade -> AgX OutputPass)
    const initScript = BIOME_SCRIPTS.industrial;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.gtaoPass = new GTAOPass(this.scene, this.camera, Math.max(256, Math.floor(window.innerWidth * 0.5)), Math.max(256, Math.floor(window.innerHeight * 0.5)));
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.44;
    this.gtaoPass.updateGtaoMaterial({ radius: 1.4, distanceExponent: 1.4, thickness: 1.2, samples: 12 });
    // Skip transparent layers, sprites, sky dome, rain, god rays & planar mirrors inside GTAO normal/depth pass!
    const origOverrideVis = this.gtaoPass.overrideVisibility.bind(this.gtaoPass);
    this.gtaoPass.overrideVisibility = () => {
      origOverrideVis();
      this.scene.traverse((obj) => {
        if (!obj.visible) return;
        const anyObj = obj as unknown as Record<string, unknown>;
        if (anyObj.isWater || anyObj.isReflector || anyObj.isSprite || obj.userData?.skipGTAO || obj.name.includes('SkyDome')) {
          obj.visible = false;
          return;
        }
        if (obj instanceof THREE.Mesh) {
          const mat = obj.material;
          if (!Array.isArray(mat) && (mat.transparent || (mat as THREE.MeshStandardMaterial).alphaTest > 0)) {
            obj.visible = false;
          }
        }
      });
    };
    this.gtaoPass.enabled = false;
    this.composer.addPass(this.gtaoPass);

    // Sanitize NaN / Inf / negative HDR values BEFORE UnrealBloomPass so a single
    // grazing pixel can NEVER smear into a black rectangle across the bloom mip pyramid!
    const sanitizePass = new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        float safeCh(float v) {
          return (v >= 0.0 && v <= 16.0) ? v : (v > 16.0 && v < 1e6 ? 16.0 : 0.0);
        }
        void main() {
          vec4 s = texture2D(tDiffuse, vUv);
          gl_FragColor = vec4(safeCh(s.r), safeCh(s.g), safeCh(s.b), 1.0);
        }
      `,
    });
    this.composer.addPass(sanitizePass);

    // Half-resolution bloom mip chain: ~4x lower GPU fillrate with softer, cleaner glow halos!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth * 0.5)), Math.max(1, Math.floor(window.innerHeight * 0.5))),
      0.24,
      0.52,
      1.12,
    );
    this.composer.addPass(this.bloomPass);
    this.gradePass = createArcaneGradePass(initScript);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());

    this.applyBiomeEnvironment('industrial');

    this.onResizeBound = () => this.resize();
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.applyBiomeEnvironment(this.currentBiome);
      this.resize();
    };
    window.addEventListener('resize', this.onResizeBound);
    this.canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound);
  }

  /** Builds a custom theatrical warm-vs-cool PMREM environment matching the active biome. */
  applyBiomeEnvironment(biome: BiomeId): BiomeColorScript {
    this.currentBiome = biome;
    const script = BIOME_SCRIPTS[biome];
    this.renderer.toneMappingExposure = script.exposure;
    this.bloomPass.strength = script.bloomStrength * 0.56;
    this.gradePass.uniforms.uSplitShadow.value.copy(script.splitShadow);
    this.gradePass.uniforms.uSplitHighlight.value.copy(script.splitHighlight);
    this.gradePass.uniforms.uVignetteColor.value.copy(script.vignetteColor);
    if (biome === 'hot_desert') {
      if (!this.parityNeutral) this.renderer.toneMapping = THREE.AgXToneMapping;
      this.gradePass.uniforms.uContrast.value = 0.26;
      this.gradePass.uniforms.uSaturation.value = 1.18;
      this.gradePass.uniforms.uVignetteIntensity.value = 0.20;
    } else if (biome === 'rainforest') {
      if (!this.parityNeutral) this.renderer.toneMapping = THREE.AgXToneMapping;
      this.gradePass.uniforms.uContrast.value = 0.28;
      this.gradePass.uniforms.uSaturation.value = 1.16;
      this.gradePass.uniforms.uVignetteIntensity.value = 0.28;
    } else {
      if (!this.parityNeutral) this.renderer.toneMapping = THREE.AgXToneMapping;
      this.gradePass.uniforms.uContrast.value = 0.16;
      this.gradePass.uniforms.uSaturation.value = 1.06;
      this.gradePass.uniforms.uVignetteIntensity.value = 0.18;
    }

    this.scene.fog = new THREE.FogExp2(script.fogColor.getHex(), script.fogDensity);
    this.scene.background = script.skyMid.clone();

    // High-contrast HDRI-equivalent PMREM environment bake matching the active biome sky dome 1:1
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();

    if (biome === 'rainforest') {
      // Bake the actual 360° procedural monsoon HDRI sky dome + high-energy solar lobe & emerald bounce!
      const skyGeo = new THREE.SphereGeometry(20, this.isMobile ? 24 : 48, this.isMobile ? 12 : 24);
      const skyMat = createRainforestSkyMaterial(script.sunDir, true, this.isMobile);
      envScene.add(new THREE.Mesh(skyGeo, skyMat));

      const addIBLPanel = (color: THREE.Color, pos: [number, number, number], scale: [number, number, number], intensity: number) => {
        const m = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(intensity) });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
        mesh.position.set(...pos);
        mesh.scale.set(...scale);
        mesh.lookAt(0, 0, 0);
        envScene.add(mesh);
      };
      // Crisp automotive specular highlight strip reflecting cleanly across wet concrete & car clearcoat
      addIBLPanel(new THREE.Color(0xffe7ae), [14, 10, -14], [6, 4.5, 1], 6.5);
      addIBLPanel(new THREE.Color(0xd2e2de), [0, 14, 8], [16, 2.5, 1], 2.4);
      this.envRT = pmrem.fromScene(envScene, 0.015);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 1.32;
    } else if (biome === 'hot_desert') {
      // High-dynamic-range PMREM IBL baked from golden-hour sunset desert sky (~15° left-side sun!)
      const sunsetSunDir = new THREE.Vector3(-0.94, 0.26, 0.16).normalize();
      const skyGeo = new THREE.SphereGeometry(20, this.isMobile ? 24 : 48, this.isMobile ? 12 : 24);
      const skyMat = createDesertSkyMaterial(sunsetSunDir, true, this.isMobile);
      envScene.add(new THREE.Mesh(skyGeo, skyMat));

      const addIBLPanel = (color: THREE.Color, pos: [number, number, number], scale: [number, number, number], intensity: number) => {
        const m = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(intensity) });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
        mesh.position.set(...pos);
        mesh.scale.set(...scale);
        mesh.lookAt(0, 0, 0);
        envScene.add(mesh);
      };
      // Blazing golden sunset key lobe + deep indigo zenith + soft rose opposite + restrained terracotta ground bounce
      addIBLPanel(new THREE.Color(0xffa94d), [-18, 5.2, 3.2], [8.5, 4.5, 1], 9.2);
      addIBLPanel(new THREE.Color(0x3f64b8), [6, 16, -4], [30, 22, 1], 1.45);
      addIBLPanel(new THREE.Color(0xa66478), [18, 5, -10], [22, 14, 1], 0.72);
      addIBLPanel(new THREE.Color(0x824c2d), [0, -14, 0], [32, 32, 1], 0.36);
      this.envRT = pmrem.fromScene(envScene, 0.015);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.56;
    } else {
      envScene.background = script.skyMid.clone().multiplyScalar(0.95);
      const makePanel = (color: THREE.Color, pos: [number, number, number], scale: [number, number, number], intensity = 3.0) => {
        const m = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(intensity) });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m);
        mesh.position.set(...pos);
        mesh.scale.set(...scale);
        mesh.lookAt(0, 0, 0);
        envScene.add(mesh);
      };
      makePanel(script.skyZenith, [0, 22, 0], [42, 42, 1], 1.6);
      makePanel(script.warmKeyColor, [-20, 10, 6], [12, 8, 1], 7.8);
      makePanel(new THREE.Color(0xfff4df), [0, 16, 10], [28, 3.0, 1], 4.0);
      makePanel(new THREE.Color(0x7cb8e8), [18, 10, -14], [26, 12, 1], 3.2);
      makePanel(new THREE.Color(0xffbe6b), [-12, -8, 4], [24, 14, 1], 1.4);
      makePanel(script.shadowTint, [4, -12, 0], [44, 44, 1], 0.55);

      this.envRT = pmrem.fromScene(envScene, 0.02);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 1.25;
    }

    envScene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    pmrem.dispose();
    return script;
  }

  pulseChromaticAberration(amount: number): void {
    this.caPulse = Math.min(0.0014, Math.max(this.caPulse, amount * 0.12));
  }

  updatePostFX(dt: number, elapsed: number, boostActive: boolean): void {
    this.gradePass.uniforms.uTime.value = elapsed;
    this.caPulse = Math.max(0, this.caPulse - dt * 0.04);
    const baseCA = boostActive ? 0.0009 : 0.0;
    this.gradePass.uniforms.uCA.value = Math.min(0.0014, baseCA + this.caPulse);
  }

  resetPostFX(): void {
    this.caPulse = 0;
    this.gradePass.uniforms.uCA.value = 0;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.gtaoPass.setSize(Math.max(256, Math.floor(w * 0.5)), Math.max(256, Math.floor(h * 0.5)));
    this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
  }

  /** True when the active device/tier should use lean shaders & geometry. */
  isLeanProfile(): boolean {
    return (
      this.isMobile ||
      this.quality === 'low' ||
      (this.quality === 'medium' && this.deviceProfile.gpuClass !== 'flagship')
    );
  }

  /** Recommended texture anisotropy matching the active tier and form factor. */
  getRecommendedAnisotropy(): number {
    if (this.quality === 'low') return 1;
    if (this.quality === 'medium') return this.isMobile ? 1 : 2;
    if (this.quality === 'high') return this.isMobile ? 1 : 4;
    return this.isMobile ? 2 : 4;
  }

  /** Sets YouTube-style AUTO or manual graphics tier, resetting ABR hysteresis counters. */
  setQualityMode(mode: QualityMode): GraphicsQuality {
    this.qualityMode = mode;
    this.frameTimesMs.length = 0;
    this.healthyStreak = 0;
    this.demotionCount = 0;
    this.lastQualitySwitchAt = performance.now();
    const target: GraphicsQuality = mode === 'auto' ? this.deviceProfile.recommendedQuality : mode;
    this.applyQualityPreset(target, false);
    return target;
  }

  /** Extends ABR warmup after a level switch so shader compilation spikes never demote quality. */
  notifyLevelLoaded(): void {
    this.levelWarmupUntil = performance.now() + 2500;
    this.frameTimesMs.length = 0;
    this.healthyStreak = 0;
  }

  applyQualityPreset(quality: GraphicsQuality, autoChanged = false): void {
    const prevQuality = this.quality;
    const prevShadow = this.renderer.shadowMap.enabled;
    const prevComposer = this.useComposer;
    this.quality = quality;
    const m = this.isMobile;
    if (quality === 'ultra' && !m) {
      this.activeDprCap = Math.min(window.devicePixelRatio || 1, 2);
      this.useComposer = true;
      this.renderer.shadowMap.enabled = true;
      this.gtaoPass.enabled = !this.parityNeutral;
      this.savedGtaoEnabled = true;
      this.bloomPass.enabled = true;
      this.gradePass.enabled = !this.parityNeutral;
      this.savedGradeEnabled = true;
    } else if (quality === 'high' && !m) {
      this.activeDprCap = Math.min(window.devicePixelRatio || 1, 1.5);
      this.useComposer = true;
      this.renderer.shadowMap.enabled = true;
      this.gtaoPass.enabled = false;
      this.savedGtaoEnabled = false;
      this.bloomPass.enabled = true;
      this.gradePass.enabled = !this.parityNeutral;
      this.savedGradeEnabled = true;
    } else if (m && (quality === 'ultra' || quality === 'high')) {
      // Mobile TBDR fast-path: bypass 5-pass HalfFloat EffectComposer & 11-pass bloom!
      // Direct renderer.render keeps crisp native AgX tone mapping + shadows at 4x higher FPS!
      this.activeDprCap = quality === 'ultra' ? Math.min(window.devicePixelRatio || 1, 1.15) : 1.0;
      this.useComposer = false;
      this.renderer.shadowMap.enabled = true;
      this.gtaoPass.enabled = false;
      this.savedGtaoEnabled = false;
      this.bloomPass.enabled = false;
      this.gradePass.enabled = false;
      this.savedGradeEnabled = false;
    } else if (quality === 'medium') {
      this.activeDprCap = m ? 0.95 : 1.0;
      this.useComposer = false;
      this.renderer.shadowMap.enabled = !m; // Skip shadows on mobile medium -> massive GPU savings!
      this.gtaoPass.enabled = false;
      this.savedGtaoEnabled = false;
      this.bloomPass.enabled = false;
      this.gradePass.enabled = false;
      this.savedGradeEnabled = false;
    } else {
      this.activeDprCap = m ? 0.75 : 1.0;
      this.useComposer = false;
      this.renderer.shadowMap.enabled = false;
      this.gtaoPass.enabled = false;
      this.savedGtaoEnabled = false;
      this.bloomPass.enabled = false;
      this.gradePass.enabled = false;
      this.savedGradeEnabled = false;
    }
    if (prevShadow !== this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.setPixelRatio(this.activeDprCap);
    this.frameTimesMs.length = 0;
    this.lastDprStepAt = performance.now();
    this.resize();
    if (
      autoChanged ||
      prevQuality !== this.quality ||
      prevShadow !== this.renderer.shadowMap.enabled ||
      prevComposer !== this.useComposer
    ) {
      this.onQualityChange?.(this.quality, this.qualityMode, autoChanged);
    }
  }

  /**
   * Stage 2 live ABR telemetry loop (zero-blink tier switches + hysteresis).
   * - AUTO mode: demotes fast (avg > 28ms or p95 > 42ms, 6s cooldown) and promotes conservatively
   *   (avg < 14.5ms and p95 < 20ms for 2 consecutive 45-frame windows, max 2 demotions, 18s cooldown).
   * - Manual mode: keeps only the gentle one-way DPR safety step-down when sustained < 35 FPS.
   */
  recordFrame(dt: number, paused = false): void {
    if (this.contextLost || paused || (typeof document !== 'undefined' && document.hidden)) return;
    if (dt <= 0 || dt > 0.5) return;
    const now = performance.now();
    if (now - this.bootTime < 3500 || now < this.levelWarmupUntil) return;

    const ms = dt * 1000;
    this.frameTimesMs.push(ms);
    if (this.frameTimesMs.length < 45) return;

    // Zero-allocation rolling average & p95 calculation
    let sum = 0;
    this.sortedTimesMs.length = 0;
    for (let i = 0; i < this.frameTimesMs.length; i++) {
      const v = this.frameTimesMs[i];
      sum += v;
      this.sortedTimesMs.push(v);
    }
    this.sortedTimesMs.sort((a, b) => a - b);
    const avgMs = sum / this.frameTimesMs.length;
    const p95Ms = this.sortedTimesMs[Math.min(this.sortedTimesMs.length - 1, Math.floor(this.sortedTimesMs.length * 0.95))];
    this.lastAvgMs = avgMs;
    this.lastP95Ms = p95Ms;
    this.frameTimesMs.length = 0;

    const currentDpr = this.renderer.getPixelRatio();
    const minDpr = this.isMobile ? 0.65 : 0.9;

    if (this.qualityMode !== 'auto') {
      // Gentle one-way DPR guardrail for manual modes (never overrides user's selected tier)
      if (this.quality !== 'low' && currentDpr > minDpr && avgMs > 28 && now - this.lastDprStepAt >= 6000) {
        this.lastDprStepAt = now;
        this.renderer.setPixelRatio(Math.max(minDpr, +(currentDpr - 0.15).toFixed(2)));
        this.resize();
      }
      return;
    }

    const idx = QUALITY_ORDER.indexOf(this.quality);

    // Fast protection demotion
    if ((avgMs > 28 || p95Ms > 42) && now - this.lastQualitySwitchAt >= 6000) {
      this.healthyStreak = 0;
      if (idx > 0) {
        this.demotionCount++;
        this.lastQualitySwitchAt = now;
        this.applyQualityPreset(QUALITY_ORDER[idx - 1], true);
      } else if (currentDpr > minDpr) {
        this.lastQualitySwitchAt = now;
        this.lastDprStepAt = now;
        this.renderer.setPixelRatio(Math.max(minDpr, +(currentDpr - 0.1).toFixed(2)));
        this.resize();
      }
      return;
    }

    // Conservative promotion (avoid yo-yoing if already demoted twice)
    const maxIdx = this.isMobile ? 2 : 3; // cap mobile Auto at 'high' (idx 2)
    if (avgMs < 14.5 && p95Ms < 20 && this.demotionCount < 2 && idx < maxIdx) {
      this.healthyStreak++;
      if (this.healthyStreak >= 2 && now - this.lastQualitySwitchAt >= 18000) {
        this.healthyStreak = 0;
        this.lastQualitySwitchAt = now;
        this.applyQualityPreset(QUALITY_ORDER[idx + 1], true);
      }
    } else if (avgMs >= 14.5 || p95Ms >= 20) {
      this.healthyStreak = 0;
    }
  }

  /** Toggle Khronos PBR Neutral tone mapping & bypass artistic grading for cross-engine parity QA (M0 Gate 4). */
  setParityNeutral(enabled: boolean): void {
    if (this.parityNeutral === enabled) return;
    this.parityNeutral = enabled;
    if (enabled) {
      this.savedToneMapping = this.renderer.toneMapping;
      this.savedGradeEnabled = this.gradePass.enabled;
      this.savedGtaoEnabled = this.gtaoPass.enabled;
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.gradePass.enabled = false;
      this.gtaoPass.enabled = false;
      this.bloomPass.enabled = false;
    } else {
      this.renderer.toneMapping = this.savedToneMapping;
      this.gradePass.enabled = this.savedGradeEnabled;
      this.gtaoPass.enabled = this.savedGtaoEnabled;
      this.bloomPass.enabled = this.quality !== 'low';
    }
  }

  getRenderStats(): {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    pixelRatio: number;
    quality: GraphicsQuality;
    toneMapping: string;
    parityNeutral: boolean;
    isMobile: boolean;
    useComposer: boolean;
  } {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(),
      quality: this.quality,
      toneMapping: this.renderer.toneMapping === THREE.NeutralToneMapping ? 'Neutral' : this.renderer.toneMapping === THREE.AgXToneMapping ? 'AgX' : 'ACESFilmic',
      parityNeutral: this.parityNeutral,
      isMobile: this.isMobile,
      useComposer: this.useComposer && !this.parityNeutral,
    };
  }

  getQuality(): GraphicsQuality {
    return this.quality;
  }

  getQualityMode(): QualityMode {
    return this.qualityMode;
  }

  getQualityInfo(): QualityInfo {
    return {
      mode: this.qualityMode,
      activeQuality: this.quality,
      profile: this.deviceProfile,
      avgMs: Number(this.lastAvgMs.toFixed(1)),
      p95Ms: Number(this.lastP95Ms.toFixed(1)),
      fpsEst: Math.min(240, Math.round(1000 / Math.max(4.16, this.lastAvgMs))),
      pixelRatio: this.renderer.getPixelRatio(),
      useComposer: this.useComposer && !this.parityNeutral,
      shadowEnabled: this.renderer.shadowMap.enabled,
      demotions: this.demotionCount,
      healthyStreak: this.healthyStreak,
    };
  }

  getEnvironmentTexture(): THREE.Texture | null {
    return this.envRT?.texture ?? null;
  }

  isContextLost(): boolean {
    return this.contextLost;
  }

  render(): void {
    if (this.contextLost) return;
    this.renderer.info.reset();
    if (this.useComposer && !this.parityNeutral) {
      this.composer.render();
    } else {
      // Zero-overhead single-pass native AgX render for mobile & low/medium tiers!
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResizeBound);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.gtaoPass.dispose();
    this.composer.dispose();
    this.envRT?.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          const record = m as unknown as Record<string, unknown>;
          for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'envMap']) {
            const tex = record[key];
            if (tex instanceof THREE.Texture) tex.dispose();
          }
          m.dispose();
        }
      }
    });
    this.renderer.dispose();
  }
}
