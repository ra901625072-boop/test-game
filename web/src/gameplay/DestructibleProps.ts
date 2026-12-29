import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EventBus } from '../core/EventBus.ts';
import type { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import type { PropPlacement } from '../world/levels/types.ts';
import type { VehicleRig } from './VehicleRig.ts';
import { applyArcaneRealism, type BiomeColorScript } from '../shaders/ArcaneRealismMaterial.ts';
import type { AssetLoader } from '../world/AssetLoader.ts';
import { createContactAOTexture } from '../world/DeckSurfaceMaps.ts';
import { mergeStaticMeshesByMaterial } from '../world/mergeStaticMeshes.ts';

interface DynamicProp {
  placement: PropPlacement;
  mesh: THREE.Object3D;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  broken: boolean;
  hitAwarded: boolean;
  initPos: THREE.Vector3;
}

interface PickupProp {
  placement: PropPlacement;
  mesh: THREE.Object3D;
  collected: boolean;
  baseY: number;
}

interface SpikeProp {
  placement: PropPlacement;
  mesh: THREE.Object3D;
  minX: number;
  maxX: number;
  topY: number;
}

interface RingProp {
  placement: PropPlacement;
  mesh: THREE.Object3D;
  triggered: boolean;
}

interface WreckingBallProp {
  pivot: THREE.Group;
  ballMesh: THREE.Object3D;
  phase: number;
  hitCooldown: number;
  basePos: THREE.Vector3;
}

export class DestructibleProps {
  private group = new THREE.Group();
  private dynamics: DynamicProp[] = [];
  private pickups: PickupProp[] = [];
  private spikes: SpikeProp[] = [];
  private rings: RingProp[] = [];
  private balls: WreckingBallProp[] = [];
  private shards: Array<{ mesh: THREE.Mesh; body: RAPIER.RigidBody; collider: RAPIER.Collider }> = [];
  private crashBonus = 0;
  private coins = 0;
  private stars = 0;
  private animTime = 0;
  private readonly tmpBallWorld = new THREE.Vector3();
  private readonly tmpCarPos = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpDiff = new THREE.Vector3();
  private readonly tmpDummy = new THREE.Object3D();
  private sharedMaterials: THREE.Material[] = [];
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedTextures: THREE.Texture[] = [];
  private pickupGlowTex: THREE.CanvasTexture | null = null;
  private shardPlankGeo: THREE.BoxGeometry | null = null;
  private shardPlankMat: THREE.MeshStandardMaterial | null = null;
  private hexCoinTemplate: THREE.Object3D | null = null;
  private woodTex: THREE.Texture | null = null;
  private woodNorm: THREE.Texture | null = null;
  private woodOrm: THREE.Texture | null = null;
  private hazardTex: THREE.Texture | null = null;
  private hazardNorm: THREE.Texture | null = null;
  private concreteTex: THREE.Texture | null = null;
  private concreteNorm: THREE.Texture | null = null;
  private concreteOrm: THREE.Texture | null = null;
  private steelNorm: THREE.Texture | null = null;
  private steelOrm: THREE.Texture | null = null;
  private drumTex: THREE.Texture | null = null;
  private drumNorm: THREE.Texture | null = null;
  private drumOrm: THREE.Texture | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly bus: EventBus,
  ) {
    this.group.name = 'LevelPropsRoot';
    this.scene.add(this.group);
  }

  async initAssets(loader: AssetLoader): Promise<void> {
    try {
      const coinGltf = await loader.loadGLTF('./assets/models/hex_coin.glb');
      this.hexCoinTemplate = coinGltf.scene;
      mergeStaticMeshesByMaterial(this.hexCoinTemplate);
    } catch (e) {
      console.warn('hex_coin.glb load failed, using fallback:', e);
    }
    this.woodTex = loader.loadTexture('./assets/textures/hyper/T_WoodCrate_Hyper_Albedo.png', true, 1);
    this.woodNorm = loader.loadTexture('./assets/textures/hyper/T_WoodCrate_Hyper_Normal.png', false, 1);
    this.woodOrm = loader.loadORM('./assets/textures/hyper/T_WoodCrate_Hyper_ORM.webp', 1);
    this.hazardTex = loader.loadTexture('./assets/textures/hyper/T_Hazard_Albedo.png', true, 1);
    this.hazardNorm = loader.loadTexture('./assets/textures/hyper/T_Hazard_Normal.png', false, 1);
    this.concreteTex = loader.loadTexture('./assets/textures/hyper/T_WetConcrete_Albedo.png', true, 1);
    this.concreteNorm = loader.loadTexture('./assets/textures/hyper/T_WetConcrete_Normal.png', false, 1);
    this.concreteOrm = loader.loadORM('./assets/textures/hyper/T_WetConcrete_ORM.webp', 1);
    this.steelNorm = loader.loadTexture('./assets/textures/hyper/T_RustSteel_Normal.png', false, 1);
    this.steelOrm = loader.loadORM('./assets/textures/hyper/T_RustSteel_ORM.webp', 1);
    this.drumTex = loader.loadTexture('./assets/textures/hyper/T_OilDrum_Albedo.png', true, 1);
    this.drumNorm = loader.loadTexture('./assets/textures/hyper/T_OilDrum_Normal.png', false, 1);
    this.drumOrm = loader.loadORM('./assets/textures/hyper/T_OilDrum_ORM.webp', 1);
  }

  load(placements: PropPlacement[], script?: BiomeColorScript, brushTex?: THREE.Texture | null): void {
    this.clear();
    this.crashBonus = 0;
    this.coins = 0;
    this.stars = 0;

    // Rich Hyper-Real PBR materials driven by packed ORM (R=AO, G=Roughness, B=Metallic) + OpenGL +Y normals!
    const crateMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xebd0a8,
      map: this.woodTex ?? undefined,
      normalMap: this.woodNorm ?? undefined,
      normalScale: new THREE.Vector2(1.35, 1.35),
      aoMap: this.woodOrm ?? undefined,
      aoMapIntensity: 0.72,
      roughnessMap: this.woodOrm ?? undefined,
      roughness: 1.0,
      metalness: 0.02,
    }));
    const crateBandMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x3b2d22,
      normalMap: this.steelNorm ?? undefined,
      aoMap: this.steelOrm ?? undefined,
      roughnessMap: this.steelOrm ?? undefined,
      metalnessMap: this.steelOrm ?? undefined,
      roughness: 1.0,
      metalness: 0.85,
    }));
    const drumMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xebe0d2,
      map: this.drumTex ?? undefined,
      normalMap: this.drumNorm ?? this.steelNorm ?? undefined,
      normalScale: new THREE.Vector2(1.35, 1.35),
      aoMap: this.drumOrm ?? undefined,
      aoMapIntensity: 0.70,
      roughnessMap: this.drumOrm ?? undefined,
      metalnessMap: this.drumOrm ?? undefined,
      roughness: 1.0,
      metalness: 1.0,
    }));
    const drumStripeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.42 }));
    const barrierMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xc8ccd0,
      map: this.concreteTex ?? undefined,
      normalMap: this.concreteNorm ?? undefined,
      normalScale: new THREE.Vector2(1.3, 1.3),
      aoMap: this.concreteOrm ?? undefined,
      aoMapIntensity: 0.72,
      roughnessMap: this.concreteOrm ?? undefined,
      roughness: 1.0,
      metalness: 0.04,
    }));
    const coneMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42 }));
    const spikeMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xe6edf2,
      normalMap: this.steelNorm ?? undefined,
      roughness: 0.16,
      metalness: 0.96,
    }));
    const hazardMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xf0b83a,
      map: this.hazardTex ?? undefined,
      normalMap: this.hazardNorm ?? undefined,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.48,
      metalness: 0.28,
    }));
    // Hyper-real chamfered brushed PBR metallic gold (replaces cartoon BackSide outline!)
    const coinMat = this.trackMat(new THREE.MeshPhysicalMaterial({
      color: 0xf5c13b,
      emissive: new THREE.Color(0x523100),
      emissiveIntensity: 0.18,
      roughness: 0.17,
      metalness: 0.96,
      clearcoat: 0.35,
      clearcoatRoughness: 0.14,
      envMapIntensity: 2.25,
    }));
    const starMat = this.trackMat(new THREE.MeshPhysicalMaterial({
      color: 0xf7c948,
      emissive: new THREE.Color(0x613a00),
      emissiveIntensity: 0.22,
      roughness: 0.14,
      metalness: 0.96,
      clearcoat: 0.40,
      clearcoatRoughness: 0.12,
      envMapIntensity: 2.35,
    }));

    if (script) {
      for (const m of [crateMat, drumMat, barrierMat, spikeMat, hazardMat]) {
        applyArcaneRealism(m, script, { rimStrength: 0.65, rimPower: 2.5, brushTexture: brushTex });
      }
    }

    // Beveled weathered timber shipping crate (RoundedBoxGeometry catches crisp golden sun rim highlights!)
    const crateGeo = this.trackGeo(new RoundedBoxGeometry(1.1, 1.1, 1.1, 2, 0.08));
    const bandGeo = this.trackGeo(new RoundedBoxGeometry(1.14, 0.13, 1.14, 1, 0.025));
    const drumGeo = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1.32, 18));
    const drumStripeGeo = this.trackGeo(new THREE.CylinderGeometry(0.515, 0.515, 0.28, 18));
    const barrierGeo = this.trackGeo(new THREE.BoxGeometry(0.96, 1.15, 2.4));
    const coneGeo = this.trackGeo(new THREE.ConeGeometry(0.26, 0.78, 12));
    const coinGeo = this.trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 6));
    coinGeo.rotateX(Math.PI / 2);
    // True sculpted beveled 5-pointed 3D golden star (matches reference art!)
    const starShape = new THREE.Shape();
    const starOuter = 0.78;
    const starInner = 0.34;
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? starOuter : starInner;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const sx = Math.cos(a) * rad;
      const sy = Math.sin(a) * rad;
      if (i === 0) starShape.moveTo(sx, sy);
      else starShape.lineTo(sx, sy);
    }
    starShape.closePath();
    const starGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(starShape, {
        depth: 0.16,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.08,
        bevelThickness: 0.08,
      }),
    );
    starGeo.center();

    // Crisp tight glint sparkle behind stars & coins (cached once across level reloads!)
    if (!this.pickupGlowTex) {
      const glowCanvas = document.createElement('canvas');
      glowCanvas.width = 128;
      glowCanvas.height = 128;
      const gc = glowCanvas.getContext('2d')!;
      const gg = gc.createRadialGradient(64, 64, 2, 64, 64, 54);
      gg.addColorStop(0.0, 'rgba(255, 248, 210, 0.92)');
      gg.addColorStop(0.24, 'rgba(255, 206, 84, 0.36)');
      gg.addColorStop(0.65, 'rgba(220, 140, 20, 0.08)');
      gg.addColorStop(1.0, 'rgba(200, 120, 10, 0.0)');
      gc.fillStyle = gg;
      gc.fillRect(0, 0, 128, 128);
      this.pickupGlowTex = new THREE.CanvasTexture(glowCanvas);
      this.pickupGlowTex.colorSpace = THREE.SRGBColorSpace;
    }
    const pickupGlowMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: this.pickupGlowTex,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    // Shared cached soft feathered radial Contact AO shadow texture under bottom crates & oil drums!
    const contactAOTex = createContactAOTexture(128);
    const crateAOMat = this.trackMat(new THREE.MeshBasicMaterial({ map: contactAOTex, transparent: true, opacity: 0.85, depthWrite: false }));
    const drumAOMat = this.trackMat(new THREE.MeshBasicMaterial({ map: contactAOTex, transparent: true, opacity: 0.90, depthWrite: false }));

    // Loop-invariant shared geometries & materials (zero per-prop churn!)
    const diagGeo = this.trackGeo(new THREE.BoxGeometry(1.38, 0.11, 1.15));
    const cornerGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.18, 1.16));
    const cAoGeo = this.trackGeo(new THREE.PlaneGeometry(2.25, 2.25));
    const hoopGeo = this.trackGeo(new THREE.TorusGeometry(0.515, 0.028, 8, 20));
    const bungGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 8));
    const dAoGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 1.9));
    const spikeConeGeo = this.trackGeo(new THREE.ConeGeometry(0.18, 0.95, 6));
    const ringOuterGeo = this.trackGeo(new THREE.TorusGeometry(2.65, 0.22, 10, 28));
    const ringInnerGeo = this.trackGeo(new THREE.TorusGeometry(2.38, 0.08, 8, 28));
    const ringOuterMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xff8c24,
      emissive: new THREE.Color(0xff6b1a),
      emissiveIntensity: 2.0,
      roughness: 0.3,
    }));
    const ringInnerMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85 }));
    const glassGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 2.2, 3.0));
    const glassMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x8be9ff,
      transparent: true,
      opacity: 0.54,
      roughness: 0.08,
      metalness: 0.25,
    }));
    const ballChainGeo = this.trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 7.5, 8));
    const ballSphereGeo = this.trackGeo(new THREE.SphereGeometry(1.35, 16, 14));
    this.shardPlankGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.16, 0.22));
    this.shardPlankMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x8f5f32, roughness: 0.85 }));

    for (const p of placements) {
      const z = p.z ?? 0;
      const s = p.scale ?? 1;

      if (p.kind === 'crate') {
        const g = new THREE.Group();
        const box = new THREE.Mesh(crateGeo, crateMat);
        box.castShadow = true;
        box.receiveShadow = true;
        const b1 = new THREE.Mesh(bandGeo, crateBandMat);
        b1.position.y = 0.38;
        b1.castShadow = true;
        b1.receiveShadow = true;
        const b2 = new THREE.Mesh(bandGeo, crateBandMat);
        b2.position.y = -0.38;
        b2.castShadow = true;
        b2.receiveShadow = true;
        // Diagonal timber brace + 4 iron corner L-brackets for hyper-real shipping crate micro-detail!
        const diag = new THREE.Mesh(diagGeo, crateBandMat);
        diag.rotation.z = 0.78;
        diag.castShadow = true;
        for (const [cx, cy] of [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]]) {
          const cb = new THREE.Mesh(cornerGeo, spikeMat);
          cb.position.set(cx, cy, 0);
          g.add(cb);
        }
        // Soft radial Contact AO shadow under bottom crates (works on elevated platforms like ds_01 y=1.05!)
        const hasCrateBelow = placements.some(
          (other) => other !== p && other.kind === 'crate' && Math.abs(other.x - p.x) < 0.7 && other.y < p.y - 0.35 && other.y > p.y - 1.6,
        );
        if (!hasCrateBelow) {
          const cAo = new THREE.Mesh(cAoGeo, crateAOMat);
          cAo.rotation.x = -Math.PI / 2;
          cAo.position.y = -0.53;
          cAo.userData.skipGTAO = true;
          g.add(cAo);
        }
        g.add(box, b1, b2, diag);
        mergeStaticMeshesByMaterial(g, (o) => o.userData?.skipGTAO === true, false);
        g.traverse((o) => {
          if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) this.trackGeo(o.geometry);
        });
        g.scale.setScalar(s);
        g.position.set(p.x, p.y, z);
        this.group.add(g);

        const rb = this.physics.world.createRigidBody(
          this.physics.rapier.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, z).setLinearDamping(0.2),
        );
        const col = this.physics.world.createCollider(
          this.physics.rapier.ColliderDesc.cuboid(0.55 * s, 0.55 * s, 0.55 * s)
            .setDensity(22)
            .setFriction(0.65)
            .setRestitution(0.05),
          rb,
        );
        this.physics.registerColliderMeta(col, { tag: 'crate', entityId: p.id });
        this.dynamics.push({
          placement: p,
          mesh: g,
          body: rb,
          collider: col,
          broken: false,
          hitAwarded: false,
          initPos: new THREE.Vector3(p.x, p.y, z),
        });
      } else if (p.kind === 'drum') {
        const g = new THREE.Group();
        const bodyMesh = new THREE.Mesh(drumGeo, drumMat);
        bodyMesh.castShadow = true;
        const stripe = new THREE.Mesh(drumStripeGeo, drumStripeMat);
        // 3D rolled steel chime hoops & top bung caps (photoreal 55-gallon drum!)
        for (const hy of [-0.63, -0.22, 0.22, 0.63]) {
          const hoop = new THREE.Mesh(hoopGeo, spikeMat);
          hoop.rotation.x = Math.PI / 2;
          hoop.position.y = hy;
          g.add(hoop);
        }
        const bL = new THREE.Mesh(bungGeo, spikeMat);
        bL.position.set(-0.22, 0.68, 0.05);
        const bR = new THREE.Mesh(bungGeo, spikeMat);
        bR.position.set(0.24, 0.68, -0.08);
        // Grounded soft radial Contact AO shadow right under oil drum!
        const dAo = new THREE.Mesh(dAoGeo, drumAOMat);
        dAo.rotation.x = -Math.PI / 2;
        dAo.position.y = -0.64;
        dAo.userData.skipGTAO = true;
        bodyMesh.receiveShadow = true;
        g.add(bodyMesh, stripe, bL, bR, dAo);
        mergeStaticMeshesByMaterial(g, (o) => o.userData?.skipGTAO === true, false);
        g.traverse((o) => {
          if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) this.trackGeo(o.geometry);
        });
        g.scale.setScalar(s);
        g.position.set(p.x, p.y, z);
        this.group.add(g);

        const rb = this.physics.world.createRigidBody(
          this.physics.rapier.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, z),
        );
        const col = this.physics.world.createCollider(
          this.physics.rapier.ColliderDesc.cylinder(0.66 * s, 0.5 * s).setDensity(40).setFriction(0.6),
          rb,
        );
        this.physics.registerColliderMeta(col, { tag: 'drum', entityId: p.id });
        this.dynamics.push({
          placement: p,
          mesh: g,
          body: rb,
          collider: col,
          broken: false,
          hitAwarded: false,
          initPos: new THREE.Vector3(p.x, p.y, z),
        });
      } else if (p.kind === 'barrier') {
        const mesh = new THREE.Mesh(barrierGeo, barrierMat);
        mesh.position.set(p.x, p.y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);

        const rb = this.physics.world.createRigidBody(
          this.physics.rapier.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, z),
        );
        const col = this.physics.world.createCollider(
          this.physics.rapier.ColliderDesc.cuboid(0.45, 0.525, 1.1).setDensity(110).setFriction(0.75),
          rb,
        );
        this.physics.registerColliderMeta(col, { tag: 'barrier', entityId: p.id });
        this.dynamics.push({
          placement: p,
          mesh,
          body: rb,
          collider: col,
          broken: false,
          hitAwarded: false,
          initPos: new THREE.Vector3(p.x, p.y, z),
        });
      } else if (p.kind === 'cone') {
        const mesh = new THREE.Mesh(coneGeo, coneMat);
        mesh.position.set(p.x, p.y, z);
        mesh.castShadow = true;
        this.group.add(mesh);

        const rb = this.physics.world.createRigidBody(
          this.physics.rapier.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, z),
        );
        const col = this.physics.world.createCollider(
          this.physics.rapier.ColliderDesc.cylinder(0.39, 0.24).setDensity(12).setFriction(0.55),
          rb,
        );
        this.physics.registerColliderMeta(col, { tag: 'cone', entityId: p.id });
        this.dynamics.push({
          placement: p,
          mesh,
          body: rb,
          collider: col,
          broken: false,
          hitAwarded: false,
          initPos: new THREE.Vector3(p.x, p.y, z),
        });
      } else if (p.kind === 'spikes') {
        const w = 3.2 * s;
        const g = new THREE.Group();
        const plateGeo = this.trackGeo(new THREE.BoxGeometry(w, 0.28, 4.6));
        const plate = new THREE.Mesh(plateGeo, hazardMat);
        plate.position.y = -0.14;
        plate.receiveShadow = true;
        g.add(plate);

        // Instanced spikes: 1 draw call for all 16 cones per pit (was 16 draw calls per pit!)
        const cols = 4;
        const rows = 4;
        const spikeInst = new THREE.InstancedMesh(spikeConeGeo, spikeMat, cols * rows);
        spikeInst.castShadow = true;
        let idx = 0;
        for (let ix = 0; ix < cols; ix++) {
          for (let iz = 0; iz < rows; iz++) {
            this.tmpDummy.position.set(
              -w * 0.38 + (ix / (cols - 1)) * w * 0.76,
              0.46,
              -1.6 + (iz / (rows - 1)) * 3.2,
            );
            this.tmpDummy.rotation.set(0, 0, 0);
            this.tmpDummy.scale.setScalar(1);
            this.tmpDummy.updateMatrix();
            spikeInst.setMatrixAt(idx++, this.tmpDummy.matrix);
          }
        }
        spikeInst.instanceMatrix.needsUpdate = true;
        g.add(spikeInst);
        g.position.set(p.x, p.y, z);
        this.group.add(g);
        this.spikes.push({
          placement: p,
          mesh: g,
          minX: p.x - w * 0.5,
          maxX: p.x + w * 0.5,
          topY: p.y + 0.95,
        });
      } else if (p.kind === 'coin') {
        const g = new THREE.Group();
        if (this.hexCoinTemplate) {
          const clone = this.hexCoinTemplate.clone(true);
          clone.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
              o.castShadow = true;
              o.receiveShadow = true;
              o.material = o.material.name.includes('Core') ? starMat : coinMat;
            }
          });
          clone.scale.setScalar(1.28);
          g.add(clone);
        } else {
          const coinMesh = new THREE.Mesh(coinGeo, coinMat);
          coinMesh.castShadow = true;
          coinMesh.receiveShadow = true;
          g.add(coinMesh);
        }
        // Subtle crisp metallic specular glint (zero cartoon BackSide outline!)
        const halo = new THREE.Sprite(pickupGlowMat);
        halo.position.set(0.18, 0.22, 0.18);
        halo.scale.set(0.95, 0.95, 1);
        g.add(halo);
        g.position.set(p.x, p.y, z);
        this.group.add(g);
        this.pickups.push({ placement: p, mesh: g, collected: false, baseY: p.y });
      } else if (p.kind === 'ring') {
        const g = new THREE.Group();
        const outer = new THREE.Mesh(ringOuterGeo, ringOuterMat);
        outer.rotation.y = Math.PI / 2 - 0.42;
        const inner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
        inner.rotation.y = Math.PI / 2 - 0.42;
        g.add(outer, inner);
        g.position.set(p.x, p.y, z);
        this.group.add(g);
        this.rings.push({ placement: p, mesh: g, triggered: false });
      } else if (p.kind === 'wrecking_ball') {
        const pivot = new THREE.Group();
        pivot.position.set(p.x, p.y + 7.5, z);
        const chain = new THREE.Mesh(ballChainGeo, hazardMat);
        chain.position.y = -3.75;
        const ball = new THREE.Mesh(ballSphereGeo, spikeMat);
        ball.position.y = -7.5;
        ball.castShadow = true;
        pivot.add(chain, ball);
        this.group.add(pivot);
        this.balls.push({
          pivot,
          ballMesh: ball,
          phase: 0,
          hitCooldown: 0,
          basePos: new THREE.Vector3(p.x, p.y, z),
        });
      } else if (p.kind === 'glass') {
        const g = new THREE.Mesh(glassGeo, glassMat);
        g.position.set(p.x, p.y, z);
        this.group.add(g);
        const rb = this.physics.world.createRigidBody(
          this.physics.rapier.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, z),
        );
        const col = this.physics.world.createCollider(
          this.physics.rapier.ColliderDesc.cuboid(0.12, 1.1, 1.5).setDensity(10),
          rb,
        );
        this.physics.registerColliderMeta(col, { tag: 'crate', entityId: p.id });
        this.dynamics.push({
          placement: p,
          mesh: g,
          body: rb,
          collider: col,
          broken: false,
          hitAwarded: false,
          initPos: new THREE.Vector3(p.x, p.y, z),
        });
      } else if (p.kind === 'star') {
        const g = new THREE.Group();
        const core = new THREE.Mesh(starGeo, starMat);
        core.castShadow = true;
        core.receiveShadow = true;
        // Restrained HDR metallic edge glint reflecting biome sun
        const halo = new THREE.Sprite(pickupGlowMat);
        halo.position.set(0.24, 0.28, 0.22);
        halo.scale.set(1.15, 1.15, 1);
        g.add(core, halo);
        g.position.set(p.x, p.y, z);
        this.group.add(g);
        this.pickups.push({ placement: p, mesh: g, collected: false, baseY: p.y });
      }
    }
  }

  reset(): void {
    this.crashBonus = 0;
    this.coins = 0;
    this.stars = 0;
    this.clearShards();

    for (const d of this.dynamics) {
      d.broken = false;
      d.hitAwarded = false;
      d.mesh.visible = true;
      d.body.setEnabled(true);
      d.body.setTranslation({ x: d.initPos.x, y: d.initPos.y, z: d.initPos.z }, true);
      d.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      d.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      d.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    for (const pk of this.pickups) {
      pk.collected = false;
      pk.mesh.visible = true;
      pk.mesh.position.y = pk.baseY;
    }
    for (const r of this.rings) r.triggered = false;
    for (const b of this.balls) {
      b.phase = 0;
      b.hitCooldown = 0;
      b.pivot.rotation.z = 0;
    }
  }

  update(dt: number, car: VehicleRig, isRunning: boolean): { hitSpikes: boolean } {
    this.animTime += dt;
    const carPos = car.getPosition(this.tmpCarPos);
    let hitSpikes = false;

    // Spin & collect coins / stars
    for (const pk of this.pickups) {
      if (pk.collected) continue;
      pk.mesh.rotation.y += dt * (pk.placement.kind === 'star' ? 2.4 : 2.9);
      pk.mesh.position.y = pk.baseY + Math.sin(this.animTime * 3.0 + pk.placement.x) * 0.16;

      if (isRunning) {
        const d = carPos.distanceTo(pk.mesh.position);
        const radius = pk.placement.kind === 'star' ? 2.8 : 2.6;
        if (d < radius) {
          pk.collected = true;
          pk.mesh.visible = false;
          if (pk.placement.kind === 'coin') {
            this.coins++;
            this.bus.emit('coinCollect', { count: this.coins });
          } else {
            this.stars++;
            this.bus.emit('starCollect', { count: this.stars });
          }
        }
      }
    }

    // Sync dynamic physics props + detect smashes & drum explosions
    for (const d of this.dynamics) {
      if (d.broken) continue;
      const p = d.body.translation();
      const r = d.body.rotation();
      d.mesh.position.set(p.x, p.y, p.z);
      d.mesh.quaternion.set(r.x, r.y, r.z, r.w);

      if (!isRunning) continue;
      const dist = Math.hypot(p.x - d.initPos.x, p.y - d.initPos.y, p.z - d.initPos.z);
      const carDist = Math.hypot(carPos.x - p.x, carPos.y - p.y);

      if (!d.hitAwarded && dist > 0.45) {
        d.hitAwarded = true;
        const base = d.placement.kind === 'barrier' || d.placement.kind === 'drum' ? 2 : 1;
        this.crashBonus += Math.round(base * car.getCrashBonusMult());
      }

      if (d.placement.kind === 'crate' && carDist < 2.35 && car.getSpeedMps() > 6.5) {
        this.fractureCrate(d, car);
      } else if (d.placement.kind === 'drum' && (dist > 0.65 || carDist < 2.25)) {
        this.detonateDrum(d, car);
      }
    }

    // Sync flying crate shards
    for (const sh of this.shards) {
      const sp = sh.body.translation();
      const sr = sh.body.rotation();
      sh.mesh.position.set(sp.x, sp.y, sp.z);
      sh.mesh.quaternion.set(sr.x, sr.y, sr.z, sr.w);
    }

    // Stunt Rings (pass-through trigger = speed boost + +5 crash bonus!)
    for (const r of this.rings) {
      if (!r.triggered && isRunning && carPos.distanceTo(r.mesh.position) < 3.2) {
        r.triggered = true;
        this.crashBonus += Math.round(5 * car.getCrashBonusMult());
        car.triggerBoostImpulse(0.95);
        this.bus.emit('starCollect', { count: this.stars });
      }
    }

    // Oscillating chained Wrecking Balls
    const tmpBallWorld = this.tmpBallWorld;
    for (const b of this.balls) {
      b.phase += dt * 1.65;
      b.pivot.rotation.z = Math.sin(b.phase) * 0.58;
      if (b.hitCooldown > 0) b.hitCooldown -= dt;
      if (isRunning && b.hitCooldown <= 0) {
        b.ballMesh.getWorldPosition(tmpBallWorld);
        if (carPos.distanceTo(tmpBallWorld) < 2.55) {
          b.hitCooldown = 0.65;
          car.body.applyImpulse({ x: -8000, y: 4500, z: 0 }, true);
          car.applyDamage(38, true);
        }
      }
    }

    // Check lethal floor spikes
    if (isRunning && !car.isWrecked()) {
      for (const sp of this.spikes) {
        if (
          carPos.x > sp.minX - 0.8 &&
          carPos.x < sp.maxX + 0.8 &&
          carPos.y < sp.topY + 0.4 &&
          carPos.y > sp.topY - 2.0
        ) {
          hitSpikes = true;
          car.applyDamage(100, true);
          break;
        }
      }
    }

    return { hitSpikes };
  }

  private fractureCrate(d: DynamicProp, car: VehicleRig): void {
    d.broken = true;
    d.mesh.visible = false;
    d.body.setEnabled(false);
    if (!d.hitAwarded) {
      d.hitAwarded = true;
      this.crashBonus += Math.round(1 * car.getCrashBonusMult());
    }

    const origin = d.body.translation();
    const cv = car.body.linvel();
    const plankGeo = this.shardPlankGeo ?? this.trackGeo(new THREE.BoxGeometry(0.68, 0.16, 0.22));
    const plankMat = this.shardPlankMat ?? this.trackMat(new THREE.MeshStandardMaterial({ color: 0x8f5f32, roughness: 0.85 }));

    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(plankGeo, plankMat);
      m.castShadow = true;
      this.group.add(m);
      const rb = this.physics.world.createRigidBody(
        this.physics.rapier.RigidBodyDesc.dynamic()
          .setTranslation(
            origin.x + (Math.random() - 0.5) * 0.7,
            origin.y + (Math.random() - 0.5) * 0.7,
            origin.z + (Math.random() - 0.5) * 0.7,
          )
          .setLinvel(cv.x * 0.65 + (Math.random() - 0.2) * 8, 3 + Math.random() * 6, (Math.random() - 0.5) * 8)
          .setAngvel({ x: (Math.random() - 0.5) * 14, y: (Math.random() - 0.5) * 14, z: (Math.random() - 0.5) * 14 }),
      );
      const col = this.physics.world.createCollider(
        this.physics.rapier.ColliderDesc.cuboid(0.32, 0.08, 0.11).setDensity(10),
        rb,
      );
      this.shards.push({ mesh: m, body: rb, collider: col });
    }
    this.bus.emit('impact', {
      intensity: 0.45,
      worldPos: { x: origin.x, y: origin.y, z: origin.z },
      heavy: false,
    });
  }

  private detonateDrum(d: DynamicProp, car: VehicleRig): void {
    d.broken = true;
    d.mesh.visible = false;
    d.body.setEnabled(false);
    if (!d.hitAwarded) {
      d.hitAwarded = true;
      this.crashBonus += Math.round(2 * car.getCrashBonusMult());
    }

    const pos = d.body.translation();
    const origin = this.tmpOrigin.set(pos.x, pos.y, pos.z);
    const radius = 9.0;

    // Push car & nearby dynamic props radially (zero per-prop Vector3 allocs!)
    car.applyExplosion(origin, radius, 12000, 32);
    for (const other of this.dynamics) {
      if (other.broken || other === d) continue;
      const op = other.body.translation();
      const diff = this.tmpDiff.set(op.x - origin.x, op.y - origin.y + 0.6, op.z - origin.z);
      const dist = diff.length();
      if (dist < radius && dist > 0.01) {
        diff.normalize();
        const falloff = 1 - dist / radius;
        other.body.applyImpulse(
          { x: diff.x * 800 * falloff, y: diff.y * 900 * falloff, z: diff.z * 350 * falloff },
          true,
        );
      }
    }

    this.bus.emit('explosion', { worldPos: { x: pos.x, y: pos.y, z: pos.z }, radius });
  }

  getCrashBonus(): number {
    return this.crashBonus;
  }
  getCoins(): number {
    return this.coins;
  }
  getStars(): number {
    return this.stars;
  }

  private clearShards(): void {
    for (const sh of this.shards) {
      this.group.remove(sh.mesh);
      this.physics.world.removeRigidBody(sh.body);
    }
    this.shards = [];
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.sharedMaterials.push(m);
    return m;
  }
  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.sharedGeometries.push(g);
    return g;
  }

  clear(): void {
    this.clearShards();
    for (const d of this.dynamics) {
      this.physics.unregisterColliderMeta(d.collider);
      this.physics.world.removeRigidBody(d.body);
    }
    this.dynamics = [];
    this.pickups = [];
    this.spikes = [];
    this.rings = [];
    this.balls = [];
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const m of this.sharedMaterials) m.dispose();
    for (const g of this.sharedGeometries) g.dispose();
    for (const t of this.sharedTextures) t.dispose();
    this.sharedMaterials = [];
    this.sharedGeometries = [];
    this.sharedTextures = [];
  }

  dispose(): void {
    this.clear();
    this.pickupGlowTex?.dispose();
    this.pickupGlowTex = null;
    this.scene.remove(this.group);
  }
}
