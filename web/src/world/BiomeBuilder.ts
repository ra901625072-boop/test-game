import * as THREE from 'three';
import { applyArcaneRealism, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import type { ParticleFX } from '../shaders/ParticleFX.ts';
import type { AssetLoader } from './AssetLoader.ts';
import type { LevelDefinition } from './levels/types.ts';

export interface BiomeBuildResult {
  chimneyTops: Array<{ x: number; y: number; z: number }>;
  balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }>;
}

/**
 * Loads modular biome GLB kits (Canyon, Frozen, Industrial) and builds layered
 * parallax scenery, hero landmarks, smokestacks, pines, shipping containers,
 * and hot-air balloons around each level's playable decks.
 */
export class BiomeBuilder {
  private canyonKit: THREE.Object3D | null = null;
  private frozenKit: THREE.Object3D | null = null;
  private factoryKit: THREE.Object3D | null = null;
  private brushTex: THREE.Texture | null = null;
  private heroGantry: THREE.Object3D | null = null;
  private disposables: Array<{ dispose: () => void }> = [];

  async init(loader: AssetLoader): Promise<void> {
    this.brushTex = loader.loadTexture('./assets/textures/arcane/T_Arcane_BrushDetail_Gray.png', false, 1);

    const [canyonRes, frozenRes, factoryRes] = await Promise.allSettled([
      loader.loadGLTF('./assets/models/canyon_kit.glb'),
      loader.loadGLTF('./assets/models/frozen_kit.glb'),
      loader.loadGLTF('./assets/models/l09_factory_kit.glb'),
    ]);

    if (canyonRes.status === 'fulfilled') {
      this.canyonKit = canyonRes.value.scene;
    } else {
      console.warn('canyon_kit.glb failed to load:', canyonRes.reason);
    }

    if (frozenRes.status === 'fulfilled') {
      this.frozenKit = frozenRes.value.scene;
    } else {
      console.warn('frozen_kit.glb failed to load:', frozenRes.reason);
    }

    if (factoryRes.status === 'fulfilled') {
      this.factoryKit = factoryRes.value.scene;
      this.heroGantry = this.findNode(this.factoryKit, 'SM_L09_FinishGantry_Hero');
    } else {
      console.warn('l09_factory_kit.glb failed to load:', factoryRes.reason);
    }
  }

  getBrushTexture(): THREE.Texture | null {
    return this.brushTex;
  }

  getHeroGantry(): THREE.Object3D | null {
    return this.heroGantry;
  }

  styleL09Materials(root: THREE.Object3D, script: BiomeColorScript): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        const cloned = mat.clone();
        applyArcaneRealism(cloned, script, {
          rimStrength: 0.34,
          rimPower: 3.0,
          shadowTintStrength: 0.2,
          brushTexture: this.brushTex,
          brushStrength: 0.05,
        });
        obj.material = cloned;
        this.disposables.push(cloned);
      }
    });
  }

  build(
    level: LevelDefinition,
    script: BiomeColorScript,
    envGroup: THREE.Group,
    _fx: ParticleFX,
    loader: AssetLoader,
  ): BiomeBuildResult {
    this.disposeTransient();

    const chimneyTops: Array<{ x: number; y: number; z: number }> = [];
    const balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];

    if (level.biome === 'industrial') {
      this.buildIndustrial(level, script, envGroup, loader, chimneyTops);
    } else if (level.biome === 'frozen') {
      this.buildFrozen(level, script, envGroup, loader);
    } else {
      this.buildCanyon(level, script, envGroup, loader, balloons);
    }

    return { chimneyTops, balloons };
  }

  private findNode(root: THREE.Object3D | null, name: string): THREE.Object3D | null {
    if (!root) return null;
    let found: THREE.Object3D | null = null;
    root.traverse((child) => {
      if (!found && (child.name === name || child.name.startsWith(name))) {
        found = child;
      }
    });
    return found;
  }

  private cloneKitNode(
    kit: THREE.Object3D | null,
    name: string,
    script: BiomeColorScript,
    opts?: { castShadow?: boolean; receiveShadow?: boolean; rimStrength?: number },
  ): THREE.Object3D | null {
    const src = this.findNode(kit, name);
    if (!src) return null;
    const clone = src.clone(true);
    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = opts?.castShadow ?? true;
      obj.receiveShadow = opts?.receiveShadow ?? true;
      if (obj.material instanceof THREE.MeshStandardMaterial) {
        const m = obj.material.clone();
        applyArcaneRealism(m, script, {
          rimStrength: opts?.rimStrength ?? 0.3,
          shadowTintStrength: 0.2,
          brushTexture: this.brushTex,
          brushStrength: 0.05,
        });
        obj.material = m;
        this.disposables.push(m);
      }
    });
    return clone;
  }

  private buildIndustrial(
    level: LevelDefinition,
    script: BiomeColorScript,
    envGroup: THREE.Group,
    loader: AssetLoader,
    chimneyTops: Array<{ x: number; y: number; z: number }>,
  ): void {
    const groundY = level.groundY;
    const yardTex = loader.loadTexture('./assets/textures/l09/T_L09_Yard_Albedo.png', true, 12);
    const yardNorm = loader.loadTexture('./assets/textures/l09/T_L09_Yard_Normal.png', false, 12);
    const contRedTex = loader.loadTexture('./assets/textures/biomes/T_Arcane_ContainerRed_Albedo.png', true, 1);
    const contBlueTex = loader.loadTexture('./assets/textures/biomes/T_Arcane_ContainerBlue_Albedo.png', true, 1);

    // Wet concrete apron behind the yard
    const apronGeo = new THREE.PlaneGeometry(180, 90);
    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x6b777d,
      map: yardTex,
      normalMap: yardNorm,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.38,
      metalness: 0.22,
    });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(4, groundY - 0.15, -36);
    apron.receiveShadow = true;
    envGroup.add(apron);
    this.disposables.push(apronGeo, apronMat);

    // Factory halls, silos, overhead pipes & smokestacks from l09_factory_kit.glb
    const hallL = this.cloneKitNode(this.factoryKit, 'SM_L09_FactoryHall_L', script);
    if (hallL) {
      hallL.position.set(-22, groundY, -24);
      hallL.scale.setScalar(1.0);
      envGroup.add(hallL);
    }

    const hallR = this.cloneKitNode(this.factoryKit, 'SM_L09_FactoryHall_R', script);
    if (hallR) {
      hallR.position.set(22, groundY, -26);
      hallR.scale.setScalar(1.0);
      envGroup.add(hallR);
    }

    const pipe = this.cloneKitNode(this.factoryKit, 'SM_L09_OverheadPipe', script);
    if (pipe) {
      pipe.position.set(0, groundY + 12.5, -18);
      pipe.scale.setScalar(1.1);
      envGroup.add(pipe);
    }

    for (const [sx, sz, sc] of [
      [-6, -20, 1.0],
      [6, -22, 0.9],
      [34, -24, 1.15],
    ] as Array<[number, number, number]>) {
      const silo = this.cloneKitNode(this.factoryKit, 'SM_L09_Silo', script);
      if (silo) {
        silo.position.set(sx, groundY, sz);
        silo.scale.setScalar(sc);
        envGroup.add(silo);
      }
    }

    for (const [cx, cz, sc] of [
      [-28, -34, 1.15],
      [-10, -32, 1.0],
      [14, -36, 1.25],
      [38, -32, 1.05],
    ] as Array<[number, number, number]>) {
      const stack = this.cloneKitNode(this.factoryKit, 'SM_L09_Smokestack', script);
      if (stack) {
        stack.position.set(cx, groundY, cz);
        stack.scale.setScalar(sc);
        envGroup.add(stack);
        const box = new THREE.Box3().setFromObject(stack);
        chimneyTops.push({ x: cx, y: box.max.y + 0.5, z: cz });
      } else {
        chimneyTops.push({ x: cx, y: groundY + 26 * sc, z: cz });
      }
    }

    // Shipping containers grounding the industrial yard skyline
    const contGeo = new THREE.BoxGeometry(6.2, 2.7, 2.6);
    const redMat = applyArcaneRealism(
      new THREE.MeshStandardMaterial({ map: contRedTex, roughness: 0.58, metalness: 0.35 }),
      script,
      { brushTexture: this.brushTex, rimStrength: 0.25 },
    );
    const blueMat = applyArcaneRealism(
      new THREE.MeshStandardMaterial({ map: contBlueTex, roughness: 0.58, metalness: 0.35 }),
      script,
      { brushTexture: this.brushTex, rimStrength: 0.25 },
    );
    this.disposables.push(contGeo, redMat, blueMat);

    const containers: Array<[number, number, number, number, boolean]> = [
      [-16, groundY + 1.35, -13, 0.08, true],
      [-15.5, groundY + 4.05, -13.2, -0.05, false],
      [12, groundY + 1.35, -14, -0.1, false],
      [28, groundY + 1.35, -15, 0.14, true],
      [-2, groundY + 1.35, -15, 0.02, true],
    ];
    for (const [x, y, z, ry, isRed] of containers) {
      const mesh = new THREE.Mesh(contGeo, isRed ? redMat : blueMat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      envGroup.add(mesh);
    }

    // Sodium vapor floodlight lattice towers
    const mastGeo = new THREE.BoxGeometry(0.45, 16, 0.45);
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x3a464e, roughness: 0.55, metalness: 0.72 });
    const lampGeo = new THREE.BoxGeometry(2.2, 0.65, 0.55);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xffd79b,
      emissive: new THREE.Color(0xffa64d),
      emissiveIntensity: 3.4,
      roughness: 0.2,
    });
    this.disposables.push(mastGeo, mastMat, lampGeo, lampMat);
    for (const lx of [-20, 0, 22, 42]) {
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.set(lx, groundY + 8, -11.5);
      envGroup.add(mast);
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(lx, groundY + 16, -11.1);
      lamp.rotation.x = 0.25;
      envGroup.add(lamp);
    }

    // Soft distant industrial backdrop billboard
    this.addBackdropPlane(envGroup, loader, './assets/textures/arcane/T_Backdrop_Industrial.jpg', groundY + 34, -85, 220, 88);
  }

  private buildFrozen(
    level: LevelDefinition,
    script: BiomeColorScript,
    envGroup: THREE.Group,
    loader: AssetLoader,
  ): void {
    const groundY = level.groundY;

    // Distant glacial mountain peaks
    const peakPlacements: Array<[number, number, number, number, number]> = [
      [-65, groundY - 6, -68, 2.5, 0.4],
      [-22, groundY - 4, -76, 3.0, 1.2],
      [24, groundY - 5, -72, 2.8, -0.7],
      [68, groundY - 6, -66, 2.6, 2.1],
    ];
    for (const [x, y, z, s, ry] of peakPlacements) {
      const peak = this.cloneKitNode(this.frozenKit, 'SM_Env_GlacierPeak', script, { castShadow: false, rimStrength: 0.45 });
      if (peak) {
        peak.position.set(x, y, z);
        peak.scale.set(s * 1.15, s, s);
        peak.rotation.y = ry;
        envGroup.add(peak);
      }
    }

    // Midground ice cliffs framing the frozen chasm
    for (const [x, y, z, s, ry] of [
      [-36, groundY - 2, -26, 1.65, 0.25],
      [-10, groundY - 3, -34, 1.4, -0.35],
      [18, groundY - 2.5, -30, 1.55, 0.15],
      [46, groundY - 2, -26, 1.7, -0.4],
      [-48, groundY - 2, -12, 1.3, 0.9],
      [56, groundY - 2, -12, 1.35, -0.8],
    ] as Array<[number, number, number, number, number]>) {
      const cliff = this.cloneKitNode(this.frozenKit, 'SM_Env_IceCliff', script, { rimStrength: 0.5 });
      if (cliff) {
        cliff.position.set(x, y, z);
        cliff.scale.setScalar(s);
        cliff.rotation.y = ry;
        envGroup.add(cliff);
      }
    }

    // Icicle clusters & snow pines
    for (let i = 0; i < 16; i++) {
      const x = -48 + i * 7.2 + (Math.sin(i * 3.1) * 2.0);
      const z = -15 - (i % 3) * 8 - Math.abs(Math.cos(i * 1.9)) * 4;
      const pine = this.cloneKitNode(this.frozenKit, 'SM_Env_SnowPine', script, { rimStrength: 0.35 });
      if (pine) {
        pine.position.set(x, groundY + 1.5 + (i % 3) * 1.8, z);
        pine.scale.setScalar(0.9 + (i % 4) * 0.22);
        pine.rotation.y = i * 1.1;
        envGroup.add(pine);
      }
    }

    for (const [x, y, z, s] of [
      [-18, groundY + 0.5, -10, 1.0],
      [-4, groundY + 0.3, -12, 1.2],
      [14, groundY + 0.5, -11, 0.95],
      [32, groundY + 0.4, -12, 1.15],
    ] as Array<[number, number, number, number]>) {
      const icicle = this.cloneKitNode(this.frozenKit, 'SM_Env_IcicleCluster', script, { rimStrength: 0.55 });
      if (icicle) {
        icicle.position.set(x, y, z);
        icicle.scale.setScalar(s);
        envGroup.add(icicle);
      }
    }

    this.addBackdropPlane(envGroup, loader, './assets/textures/arcane/T_Backdrop_Frozen.jpg', groundY + 36, -98, 240, 96);
  }

  private buildCanyon(
    level: LevelDefinition,
    script: BiomeColorScript,
    envGroup: THREE.Group,
    loader: AssetLoader,
    balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }>,
  ): void {
    const groundY = level.groundY;

    const arch = this.cloneKitNode(this.canyonKit, 'SM_Env_CanyonArch', script, { castShadow: false });
    if (arch) {
      arch.position.set(4, groundY - 1, -34);
      arch.scale.setScalar(1.6);
      envGroup.add(arch);
    }

    for (const [x, y, z, s, ry] of [
      [-55, groundY - 3, -64, 2.3, 0.4],
      [-12, groundY - 4, -76, 2.8, -0.3],
      [36, groundY - 3, -68, 2.5, 0.8],
      [72, groundY - 4, -60, 2.2, -0.6],
    ] as Array<[number, number, number, number, number]>) {
      const peak = this.cloneKitNode(this.canyonKit, 'SM_Env_AlpinePeak', script, { castShadow: false });
      if (peak) {
        peak.position.set(x, y, z);
        peak.scale.setScalar(s);
        peak.rotation.y = ry;
        envGroup.add(peak);
      }
    }

    for (const [x, y, z, s, ry] of [
      [-32, groundY - 1, -24, 1.5, 0.2],
      [26, groundY - 1, -28, 1.6, -0.3],
    ] as Array<[number, number, number, number, number]>) {
      const cliff = this.cloneKitNode(this.canyonKit, 'SM_Env_CanyonCliff', script);
      if (cliff) {
        cliff.position.set(x, y, z);
        cliff.scale.setScalar(s);
        cliff.rotation.y = ry;
        envGroup.add(cliff);
      }
    }

    for (let i = 0; i < 12; i++) {
      const pine = this.cloneKitNode(this.canyonKit, 'SM_Env_PineTree', script);
      if (pine) {
        pine.position.set(-40 + i * 8, groundY + 1.0, -16 - (i % 3) * 6);
        pine.scale.setScalar(0.95 + (i % 3) * 0.25);
        pine.rotation.y = i * 1.4;
        envGroup.add(pine);
      }
    }

    this.addHotAirBalloon(envGroup, -18, 22, -48, 0xe85d3a, 0xf7c959, balloons);
    this.addHotAirBalloon(envGroup, 26, 26, -54, 0x2c9ec2, 0xf4eee0, balloons);
    this.addBackdropPlane(envGroup, loader, './assets/textures/arcane/T_Backdrop_Canyon.jpg', groundY + 34, -95, 240, 96);
  }

  private addHotAirBalloon(
    envGroup: THREE.Group,
    x: number,
    y: number,
    z: number,
    colA: number,
    colB: number,
    balloons: Array<{ obj: THREE.Object3D; baseY: number; phase: number }>,
  ): void {
    const group = new THREE.Group();
    const envGeo = new THREE.SphereGeometry(2.6, 16, 14);
    envGeo.scale(1, 1.25, 1);
    const envMat = new THREE.MeshStandardMaterial({ color: colA, roughness: 0.72 });
    const bandGeo = new THREE.TorusGeometry(2.45, 0.28, 8, 20);
    bandGeo.rotateX(Math.PI / 2);
    const bandMat = new THREE.MeshStandardMaterial({ color: colB, roughness: 0.65 });
    const basketGeo = new THREE.BoxGeometry(0.9, 0.75, 0.9);
    const basketMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.9 });
    const envelope = new THREE.Mesh(envGeo, envMat);
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = 0.2;
    const basket = new THREE.Mesh(basketGeo, basketMat);
    basket.position.y = -3.85;
    group.add(envelope, band, basket);
    group.position.set(x, y, z);
    envGroup.add(group);
    balloons.push({ obj: group, baseY: y, phase: x * 0.23 + z * 0.11 });
    this.disposables.push(envGeo, envMat, bandGeo, bandMat, basketGeo, basketMat);
  }

  private addBackdropPlane(
    envGroup: THREE.Group,
    loader: AssetLoader,
    url: string,
    y: number,
    z: number,
    w: number,
    h: number,
  ): void {
    const tex = loader.loadTexture(url, true, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      fog: true,
    });
    const plane = new THREE.Mesh(geo, mat);
    plane.position.set(4, y, z);
    envGroup.add(plane);
    this.disposables.push(geo, mat);
  }

  private disposeTransient(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }

  dispose(): void {
    this.disposeTransient();
  }
}
