import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { AssetLoader } from './AssetLoader.ts';
import type { CarSkinSpec } from '../core/CarSkins.ts';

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
  private activeSkin: CarSkinSpec | null = null;
  private envReady = false;
  private sirenTime = 0;
  private sirenMats: { red: THREE.MeshStandardMaterial[]; blue: THREE.MeshStandardMaterial[] } = { red: [], blue: [] };
  private swapToken = 0;

  constructor(canvas: HTMLCanvasElement, private readonly fallbackEnv: THREE.Texture | null) {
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

  /** Builds a crisp automotive light-tent PMREM environment so clearcoat paints sweep cleanly. */
  private ensureStudioEnv(renderer: THREE.WebGLRenderer): void {
    if (this.envReady) return;
    this.envReady = true;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x10161e);

    const addPanel = (hex: number, pos: [number, number, number], scale: [number, number, number], mult: number) => {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(mult) });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.position.set(...pos);
      mesh.scale.set(...scale);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    };

    // Long overhead automotive daylight softbox (clean clearcoat sweep without blowing out windshield!)
    addPanel(0xfffaf0, [0, 13, -3], [16, 3.2, 1], 2.2);
    addPanel(0xdbe8f5, [0, 11, 9], [18, 1.8, 1], 1.15);
    // Warm amber rear-left rim strip carving the rear quarter & spoiler edge
    addPanel(0xffb86a, [-14, 5.5, -7], [10, 4.5, 1], 2.4);
    // Cool steel-blue front-right fill strip illuminating alloys & headlights
    addPanel(0x88b4de, [14, 5, 7], [14, 5.5, 1], 1.9);
    // Subtle front accent reflection line
    addPanel(0xeef2f6, [4, 2.2, 16], [14, 1.0, 1], 0.95);
    // Dark studio floor bounce so lower rocker panels hold rich contrast
    addPanel(0x161b22, [0, -8, 0], [40, 40, 1], 0.7);

    this.studioEnvRT = pmrem.fromScene(envScene, 0.035);
    this.scene.environment = this.studioEnvRT.texture;
    this.scene.environmentIntensity = 1.05;

    envScene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    pmrem.dispose();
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
          vec3 base = vec3(0.05, 0.065, 0.09);
          vec3 horizon = vec3(0.115, 0.145, 0.19);
          vec3 zenith = vec3(0.04, 0.055, 0.08);
          vec3 col = mix(horizon, zenith, smoothstep(0.46, 0.92, h));
          col = mix(base, col, smoothstep(0.32, 0.52, h));
          // Soft warm/cool architectural spotlight glow gently lifting the horizon behind the car
          float band = exp(-pow((d.y - 0.05) * 4.8, 2.0));
          col += vec3(0.06, 0.08, 0.11) * band;
          float keyGlow = pow(max(dot(d, normalize(vec3(-0.65, 0.25, -0.72))), 0.0), 6.0);
          col += vec3(0.14, 0.09, 0.05) * keyGlow;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(cycGeo, cycMat));

    // 2. Refined 3-point automotive photography lighting rig
    this.scene.add(new THREE.HemisphereLight(0xa4bfd8, 0x1a1f26, 0.95));

    const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
    key.position.set(6, 10, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 4.0;
    key.shadow.camera.left = -6;
    key.shadow.camera.right = 6;
    key.shadow.camera.top = 6;
    key.shadow.camera.bottom = -6;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.015;
    this.scene.add(key);

    // Strong warm rear-left kicker carving out fastback roofline, wing & fenders
    const warmRim = new THREE.DirectionalLight(0xffb866, 2.35);
    warmRim.position.set(-7.5, 4.2, -5.5);
    this.scene.add(warmRim);

    // Cool steel front-right fill revealing alloy rims, tires & lower bodywork
    const coolFill = new THREE.DirectionalLight(0x88b4de, 1.35);
    coolFill.position.set(7.5, 3.0, -3.5);
    this.scene.add(coolFill);

    // Subtle soft spotlight cone directly above turntable for genuine showroom pool
    const spot = new THREE.SpotLight(0xfff6e8, 28, 18, Math.PI * 0.28, 0.72, 1.4);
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

  private applySkinMaterials(skin: CarSkinSpec): void {
    if (!this.carModel) return;
    this.sirenMats = { red: [], blue: [] };
    this.carModel.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
      const n = obj.material.name || '';
      if (n.includes('CarPaint_Primary')) {
        obj.material = new THREE.MeshPhysicalMaterial({
          name: 'CarPaint_Primary',
          color: skin.primaryHex,
          metalness: Math.max(0.42, skin.metalness),
          roughness: Math.min(0.32, skin.roughness),
          clearcoat: skin.clearcoat,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.65,
        });
      } else if (n.includes('CarPaint_Stripe')) {
        obj.material = new THREE.MeshPhysicalMaterial({
          name: 'CarPaint_Stripe',
          color: skin.stripeHex,
          metalness: 0.25,
          roughness: 0.24,
          clearcoat: 0.85,
          envMapIntensity: 1.3,
        });
      } else if (n.includes('CarGlass')) {
        obj.material = new THREE.MeshPhysicalMaterial({
          name: 'CarGlass',
          color: 0x060b10,
          metalness: 0.12,
          roughness: 0.08,
          clearcoat: 0.9,
          clearcoatRoughness: 0.05,
          reflectivity: 0.65,
          envMapIntensity: 0.55,
        });
      } else if (n.includes('Tire') || n.includes('CarTire')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarTire_Rubber',
          color: 0x24272c,
          map: this.tireAlbedo,
          normalMap: this.tireNormal,
          normalScale: new THREE.Vector2(1.4, 1.4),
          roughness: 0.84,
          metalness: 0.06,
        });
      } else if (n.includes('CarRim')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarRim_Bronze',
          color: skin.rimHex,
          metalness: 0.9,
          roughness: 0.22,
          envMapIntensity: 1.6,
        });
      } else if (n.includes('CarLight_Head')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarLight_Head',
          color: 0xfff8e6,
          emissive: new THREE.Color(0xffe2a8),
          emissiveIntensity: 2.6,
          roughness: 0.1,
        });
      } else if (n.includes('CarLight_Tail')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarLight_Tail',
          color: 0xff3b2f,
          emissive: new THREE.Color(0xff2a1f),
          emissiveIntensity: 2.6,
          roughness: 0.15,
        });
      } else if (n.includes('CarSiren_Red')) {
        const sm = new THREE.MeshStandardMaterial({
          name: 'CarSiren_Red',
          color: 0xff2222,
          emissive: new THREE.Color(0xff1e1e),
          emissiveIntensity: 4.5,
        });
        this.sirenMats.red.push(sm);
        obj.material = sm;
      } else if (n.includes('CarSiren_Blue')) {
        const sm = new THREE.MeshStandardMaterial({
          name: 'CarSiren_Blue',
          color: 0x2277ff,
          emissive: new THREE.Color(0x1f6bff),
          emissiveIntensity: 4.5,
        });
        this.sirenMats.blue.push(sm);
        obj.material = sm;
      } else if (n.includes('CarAccent_Cyan')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarAccent_Cyan',
          color: skin.accentHex,
          emissive: new THREE.Color(skin.accentHex),
          emissiveIntensity: 1.65,
          roughness: 0.22,
        });
      } else if (n.includes('CarExhaust_Chrome')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarExhaust_Chrome',
          color: 0xe8ecf2,
          metalness: 0.96,
          roughness: 0.14,
          envMapIntensity: 1.5,
        });
      } else if (n.includes('CarBrake_Disc')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarBrake_Disc',
          color: 0x626872,
          metalness: 0.9,
          roughness: 0.34,
          envMapIntensity: 1.0,
        });
      } else if (n.includes('CarBrake_Caliper')) {
        obj.material = new THREE.MeshPhysicalMaterial({
          name: 'CarBrake_Caliper',
          color: 0xdc2626,
          metalness: 0.35,
          roughness: 0.24,
          clearcoat: 0.9,
        });
      } else if (n.includes('CarInterior_Dark')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarInterior_Dark',
          color: 0x090b0e,
          metalness: 0.04,
          roughness: 0.92,
        });
      } else if (n.includes('CarTrim_Dark')) {
        obj.material = new THREE.MeshStandardMaterial({
          name: 'CarTrim_Dark',
          color: 0x161a20,
          metalness: 0.28,
          roughness: 0.44,
          envMapIntensity: 0.85,
        });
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
    this.studioEnvRT?.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry?.dispose();
        if (o.material instanceof THREE.Material) o.material.dispose();
      }
    });
  }
}
