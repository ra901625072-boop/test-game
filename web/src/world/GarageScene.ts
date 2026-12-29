import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import type { AssetLoader } from './AssetLoader.ts';
import type { CarSkinSpec } from '../core/CarSkins.ts';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshes.ts';

export type GarageCamPreset = 'hero' | 'side' | 'front' | 'rear' | 'wheel';

const TURNTABLE_TOP_Y = 0.14;
const HERO_YAW = Math.PI * 0.16;

/**
 * Photoreal Automotive Showroom Garage (separate scene rendered when Garage is open).
 * Features:
 *  - Seamless slate-navy cyclorama dome with subtle backlit horizon glow
 *  - Dark brushed-obsidian anodized turntable with radial calibration ticks & amber LED edge
 *  - Wet-satin dark concrete studio floor + overhead architectural softbox blades
 *  - Zero-clip square Gaussian chassis contact AO + per-wheel tight contact shadows
 *  - Texture-preserving PBR material upgrade + live factory paint recoloring
 *  - Smooth camera preset transitions (`hero` / `side` / `front` / `rear` / `wheel`) + auto-spin toggle
 */
export class GarageScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.15, 110);
  public readonly controls: OrbitControls;

  private readonly turntable = new THREE.Group();
  private readonly shadowGroup = new THREE.Group();
  private readonly vehicleAnchor = new THREE.Group();
  private carModel: THREE.Group | null = null;
  private modelCache = new Map<string, THREE.Group>();
  private loaderRef: AssetLoader | null = null;
  private active = false;
  private studioEnvRT: THREE.WebGLRenderTarget | null = null;
  private envReady = false;
  private activeSkin: CarSkinSpec | null = null;
  private paintOverrideHex: number | null = null;
  private activePaintMats: THREE.MeshStandardMaterial[] = [];
  private sirenTime = 0;
  private sirenMats: { red: THREE.MeshStandardMaterial[]; blue: THREE.MeshStandardMaterial[] } = { red: [], blue: [] };
  private swapToken = 0;
  private carMatDisposables: THREE.Material[] = [];
  private carMergedGeos: THREE.BufferGeometry[] = [];
  private studioTextures: THREE.Texture[] = [];
  private dustPoints: THREE.Points | null = null;
  private dustBaseY: Float32Array | null = null;

  // Camera preset lerp & turntable spin controls
  private camPreset: GarageCamPreset = 'hero';
  private transitioning = false;
  private desiredCamPos = new THREE.Vector3(6.2, 2.0, 5.4);
  private desiredTarget = new THREE.Vector3(0, 0.65, 0);
  private autoSpin = true;
  private userDragging = false;
  private idleSinceDrag = 10;

  // Cached vehicle bounds for exact framing & shadow footprint
  private vehSize = new THREE.Vector3(4.6, 1.35, 2.0);

  // Scratch vectors (zero per-frame allocations)
  private readonly tmpTarget = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly fallbackEnv: THREE.Texture | null,
    private readonly isMobile = false,
  ) {
    this.scene.background = new THREE.Color(0x090d13);
    this.scene.fog = new THREE.Fog(0x090d13, 18, 48);
    if (this.fallbackEnv) this.scene.environment = this.fallbackEnv;

    this.camera.position.set(5.4, 1.85, 5.0);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 13.5;
    this.controls.minPolarAngle = Math.PI * 0.14;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.target.set(0, 0.68, 0);
    this.controls.enabled = false;

    this.controls.addEventListener('start', () => {
      this.userDragging = true;
      this.transitioning = false;
      this.idleSinceDrag = 0;
    });
    this.controls.addEventListener('end', () => {
      this.userDragging = false;
      this.idleSinceDrag = 0;
    });

    this.buildStudio();
  }

  private ensureStudioEnv(renderer: THREE.WebGLRenderer): void {
    if (this.envReady) return;
    this.envReady = true;

    const loader = new RGBELoader();
    loader.load(
      './assets/hdri/studio_automotive.hdr',
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        pmrem.dispose();
        this.studioEnvRT?.dispose();
        this.studioEnvRT = rt;
        this.scene.environment = rt.texture;
        this.scene.environmentIntensity = 0.62;
      },
      undefined,
      (err) => {
        console.warn('[GarageScene] studio_automotive.hdr failed to load, keeping fallback env:', err);
      },
    );
  }

  private makePlinthTexture(): THREE.CanvasTexture {
    const sz = 1024;
    const cv = document.createElement('canvas');
    cv.width = sz;
    cv.height = sz;
    const ctx = cv.getContext('2d')!;
    const cx = sz / 2;
    const cy = sz / 2;

    // Deep obsidian anodized base gradient
    const rg = ctx.createRadialGradient(cx, cy, 40, cx, cy, sz * 0.5);
    rg.addColorStop(0.0, '#1e2530');
    rg.addColorStop(0.55, '#151a22');
    rg.addColorStop(0.92, '#10141b');
    rg.addColorStop(1.0, '#0c1016');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, sz, sz);

    // Fine concentric brushed-metal lathe grooves
    for (let r = 24; r < sz * 0.49; r += 3) {
      const alpha = 0.015 + ((r * 17) % 7) * 0.004;
      ctx.strokeStyle = `rgba(210, 224, 240, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle machined architectural inner ring + crosshairs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, sz * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, sz * 0.445, 0, Math.PI * 2);
    ctx.stroke();

    // Precision motorsport dyno degree ticks around outer bezel
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const major = i % 6 === 0;
      const r0 = sz * (major ? 0.435 : 0.448);
      const r1 = sz * 0.472;
      ctx.strokeStyle = major ? 'rgba(240, 154, 0, 0.45)' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = major ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.isMobile ? 2 : 8;
    this.studioTextures.push(tex);
    return tex;
  }

  private makeFloorTexture(): THREE.CanvasTexture {
    const sz = 1024;
    const cv = document.createElement('canvas');
    cv.width = sz;
    cv.height = sz;
    const ctx = cv.getContext('2d')!;
    const rg = ctx.createRadialGradient(sz / 2, sz / 2, 60, sz / 2, sz / 2, sz * 0.5);
    rg.addColorStop(0.0, '#1e2632');
    rg.addColorStop(0.38, '#131820');
    rg.addColorStop(0.75, '#0c1016');
    rg.addColorStop(1.0, '#090d13');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, sz, sz);

    // Architectural concrete tile grid with soft opacity
    ctx.strokeStyle = 'rgba(180, 200, 224, 0.04)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= sz; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, sz);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(sz, i);
      ctx.stroke();
    }

    // Subtle matte grain noise so floor never bands
    for (let i = 0; i < 6000; i++) {
      const x = (i * 197 + 13) % sz;
      const y = (i * 353 + 29) % sz;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.03)';
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.isMobile ? 2 : 4;
    this.studioTextures.push(tex);
    return tex;
  }

  private buildStudio(): void {
    // 1. Curved seamless automotive cyclorama dome (linear space -> clean backlit slate horizon!)
    const cycGeo = new THREE.SphereGeometry(32, 40, 24);
    const cycMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 lower = vec3(0.004, 0.006, 0.010);
          vec3 horizon = vec3(0.022, 0.032, 0.048);
          vec3 zenith = vec3(0.004, 0.007, 0.013);
          vec3 col = mix(horizon, zenith, smoothstep(0.47, 0.88, h));
          col = mix(lower, col, smoothstep(0.32, 0.51, h));
          // Soft backlit studio wall sweep behind the vehicle silhouette
          float band = exp(-pow((d.y - 0.06) * 5.2, 2.0));
          col += vec3(0.018, 0.026, 0.040) * band;
          // Subtle warm amber brand accent behind rear-left edge
          float warm = pow(max(dot(d, normalize(vec3(-0.68, 0.16, -0.72))), 0.0), 7.0);
          col += vec3(0.032, 0.015, 0.004) * warm;
          // Cool steel studio edge on right
          float cool = pow(max(dot(d, normalize(vec3(0.75, 0.22, -0.60))), 0.0), 6.0);
          col += vec3(0.008, 0.016, 0.028) * cool;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.scene.add(new THREE.Mesh(cycGeo, cycMat));

    // 2. Balanced dark-studio 3-point automotive photography rig (zero beige washout!)
    this.scene.add(new THREE.HemisphereLight(0xb8d0f0, 0x101620, 0.44));

    const key = new THREE.DirectionalLight(0xfffaf2, 1.48);
    key.position.set(5.2, 9.2, 7.6);
    key.castShadow = true;
    const smRes = this.isMobile ? 1024 : 2048;
    key.shadow.mapSize.set(smRes, smRes);
    key.shadow.radius = 3.5;
    key.shadow.camera.left = -4.6;
    key.shadow.camera.right = 4.6;
    key.shadow.camera.top = 4.6;
    key.shadow.camera.bottom = -4.6;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 24;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    this.scene.add(key);

    // Cool steel-blue front-right fill revealing rims, calipers, spokes & door creases
    const coolFill = new THREE.DirectionalLight(0x8db8eb, 0.86);
    coolFill.position.set(7.5, 2.8, 4.2);
    this.scene.add(coolFill);

    // Crisp champagne rear-left kicker carving out rooflines, wings & monster rollcages
    const warmRim = new THREE.DirectionalLight(0xffdfb8, 0.82);
    warmRim.position.set(-7.2, 4.2, -5.8);
    this.scene.add(warmRim);

    // Focused cool-white overhead pool directly on turntable
    const spot = new THREE.SpotLight(0xeaf2ff, 8.2, 15, Math.PI * 0.28, 0.82, 1.55);
    spot.position.set(0, 7.2, 0.15);
    spot.target.position.set(0, 0, 0);
    this.scene.add(spot, spot.target);

    // 3. Expansive matte-satin obsidian concrete showroom floor (no harsh HDR tan glare!)
    const floorTex = this.makeFloorTexture();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(28, 72),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.14,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 4. Overhead architectural softbox LED light blades (authentic showroom silhouette & reflections!)
    const bladeGeo = new THREE.BoxGeometry(5.6, 0.04, 0.34);
    const bladeHousingGeo = new THREE.BoxGeometry(5.78, 0.08, 0.46);
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0d1117, roughness: 0.6, metalness: 0.5 });
    const whiteBladeMat = new THREE.MeshBasicMaterial({ color: 0xdbe8f8 });
    const amberBladeMat = new THREE.MeshBasicMaterial({ color: 0xffb85c });
    for (const cfg of [
      { z: -2.0, x: 0, y: 5.4, mat: whiteBladeMat },
      { z: 0.0, x: 0, y: 5.65, mat: whiteBladeMat },
      { z: 2.0, x: 0, y: 5.4, mat: whiteBladeMat },
    ]) {
      const housing = new THREE.Mesh(bladeHousingGeo, housingMat);
      housing.position.set(cfg.x, cfg.y + 0.04, cfg.z);
      const blade = new THREE.Mesh(bladeGeo, cfg.mat);
      blade.position.set(cfg.x, cfg.y, cfg.z);
      this.scene.add(housing, blade);
    }
    const accentBarGeo = new THREE.BoxGeometry(0.06, 0.06, 4.6);
    const accentBar = new THREE.Mesh(accentBarGeo, amberBladeMat);
    accentBar.position.set(-3.15, 5.15, 0);
    this.scene.add(accentBar);

    // 5. Subtle hairline steel-blue outer floor echo ring (no heavy black stripes!)
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x6ea0d4,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const floorRing = new THREE.Mesh(new THREE.RingGeometry(4.55, 4.585, 112), ringMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.006;
    this.scene.add(floorRing);

    // 6. Dark brushed-obsidian anodized studio turntable plinth
    const plinthTex = this.makePlinthTexture();
    const topGeo = new THREE.CylinderGeometry(3.22, 3.24, 0.02, 96);
    const topMat = new THREE.MeshStandardMaterial({
      map: plinthTex,
      roughness: 0.62,
      metalness: 0.24,
      envMapIntensity: 0.34,
    });
    const topDisk = new THREE.Mesh(topGeo, topMat);
    topDisk.position.y = TURNTABLE_TOP_Y - 0.01;
    topDisk.receiveShadow = true;

    const sideSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(3.24, 3.44, TURNTABLE_TOP_Y - 0.01, 96),
      new THREE.MeshStandardMaterial({ color: 0x12171e, roughness: 0.52, metalness: 0.48, envMapIntensity: 0.55 }),
    );
    sideSkirt.position.y = (TURNTABLE_TOP_Y - 0.01) * 0.5;
    sideSkirt.receiveShadow = true;

    const outerTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(3.48, 3.52, 0.032, 96),
      new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.58, metalness: 0.42, envMapIntensity: 0.35 }),
    );
    outerTrim.position.y = 0.016;

    // Subtle hairline warm-amber recessed LED perimeter ring (matches brand accent!)
    const ledRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.235, 0.011, 10, 128),
      new THREE.MeshBasicMaterial({ color: 0xf4b24d }),
    );
    ledRing.rotation.x = Math.PI / 2;
    ledRing.position.y = TURNTABLE_TOP_Y - 0.002;

    // Soft feathered outer floor halo glow underneath the plinth rim
    const glowCv = document.createElement('canvas');
    glowCv.width = 256;
    glowCv.height = 256;
    const gctx = glowCv.getContext('2d')!;
    const gg = gctx.createRadialGradient(128, 128, 92, 128, 128, 126);
    gg.addColorStop(0.0, 'rgba(240, 154, 0, 0.22)');
    gg.addColorStop(0.35, 'rgba(240, 154, 0, 0.08)');
    gg.addColorStop(1.0, 'rgba(240, 154, 0, 0.0)');
    gctx.fillStyle = gg;
    gctx.fillRect(0, 0, 256, 256);
    const glowTex = new THREE.CanvasTexture(glowCv);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    this.studioTextures.push(glowTex);
    const glowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(8.2, 8.2),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.y = 0.004;

    this.turntable.add(glowPlane, outerTrim, sideSkirt, topDisk, ledRing, this.shadowGroup, this.vehicleAnchor);
    this.scene.add(this.turntable);

    // 7. Subtle ambient studio dust motes floating inside spotlight beam
    this.buildDustMotes();
  }

  private buildDustMotes(): void {
    const count = this.isMobile ? 42 : 85;
    const positions = new Float32Array(count * 3);
    const baseY = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = 1.4 + Math.random() * 5.2;
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      const y = 0.4 + Math.random() * 4.4;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(a) * r;
      baseY[i] = y;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const spCv = document.createElement('canvas');
    spCv.width = 32;
    spCv.height = 32;
    const sctx = spCv.getContext('2d')!;
    const sg = sctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    sg.addColorStop(0.0, 'rgba(255, 240, 215, 0.9)');
    sg.addColorStop(0.5, 'rgba(210, 226, 250, 0.35)');
    sg.addColorStop(1.0, 'rgba(210, 226, 250, 0.0)');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 32, 32);
    const spTex = new THREE.CanvasTexture(spCv);
    spTex.colorSpace = THREE.SRGBColorSpace;
    this.studioTextures.push(spTex);
    const mat = new THREE.PointsMaterial({
      map: spTex,
      size: 0.075,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustBaseY = baseY;
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  private makeEllipticalShadowMat(opacity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      uniforms: { uOpacity: { value: opacity } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float d = length(p);
          float falloff = smoothstep(1.0, 0.14, d);
          float alpha = falloff * falloff * uOpacity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
        }
      `,
    });
  }

  private rebuildContactShadows(skin: CarSkinSpec): void {
    while (this.shadowGroup.children.length > 0) {
      const child = this.shadowGroup.children[0];
      this.shadowGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (child.material instanceof THREE.Material) child.material.dispose();
      }
    }

    // 1. Mathematically clipped zero-edge elliptical chassis shadow (never shows a rectangular box!)
    const padX = skin.kind === 'bike' ? 1.12 : 1.32;
    const padZ = skin.kind === 'bike' ? 1.25 : 1.38;
    const aoW = this.vehSize.x * padX;
    const aoD = this.vehSize.z * padZ;
    const chassisShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(aoW, aoD),
      this.makeEllipticalShadowMat(skin.kind === 'bike' ? 0.56 : skin.kind === 'monster' ? 0.50 : 0.72),
    );
    chassisShadow.rotation.x = -Math.PI / 2;
    chassisShadow.rotation.z = HERO_YAW;
    chassisShadow.position.y = TURNTABLE_TOP_Y + 0.003;
    this.shadowGroup.add(chassisShadow);

    // 2. Razor-tight individual tire contact AO blobs aligned with vehicleAnchor!
    const wheelShadowAnchor = new THREE.Group();
    wheelShadowAnchor.rotation.y = HERO_YAW;
    for (const w of skin.wheels) {
      const len = Math.max(0.55, w.radius * 2.15);
      const wid = skin.kind === 'bike' ? 0.34 : skin.kind === 'monster' ? 1.15 : skin.kind === 'tractor' ? Math.max(0.45, w.radius * 0.92) : 0.52;
      const wPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(len, wid),
        this.makeEllipticalShadowMat(0.88),
      );
      wPlane.rotation.x = -Math.PI / 2;
      wPlane.position.set(w.x, TURNTABLE_TOP_Y + 0.005, w.z);
      wheelShadowAnchor.add(wPlane);
    }
    this.shadowGroup.add(wheelShadowAnchor);
  }

  async init(loader: AssetLoader, skin: CarSkinSpec, paintHex: number | null = null): Promise<void> {
    this.loaderRef = loader;
    this.activeSkin = skin;
    this.paintOverrideHex = paintHex;
    await this.swapModel(skin, true);
  }

  private computePresetGoal(preset: GarageCamPreset, immediate: boolean): void {
    const yaw = this.turntable.rotation.y + HERO_YAW;
    const fwdX = Math.cos(yaw);
    const fwdZ = -Math.sin(yaw);
    const rightX = Math.sin(yaw);
    const rightZ = Math.cos(yaw);

    const len = this.vehSize.x;
    const ht = this.vehSize.y;
    const wid = this.vehSize.z;
    // Frame cleanly inside viewport ABOVE the bottom showroom dock with generous breathing room!
    const fitBase = Math.max(len * 1.48, ht * 2.95, wid * 2.38);
    const ty = TURNTABLE_TOP_Y + ht * 0.36;

    if (preset === 'hero') {
      const dist = fitBase * (this.activeSkin?.kind === 'bike' ? 1.24 : this.activeSkin?.kind === 'tractor' || this.activeSkin?.kind === 'ambulance' ? 1.16 : 1.08);
      this.desiredTarget.set(0, ty - ht * 0.08, 0);
      this.desiredCamPos.set(
        (fwdX * 0.72 + rightX * 0.69) * dist,
        TURNTABLE_TOP_Y + ht * 0.66 + dist * 0.14,
        (fwdZ * 0.72 + rightZ * 0.69) * dist,
      );
    } else if (preset === 'side') {
      const dist = fitBase * 1.10;
      this.desiredTarget.set(0, ty - ht * 0.05, 0);
      this.desiredCamPos.set(rightX * dist, TURNTABLE_TOP_Y + ht * 0.48 + 0.22, rightZ * dist);
    } else if (preset === 'front') {
      const dist = Math.max(len * 1.15, ht * 2.75, wid * 2.75);
      this.desiredTarget.set(0, ty - ht * 0.05, 0);
      this.desiredCamPos.set(
        (fwdX * 0.96 + rightX * 0.22) * dist,
        TURNTABLE_TOP_Y + ht * 0.50 + 0.22,
        (fwdZ * 0.96 + rightZ * 0.22) * dist,
      );
    } else if (preset === 'rear') {
      const dist = Math.max(len * 1.18, ht * 2.75, wid * 2.75);
      this.desiredTarget.set(0, ty - ht * 0.05, 0);
      this.desiredCamPos.set(
        (-fwdX * 0.94 + rightX * 0.28) * dist,
        TURNTABLE_TOP_Y + ht * 0.56 + 0.26,
        (-fwdZ * 0.94 + rightZ * 0.28) * dist,
      );
    } else {
      // Wheel / brake / fork macro detail shot!
      const fw = this.activeSkin?.wheels.find((w) => w.front) ?? this.activeSkin?.wheels[0];
      if (fw) {
        const wx = fw.x * Math.cos(yaw) + fw.z * Math.sin(yaw);
        const wz = -fw.x * Math.sin(yaw) + fw.z * Math.cos(yaw);
        const wy = TURNTABLE_TOP_Y + fw.radius + (this.activeSkin?.kind === 'bike' ? 0.14 : 0.04);
        const dist = Math.max(1.85, fw.radius * 4.4);
        this.desiredTarget.set(wx, wy, wz);
        this.desiredCamPos.set(
          wx + (rightX * 0.86 + fwdX * 0.50) * dist,
          wy + fw.radius * 0.65,
          wz + (rightZ * 0.86 + fwdZ * 0.50) * dist,
        );
      }
    }

    if (immediate) {
      this.controls.target.copy(this.desiredTarget);
      this.camera.position.copy(this.desiredCamPos);
      this.controls.update();
      this.transitioning = false;
    } else {
      this.transitioning = true;
    }
  }

  public setCameraPreset(preset: GarageCamPreset, immediate = false): void {
    this.camPreset = preset;
    this.computePresetGoal(preset, immediate);
  }

  public getCameraPreset(): GarageCamPreset {
    return this.camPreset;
  }

  public setAutoSpin(enabled: boolean): void {
    this.autoSpin = enabled;
  }

  public isAutoSpin(): boolean {
    return this.autoSpin;
  }

  public setPaintOverride(hex: number | null): void {
    this.paintOverrideHex = hex;
    const effective = hex ?? this.activeSkin?.primaryHex ?? null;
    if (effective === null) return;
    for (const mat of this.activePaintMats) {
      mat.color.setHex(effective);
    }
  }

  private async swapModel(skin: CarSkinSpec, immediateCam = false): Promise<void> {
    if (!this.loaderRef) return;
    const token = ++this.swapToken;
    let template = this.modelCache.get(skin.modelPath);
    if (!template) {
      const gltf = await this.loaderRef.loadGLTF(skin.modelPath);
      if (token !== this.swapToken) return;
      template = gltf.scene;
      this.modelCache.set(skin.modelPath, template);
    }
    if (token !== this.swapToken) return;

    if (this.carModel) {
      this.vehicleAnchor.remove(this.carModel);
      this.disposeCarMaterials();
      for (const g of this.carMergedGeos) g.dispose();
      this.carMergedGeos = [];
      this.carModel = null;
    }

    const clone = template.clone(true);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    this.vehSize.copy(size);

    // Ground the vehicle pixel-flush onto the turntable surface (y = TURNTABLE_TOP_Y)!
    clone.position.set(0, TURNTABLE_TOP_Y - box.min.y, 0);
    clone.rotation.y = HERO_YAW;
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    this.carModel = clone;
    this.vehicleAnchor.add(clone);
    this.upgradeMaterials(skin);
    mergeStaticMeshesByMaterial(clone, undefined, false);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
        this.carMergedGeos.push(o.geometry);
      }
    });

    this.rebuildContactShadows(skin);
    this.turntable.rotation.y = 0;
    this.controls.minDistance = skin.kind === 'bike' ? 1.75 : 2.6;
    this.controls.maxDistance = skin.kind === 'monster' ? 14.5 : 12.5;
    this.computePresetGoal(this.camPreset, immediateCam);
  }

  applySkin(skin: CarSkinSpec, paintHex: number | null = null): void {
    const prevPath = this.activeSkin?.modelPath;
    this.activeSkin = skin;
    this.paintOverrideHex = paintHex;
    if (prevPath !== skin.modelPath || !this.carModel) {
      void this.swapModel(skin, false);
      return;
    }
    this.setPaintOverride(paintHex);
  }

  private disposeCarMaterials(): void {
    for (let i = 0; i < this.carMatDisposables.length; i++) {
      this.carMatDisposables[i].dispose();
    }
    this.carMatDisposables = [];
    this.activePaintMats = [];
    this.sirenMats = { red: [], blue: [] };
  }

  /**
   * Preserves all embedded PBR textures, decals, plates, leather & carbon while upgrading
   * automotive paint & glass to clearcoat `MeshPhysicalMaterial` (desktop) and tagging
   * paint + emergency siren materials for live customization / beacon animation.
   */
  private upgradeMaterials(skin: CarSkinSpec): void {
    if (!this.carModel) return;
    this.disposeCarMaterials();

    const paintSet = new Set(skin.paintMatNames);
    const sirenRedSet = new Set(skin.sirenRedMatNames ?? ['CarSiren_Red', 'Em_Red']);
    const sirenBlueSet = new Set(skin.sirenBlueMatNames ?? ['CarSiren_Blue', 'Em_Blue']);
    const clonedMap = new Map<string, THREE.Material>();
    const paintColor = this.paintOverrideHex ?? skin.primaryHex;

    this.carModel.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
      const orig = obj.material;
      const name = orig.name || '';
      let mat = clonedMap.get(orig.uuid);

      if (!mat) {
        const isPrimaryPaint = paintSet.has(name);
        const isGlass = name === 'Glass' || name === 'Glass_Dark' || name === 'Screen_Glass' || name === 'CarGlass';
        const isTire = name.includes('Tyre') || name.includes('Tire') || name.includes('Tread') || name.includes('Sidewall');
        const isChrome = name.includes('Chrome') || name.includes('Alu') || name.includes('Rim_Chrome') || name.includes('Fork_Gold') || name.includes('Titanium') || name.includes('Exhaust');
        const isLightWhite = name === 'LED' || name === 'Lamp_LED' || name === 'Lamp_White' || name === 'CarLight_Head';
        const isLightRed = name === 'LED_Red' || name === 'Lamp_Red' || name === 'CarLight_Tail';
        const isSirenRed = sirenRedSet.has(name);
        const isSirenBlue = sirenBlueSet.has(name);

        if ((isPrimaryPaint || isGlass || name.includes('Paint_')) && !orig.map && !this.isMobile) {
          const phys = new THREE.MeshPhysicalMaterial({
            name: orig.name,
            color: orig.color.clone(),
            metalness: orig.metalness,
            roughness: orig.roughness,
            clearcoat: isGlass ? 1.0 : skin.clearcoat,
            clearcoatRoughness: isGlass ? 0.02 : 0.055,
            envMapIntensity: isGlass ? 1.25 : 1.15,
            transparent: orig.transparent,
            opacity: orig.opacity,
          });
          if (isPrimaryPaint) {
            phys.color.setHex(paintColor);
            phys.metalness = skin.metalness;
            phys.roughness = skin.roughness;
            this.activePaintMats.push(phys);
          } else if (isGlass) {
            phys.color.setHex(0x060b12);
            phys.roughness = 0.04;
            phys.metalness = 0.14;
            phys.reflectivity = 0.9;
          }
          mat = phys;
        } else {
          const cloned = orig.clone();
          if (isPrimaryPaint) {
            cloned.color.setHex(paintColor);
            cloned.metalness = skin.metalness;
            cloned.roughness = skin.roughness;
            cloned.envMapIntensity = 1.12;
            this.activePaintMats.push(cloned);
          } else if (isGlass) {
            cloned.color.setHex(0x070d14);
            cloned.roughness = 0.05;
            cloned.metalness = 0.18;
            cloned.envMapIntensity = 1.1;
          } else if (isTire) {
            cloned.roughness = Math.max(0.84, cloned.roughness);
            cloned.envMapIntensity = 0.42;
          } else if (isChrome) {
            cloned.envMapIntensity = 1.35;
          } else if (isLightWhite) {
            cloned.emissive.setHex(0xfff4d8);
            cloned.emissiveIntensity = 2.8;
          } else if (isLightRed) {
            cloned.emissive.setHex(0xff241c);
            cloned.emissiveIntensity = 2.5;
          } else if (isSirenRed) {
            cloned.color.setHex(0xff2a20);
            cloned.emissive.setHex(0xff1e1e);
            cloned.emissiveIntensity = 4.2;
            this.sirenMats.red.push(cloned);
          } else if (isSirenBlue) {
            cloned.color.setHex(0x2878ff);
            cloned.emissive.setHex(0x1f6bff);
            cloned.emissiveIntensity = 4.2;
            this.sirenMats.blue.push(cloned);
          } else if (name.includes('Decal') || name.includes('Plate') || name.includes('Screen')) {
            cloned.envMapIntensity = 0.65;
          } else {
            cloned.envMapIntensity = 0.78;
          }
          mat = cloned;
        }
        clonedMap.set(orig.uuid, mat);
        this.carMatDisposables.push(mat);
      }
      obj.material = mat;
    });
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.ensureStudioEnv(renderer);
    // Keep Garage shadow map fresh so stale gameplay shadow maps never bleed across cars/floor!
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = true;
    renderer.shadowMap.needsUpdate = true;
    renderer.render(this.scene, this.camera);
    renderer.shadowMap.autoUpdate = prevAutoUpdate;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.controls.enabled = active;
    if (active && this.activeSkin) {
      if (!this.carModel) void this.swapModel(this.activeSkin, true);
      else this.setCameraPreset(this.camPreset, true);
    }
  }

  isActive(): boolean {
    return this.active;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    if (!this.active) return;
    this.sirenTime += dt;

    if (!this.userDragging) {
      this.idleSinceDrag += dt;
      if (this.autoSpin && this.camPreset !== 'wheel' && this.idleSinceDrag > 2.2) {
        this.turntable.rotation.y += dt * 0.22;
      }
    }

    if (this.transitioning) {
      const alpha = 1 - Math.exp(-6.5 * dt);
      this.camera.position.lerp(this.desiredCamPos, alpha);
      this.controls.target.lerp(this.desiredTarget, alpha);
      this.tmpTarget.copy(this.camera.position).sub(this.desiredCamPos);
      if (this.tmpTarget.lengthSq() < 0.0008 && this.controls.target.distanceToSquared(this.desiredTarget) < 0.0004) {
        this.transitioning = false;
      }
    }

    if (this.sirenMats.red.length > 0 || this.sirenMats.blue.length > 0) {
      const flash = Math.sin(this.sirenTime * 13) > 0;
      for (const sm of this.sirenMats.red) sm.emissiveIntensity = flash ? 5.6 : 0.35;
      for (const sm of this.sirenMats.blue) sm.emissiveIntensity = flash ? 0.35 : 5.6;
    }

    // Gentle upward float on studio dust motes
    if (this.dustPoints && this.dustBaseY) {
      const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.dustBaseY.length; i++) {
        const phase = i * 0.73;
        attr.setY(i, this.dustBaseY[i] + Math.sin(this.sirenTime * 0.45 + phase) * 0.14);
      }
      attr.needsUpdate = true;
      this.dustPoints.rotation.y = this.sirenTime * 0.015;
    }

    this.controls.update();
  }

  dispose(): void {
    this.controls.dispose();
    this.disposeCarMaterials();
    for (const g of this.carMergedGeos) g.dispose();
    this.carMergedGeos = [];
    this.studioEnvRT?.dispose();
    for (const t of this.studioTextures) t.dispose();
    this.studioTextures = [];
    this.modelCache.clear();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry?.dispose();
        if (o.material instanceof THREE.Material) o.material.dispose();
      }
    });
  }
}
