import * as THREE from 'three';

interface SpriteParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  gravity: number;
  stepped: boolean;
  baseColor: THREE.Color;
}

/**
 * Fortiche 2D-meets-3D Tradigital VFX system:
 *  - Hand-painted smoke/dust puffs (T_Arcane_SmokePuff.png)
 *  - Elongated graphic sparks (T_Arcane_SparkStreak.png)
 *  - Stepped "on twos" 12fps scale/opacity jitter for volatile exhaust/sparks
 *  - Ambient drifting steam/smog/snow motes
 */
export class ParticleFX {
  private group = new THREE.Group();
  private particles: SpriteParticle[] = [];
  private smokeTex: THREE.Texture | null = null;
  private sparkTex: THREE.Texture | null = null;
  private snowTex: THREE.Texture | null = null;
  private ringMeshes: Array<{ mesh: THREE.Mesh; life: number; maxLife: number }> = [];
  private ambientSprites: Array<{ sprite: THREE.Sprite; baseX: number; baseY: number; speed: number; phase: number }> = [];
  private snowPoints: THREE.Points | null = null;
  private time = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'ArcaneParticleFX';
    this.scene.add(this.group);

    const loader = new THREE.TextureLoader();
    this.smokeTex = loader.load('./assets/textures/vfx/T_Arcane_SmokePuff.webp');
    this.smokeTex.colorSpace = THREE.SRGBColorSpace;
    this.sparkTex = loader.load('./assets/textures/vfx/T_Arcane_SparkStreak.webp');
    this.sparkTex.colorSpace = THREE.SRGBColorSpace;
    this.snowTex = loader.load('./assets/textures/vfx/T_VFX_Snowflake.webp');
    this.snowTex.colorSpace = THREE.SRGBColorSpace;
  }

  populateSnowfall(centerX: number, centerY: number, count = 48): void {
    this.clearSnow();
    if (!this.snowTex) return;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = centerX + (Math.random() - 0.5) * 90;
      positions[i * 3 + 1] = centerY + (Math.random() - 0.5) * 32;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 36;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.snowTex,
      color: 0xf4f9ff,
      size: 0.65,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(geo, mat);
    this.group.add(this.snowPoints);
  }

  private clearSnow(): void {
    if (this.snowPoints) {
      this.group.remove(this.snowPoints);
      this.snowPoints.geometry.dispose();
      (this.snowPoints.material as THREE.Material).dispose();
      this.snowPoints = null;
    }
  }

  populateAmbientSteam(centerX: number, baseY: number, colorHex: number, count = 18): void {
    this.clearAmbient();
    if (!this.smokeTex) return;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: colorHex,
        transparent: true,
        opacity: 0.14 + Math.random() * 0.12,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const bx = centerX + (Math.random() - 0.5) * 85;
      const by = baseY + Math.random() * 14;
      const bz = -10 - Math.random() * 24;
      sp.position.set(bx, by, bz);
      const s = 6 + Math.random() * 9;
      sp.scale.set(s * 1.4, s, 1);
      this.group.add(sp);
      this.ambientSprites.push({
        sprite: sp,
        baseX: bx,
        baseY: by,
        speed: 0.5 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  spawnSmoke(pos: { x: number; y: number; z: number }, colorHex: number, count = 4, speed = 3.2): void {
    if (!this.smokeTex) return;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: colorHex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(pos.x, pos.y, pos.z);
      this.group.add(sprite);
      this.particles.push({
        sprite,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * speed * 1.4,
          1.4 + Math.random() * speed,
          (Math.random() - 0.5) * speed * 0.6,
        ),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.55,
        startScale: 0.65 + Math.random() * 0.5,
        endScale: 2.8 + Math.random() * 1.4,
        gravity: -1.8,
        stepped: true,
        baseColor: new THREE.Color(colorHex),
      });
    }
  }

  spawnSparks(pos: { x: number; y: number; z: number }, colorHex = 0xffcb66, count = 10, speed = 11): void {
    if (!this.sparkTex) return;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.sparkTex,
        color: colorHex,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(pos.x, pos.y, pos.z);
      this.group.add(sprite);
      this.particles.push({
        sprite,
        vel: new THREE.Vector3(
          (Math.random() - 0.45) * speed * 1.5,
          2.5 + Math.random() * speed,
          (Math.random() - 0.5) * speed * 0.8,
        ),
        life: 0,
        maxLife: 0.22 + Math.random() * 0.28,
        startScale: 0.55 + Math.random() * 0.45,
        endScale: 0.08,
        gravity: 20,
        stepped: true,
        baseColor: new THREE.Color(colorHex),
      });
    }
  }

  spawnShockwave(pos: { x: number; y: number; z: number }, colorHex = 0xffbe5c, maxScale = 4.2): void {
    const geo = new THREE.RingGeometry(0.88, 0.98, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos.x, pos.y + 0.3, pos.z + 0.15);
    m.userData.maxScale = maxScale;
    this.group.add(m);
    this.ringMeshes.push({ mesh: m, life: 0, maxLife: 0.38 });
  }

  update(dt: number): void {
    this.time += dt;
    // Quantized 12 fps time for Fortiche "on twos" flicker on volatile FX!
    const steppedT = Math.floor(this.time * 12) / 12;

    for (const a of this.ambientSprites) {
      a.sprite.position.x = a.baseX + Math.sin(this.time * 0.22 * a.speed + a.phase) * 4.5;
      a.sprite.position.y = a.baseY + Math.cos(this.time * 0.16 * a.speed + a.phase) * 1.1;
    }

    if (this.snowPoints) {
      const attr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        let x = attr.getX(i) + Math.sin(this.time * 0.9 + i) * dt * 1.4;
        let y = attr.getY(i) - dt * (2.6 + (i % 5) * 0.5);
        if (y < -12) {
          y = 22;
          x = (Math.random() - 0.5) * 90 + 4;
        }
        attr.setXY(i, x, y);
      }
      attr.needsUpdate = true;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);

      const rawT = p.life / p.maxLife;
      const t = p.stepped ? Math.floor(rawT * 6) / 6 : rawT;
      const jitter = p.stepped ? 0.92 + ((Math.sin(steppedT * 37 + i * 13) * 0.5 + 0.5) * 0.18) : 1.0;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t) * jitter;
      p.sprite.scale.set(sc * (p.gravity > 10 ? 1.8 : 1.15), sc, 1);
      p.sprite.material.opacity = (1 - t) * (p.gravity > 10 ? 1.0 : 0.72);
    }

    for (let i = this.ringMeshes.length - 1; i >= 0; i--) {
      const r = this.ringMeshes[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.group.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.ringMeshes.splice(i, 1);
        continue;
      }
      const t = r.life / r.maxLife;
      const maxS = (r.mesh.userData.maxScale as number) ?? 7;
      r.mesh.scale.setScalar(0.5 + Math.pow(t, 0.55) * maxS);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }
  }

  private clearAmbient(): void {
    this.clearSnow();
    for (const a of this.ambientSprites) {
      this.group.remove(a.sprite);
      a.sprite.material.dispose();
    }
    this.ambientSprites = [];
  }

  dispose(): void {
    this.clearAmbient();
    for (const p of this.particles) {
      this.group.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.particles = [];
    for (const r of this.ringMeshes) {
      this.group.remove(r.mesh);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
    this.ringMeshes = [];
    this.smokeTex?.dispose();
    this.sparkTex?.dispose();
    this.snowTex?.dispose();
    this.scene.remove(this.group);
  }
}
