import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { BIOME_SCRIPTS, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import { createArcaneGradePass } from '../shaders/ArcaneGradePass.ts';
import { BIOME_BACKDROPS } from '../world/CycloramaBackdropWorld.ts';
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
  public readonly sanitizePass: ShaderPass;
  public readonly bloomPass: UnrealBloomPass;
  public readonly gradePass: ShaderPass;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly envRTCache = new Map<BiomeId, THREE.WebGLRenderTarget>();
  private static readonly MAX_CACHED_ENVS = 3; // Active biome + 2 recent biomes warm; evicts older PMREM RTs!
  private readonly envPromiseCache = new Map<BiomeId, Promise<THREE.WebGLRenderTarget>>();
  private readonly rgbeLoader = new RGBELoader();
  private envRequestToken = 0;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private contextLost = false;
  private currentBiome: BiomeId = 'rainforest';
  private parityNeutral = false;
  private savedToneMapping: THREE.ToneMapping = THREE.AgXToneMapping;
  private savedBloomEnabled = true;
  private savedSanitizeEnabled = true;
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastViewportDpr = 0;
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

    // Post-processing pipeline (ALWAYS active across ALL tiers & mobile -> zero color-grade disappearance!):
    // Render -> [Sanitize -> Alpha-Safe HDR Bloom on desktop high/ultra] -> Neutral-First Grade -> AgX/Neutral OutputPass
    const initScript = BIOME_SCRIPTS.rainforest;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // Sanitize NaN / Inf / negative HDR values BEFORE UnrealBloomPass while preserving alpha!
    // Alpha encodes layer identity: 0.0 = cyclorama backdrop dome (already tone-mapped plate with inverse curve),
    // 1.0 = foreground 3D geometry / particles. Preserving alpha keeps sky plates out of bloom mips!
    this.sanitizePass = new ShaderPass({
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
          gl_FragColor = vec4(safeCh(s.r), safeCh(s.g), safeCh(s.b), clamp(s.a, 0.0, 1.0));
        }
      `,
    });
    this.composer.addPass(this.sanitizePass);

    // 0.35x resolution bloom mip chain with alpha mask: skips backdrop dome (a < 0.5) so inverse-AgX
    // sky whites NEVER bleed milky bloom halos across silhouettes — only foreground HDR emissives bloom!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth * 0.35)), Math.max(1, Math.floor(window.innerHeight * 0.35))),
      0.20,
      0.48,
      1.24,
    );
    this.bloomPass.materialHighPassFilter.fragmentShader = /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec3 defaultColor;
      uniform float defaultOpacity;
      uniform float luminosityThreshold;
      uniform float smoothWidth;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        // Backdrop dome writes alpha=0.0 so inverse-tonemap HDR cloud whites never bloom-bleed!
        if (texel.a < 0.5) {
          gl_FragColor = vec4(defaultColor, defaultOpacity);
          return;
        }
        vec3 luma = vec3(0.299, 0.587, 0.114);
        float v = dot(texel.xyz, luma);
        vec4 outputColor = vec4(defaultColor.rgb, defaultOpacity);
        float alpha = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v);
        gl_FragColor = mix(outputColor, texel, alpha);
      }
    `;
    this.bloomPass.materialHighPassFilter.needsUpdate = true;
    this.composer.addPass(this.bloomPass);
    this.gradePass = createArcaneGradePass(initScript);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());

    this.applyBiomeEnvironment('rainforest');

    this.onResizeBound = () => this.resize();
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.disposeEnvCache();
      this.applyBiomeEnvironment(this.currentBiome);
      this.resize(true);
    };
    window.addEventListener('resize', this.onResizeBound);
    this.canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound);
  }

  private disposeEnvCache(): void {
    this.envRequestToken++;
    for (const rt of this.envRTCache.values()) rt.dispose();
    this.envRTCache.clear();
    this.envPromiseCache.clear();
    this.envRT = null;
  }

  private touchEnvCache(biome: BiomeId, rt: THREE.WebGLRenderTarget): void {
    this.envRTCache.delete(biome);
    this.envRTCache.set(biome, rt);
    while (this.envRTCache.size > Engine.MAX_CACHED_ENVS) {
      let evicted = false;
      for (const [oldBiome, oldRt] of this.envRTCache) {
        if (oldBiome === this.currentBiome) continue;
        this.envRTCache.delete(oldBiome);
        if (this.envRT !== oldRt) oldRt.dispose();
        evicted = true;
        break;
      }
      if (!evicted) break;
    }
  }

  /** Preload & bake a biome's true equirectangular Radiance .hdr via PMREM (disposes raw HDR + generator immediately!). */
  preloadBiomeEnvironment(biome: BiomeId): Promise<THREE.WebGLRenderTarget> {
    const cached = this.envRTCache.get(biome);
    if (cached) {
      this.touchEnvCache(biome, cached);
      return Promise.resolve(cached);
    }
    const inflight = this.envPromiseCache.get(biome);
    if (inflight) return inflight;
    const startToken = this.envRequestToken;
    const url = `./assets/hdri/env_${biome}.hdr`;
    const promise = new Promise<THREE.WebGLRenderTarget>((resolve, reject) => {
      this.rgbeLoader.load(
        url,
        (hdrTex) => {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          pmrem.compileEquirectangularShader();
          const rt = pmrem.fromEquirectangular(hdrTex);
          // Immediately dispose raw HDR source texture and PMREMGenerator per T2 rules!
          hdrTex.dispose();
          pmrem.dispose();
          if (startToken !== this.envRequestToken) {
            rt.dispose();
            resolve(rt);
            return;
          }
          this.envPromiseCache.delete(biome);
          if (this.currentBiome === biome) {
            this.envRT = rt;
            this.scene.environment = rt.texture;
          }
          this.touchEnvCache(biome, rt);
          resolve(rt);
        },
        undefined,
        (err) => {
          this.envPromiseCache.delete(biome);
          reject(err);
        },
      );
    });
    this.envPromiseCache.set(biome, promise);
    return promise;
  }

  /** Applies biome atmosphere & equirectangular HDRI PMREM environment (instant on cache hit, zero flat box cards!). */
  applyBiomeEnvironment(biome: BiomeId): BiomeColorScript {
    this.currentBiome = biome;
    const script = BIOME_SCRIPTS[biome];
    const bp = BIOME_BACKDROPS[biome];
    if (this.parityNeutral) {
      this.savedToneMapping = THREE.AgXToneMapping;
    } else {
      this.renderer.toneMapping = THREE.AgXToneMapping;
    }
    this.renderer.toneMappingExposure = bp.exposure;
    this.bloomPass.strength = bp.bloomStrength;
    this.bloomPass.threshold = bp.bloomThreshold;

    // Biome-calibrated neutral-first photographic grading (consistent across ALL tiers!)
    this.gradePass.uniforms.uSplitShadow.value.copy(script.splitShadow);
    this.gradePass.uniforms.uSplitHighlight.value.copy(script.splitHighlight);
    this.gradePass.uniforms.uVignetteColor.value.copy(script.vignetteColor);
    this.gradePass.uniforms.uContrast.value = bp.gradeContrast;
    this.gradePass.uniforms.uSaturation.value = bp.gradeSaturation;
    this.gradePass.uniforms.uVignetteIntensity.value = bp.gradeVignette;
    this.gradePass.uniforms.uGrain.value = 0.0;
    this.gradePass.uniforms.uExposure.value = bp.exposure;
    this.gradePass.uniforms.uToneMappingMode.value = this.parityNeutral ? 1.0 : 0.0;

    this.scene.fog = new THREE.FogExp2(bp.fogHex, bp.fogDensity);
    this.scene.background = new THREE.Color(bp.skyTopHex);
    this.scene.environmentIntensity = bp.iblIntensity;

    const cachedRT = this.envRTCache.get(biome);
    if (cachedRT) {
      this.envRT = cachedRT;
      this.scene.environment = cachedRT.texture;
      this.touchEnvCache(biome, cachedRT);
    } else {
      // Async load real .hdr probe (falls back smoothly to previous env only while fetching first time)
      this.preloadBiomeEnvironment(biome).catch((err) => {
        console.warn(`[Engine] HDRI load failed for ${biome}:`, err);
      });
    }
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

  resize(force = false): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const dpr = this.renderer.getPixelRatio();
    if (!force && w === this.lastViewportW && h === this.lastViewportH && dpr === this.lastViewportDpr) {
      return;
    }
    this.lastViewportW = w;
    this.lastViewportH = h;
    this.lastViewportDpr = dpr;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.useComposer) {
      this.composer.setSize(w, h);
      this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.35)), Math.max(1, Math.floor(h * 0.35)));
    }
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
    // Unified Linear Color Pipeline: keep EffectComposer + GradePass + OutputPass ON at ALL tiers
    // (including mobile & low!) so color grading, exposure, and tone mapping NEVER disappear or jump!
    // Only DPR, shadow map, and expensive multi-mip UnrealBloomPass scale with hardware tier.
    this.useComposer = true;
    if (quality === 'ultra' && !m) {
      this.activeDprCap = Math.min(window.devicePixelRatio || 1, 2);
      this.renderer.shadowMap.enabled = true;
      this.savedBloomEnabled = true;
      this.savedSanitizeEnabled = true;
    } else if (quality === 'high' && !m) {
      this.activeDprCap = Math.min(window.devicePixelRatio || 1, 1.5);
      this.renderer.shadowMap.enabled = true;
      this.savedBloomEnabled = true;
      this.savedSanitizeEnabled = true;
    } else if (m && (quality === 'ultra' || quality === 'high')) {
      this.activeDprCap = quality === 'ultra' ? Math.min(window.devicePixelRatio || 1, 1.15) : 1.0;
      this.renderer.shadowMap.enabled = true;
      this.savedBloomEnabled = false;
      this.savedSanitizeEnabled = false;
    } else if (quality === 'medium') {
      this.activeDprCap = m ? 0.95 : 1.0;
      this.renderer.shadowMap.enabled = !m;
      this.savedBloomEnabled = false;
      this.savedSanitizeEnabled = false;
    } else {
      this.activeDprCap = m ? 0.75 : 1.0;
      this.renderer.shadowMap.enabled = false;
      this.savedBloomEnabled = false;
      this.savedSanitizeEnabled = false;
    }
    this.bloomPass.enabled = this.savedBloomEnabled && !this.parityNeutral;
    this.sanitizePass.enabled = this.savedSanitizeEnabled && !this.parityNeutral;
    // Keep gradePass active in parityNeutral with uBypass=1.0 so alpha=0.0 sky pixels become opaque a=1.0 for OutputPass!
    this.gradePass.enabled = true;
    this.gradePass.uniforms.uBypass.value = this.parityNeutral ? 1.0 : 0.0;
    if (prevShadow !== this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.setPixelRatio(this.activeDprCap);
    this.frameTimesMs.length = 0;
    this.lastDprStepAt = performance.now();
    this.resize(prevComposer !== this.useComposer);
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
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.bloomPass.enabled = false;
      this.sanitizePass.enabled = false;
      this.gradePass.enabled = true;
      this.gradePass.uniforms.uBypass.value = 1.0;
      this.gradePass.uniforms.uToneMappingMode.value = 1.0;
    } else {
      this.renderer.toneMapping = this.savedToneMapping;
      this.gradePass.enabled = true;
      this.gradePass.uniforms.uBypass.value = 0.0;
      this.bloomPass.enabled = this.savedBloomEnabled;
      this.sanitizePass.enabled = this.savedSanitizeEnabled;
      this.gradePass.uniforms.uToneMappingMode.value = 0.0;
    }
  }

  getToneMappingState(): { isNeutral: boolean; exposure: number } {
    return {
      isNeutral: this.parityNeutral || this.renderer.toneMapping === THREE.NeutralToneMapping,
      exposure: this.renderer.toneMappingExposure,
    };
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
    gradeEnabled: boolean;
    bloomEnabled: boolean;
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
      useComposer: this.useComposer,
      gradeEnabled: this.gradePass.enabled && this.gradePass.uniforms.uBypass.value < 0.5,
      bloomEnabled: this.bloomPass.enabled,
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
    // Always render through EffectComposer + OutputPass (including low, mobile, and parityNeutral)
    // so linear HDR, custom ShaderMaterials (dome, particles, cloth), and AgX/Neutral stay 100% unified!
    this.composer.render();
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResizeBound);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.composer.dispose();
    this.disposeEnvCache();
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
