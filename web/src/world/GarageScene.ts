import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import type { AssetLoader } from './AssetLoader.ts';
import type { CarSkinSpec } from '../core/CarSkins.ts';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshes.ts';

/**
 * Photoreal Automotive Studio Turntable Garage (separate scene rendered when Garage is open).
 * Features:
 *  - Dedicated PMREM automotive light-tent environment (overhead softbox + warm/cool flank strips)
 *  - Seamless dark gunmetal cyclorama backdrop gradient (no pitch-black empty void!)
 *  - Wet dark epoxy/concrete studio floor with normal micro-detail & soft radial contact AO
 *  - Matte brushed-steel plinth with thin recessed warm-white architectural edge LED
 *  - Elevated 3/4 studio camera framed cleanly above the sleek bottom showroom dock
 */
export class GarageScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.2, 90);
  public readonly controls: OrbitControls;
  private turntable = new THREE.Group();
  private carModel: THREE.Group | null = null;
  private modelCache = new Map<string, THREE.Group>();
  private loaderRef: AssetLoader | null = null;
  private active = false;
  private studioEnvRT: THREE.WebGLRenderTarget | null = null;
  private tireAlbedo: THREE.Texture | null = null;
  private tireNormal: THREE.Texture | null = null;
  private tireOrm: THREE.Texture | null = null;
  private activeSkin: CarSkinSpec | null = null;
  private envReady = false;
  private sirenTime = 0;
  private sirenMats: { red: THREE.MeshStandardMaterial[]; blue: THREE.MeshStandardMaterial[] } = { red: [], blue: [] };
  private swapToken = 0;
  private carMatDisposables: THREE.Material[] = [];
  private carMergedGeos: THREE.BufferGeometry[] = [];
  private studioTextures: THREE.Texture[] = [];

  constructor(canvas: HTMLCanvasElement, private readonly fallbackEnv: THREE.Texture | null, private readonly isMobile = false) {
    this.scene.background = new THREE.Color(0x0d1218);
    this.scene.fog = new THREE.Fog(0x0d1218, 16, 42);
    if (this.fallbackEnv) this.scene.environment = this.fallbackEnv;

    this.camera.position.set(5.9, 2.05, 5.7);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.6;
    this.controls.maxDistance = 13.5;
    this.controls.minPolarAngle = Math.PI * 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.target.set(0, 0.42, 0);
    this.controls.enabled = false;

    this.buildStudio();
  }

  /** Loads & bakes the dedicated automotive studio softbox .hdr via PMREM (zero rectangular box panels!). */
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
        this.scene.environmentIntensity = 1.05;
      },
      undefined,
      (err) => {
        console.warn('[GarageScene] studio_automotive.hdr failed to load, keeping fallback env:', err);
      },
    );
  }

  private buildStudio(): void {
    // 1. Curved seamless cyclorama backdrop dome (deep slate gradient + subtle studio spotlight halo)
    const cycGeo = new THREE.SphereGeometry(28, 36, 24);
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
          // True linear-space dark gunmetal automotive studio cyclorama (encoded once via colorspace_fragment!)
          vec3 base = vec3(0.004, 0.006, 0.010);
          vec3 horizon = vec3(0.016, 0.024, 0.036);
          vec3 zenith = vec3(0.003, 0.005, 0.009);
          vec3 col = mix(horizon, zenith, smoothstep(0.46, 0.92, h));
          col = mix(base, col, smoothstep(0.32, 0.52, h));
          float band = exp(-pow((d.y - 0.05) * 4.8, 2.0));
          col += vec3(0.008, 0.012, 0.018) * band;
          float keyGlow = pow(max(dot(d, normalize(vec3(-0.65, 0.25, -0.72))), 0.0), 6.0);
          col += vec3(0.024, 0.013, 0.006) * keyGlow;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.scene.add(new THREE.Mesh(cycGeo, cycMat));

    // 2. Refined 3-point automotive photography lighting rig balanced for studio_automotive.hdr
    this.scene.add(new THREE.HemisphereLight(0xb2cbe0, 0x202730, 0.58));

    const key = new THREE.DirectionalLight(0xfff1dc, 1.75);
    key.position.set(5.5, 9.5, 8.2);
    key.castShadow = true;
    const smRes = this.isMobile ? 1024 : 2048;
    key.shadow.mapSize.set(smRes, smRes);
    key.shadow.radius = 4.5;
    key.shadow.camera.left = -6;
    key.shadow.camera.right = 6;
    key.shadow.camera.top = 6;
    key.shadow.camera.bottom = -6;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.025;
    this.scene.add(key);

    // Warm rear-left kicker carving out fastback roofline, wing & fenders
    const warmRim = new THREE.DirectionalLight(0xffb866, 1.35);
    warmRim.position.set(-7.5, 4.2, -5.5);
    this.scene.add(warmRim);

    // Cool steel front-right fill wrapping gently across door panels, rims & tires (softens flat panel shadow!)
    const coolFill = new THREE.DirectionalLight(0xa4c6e8, 1.18);
    coolFill.position.set(8.0, 2.6, 4.2);
    this.scene.add(coolFill);

    // Subtle soft spotlight cone directly above turntable for genuine showroom pool
    const spot = new THREE.SpotLight(0xfff6e8, 12, 18, Math.PI * 0.28, 0.72, 1.4);
    spot.position.set(0, 8.2, 0.5);
    spot.target.position.set(0, 0, 0);
    this.scene.add(spot, spot.target);

    // 3. Soft radial studio floor contact pool & textured dark epoxy floor
    const floorCv = document.createElement('canvas');
    floorCv.width = 512;
    floorCv.height = 512;
    const fctx = floorCv.getContext('2d')!;
    const fg = fctx.createRadialGradient(256, 256, 24, 256, 256, 256);
    fg.addColorStop(0.0, '#2a333e');
    fg.addColorStop(0.45, '#171d25');
    fg.addColorStop(1.0, '#0c1016');
    fctx.fillStyle = fg;
    fctx.fillRect(0, 0, 512, 512);
    // Subtle architectural concrete expansion grid lines
    fctx.strokeStyle = 'rgba(255,255,255,0.035)';
    fctx.lineWidth = 1;
    for (let i = 0; i <= 512; i += 64) {
      fctx.beginPath(); fctx.moveTo(i, 0); fctx.lineTo(i, 512); fctx.stroke();
      fctx.beginPath(); fctx.moveTo(0, i); fctx.lineTo(512, i); fctx.stroke();
    }
    const floorTex = new THREE.CanvasTexture(floorCv);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    this.studioTextures.push(floorTex);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(24, 64),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.58,
        metalness: 0.14,
        envMapIntensity: 0.55,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 4. Velvety matte dark brushed-steel plinth with thin recessed warm-white architectural edge LED
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(3.05, 3.22, 0.14, 72),
      new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.54, metalness: 0.34, envMapIntensity: 0.65 }),
    );
    base.position.y = 0.07;
    base.receiveShadow = true;

    const outerBevel = new THREE.Mesh(
      new THREE.CylinderGeometry(3.26, 3.30, 0.04, 72),
      new THREE.MeshStandardMaterial({ color: 0x3b444f, roughness: 0.26, metalness: 0.85 }),
    );
    outerBevel.position.y = 0.02;

    const ledRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.06, 0.018, 10, 96),
      new THREE.MeshStandardMaterial({
        color: 0xf7efe0,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 1.8,
        roughness: 0.2,
      }),
    );
    ledRing.rotation.x = Math.PI / 2;
    ledRing.position.y = 0.142;

    // Soft radial Contact AO shadow decal planted right under the car tires & chassis!
    const aoCv = document.createElement('canvas');
    aoCv.width = 256;
    aoCv.height = 128;
    const actx = aoCv.getContext('2d')!;
    const ag = actx.createRadialGradient(128, 64, 18, 128, 64, 118);
    ag.addColorStop(0.0, 'rgba(0,0,0,0.88)');
    ag.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    ag.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    actx.fillStyle = ag;
    actx.fillRect(0, 0, 256, 128);
    const aoTex = new THREE.CanvasTexture(aoCv);
    this.studioTextures.push(aoTex);
    const aoPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.1, 2.75),
      new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, opacity: 0.86 }),
    );
    aoPlane.rotation.x = -Math.PI / 2;
    aoPlane.position.y = 0.146;

    this.turntable.add(base, outerBevel, ledRing, aoPlane);
    this.scene.add(this.turntable);
  }

  private getFloorOffset(skin: CarSkinSpec): number {
    // Compute exact turntable height (plinth top y = 0.145) minus lowest wheel bottom!
    let lowest = 0;
    for (const w of skin.wheels) {
      lowest = Math.min(lowest, w.y - w.radius);
    }
    return 0.145 - lowest;
  }

  async init(loader: AssetLoader, skin: CarSkinSpec): Promise<void> {
    this.loaderRef = loader;
    this.tireAlbedo = loader.loadTexture('./assets/textures/hyper/T_Tire_Albedo.png', true, 1);
    this.tireNormal = loader.loadTexture('./assets/textures/hyper/T_Tire_Normal.png', false, 1);
    this.tireOrm = loader.loadORM('./assets/textures/hyper/T_Tire_ORM.webp', 1);
    await this.swapModel(skin);
  }

  private frameVehicle(skin: CarSkinSpec): void {
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.lengthSq() < 0.01) dir.set(0.7, 0.24, 0.68).normalize();
    let dist = 8.0;
    let ty = 0.45;
    if (skin.kind === 'monster') {
      dist = 10.8;
      ty = 1.25;
    } else if (skin.kind === 'ambulance' || skin.kind === 'tractor') {
      dist = 9.4;
      ty = 0.92;
    } else if (skin.kind === 'bike') {
      dist = 6.2;
      ty = 0.52;
    }
    this.controls.target.set(0, ty, 0);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, dist);
    this.controls.update();
  }

  private async swapModel(skin: CarSkinSpec): Promise<void> {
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
      this.turntable.remove(this.carModel);
      for (const g of this.carMergedGeos) g.dispose();
      this.carMergedGeos = [];
      this.carModel = null;
    }
    const clone = template.clone(true);
    clone.position.set(0, this.getFloorOffset(skin), 0);
    clone.rotation.y = Math.PI * 0.18;
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.carModel = clone;
    this.turntable.add(clone);
    this.applySkinMaterials(skin);
    // Merge all static vehicle sub-meshes by upgraded shared material (147 draw calls -> ~13!)
    mergeStaticMeshesByMaterial(clone, undefined, false);
    clone.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
        this.carMergedGeos.push(o.geometry);
      }
    });
    this.frameVehicle(skin);
  }

  applySkin(skin: CarSkinSpec): void {
    const prevPath = this.activeSkin?.modelPath;
    this.activeSkin = skin;
    if (prevPath !== skin.modelPath || !this.carModel) {
      void this.swapModel(skin);
      return;
    }
    this.carModel.position.y = this.getFloorOffset(skin);
    this.applySkinMaterials(skin);
  }

  private disposeCarMaterials(): void {
    for (let i = 0; i < this.carMatDisposables.length; i++) {
      this.carMatDisposables[i].dispose();
    }
    this.carMatDisposables = [];
  }

  private applySkinMaterials(skin: CarSkinSpec): void {
    if (!this.carModel) return;
    this.disposeCarMaterials();
    this.sirenMats = { red: [], blue: [] };
    const shared = new Map<string, THREE.Material>();
    const getOrMake = (key: string, make: () => THREE.Material): THREE.Material => {
      let m = shared.get(key);
      if (!m) {
        m = make();
        shared.set(key, m);
        this.carMatDisposables.push(m);
      }
      return m;
    };
    this.carModel.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
      const n = obj.material.name || '';
      if (n.includes('CarPaint_Primary')) {
        obj.material = getOrMake('CarPaint_Primary', () => new THREE.MeshPhysicalMaterial({
          name: 'CarPaint_Primary',
          color: skin.primaryHex,
          metalness: Math.max(0.42, skin.metalness),
          roughness: Math.min(0.32, skin.roughness),
          clearcoat: this.isMobile ? 0 : skin.clearcoat,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.65,
        }));
      } else if (n.includes('CarPaint_Stripe')) {
        obj.material = getOrMake('CarPaint_Stripe', () => new THREE.MeshPhysicalMaterial({
          name: 'CarPaint_Stripe',
          color: skin.stripeHex,
          metalness: 0.25,
          roughness: 0.24,
          clearcoat: this.isMobile ? 0 : 0.85,
          envMapIntensity: 1.3,
        }));
      } else if (n.includes('CarGlass')) {
        obj.material = getOrMake('CarGlass', () => new THREE.MeshPhysicalMaterial({
          name: 'CarGlass',
          color: 0x060b10,
          metalness: 0.12,
          roughness: 0.08,
          clearcoat: this.isMobile ? 0 : 0.9,
          clearcoatRoughness: 0.05,
          reflectivity: 0.65,
          envMapIntensity: 0.55,
        }));
      } else if (n.includes('Tire') || n.includes('CarTire')) {
        obj.material = getOrMake('CarTire_Rubber', () => new THREE.MeshStandardMaterial({
          name: 'CarTire_Rubber',
          color: 0x24272c,
          map: this.tireAlbedo,
          normalMap: this.tireNormal,
          normalScale: new THREE.Vector2(1.4, 1.4),
          aoMap: this.tireOrm,
          aoMapIntensity: 0.85,
          roughnessMap: this.tireOrm,
          roughness: 1.0,
          metalness: 0.04,
        }));
      } else if (n.includes('CarRim')) {
        obj.material = getOrMake('CarRim_Bronze', () => new THREE.MeshStandardMaterial({
          name: 'CarRim_Bronze',
          color: skin.rimHex,
          metalness: 0.9,
          roughness: 0.22,
          envMapIntensity: 1.6,
        }));
      } else if (n.includes('CarLight_Head')) {
        obj.material = getOrMake('CarLight_Head', () => new THREE.MeshStandardMaterial({
          name: 'CarLight_Head',
          color: 0xfff8e6,
          emissive: new THREE.Color(0xffe2a8),
          emissiveIntensity: 2.6,
          roughness: 0.1,
        }));
      } else if (n.includes('CarLight_Tail')) {
        obj.material = getOrMake('CarLight_Tail', () => new THREE.MeshStandardMaterial({
          name: 'CarLight_Tail',
          color: 0xff3b2f,
          emissive: new THREE.Color(0xff2a1f),
          emissiveIntensity: 2.6,
          roughness: 0.15,
        }));
      } else if (n.includes('CarSiren_Red')) {
        obj.material = getOrMake('CarSiren_Red', () => {
          const sm = new THREE.MeshStandardMaterial({
            name: 'CarSiren_Red',
            color: 0xff2222,
            emissive: new THREE.Color(0xff1e1e),
            emissiveIntensity: 4.5,
          });
          this.sirenMats.red.push(sm);
          return sm;
        });
      } else if (n.includes('CarSiren_Blue')) {
        obj.material = getOrMake('CarSiren_Blue', () => {
          const sm = new THREE.MeshStandardMaterial({
            name: 'CarSiren_Blue',
            color: 0x2277ff,
            emissive: new THREE.Color(0x1f6bff),
            emissiveIntensity: 4.5,
          });
          this.sirenMats.blue.push(sm);
          return sm;
        });
      } else if (n.includes('CarAccent_Cyan')) {
        obj.material = getOrMake('CarAccent_Cyan', () => new THREE.MeshStandardMaterial({
          name: 'CarAccent_Cyan',
          color: skin.accentHex,
          emissive: new THREE.Color(skin.accentHex),
          emissiveIntensity: 1.65,
          roughness: 0.22,
        }));
      } else if (n.includes('CarExhaust_Chrome')) {
        obj.material = getOrMake('CarExhaust_Chrome', () => new THREE.MeshStandardMaterial({
          name: 'CarExhaust_Chrome',
          color: 0xe8ecf2,
          metalness: 0.96,
          roughness: 0.14,
          envMapIntensity: 1.5,
        }));
      } else if (n.includes('CarBrake_Disc')) {
        obj.material = getOrMake('CarBrake_Disc', () => new THREE.MeshStandardMaterial({
          name: 'CarBrake_Disc',
          color: 0x626872,
          metalness: 0.9,
          roughness: 0.34,
          envMapIntensity: 1.0,
        }));
      } else if (n.includes('CarBrake_Caliper')) {
        obj.material = getOrMake('CarBrake_Caliper', () => new THREE.MeshPhysicalMaterial({
          name: 'CarBrake_Caliper',
          color: 0xdc2626,
          metalness: 0.35,
          roughness: 0.24,
          clearcoat: this.isMobile ? 0 : 0.9,
        }));
      } else if (n.includes('CarInterior_Dark')) {
        obj.material = getOrMake('CarInterior_Dark', () => new THREE.MeshStandardMaterial({
          name: 'CarInterior_Dark',
          color: 0x090b0e,
          metalness: 0.04,
          roughness: 0.92,
        }));
      } else if (n.includes('CarTrim_Dark')) {
        obj.material = getOrMake('CarTrim_Dark', () => new THREE.MeshStandardMaterial({
          name: 'CarTrim_Dark',
          color: 0x161a20,
          metalness: 0.28,
          roughness: 0.44,
          envMapIntensity: 0.85,
        }));
      }
    });
  }

  /** Called right before rendering Garage so the dedicated automotive PMREM env is built once. */
  render(renderer: THREE.WebGLRenderer): void {
    this.ensureStudioEnv(renderer);
    renderer.render(this.scene, this.camera);
  }

  setActive(active: boolean): void {
    this.active = active;
    this.controls.enabled = active;
    if (active && this.activeSkin) this.applySkin(this.activeSkin);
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
    this.turntable.rotation.y += dt * 0.22;
    if (this.sirenMats.red.length > 0 || this.sirenMats.blue.length > 0) {
      const flash = Math.sin(this.sirenTime * 14) > 0;
      for (const sm of this.sirenMats.red) sm.emissiveIntensity = flash ? 5.2 : 0.4;
      for (const sm of this.sirenMats.blue) sm.emissiveIntensity = flash ? 0.4 : 5.2;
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
      if (o instanceof THREE.Mesh) {
        o.geometry?.dispose();
        if (o.material instanceof THREE.Material) o.material.dispose();
      }
    });
  }
}
