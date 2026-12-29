import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EventBus } from '../core/EventBus.ts';
import type { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import { SURFACE_SPECS } from '../physics/SurfaceMaterials.ts';
import type { CarSkinSpec, WheelSpec } from '../core/CarSkins.ts';
import { applyArcaneRealism, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import type { AssetLoader } from '../world/AssetLoader.ts';
import { mergeStaticMeshesByMaterial } from '../world/mergeStaticMeshes.ts';

interface DetachablePart {
  name: string;
  mesh: THREE.Object3D;
  localPos: THREE.Vector3;
  localQuat: THREE.Quaternion;
  thresholdHP: number;
  detached: boolean;
  body: RAPIER.RigidBody | null;
  collider: RAPIER.Collider | null;
  size: THREE.Vector3;
}

const WHEEL_OFFSETS = [
  { name: 'Wheel_FL', x: 1.34, y: -0.26, z: -0.84, front: true },
  { name: 'Wheel_FR', x: 1.34, y: -0.26, z: 0.84, front: true },
  { name: 'Wheel_RL', x: -1.34, y: -0.26, z: -0.84, front: false },
  { name: 'Wheel_RR', x: -1.34, y: -0.26, z: 0.84, front: false },
] as const;

export const VEHICLE_CONSTANTS = {
  mass: 1380,
  wheelRadius: 0.36,
  suspRest: 0.44,
  suspTravel: 0.3,
  springK: 42000,
  damperC: 4800,
  maxHP: 100,
} as const;

/**
 * 3D Stunt Car with custom 4-wheel raycast spring-damper suspension, anti-roll,
 * subtle Z-lane stabilizer, +X forward drive, air stabilization, progressive damage,
 * detachable parts, and < 0.5s instant reset.
 */
export class VehicleRig {
  public readonly root = new THREE.Group();
  public body!: RAPIER.RigidBody;
  public collider!: RAPIER.Collider;

  private wheelMeshes: THREE.Object3D[] = [];
  private wheelSpinAngle = 0;
  private wheelCompression = [0, 0, 0, 0];
  private detachables: DetachablePart[] = [];
  private bodyGroup = new THREE.Group();

  private spawnPos = new THREE.Vector3(0, 2, 0);
  private targetSpeedMps = 22;
  private driving = false;
  private launchElapsed = 0;
  private prevLinVel = new THREE.Vector3();
  private hp: number = VEHICLE_CONSTANTS.maxHP;
  private groundedWheels = 0;
  private stuckTimer = 0;
  private onBoostPad = false;
  private boostImpulseTimer = 0;
  private wrecked = false;

  private activeSkin: CarSkinSpec | null = null;
  private exhaustFlame: THREE.Mesh | null = null;
  private headlightBeamMat: THREE.ShaderMaterial | null = null;
  private tailLightMats: THREE.MeshStandardMaterial[] = [];
  private headLightMats: THREE.MeshStandardMaterial[] = [];
  private grimeColorUniform = { value: new THREE.Color(0.11, 0.085, 0.06) };
  private grimeStrengthUniform = { value: 1.0 };
  private entryMode = false;
  private fxTime = 0;
  private loaderRef: AssetLoader | null = null;
  private scriptRef: BiomeColorScript | null = null;
  private brushRef: THREE.Texture | null = null;
  private loadedModelPath = '';
  private modelLoadToken = 0;
  private maxHP: number = VEHICLE_CONSTANTS.maxHP;
  private currentWheels: WheelSpec[] = WHEEL_OFFSETS.map((w) => ({ ...w, radius: VEHICLE_CONSTANTS.wheelRadius }));
  private autoBoostCooldown = 0;
  private sirenMats: { red: THREE.MeshStandardMaterial[]; blue: THREE.MeshStandardMaterial[] } = { red: [], blue: [] };
  private rainDropNorm: THREE.DataTexture | null = null;
  private carAoTex: THREE.CanvasTexture | null = null;
  private modelDisposables: Array<{ dispose: () => void }> = [];
  private lastClearcoatEnabled: boolean | null = null;
  private scratchRay: RAPIER.Ray | null = null;
  // Secondary chassis weight-transfer visual springs (zero effect on Rapier physics!)
  private chassisPitch = 0;
  private chassisPitchVel = 0;
  private chassisHeave = 0;
  private chassisHeaveVel = 0;
  private prevVisSpeed = 0;
  private prevVisGrounded = 4;

  // Reusable scratch objects (zero per-frame allocations)
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpAnchor = new THREE.Vector3();
  private readonly tmpBasePos = new THREE.Vector3();
  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpWorldQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'ZYX');
  private readonly tmpComp: number[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly bus: EventBus,
  ) {
    this.root.name = 'HeroStuntCar';
    this.root.add(this.bodyGroup);

    this.scene.add(this.root);
    this.buildPlaceholderMesh();
    this.createPhysicsBody();
  }

  private getOrCreateRainDropNormalMap(): THREE.DataTexture {
    if (this.rainDropNorm) return this.rainDropNorm;
    const sz = 256;
    const h = new Float32Array(sz * sz);
    for (let i = 0; i < 220; i++) {
      const cx = (i * 73) % sz;
      const cy = (i * 137) % sz;
      const r = 1.6 + (i % 4) * 1.1;
      const ri = Math.ceil(r) + 1;
      for (let dy = -ri; dy <= ri; dy++) {
        for (let dx = -ri; dx <= ri; dx++) {
          const d = Math.hypot(dx, dy);
          if (d < r) {
            const px = (cx + dx + sz) % sz;
            const py = (cy + dy + sz) % sz;
            const dome = Math.sqrt(Math.max(0, 1 - (d / r) * (d / r)));
            if (dome > h[py * sz + px]) h[py * sz + px] = dome;
          }
        }
      }
    }
    const nData = new Uint8Array(sz * sz * 4);
    for (let y = 0; y < sz; y++) {
      for (let x = 0; x < sz; x++) {
        const l = h[y * sz + ((x - 1 + sz) % sz)];
        const rt = h[y * sz + ((x + 1) % sz)];
        const u = h[((y - 1 + sz) % sz) * sz + x];
        const dn = h[((y + 1) % sz) * sz + x];
        const nx = (l - rt) * 2.2;
        const ny = (u - dn) * 2.2;
        const len = Math.hypot(nx, ny, 1) || 1;
        const idx = (y * sz + x) * 4;
        nData[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        nData[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        nData[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
        nData[idx + 3] = 255;
      }
    }
    const dt = new THREE.DataTexture(nData, sz, sz, THREE.RGBAFormat);
    dt.colorSpace = THREE.NoColorSpace;
    dt.wrapS = THREE.RepeatWrapping;
    dt.wrapT = THREE.RepeatWrapping;
    dt.repeat.set(3, 3);
    dt.needsUpdate = true;
    this.rainDropNorm = dt;
    return dt;
  }

  private getOrCreateCarAoTexture(): THREE.CanvasTexture {
    if (this.carAoTex) return this.carAoTex;
    const aoC = document.createElement('canvas');
    aoC.width = 128;
    aoC.height = 64;
    const aCtx = aoC.getContext('2d')!;
    const ag = aCtx.createRadialGradient(64, 32, 6, 64, 32, 60);
    ag.addColorStop(0.0, 'rgba(3, 6, 8, 0.78)');
    ag.addColorStop(0.55, 'rgba(3, 6, 8, 0.38)');
    ag.addColorStop(1.0, 'rgba(3, 6, 8, 0.0)');
    aCtx.fillStyle = ag;
    aCtx.fillRect(0, 0, 128, 64);
    const tex = new THREE.CanvasTexture(aoC);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.carAoTex = tex;
    return tex;
  }

  private disposeModelResources(): void {
    for (let i = 0; i < this.modelDisposables.length; i++) {
      this.modelDisposables[i].dispose();
    }
    this.modelDisposables = [];
  }

  async loadHeroModel(loader: AssetLoader, script: BiomeColorScript, brushTex: THREE.Texture | null, modelPath = './assets/models/stunt_car_hero.glb'): Promise<void> {
    this.loaderRef = loader;
    this.scriptRef = script;
    this.brushRef = brushTex;
    const token = ++this.modelLoadToken;
    try {
      const gltf = await loader.loadGLTF(modelPath);
      if (token !== this.modelLoadToken) return;
      this.loadedModelPath = modelPath;
      this.disposeModelResources();
      this.lastClearcoatEnabled = null;
      const heroRoot = gltf.scene.clone(true);
      this.sirenMats = { red: [], blue: [] };

      const rainDropNorm = this.getOrCreateRainDropNormalMap();

      // Upgrade & deduplicate materials by name so identical parts share 1 GPU material & merge cleanly (T3)
      const tireAlbedo = loader.loadTexture('./assets/textures/hyper/T_Tire_Albedo.png', true, 1);
      const tireNormal = loader.loadTexture('./assets/textures/hyper/T_Tire_Normal.png', false, 1);
      const tireOrm = loader.loadORM('./assets/textures/hyper/T_Tire_ORM.webp', 1);
      this.tailLightMats = [];
      this.headLightMats = [];
      const upgradedMats = new Map<string, THREE.Material>();
      const getUpgraded = (key: string, make: () => THREE.Material): THREE.Material => {
        let hit = upgradedMats.get(key);
        if (!hit) {
          hit = make();
          upgradedMats.set(key, hit);
          this.modelDisposables.push(hit);
        }
        return hit;
      };
      heroRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          const m = obj.material;
          if (m instanceof THREE.MeshStandardMaterial) {
            const name = m.name || '';
            if (name.includes('CarPaint_Primary')) {
              obj.material = getUpgraded('CarPaint_Primary', () => {
                const phys = new THREE.MeshPhysicalMaterial({
                  name: 'CarPaint_Primary',
                  color: 0xcf4a16,
                  metalness: 0.72,
                  roughness: 0.16,
                  clearcoat: 1.0,
                  clearcoatRoughness: 0.04,
                  clearcoatNormalMap: rainDropNorm,
                  clearcoatNormalScale: new THREE.Vector2(0.45, 0.45),
                  envMapIntensity: 2.05,
                });
                // Metallic micro-flake sparkle + scratches + rust edges + biome-matched mud/desert dust!
                phys.onBeforeCompile = (shader) => {
                  shader.uniforms.uGrimeColor = this.grimeColorUniform;
                  shader.uniforms.uGrimeStr = this.grimeStrengthUniform;
                  shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', `#include <common>
varying vec3 vCarLp;`)
                    .replace('#include <begin_vertex>', `#include <begin_vertex>
vCarLp = position;`);
                  shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', `#include <common>
uniform vec3 uGrimeColor;
uniform float uGrimeStr;
varying vec3 vCarLp;
float carHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float carNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(carHash(i), carHash(i+vec2(1,0)), f.x), mix(carHash(i+vec2(0,1)), carHash(i+vec2(1,1)), f.x), f.y);
}`)
                    .replace('#include <map_fragment>', `#include <map_fragment>
{
  // Subtle metallic paint flake variation
  float flake = (carHash(floor(vCarLp.xz * 220.0 + vCarLp.y * 180.0)) - 0.5) * 0.08;
  diffuseColor.rgb *= (1.0 + flake);
  // Subtle fine micro-scratches & rust edge chipping on lower sills & fender skirts
  float scratch = smoothstep(0.86, 0.96, carNoise(vec2(vCarLp.x * 16.0, vCarLp.y * 38.0 + vCarLp.z * 8.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.22, 0.11), scratch * 0.28);
  // Lower-body dust/mud splatter fading smoothly up rocker panels & wheel lips
  float grimeBand = 1.0 - smoothstep(-0.38, 0.22, vCarLp.y);
  float splatter = smoothstep(0.32, 0.85, carNoise(vec2(vCarLp.x * 5.2, vCarLp.y * 10.5)));
  diffuseColor.rgb = mix(diffuseColor.rgb, uGrimeColor, grimeBand * (0.20 + splatter * 0.36) * uGrimeStr);
}`)
                    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  float grimeR = 1.0 - smoothstep(-0.38, 0.14, vCarLp.y);
  roughnessFactor = mix(roughnessFactor, 0.72, grimeR * 0.54 * uGrimeStr);
}`);
                };
                phys.customProgramCacheKey = () => 'hero_car_paint_dust_rust_v2';
                return phys;
              });
            } else if (name.includes('CarGlass')) {
              obj.material = getUpgraded('CarGlass', () => new THREE.MeshPhysicalMaterial({
                name: 'CarGlass',
                color: 0x05090e,
                metalness: 0.28,
                roughness: 0.025,
                clearcoat: 1.0,
                clearcoatRoughness: 0.02,
                clearcoatNormalMap: rainDropNorm,
                clearcoatNormalScale: new THREE.Vector2(0.32, 0.32),
                reflectivity: 1.0,
                envMapIntensity: 2.35,
              }));
            } else if (name.includes('CarRim_Bronze')) {
              obj.material = getUpgraded('CarRim_Bronze', () => new THREE.MeshStandardMaterial({
                name: 'CarRim_Bronze',
                color: 0x3b424a,
                metalness: 0.88,
                roughness: 0.28,
                envMapIntensity: 1.4,
              }));
            } else if (name.includes('CarLight_Head')) {
              obj.material = getUpgraded('CarLight_Head', () => {
                const hm = new THREE.MeshStandardMaterial({
                  name: 'CarLight_Head',
                  color: 0xfff8e6,
                  emissive: new THREE.Color(0xffe4ad),
                  emissiveIntensity: 3.4,
                  roughness: 0.1,
                });
                this.headLightMats.push(hm);
                return hm;
              });
            } else if (name.includes('CarLight_Tail')) {
              obj.material = getUpgraded('CarLight_Tail', () => {
                const tm = new THREE.MeshStandardMaterial({
                  name: 'CarLight_Tail',
                  color: 0xff3b2f,
                  emissive: new THREE.Color(0xff2a1f),
                  emissiveIntensity: 3.2,
                });
                this.tailLightMats.push(tm);
                return tm;
              });
            } else if (name.includes('CarAccent_Cyan')) {
              obj.material = getUpgraded('CarAccent_Cyan', () => new THREE.MeshStandardMaterial({
                name: 'CarAccent_Cyan',
                color: 0x22f2e2,
                emissive: new THREE.Color(0x22f2e2),
                emissiveIntensity: 2.2,
              }));
            } else if (name.includes('Tire')) {
              obj.material = getUpgraded('CarTire_Rubber', () => new THREE.MeshStandardMaterial({
                name: 'CarTire_Rubber',
                color: 0x202326,
                map: tireAlbedo,
                normalMap: tireNormal,
                normalScale: new THREE.Vector2(1.85, 1.85),
                aoMap: tireOrm,
                aoMapIntensity: 0.85,
                roughnessMap: tireOrm,
                roughness: 1.0,
                metalness: 0.04,
              }));
            } else if (name.includes('CarExhaust_Chrome')) {
              obj.material = getUpgraded('CarExhaust_Chrome', () => new THREE.MeshStandardMaterial({
                name: 'CarExhaust_Chrome',
                color: 0xe6eaf0,
                metalness: 0.96,
                roughness: 0.14,
                envMapIntensity: 1.5,
              }));
            } else if (name.includes('CarBrake_Disc')) {
              obj.material = getUpgraded('CarBrake_Disc', () => new THREE.MeshStandardMaterial({
                name: 'CarBrake_Disc',
                color: 0x626872,
                metalness: 0.9,
                roughness: 0.34,
                envMapIntensity: 1.1,
              }));
            } else if (name.includes('CarBrake_Caliper')) {
              obj.material = getUpgraded('CarBrake_Caliper', () => new THREE.MeshPhysicalMaterial({
                name: 'CarBrake_Caliper',
                color: 0xdc2626,
                metalness: 0.35,
                roughness: 0.24,
                clearcoat: 0.9,
              }));
            } else if (name.includes('CarInterior_Dark')) {
              obj.material = getUpgraded('CarInterior_Dark', () => new THREE.MeshStandardMaterial({
                name: 'CarInterior_Dark',
                color: 0x090b0e,
                metalness: 0.04,
                roughness: 0.92,
              }));
            } else if (name.includes('CarSiren_Red')) {
              obj.material = getUpgraded('CarSiren_Red', () => {
                const sm = new THREE.MeshStandardMaterial({
                  name: 'CarSiren_Red',
                  color: 0xff2222,
                  emissive: new THREE.Color(0xff1e1e),
                  emissiveIntensity: 4.0,
                });
                this.sirenMats.red.push(sm);
                return sm;
              });
            } else if (name.includes('CarSiren_Blue')) {
              obj.material = getUpgraded('CarSiren_Blue', () => {
                const sm = new THREE.MeshStandardMaterial({
                  name: 'CarSiren_Blue',
                  color: 0x2277ff,
                  emissive: new THREE.Color(0x1f6bff),
                  emissiveIntensity: 4.0,
                });
                this.sirenMats.blue.push(sm);
                return sm;
              });
            } else if (name.includes('CarTrim_Dark')) {
              obj.material = getUpgraded('CarTrim_Dark', () => new THREE.MeshStandardMaterial({
                name: 'CarTrim_Dark',
                color: 0x161a20,
                metalness: 0.28,
                roughness: 0.44,
                envMapIntensity: 0.9,
              }));
            } else {
              m.envMapIntensity = 1.4;
              applyArcaneRealism(m, script, {
                rimStrength: 0.28,
                rimPower: 3.0,
                shadowTintStrength: 0.18,
                brushStrength: 0.03,
                brushTexture: brushTex,
              });
            }
          }
        }
      });

      // Clear old greybox meshes
      while (this.bodyGroup.children.length > 0) this.bodyGroup.remove(this.bodyGroup.children[0]);
      for (const oldW of this.wheelMeshes) this.root.remove(oldW);
      this.wheelMeshes = [];
      this.detachables = [];

      // Attach sculpted GLB children into bodyGroup or wheel list
      const children = heroRoot.children.slice();
      for (const child of children) {
        heroRoot.remove(child);
        if (child.name.startsWith('Wheel_')) {
          this.root.add(child);
        } else {
          this.bodyGroup.add(child);
        }
      }

      // Order wheelMeshes to match current vehicle's wheel spec + add coilover struts only on cars!
      const wheels = this.activeSkin?.wheels ?? this.currentWheels;
      this.currentWheels = wheels;
      this.wheelCompression = wheels.map(() => 0);
      const isCoupe = !this.activeSkin || this.activeSkin.kind === 'coupe';
      const strutGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.42, 8);
      const strutMat = new THREE.MeshStandardMaterial({ color: 0xe6a622, roughness: 0.3, metalness: 0.8 });
      this.modelDisposables.push(strutGeo, strutMat);
      for (const wo of wheels) {
        const wm = this.root.getObjectByName(wo.name);
        if (wm) {
          // Beefy wide all-terrain Baja tires filling wheel arches tightly on the hero muscle coupe!
          if (isCoupe) wm.scale.set(1.26, 1.26, 1.44);
          mergeStaticMeshesByMaterial(wm);
          wm.traverse((o) => {
            if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) this.modelDisposables.push(o.geometry);
          });
          this.wheelMeshes.push(wm);
        }
        if (isCoupe) {
          const strut = new THREE.Mesh(strutGeo, strutMat);
          strut.position.set(wo.x, wo.y + 0.34, wo.z * 0.80);
          this.bodyGroup.add(strut);
        }
      }

      // Rugged beveled off-road hardware on Coupe & Rescue Ambulance
      const isAmbulance = this.activeSkin?.kind === 'ambulance';
      if (isAmbulance) {
        const ambArmor = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.56, metalness: 0.52 });
        const ambRust = new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.72, metalness: 0.42 });
        const frontGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.82, 8), ambArmor);
        frontGuard.rotation.x = Math.PI / 2;
        frontGuard.position.set(2.38, -0.05, 0);
        const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.08, 1.78), ambRust);
        roofTrim.position.set(-0.65, 1.38, 0);
        this.bodyGroup.add(frontGuard, roofTrim);
        this.modelDisposables.push(ambArmor, ambRust, frontGuard.geometry, roofTrim.geometry);
      }
      if (isCoupe) {
        const matteArmor = new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.58, metalness: 0.38 });
        const skidMetal = new THREE.MeshStandardMaterial({ color: 0x3b4147, roughness: 0.36, metalness: 0.84 });
        const flareGeo = new THREE.TorusGeometry(0.49, 0.058, 8, 18, Math.PI * 0.94);
        for (const wo of wheels) {
          const flare = new THREE.Mesh(flareGeo, matteArmor);
          flare.position.set(wo.x, wo.y + 0.04, wo.z * 1.02);
          flare.rotation.z = Math.PI * 0.03;
          flare.scale.set(1.06, 0.98, 0.92);
          this.bodyGroup.add(flare);
        }
        // Shaker hood scoop intake + sleek off-road front bumper bar & skid plate
        const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.58), matteArmor);
        scoop.position.set(0.95, 0.40, 0);
        scoop.rotation.z = -0.04;
        const scoopLip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.46), skidMetal);
        scoopLip.position.set(1.38, 0.40, 0);
        const bullBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 1.32), matteArmor);
        bullBar.position.set(2.22, -0.07, 0);
        const skid = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.07, 1.24), skidMetal);
        skid.position.set(2.08, -0.24, 0);
        skid.rotation.z = 0.42;
        // Twin angled dark-chrome rear exhaust tailpipes framing the nitro flame
        const pipeGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.55, 10);
        pipeGeo.rotateZ(Math.PI / 2);
        for (const pz of [-0.46, 0.46]) {
          const pipe = new THREE.Mesh(pipeGeo, skidMetal);
          pipe.position.set(-2.12, -0.18, pz);
          this.bodyGroup.add(pipe);
        }
        this.bodyGroup.add(scoop, scoopLip, bullBar, skid);
        this.modelDisposables.push(matteArmor, skidMetal, flareGeo, scoop.geometry, scoopLip.geometry, bullBar.geometry, skid.geometry, pipeGeo);
      }

      // Batch static body sub-meshes by material (preserves detachable bumper, hood & spoiler!)
      const detachableNames = new Set(['FrontBumper', 'Hood', 'RearSpoiler']);
      mergeStaticMeshesByMaterial(this.bodyGroup, (o) => detachableNames.has(o.name));
      // Also merge sub-meshes INSIDE each detachable part (FrontBumper 22->2, Hood 9->2, RearSpoiler 7->2)!
      for (const name of detachableNames) {
        const part = this.bodyGroup.getObjectByName(name);
        if (part) mergeStaticMeshesByMaterial(part);
      }
      this.bodyGroup.traverse((o) => {
        if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) this.modelDisposables.push(o.geometry);
      });

      // Re-bind detachable pivots
      const bumper = this.bodyGroup.getObjectByName('FrontBumper');
      if (bumper) this.registerDetachable('FrontBumper', bumper, 74, new THREE.Vector3(0.32, 0.24, 1.96));
      const hood = this.bodyGroup.getObjectByName('Hood');
      if (hood) this.registerDetachable('Hood', hood, 44, new THREE.Vector3(1.3, 0.1, 1.4));
      const spoiler = this.bodyGroup.getObjectByName('RearSpoiler');
      if (spoiler) this.registerDetachable('RearSpoiler', spoiler, 40, new THREE.Vector3(0.45, 0.36, 1.94));
      if (this.activeSkin) this.applySkin(this.activeSkin);

      // Add layered fiery exhaust/nitro flame jet (outer blazing orange cone + hot white-yellow core!)
      const flameOuterGeo = new THREE.ConeGeometry(0.24, 1.55, 10);
      flameOuterGeo.rotateZ(Math.PI / 2); // Tip points -X backward!
      const flameOuterMat = new THREE.MeshBasicMaterial({
        color: 0xff6b1a,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.exhaustFlame = new THREE.Mesh(flameOuterGeo, flameOuterMat);
      this.exhaustFlame.position.set(-2.95, -0.06, 0);
      const flameCoreGeo = new THREE.ConeGeometry(0.11, 0.95, 8);
      flameCoreGeo.rotateZ(Math.PI / 2);
      const flameCoreMat = new THREE.MeshBasicMaterial({
        color: 0xfff3c4,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flameCore = new THREE.Mesh(flameCoreGeo, flameCoreMat);
      flameCore.position.set(0.24, 0, 0);
      this.exhaustFlame.add(flameCore);
      this.exhaustFlame.visible = false;
      this.bodyGroup.add(this.exhaustFlame);
      this.modelDisposables.push(flameOuterGeo, flameOuterMat, flameCoreGeo, flameCoreMat);

      // Add soft Fresnel-feathered volumetric headlight mist cones projecting ahead (+X)!
      const beamGeo = new THREE.ConeGeometry(0.95, 5.2, 18, 1, true);
      beamGeo.rotateZ(Math.PI / 2); // Apex at -X (attached to headlight), flaring forward +X!
      const beamMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
        uniforms: {
          uIntensity: { value: 1.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uIntensity;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vWorldPos;
          void main() {
            vec3 viewDir = normalize(cameraPosition - vWorldPos + vec3(0.0, 0.0, 1e-4));
            float edgeSoft = pow(max(abs(dot(normalize(vNormalW + vec3(0.0, 1e-4, 0.0)), viewDir)), 1e-4), 1.9);
            float distFade = pow(max(vUv.y, 1e-4), 2.0) * smoothstep(0.0, 0.22, vUv.y);
            vec3 col = mix(vec3(0.76, 0.88, 0.90), vec3(1.0, 0.96, 0.82), vUv.y);
            gl_FragColor = vec4(col, clamp(distFade * edgeSoft * 0.14 * uIntensity, 0.0, 0.45));
          }
        `,
      });
      this.headlightBeamMat = beamMat;
      for (const hz of [-0.62, 0.62]) {
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.set(2.15 + 2.6, 0.02, hz);
        beam.rotation.z = -0.05;
        this.bodyGroup.add(beam);
      }
      this.modelDisposables.push(beamGeo, beamMat);

      // Grounded soft radial Contact AO shadow underneath hero car chassis & tires (cached texture!)
      const carAoTex = this.getOrCreateCarAoTexture();
      const carAoGeo = new THREE.PlaneGeometry(5.6, 2.9);
      const carAoMat = new THREE.MeshBasicMaterial({ map: carAoTex, transparent: true, opacity: 0.94, depthWrite: false });
      const carAo = new THREE.Mesh(carAoGeo, carAoMat);
      carAo.rotation.x = -Math.PI / 2;
      carAo.position.set(0, -0.62, 0);
      carAo.userData.skipGTAO = true;
      this.bodyGroup.add(carAo);

      // 4 tight individual tire contact AO blobs planting wheels solidly on wet concrete!
      const tireAoGeo = new THREE.PlaneGeometry(1.18, 0.82);
      const tireAoMat = new THREE.MeshBasicMaterial({ map: carAoTex, transparent: true, opacity: 0.92, depthWrite: false });
      for (const wo of wheels) {
        const tAo = new THREE.Mesh(tireAoGeo, tireAoMat);
        tAo.rotation.x = -Math.PI / 2;
        tAo.position.set(wo.x, -0.62, wo.z);
        tAo.userData.skipGTAO = true;
        this.bodyGroup.add(tAo);
      }
      this.modelDisposables.push(carAoGeo, carAoMat, tireAoGeo, tireAoMat);
    } catch (err) {
      console.warn('Hero GLB load fallback to greybox car:', err);
    }
  }

  applySkin(skin: CarSkinSpec): void {
    this.activeSkin = skin;
    this.maxHP = skin.physics.maxHP;
    this.hp = Math.min(this.maxHP, this.hp <= 0 ? this.maxHP : this.maxHP);
    this.currentWheels = skin.wheels;
    if (this.collider) {
      this.collider.setMass(skin.physics.mass);
    }

    // Swap 3D GLB mesh dynamically if this vehicle uses a different sculpted model!
    if (this.loaderRef && this.scriptRef && skin.modelPath !== this.loadedModelPath) {
      void this.loadHeroModel(this.loaderRef, this.scriptRef, this.brushRef, skin.modelPath);
    }

    this.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
      const n = obj.material.name || '';
      if (n.includes('CarPaint_Primary')) {
        obj.material.color.setHex(skin.primaryHex);
        obj.material.metalness = skin.metalness;
        obj.material.roughness = skin.roughness;
        if (obj.material instanceof THREE.MeshPhysicalMaterial) {
          obj.material.clearcoat = skin.clearcoat;
        }
      } else if (n.includes('CarPaint_Stripe')) {
        obj.material.color.setHex(skin.stripeHex);
      } else if (n.includes('CarRim_Bronze')) {
        obj.material.color.setHex(skin.rimHex);
      } else if (n.includes('CarAccent_Cyan')) {
        obj.material.color.setHex(skin.accentHex);
        obj.material.emissive.setHex(skin.accentHex);
      }
    });
  }

  /** Match lower-body grime & weathering to ALL 8 biomes. */
  setBiomeWeathering(biome: string): void {
    switch (biome) {
      case 'hot_desert':
        this.grimeColorUniform.value.setRGB(0.58, 0.42, 0.25);
        this.grimeStrengthUniform.value = 1.32;
        break;
      case 'savanna':
        this.grimeColorUniform.value.setRGB(0.52, 0.39, 0.22);
        this.grimeStrengthUniform.value = 1.15;
        break;
      case 'alpine':
        this.grimeColorUniform.value.setRGB(0.84, 0.89, 0.94);
        this.grimeStrengthUniform.value = 1.05;
        break;
      case 'mangrove':
        this.grimeColorUniform.value.setRGB(0.68, 0.72, 0.64);
        this.grimeStrengthUniform.value = 0.72;
        break;
      case 'volcanic':
        this.grimeColorUniform.value.setRGB(0.08, 0.075, 0.075);
        this.grimeStrengthUniform.value = 1.40;
        break;
      case 'taiga':
        this.grimeColorUniform.value.setRGB(0.14, 0.13, 0.11);
        this.grimeStrengthUniform.value = 0.95;
        break;
      default:
        // rainforest / wetland wet dark mud
        this.grimeColorUniform.value.setRGB(0.11, 0.085, 0.06);
        this.grimeStrengthUniform.value = 1.0;
        break;
    }
  }

  getBodyOffsetY(): number {
    return this.activeSkin?.physics.bodyOffsetY ?? 0;
  }

  getCrashBonusMult(): number {
    return this.activeSkin?.physics.crashBonusMult ?? 1.0;
  }

  /** Clean sculpted Phase 1 greybox car oriented strictly +X forward. */
  private buildPlaceholderMesh(): void {
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: 0xd96126, // Blaze Muscle burnt orange
      metalness: 0.45,
      roughness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.14,
    });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.35, metalness: 0.1 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.55, metalness: 0.6 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0b1620,
      roughness: 0.06,
      metalness: 0.45,
      envMapIntensity: 1.8,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d1,
      emissive: new THREE.Color(0xffdfa0),
      emissiveIntensity: 2.2,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xff3b2f,
      emissive: new THREE.Color(0xff3b2f),
      emissiveIntensity: 2.0,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.85, metalness: 0.05 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xb68a4d, roughness: 0.32, metalness: 0.85 });

    // Lower chassis tub (+X length = 4.4, +Y height = 0.56, Z width = 1.88)
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.54, 1.84), paintMat);
    chassis.position.set(0, 0.05, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.bodyGroup.add(chassis);

    // Cabin / fastback greenhouse (offset slightly rear so hood is long muscle proportion)
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.5, 1.58), paintMat);
    cabin.position.set(-0.32, 0.52, 0);
    cabin.castShadow = true;
    this.bodyGroup.add(cabin);

    // Sloped windshield facing +X
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 1.48), glassMat);
    windshield.position.set(0.68, 0.48, 0);
    windshield.rotation.z = -0.62;
    this.bodyGroup.add(windshield);

    // Side windows
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.32, 1.62), glassMat);
    sideGlass.position.set(-0.32, 0.52, 0);
    this.bodyGroup.add(sideGlass);

    // Center racing stripes along +X
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.15, 0.04, 0.36), stripeMat);
    stripe.position.set(0, 0.34, 0);
    this.bodyGroup.add(stripe);

    // Front headlights (+X face!) & grille
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 1.55), trimMat);
    grille.position.set(2.12, 0.02, 0);
    this.bodyGroup.add(grille);
    for (const zSide of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.38), headMat);
      hl.position.set(2.14, 0.14, zSide);
      this.bodyGroup.add(hl);
    }

    // Rear taillights (-X face!)
    for (const zSide of [-0.62, 0.62]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.42), tailMat);
      tl.position.set(-2.12, 0.14, zSide);
      this.bodyGroup.add(tl);
    }

    // Detachable Front Bumper (+X)
    const bumperMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 1.94), trimMat);
    bumperMesh.position.set(2.2, -0.1, 0);
    bumperMesh.castShadow = true;
    this.bodyGroup.add(bumperMesh);
    this.registerDetachable('FrontBumper', bumperMesh, 74, new THREE.Vector3(0.32, 0.24, 1.94));

    // Detachable Hood
    const hoodMesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.09, 1.5), paintMat);
    hoodMesh.position.set(1.25, 0.35, 0);
    hoodMesh.castShadow = true;
    this.bodyGroup.add(hoodMesh);
    this.registerDetachable('Hood', hoodMesh, 44, new THREE.Vector3(1.4, 0.09, 1.5));

    // Detachable Rear Spoiler (-X)
    const spoilerGroup = new THREE.Group();
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 1.92), trimMat);
    wing.position.set(0, 0.32, 0);
    const pylonL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.08), trimMat);
    pylonL.position.set(0, 0.15, -0.58);
    const pylonR = pylonL.clone();
    pylonR.position.z = 0.58;
    const endL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.05), paintMat);
    endL.position.set(-0.02, 0.3, -0.96);
    const endR = endL.clone();
    endR.position.z = 0.96;
    spoilerGroup.add(wing, pylonL, pylonR, endL, endR);
    spoilerGroup.position.set(-1.95, 0.32, 0);
    spoilerGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    this.bodyGroup.add(spoilerGroup);
    this.registerDetachable('RearSpoiler', spoilerGroup, 40, new THREE.Vector3(0.46, 0.34, 1.92));

    // 4 spinning wheels (oriented cylinder axis along Z)
    const tireGeo = new THREE.CylinderGeometry(
      VEHICLE_CONSTANTS.wheelRadius,
      VEHICLE_CONSTANTS.wheelRadius,
      0.28,
      20,
    );
    tireGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.3, 12);
    hubGeo.rotateX(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(0.38, 0.07, 0.32);

    for (const w of WHEEL_OFFSETS) {
      const pivot = new THREE.Group();
      pivot.name = w.name;
      pivot.position.set(w.x, w.y, w.z);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const hub = new THREE.Mesh(hubGeo, rimMat);
      const spoke1 = new THREE.Mesh(spokeGeo, rimMat);
      const spoke2 = new THREE.Mesh(spokeGeo, rimMat);
      spoke2.rotation.z = Math.PI / 2;
      pivot.add(tire, hub, spoke1, spoke2);
      this.root.add(pivot);
      this.wheelMeshes.push(pivot);
    }
  }

  private registerDetachable(name: string, mesh: THREE.Object3D, thresholdHP: number, size: THREE.Vector3): void {
    this.detachables.push({
      name,
      mesh,
      localPos: mesh.position.clone(),
      localQuat: mesh.quaternion.clone(),
      thresholdHP,
      detached: false,
      body: null,
      collider: null,
      size,
    });
  }

  private createPhysicsBody(): void {
    const rbDesc = this.physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(0, 2, 0)
      .setLinearDamping(0.08)
      .setAngularDamping(0.55)
      .setCcdEnabled(true);
    this.body = this.physics.world.createRigidBody(rbDesc);

    const colDesc = this.physics.rapier.ColliderDesc.cuboid(2.05, 0.38, 0.9)
      .setTranslation(0, 0.06, 0)
      .setDensity(VEHICLE_CONSTANTS.mass / (4.1 * 0.76 * 1.8))
      .setFriction(0.45)
      .setRestitution(0.05);
    this.collider = this.physics.world.createCollider(colDesc, this.body);
    this.physics.registerColliderMeta(this.collider, { tag: 'vehicle' });
  }

  reset(spawnX: number, spawnY: number, targetSpeedMps: number): void {
    const pStats = this.activeSkin?.physics;
    this.spawnPos.set(spawnX, spawnY, 0);
    this.targetSpeedMps = targetSpeedMps * (pStats?.speedMult ?? 1.0);
    this.driving = false;
    this.launchElapsed = 0;
    this.autoBoostCooldown = 0;
    this.maxHP = pStats?.maxHP ?? VEHICLE_CONSTANTS.maxHP;
    this.hp = this.maxHP;
    this.stuckTimer = 0;
    this.boostImpulseTimer = 0;
    this.onBoostPad = false;
    this.wrecked = false;
    this.prevLinVel.set(0, 0, 0);
    this.wheelSpinAngle = 0;
    this.wheelCompression = this.currentWheels.map(() => 0);
    this.chassisPitch = 0;
    this.chassisPitchVel = 0;
    this.chassisHeave = 0;
    this.chassisHeaveVel = 0;
    this.prevVisSpeed = 0;
    this.prevVisGrounded = this.currentWheels.length;
    this.bodyGroup.rotation.z = 0;
    this.bodyGroup.position.y = 0;
    this.entryMode = false;
    this.setEntryFX(0, 0, false, 1.0);

    this.body.setTranslation({ x: spawnX, y: spawnY, z: 0 }, true);
    this.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.resetForces(true);
    this.body.resetTorques(true);

    // Reattach all pooled detachable parts (< 0.5s instant reset!)
    for (const part of this.detachables) {
      if (part.collider) {
        this.physics.unregisterColliderMeta(part.collider);
        part.collider = null;
      }
      if (part.body) {
        this.physics.world.removeRigidBody(part.body);
        part.body = null;
      }
      part.detached = false;
      this.bodyGroup.add(part.mesh);
      part.mesh.position.copy(part.localPos);
      part.mesh.quaternion.copy(part.localQuat);
    }

    this.syncVisuals(0.016);
  }

  startDrive(): void {
    this.driving = true;
    this.launchElapsed = 0;
    this.stuckTimer = 0;
    this.body.wakeUp();
  }

  stopDrive(): void {
    this.driving = false;
  }

  /** Gentle hero brake on Finish so car settles cleanly inside the Result camera view! */
  applyFinishBrake(): void {
    this.driving = false;
    const v = this.body.linvel();
    this.body.setLinvel({ x: v.x * 0.25, y: v.y * 0.5, z: 0 }, true);
  }

  triggerBoostImpulse(duration = 0.6): void {
    this.boostImpulseTimer = Math.max(this.boostImpulseTimer, duration);
  }

  applyExplosion(origin: THREE.Vector3, radius: number, forceMag: number, damage: number): void {
    const pos = this.body.translation();
    const diff = this.tmpVec.set(pos.x - origin.x, pos.y - origin.y + 0.5, pos.z - origin.z);
    const dist = diff.length();
    if (dist > radius || dist < 1e-4) return;
    const falloff = 1 - dist / radius;
    diff.normalize();
    this.body.applyImpulse(
      { x: diff.x * forceMag * falloff, y: (diff.y + 0.4) * forceMag * falloff, z: diff.z * forceMag * 0.2 },
      true,
    );
    this.applyDamage(damage * falloff, true);
  }

  applyDamage(amount: number, heavy = false): void {
    if (amount <= 0 || this.wrecked) return;
    this.hp = Math.max(0, this.hp - amount);
    const pos = this.body.translation();
    this.bus.emit('impact', {
      intensity: Math.min(1, amount / 30),
      worldPos: { x: pos.x, y: pos.y, z: pos.z },
      heavy: heavy || amount > 18,
    });

    for (const part of this.detachables) {
      if (!part.detached && this.hp <= part.thresholdHP) {
        this.detachPart(part);
      }
    }

    if (this.hp <= 0) {
      this.wrecked = true;
      for (const part of this.detachables) {
        if (!part.detached) this.detachPart(part);
      }
    }
  }

  private detachPart(part: DetachablePart): void {
    part.detached = true;
    const worldPos = this.tmpWorldPos;
    const worldQuat = this.tmpWorldQuat;
    part.mesh.getWorldPosition(worldPos);
    part.mesh.getWorldQuaternion(worldQuat);
    this.bodyGroup.remove(part.mesh);
    this.scene.add(part.mesh);
    part.mesh.position.copy(worldPos);
    part.mesh.quaternion.copy(worldQuat);

    const v = this.body.linvel();
    const rbDesc = this.physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(worldPos.x, worldPos.y, worldPos.z)
      .setRotation({ x: worldQuat.x, y: worldQuat.y, z: worldQuat.z, w: worldQuat.w })
      .setLinvel(v.x + (Math.random() - 0.3) * 4, v.y + 3 + Math.random() * 4, v.z + (Math.random() - 0.5) * 4)
      .setAngvel({ x: (Math.random() - 0.5) * 9, y: (Math.random() - 0.5) * 9, z: (Math.random() - 0.5) * 10 });
    const rb = this.physics.world.createRigidBody(rbDesc);
    const colDesc = this.physics.rapier.ColliderDesc.cuboid(
      part.size.x * 0.45,
      part.size.y * 0.45,
      part.size.z * 0.45,
    )
      .setDensity(140)
      .setFriction(0.6)
      .setRestitution(0.2);
    const col = this.physics.world.createCollider(colDesc, rb);
    this.physics.registerColliderMeta(col, { tag: 'part' });
    part.body = rb;
    part.collider = col;
  }

  /** Called every 120 Hz physics sub-step. */
  physicsStep(dt: number): void {
    this.body.resetForces(true);
    this.body.resetTorques(true);

    const pos = this.body.translation();
    const rot = this.body.rotation();
    const linvel = this.body.linvel();
    const angvel = this.body.angvel();
    this.tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.tmpQuat);
    this.tmpFwd.set(1, 0, 0).applyQuaternion(this.tmpQuat);

    const pStats = this.activeSkin?.physics;
    const suspRest = pStats?.suspRest ?? VEHICLE_CONSTANTS.suspRest;
    const suspTravel = pStats?.suspTravel ?? VEHICLE_CONSTANTS.suspTravel;
    const springK = pStats?.springK ?? VEHICLE_CONSTANTS.springK;
    const damperC = pStats?.damperC ?? VEHICLE_CONSTANTS.damperC;
    const massScale = (pStats?.mass ?? VEHICLE_CONSTANTS.mass) / VEHICLE_CONSTANTS.mass;

    // Impact ΔV damage check (scaled by vehicle landingDmgMult!)
    if (this.driving) {
      this.launchElapsed += dt;
      if (this.autoBoostCooldown > 0) this.autoBoostCooldown = Math.max(0, this.autoBoostCooldown - dt);
      // Special Ability: Ambulance Self-Repair Hull Regen (+8 HP/s)
      if (!this.wrecked && pStats && pStats.hullRegenPerSec > 0 && this.hp < this.maxHP) {
        this.hp = Math.min(this.maxHP, this.hp + pStats.hullRegenPerSec * dt);
      }
      if (this.launchElapsed > 0.35 && !this.wrecked) {
        const dvx = linvel.x - this.prevLinVel.x;
        const dvy = linvel.y - this.prevLinVel.y;
        const dvz = linvel.z - this.prevLinVel.z;
        const deltaV = Math.hypot(dvx, dvy, dvz);
        if (deltaV > 4.2) {
          this.applyDamage((deltaV - 3.8) * 7.5 * (pStats?.landingDmgMult ?? 1.0), deltaV > 9.0);
        }
      }
    }
    this.prevLinVel.set(linvel.x, linvel.y, linvel.z);

    // Multi-wheel raycast spring-damper suspension (supports 2-wheel bike, tractor stagger & monster!)
    const downDir = this.tmpVec.set(0, -1, 0).applyQuaternion(this.tmpQuat);
    let grounded = 0;
    let avgGrip = 1.0;
    let avgDrag = 1.0;
    let boostDetected = false;
    this.tmpComp.length = this.currentWheels.length;
    this.tmpComp.fill(0);
    const comp = this.tmpComp;

    if (!this.scratchRay) {
      this.scratchRay = new this.physics.rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    }
    const ray = this.scratchRay;
    ray.dir.x = downDir.x;
    ray.dir.y = downDir.y;
    ray.dir.z = downDir.z;

    this.tmpBasePos.set(pos.x, pos.y, pos.z);
    for (let i = 0; i < this.currentWheels.length; i++) {
      const w = this.currentWheels[i];
      const rayLen = suspRest + w.radius;
      const worldAnchor = this.tmpAnchor
        .set(w.x, w.y + 0.25, w.z)
        .applyQuaternion(this.tmpQuat)
        .add(this.tmpBasePos);

      ray.origin.x = worldAnchor.x;
      ray.origin.y = worldAnchor.y;
      ray.origin.z = worldAnchor.z;
      const hit = this.physics.world.castRay(
        ray,
        rayLen,
        true,
        undefined,
        undefined,
        this.collider,
      );

      if (hit) {
        grounded++;
        const dist = hit.timeOfImpact;
        const compression = Math.max(0, Math.min(1, 1 - (dist - w.radius) / suspRest));
        comp[i] = compression;

        const meta = this.physics.getColliderMeta(hit.collider.handle);
        const surf = SURFACE_SPECS[meta?.surface ?? 'asphalt'];
        avgGrip += surf.gripScale;
        avgDrag += surf.dragScale;
        if (surf.id === 'boost') boostDetected = true;

        // Point velocity along suspension axis for damping
        const rx = worldAnchor.x - pos.x;
        const ry = worldAnchor.y - pos.y;
        const rz = worldAnchor.z - pos.z;
        const vpx = linvel.x + (angvel.y * rz - angvel.z * ry);
        const vpy = linvel.y + (angvel.z * rx - angvel.x * rz);
        const vpz = linvel.z + (angvel.x * ry - angvel.y * rx);
        const velAlongUp = vpx * this.tmpUp.x + vpy * this.tmpUp.y + vpz * this.tmpUp.z;

        // Compensate 2-wheel bike spring force so total support equals weight
        const wheelNorm = 4 / this.currentWheels.length;
        const springF = compression * suspTravel * springK * wheelNorm * 0.5;
        const dampF = -velAlongUp * damperC * wheelNorm * 0.5;
        const totalF = Math.max(0, springF + dampF);

        this.body.addForceAtPoint(
          { x: this.tmpUp.x * totalF, y: this.tmpUp.y * totalF, z: this.tmpUp.z * totalF },
          { x: worldAnchor.x, y: worldAnchor.y, z: worldAnchor.z },
          true,
        );
      } else {
        comp[i] = 0;
      }
    }

    this.wheelCompression = comp;
    this.groundedWheels = grounded;
    this.onBoostPad = boostDetected;

    // Special Ability: Supercar / Bike Auto-Boost surge when launching airborne off a ramp!
    if (
      this.driving &&
      !this.wrecked &&
      grounded === 0 &&
      this.launchElapsed > 0.55 &&
      linvel.x > 8 &&
      pStats &&
      pStats.autoBoostPower > 0 &&
      this.autoBoostCooldown <= 0
    ) {
      this.boostImpulseTimer = Math.max(this.boostImpulseTimer, 0.72);
      this.autoBoostCooldown = 2.4;
    }

    if (grounded > 0) {
      avgGrip = (avgGrip / grounded) * (pStats?.gripMult ?? 1.0);
      avgDrag = (avgDrag / grounded) * (pStats?.gripMult ?? 1.0);

      // Forward auto-drive along +X surface tangent!
      if (this.driving && !this.wrecked) {
        const fwdSpeed = linvel.x * this.tmpFwd.x + linvel.y * this.tmpFwd.y + linvel.z * this.tmpFwd.z;
        const boostActive = boostDetected || this.boostImpulseTimer > 0;
        const target = boostActive
          ? Math.max(this.targetSpeedMps, 40 * (pStats?.speedMult ?? 1.0))
          : this.targetSpeedMps;
        const speedErr = target - fwdSpeed;
        const baseDrive = (boostActive ? 48000 * Math.max(1, pStats?.autoBoostPower ?? 1) : 28000) * (pStats?.torqueMult ?? 1.0);
        const driveForce =
          baseDrive *
          Math.max(-0.2, Math.min(1.25, speedErr / 6)) *
          Math.min(1.8, Math.max(0.28, avgGrip));

        this.body.addForce(
          {
            x: this.tmpFwd.x * driveForce,
            y: Math.max(0, this.tmpFwd.y * driveForce),
            z: this.tmpFwd.z * driveForce,
          },
          true,
        );
      } else {
        // Gentle parking brake during draw/result phase
        this.body.addForce(
          { x: -linvel.x * 18000 * massScale, y: 0, z: -linvel.z * 18000 * massScale },
          true,
        );
      }

      // Subtle lateral drag (lower on ice, stronger on tractor!)
      const latDamp = 9000 * Math.min(2.2, avgDrag);
      this.body.addForce({ x: 0, y: 0, z: -linvel.z * latDamp }, true);
    }

    // Special Ability: Stunt Bike Air Glide lift while soaring!
    if (this.driving && grounded === 0 && pStats && pStats.airLiftForce > 0 && linvel.x > 6) {
      this.body.addForce({ x: 420 * pStats.airLiftForce, y: 2600 * pStats.airLiftForce, z: 0 }, true);
    }

    if (this.boostImpulseTimer > 0) {
      this.boostImpulseTimer = Math.max(0, this.boostImpulseTimer - dt);
      if (grounded === 0) {
        const boostScale = Math.max(1.0, pStats?.autoBoostPower ?? 1.0);
        this.body.addForce({ x: 24000 * boostScale * Math.min(1.25, massScale), y: 3000 * boostScale, z: 0 }, true);
      }
    }

    // Subtle Z-lane stabilizer & yaw/roll lock so 2.5D stunt gameplay feels crisp until wreck
    if (!this.wrecked) {
      const zErr = -pos.z;
      this.body.addForce({ x: 0, y: 0, z: zErr * 6500 - linvel.z * 3200 }, true);

      // Extract small yaw/roll correction keeping natural pitch free for jumps!
      const euler = this.tmpEuler.setFromQuaternion(this.tmpQuat, 'ZYX');
      const rollErr = -euler.x;
      const yawErr = -euler.y;
      this.body.addTorque(
        {
          x: rollErr * 9000 - angvel.x * 1800,
          y: yawErr * 12000 - angvel.y * 2200,
          z: grounded === 0 && Math.abs(euler.z) < 0.95 ? -euler.z * 4200 - angvel.z * 1400 : -angvel.z * 500,
        },
        true,
      );
    }

    // Immobilization / flip fail timer
    if (this.driving && this.launchElapsed > 1.2) {
      const speed = Math.hypot(linvel.x, linvel.y, linvel.z);
      const flipped = this.tmpUp.y < -0.35 && grounded === 0;
      if (speed < 1.2 || flipped || this.wrecked) {
        this.stuckTimer += dt;
      } else {
        this.stuckTimer = Math.max(0, this.stuckTimer - dt * 1.5);
      }
    }
  }

  syncVisuals(dt: number): void {
    const pos = this.body.translation();
    const rot = this.body.rotation();
    this.root.position.set(pos.x, pos.y, pos.z);
    this.root.quaternion.set(rot.x, rot.y, rot.z, rot.w);

    const v = this.body.linvel();
    const fwdSpeed = v.x;
    this.wheelSpinAngle -= (fwdSpeed / VEHICLE_CONSTANTS.wheelRadius) * dt;
    this.fxTime += dt;

    // Secondary chassis weight transfer: accel squat, braking nose-dive & damped landing heave!
    if (!this.entryMode && dt > 1e-4) {
      const accel = THREE.MathUtils.clamp((fwdSpeed - this.prevVisSpeed) / dt, -28, 28);
      this.prevVisSpeed = fwdSpeed;
      const targetPitch = this.driving
        ? THREE.MathUtils.clamp(accel * 0.0024 + (this.isBoostActive() ? 0.022 : 0), -0.048, 0.044)
        : 0;
      if (this.groundedWheels > 0 && this.prevVisGrounded === 0 && v.y < -2.5) {
        this.chassisHeaveVel -= Math.min(0.95, Math.abs(v.y) * 0.055);
        this.chassisPitchVel -= 0.14;
      }
      this.prevVisGrounded = this.groundedWheels;
      this.chassisPitchVel += ((targetPitch - this.chassisPitch) * 38 - this.chassisPitchVel * 7.8) * dt;
      this.chassisPitch = THREE.MathUtils.clamp(this.chassisPitch + this.chassisPitchVel * dt, -0.06, 0.06);
      this.chassisHeaveVel += (-this.chassisHeave * 56 - this.chassisHeaveVel * 9.2) * dt;
      this.chassisHeave = THREE.MathUtils.clamp(this.chassisHeave + this.chassisHeaveVel * dt, -0.10, 0.08);
      this.bodyGroup.rotation.z = this.chassisPitch;
      this.bodyGroup.position.y = this.chassisHeave;
    } else {
      this.bodyGroup.rotation.z = 0;
      this.bodyGroup.position.y = 0;
    }

    // Stepped 14 fps layered exhaust flame jet during acceleration / boost ("on twos")
    if (this.exhaustFlame) {
      const showFlame = this.driving && !this.wrecked && (this.isBoostActive() || Math.abs(fwdSpeed) > 3.5);
      this.exhaustFlame.visible = showFlame;
      if (showFlame) {
        const steppedT = Math.floor(this.fxTime * 14) / 14;
        const flick = 0.86 + (Math.sin(steppedT * 43) * 0.5 + 0.5) * 0.92;
        const boostMul = this.isBoostActive() ? 2.15 : 1.28;
        this.exhaustFlame.scale.set(flick * boostMul, 0.95 + flick * 0.42, 0.95 + flick * 0.42);
        const fMat = this.exhaustFlame.material as THREE.MeshBasicMaterial;
        fMat.color.setHex(this.isBoostActive() ? 0x32ecff : 0xff6b1a);
      }
    }

    // Alternating red/blue Ambulance siren beacon flash!
    if (this.sirenMats.red.length > 0 || this.sirenMats.blue.length > 0) {
      const flash = Math.sin(this.fxTime * 16) > 0;
      for (const sm of this.sirenMats.red) sm.emissiveIntensity = flash ? 5.2 : 0.4;
      for (const sm of this.sirenMats.blue) sm.emissiveIntensity = flash ? 0.4 : 5.2;
    }

    const suspTravel = this.activeSkin?.physics.suspTravel ?? VEHICLE_CONSTANTS.suspTravel;
    const isCoupe = !this.activeSkin || this.activeSkin.kind === 'coupe';
    for (let i = 0; i < this.wheelMeshes.length; i++) {
      const w = this.currentWheels[i];
      if (!w) continue;
      const compVal = this.wheelCompression[i] ?? 0;
      const travelOffset = compVal * suspTravel * 0.65;
      const droop = isCoupe ? 0.05 : 0.14;
      this.wheelMeshes[i].position.y = w.y - (1 - compVal) * droop + travelOffset;
      this.wheelMeshes[i].rotation.z = this.wheelSpinAngle;
    }

    for (const part of this.detachables) {
      if (part.detached && part.body) {
        const pp = part.body.translation();
        const pr = part.body.rotation();
        part.mesh.position.set(pp.x, pp.y, pp.z);
        part.mesh.quaternion.set(pr.x, pr.y, pr.z, pr.w);
      }
    }
  }

  /** Tier expensive clearcoat specular lobes off on mobile or low/medium presets (T2). */
  applyQualityTier(quality: 'low' | 'medium' | 'high' | 'ultra', isMobile = false): void {
    const enableClearcoat = !isMobile && (quality === 'high' || quality === 'ultra');
    if (this.lastClearcoatEnabled === enableClearcoat) return;
    this.lastClearcoatEnabled = enableClearcoat;
    this.bodyGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        if (mat.name.includes('CarPaint_Primary') || mat.name.includes('CarGlass')) {
          mat.clearcoat = enableClearcoat ? 1.0 : 0.0;
          mat.clearcoatNormalMap = enableClearcoat ? this.rainDropNorm : null;
          mat.envMapIntensity = enableClearcoat ? 2.0 : 1.1;
          mat.needsUpdate = true;
        } else if (mat.name.includes('CarBrake_Caliper')) {
          mat.clearcoat = enableClearcoat ? 0.9 : 0.0;
          mat.needsUpdate = true;
        }
      }
    });
  }

  /** Kinematic drive-in pose during cinematic level entry (does not perturb Rapier physics). */
  setEntryPose(
    x: number,
    y: number,
    pitchZ: number,
    deltaDist: number,
    frontComp: number,
    rearComp: number,
    brakeIntensity: number,
    headBeamMult: number,
    exhaustPop: boolean,
    dt: number,
  ): void {
    this.entryMode = true;
    this.fxTime += dt;
    this.root.position.set(x, y, 0);
    this.root.quaternion.setFromEuler(this.tmpEuler.set(0, 0, pitchZ, 'ZYX'));
    this.wheelSpinAngle -= deltaDist / (this.currentWheels[0]?.radius ?? VEHICLE_CONSTANTS.wheelRadius);
    const suspTravel = this.activeSkin?.physics.suspTravel ?? VEHICLE_CONSTANTS.suspTravel;
    const isCoupe = !this.activeSkin || this.activeSkin.kind === 'coupe';
    const droop = isCoupe ? 0.05 : 0.14;
    for (let i = 0; i < this.wheelMeshes.length; i++) {
      const w = this.currentWheels[i];
      if (!w) continue;
      const compVal = w.front ? frontComp : rearComp;
      this.wheelMeshes[i].position.y = w.y - (1 - compVal) * droop + compVal * suspTravel * 0.65;
      this.wheelMeshes[i].rotation.z = this.wheelSpinAngle;
    }
    this.setEntryFX(brakeIntensity, exhaustPop ? 1 : 0, exhaustPop, headBeamMult);
  }

  /** Cleanly snap car back to spawn position & restore normal lighting/exhaust after entry completes or skips. */
  finishEntry(): void {
    if (!this.entryMode) return;
    this.entryMode = false;
    this.body.setTranslation({ x: this.spawnPos.x, y: this.spawnPos.y, z: 0 }, true);
    this.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.wheelCompression = this.currentWheels.map(() => 0);
    this.setEntryFX(0, 0, false, 1.0);
    this.syncVisuals(0.016);
  }

  private setEntryFX(brakeIntensity: number, _flamePhase: number, showExhaustPop: boolean, headBeamMult: number): void {
    const tailEm = 3.2 + brakeIntensity * 6.8;
    for (const tm of this.tailLightMats) tm.emissiveIntensity = tailEm;
    const headEm = 3.4 + (headBeamMult - 1.0) * 2.8;
    for (const hm of this.headLightMats) hm.emissiveIntensity = headEm;
    if (this.headlightBeamMat) this.headlightBeamMat.uniforms.uIntensity.value = headBeamMult;
    if (this.exhaustFlame && this.entryMode) {
      this.exhaustFlame.visible = showExhaustPop;
      this.exhaustFlame.position.x = -2.56;
      if (showExhaustPop) {
        const flick = 0.72 + (Math.sin(this.fxTime * 68) * 0.5 + 0.5) * 0.42;
        this.exhaustFlame.scale.set(flick * 0.62, 0.68 + flick * 0.22, 0.68 + flick * 0.22);
        const fMat = this.exhaustFlame.material as THREE.MeshBasicMaterial;
        fMat.color.setHex(0xff7a24);
      }
    } else if (this.exhaustFlame && !this.driving) {
      this.exhaustFlame.position.x = -2.95;
      this.exhaustFlame.visible = false;
    } else if (this.exhaustFlame) {
      this.exhaustFlame.position.x = -2.95;
    }
  }

  getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.entryMode) {
      return out.copy(this.root.position);
    }
    const p = this.body.translation();
    return out.set(p.x, p.y, p.z);
  }

  getSpeedMps(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.y, v.z);
  }

  getVelocity(out = new THREE.Vector3()): THREE.Vector3 {
    const v = this.body.linvel();
    return out.set(v.x, v.y, v.z);
  }

  getIntegrityPct(): number {
    return Math.round((this.hp / Math.max(1, this.maxHP)) * 100);
  }

  isWrecked(): boolean {
    return this.wrecked;
  }

  isStuckOrFlipped(): boolean {
    return this.stuckTimer >= 2.2;
  }

  isBoostActive(): boolean {
    return this.onBoostPad || this.boostImpulseTimer > 0;
  }

  getGroundedCount(): number {
    return this.groundedWheels;
  }

  dispose(): void {
    for (const part of this.detachables) {
      if (part.collider) this.physics.unregisterColliderMeta(part.collider);
      if (part.body) this.physics.world.removeRigidBody(part.body);
      this.scene.remove(part.mesh);
    }
    this.disposeModelResources();
    this.rainDropNorm?.dispose();
    this.rainDropNorm = null;
    this.carAoTex?.dispose();
    this.carAoTex = null;
    this.physics.unregisterColliderMeta(this.collider);
    this.physics.world.removeRigidBody(this.body);
    this.scene.remove(this.root);
  }
}
