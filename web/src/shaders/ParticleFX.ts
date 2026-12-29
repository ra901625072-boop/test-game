import * as THREE from 'three';

interface PoolParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  gravity: number;
  stepped: boolean;
  seed: number;
}

interface RingParticle {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface BillboardPool {
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  mat: THREE.ShaderMaterial;
  posArr: Float32Array;
  scaleArr: Float32Array;
  colorArr: Float32Array;
  alphaArr: Float32Array;
  posAttr: THREE.InstancedBufferAttribute;
  scaleAttr: THREE.InstancedBufferAttribute;
  colorAttr: THREE.InstancedBufferAttribute;
  alphaAttr: THREE.InstancedBufferAttribute;
  items: PoolParticle[];
  capacity: number;
}

function createBillboardPool(
  tex: THREE.Texture,
  capacity: number,
  additive: boolean,
  aspectX: number,
): BillboardPool {
  const baseQuad = new THREE.PlaneGeometry(aspectX, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = baseQuad.index;
  geo.attributes.position = baseQuad.attributes.position;
  geo.attributes.uv = baseQuad.attributes.uv;
  baseQuad.dispose();

  const posArr = new Float32Array(capacity * 3);
  const scaleArr = new Float32Array(capacity);
  const colorArr = new Float32Array(capacity * 3);
  const alphaArr = new Float32Array(capacity);

  const posAttr = new THREE.InstancedBufferAttribute(posArr, 3);
  const scaleAttr = new THREE.InstancedBufferAttribute(scaleArr, 1);
  const colorAttr = new THREE.InstancedBufferAttribute(colorArr, 3);
  const alphaAttr = new THREE.InstancedBufferAttribute(alphaArr, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  scaleAttr.setUsage(THREE.DynamicDrawUsage);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('aOffset', posAttr);
  geo.setAttribute('aScale', scaleAttr);
  geo.setAttribute('aColor', colorAttr);
  geo.setAttribute('aAlpha', alphaAttr);
  geo.instanceCount = 0;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uMap: { value: tex },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aOffset;
      attribute float aScale;
      attribute vec3 aColor;
      attribute float aAlpha;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vUv = uv;
        vColor = aColor;
        vAlpha = aAlpha;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = aOffset + (right * position.x + up * position.y) * aScale;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float a = tex.a * vAlpha;
        if (a < 0.004) discard;
        // Linear HDR output only — OutputPass handles tone mapping & SRGBColorSpace conversion once!
        gl_FragColor = vec4(tex.rgb * vColor, a);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData.skipGTAO = true;
  mesh.renderOrder = additive ? 3 : 2;

  return {
    mesh,
    geo,
    mat,
    posArr,
    scaleArr,
    colorArr,
    alphaArr,
    posAttr,
    scaleAttr,
    colorAttr,
    alphaAttr,
    items: [],
    capacity,
  };
}

/**
 * Zero-allocation instanced VFX system (Fortiche 2D-meets-3D Tradigital look):
 *  - All smoke puffs render in 1 draw call via pooled InstancedBufferGeometry billboard shader
 *  - All sparks render in 1 draw call via pooled additive InstancedBufferGeometry
 *  - All shockwave rings render in 1 draw call via pooled InstancedBufferGeometry
 *  - Zero per-spawn Material/Geometry/Vector3/Color allocations & O(1) swap-remove expiry!
 */
export class ParticleFX {
  private group = new THREE.Group();
  private smokeTex: THREE.Texture;
  private sparkTex: THREE.Texture;
  private smokePool: BillboardPool;
  private sparkPool: BillboardPool;
  private ringGeo: THREE.InstancedBufferGeometry;
  private ringMat: THREE.ShaderMaterial;
  private ringMesh: THREE.Mesh;
  private ringPosArr: Float32Array;
  private ringScaleArr: Float32Array;
  private ringColorArr: Float32Array;
  private ringAlphaArr: Float32Array;
  private ringPosAttr: THREE.InstancedBufferAttribute;
  private ringScaleAttr: THREE.InstancedBufferAttribute;
  private ringColorAttr: THREE.InstancedBufferAttribute;
  private ringAlphaAttr: THREE.InstancedBufferAttribute;
  private rings: RingParticle[] = [];
  private readonly ringCapacity = 12;

  private time = 0;

  constructor(private readonly scene: THREE.Scene, isMobile = false) {
    this.group.name = 'ArcaneParticleFX';
    this.scene.add(this.group);

    const loader = new THREE.TextureLoader();
    this.smokeTex = loader.load('./assets/textures/vfx/T_Arcane_SmokePuff.webp');
    this.smokeTex.colorSpace = THREE.SRGBColorSpace;
    this.sparkTex = loader.load('./assets/textures/vfx/T_Arcane_SparkStreak.webp');
    this.sparkTex.colorSpace = THREE.SRGBColorSpace;

    const smokeCap = isMobile ? 96 : 192;
    const sparkCap = isMobile ? 96 : 192;
    this.smokePool = createBillboardPool(this.smokeTex, smokeCap, false, 1.15);
    this.sparkPool = createBillboardPool(this.sparkTex, sparkCap, true, 1.8);
    this.group.add(this.smokePool.mesh, this.sparkPool.mesh);

    // Pooled shockwave rings (1 draw call for all simultaneous impacts/explosions!)
    const baseRing = new THREE.RingGeometry(0.88, 0.98, 28);
    this.ringGeo = new THREE.InstancedBufferGeometry();
    this.ringGeo.index = baseRing.index;
    this.ringGeo.attributes.position = baseRing.attributes.position;
    baseRing.dispose();

    this.ringPosArr = new Float32Array(this.ringCapacity * 3);
    this.ringScaleArr = new Float32Array(this.ringCapacity);
    this.ringColorArr = new Float32Array(this.ringCapacity * 3);
    this.ringAlphaArr = new Float32Array(this.ringCapacity);
    this.ringPosAttr = new THREE.InstancedBufferAttribute(this.ringPosArr, 3);
    this.ringScaleAttr = new THREE.InstancedBufferAttribute(this.ringScaleArr, 1);
    this.ringColorAttr = new THREE.InstancedBufferAttribute(this.ringColorArr, 3);
    this.ringAlphaAttr = new THREE.InstancedBufferAttribute(this.ringAlphaArr, 1);
    this.ringPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.ringScaleAttr.setUsage(THREE.DynamicDrawUsage);
    this.ringColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.ringAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.ringGeo.setAttribute('aOffset', this.ringPosAttr);
    this.ringGeo.setAttribute('aScale', this.ringScaleAttr);
    this.ringGeo.setAttribute('aColor', this.ringColorAttr);
    this.ringGeo.setAttribute('aAlpha', this.ringAlphaAttr);
    this.ringGeo.instanceCount = 0;

    this.ringMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute float aScale;
        attribute vec3 aColor;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec3 worldPos = position * aScale + aOffset;
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          // Linear HDR output only — OutputPass handles tone mapping & SRGBColorSpace conversion once!
          gl_FragColor = vec4(vColor, vAlpha);
        }
      `,
    });
    this.ringMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.userData.skipGTAO = true;
    this.ringMesh.renderOrder = 3;
    this.group.add(this.ringMesh);
  }

  private static srgbToLinear(c: number): number {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  spawnSmoke(pos: { x: number; y: number; z: number }, colorHex: number, count = 4, speed = 3.2): void {
    const r = ParticleFX.srgbToLinear(((colorHex >> 16) & 255) / 255);
    const g = ParticleFX.srgbToLinear(((colorHex >> 8) & 255) / 255);
    const b = ParticleFX.srgbToLinear((colorHex & 255) / 255);
    const items = this.smokePool.items;
    const cap = this.smokePool.capacity;
    for (let i = 0; i < count; i++) {
      if (items.length >= cap) items.shift(); // Drop oldest if saturated
      items.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: (Math.random() - 0.5) * speed * 1.4,
        vy: 1.4 + Math.random() * speed,
        vz: (Math.random() - 0.5) * speed * 0.6,
        r,
        g,
        b,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.55,
        startScale: 0.65 + Math.random() * 0.5,
        endScale: 2.8 + Math.random() * 1.4,
        gravity: -1.8,
        stepped: true,
        seed: Math.random() * 100,
      });
    }
  }

  spawnSparks(pos: { x: number; y: number; z: number }, colorHex = 0xffcb66, count = 10, speed = 11): void {
    const r = ParticleFX.srgbToLinear(((colorHex >> 16) & 255) / 255);
    const g = ParticleFX.srgbToLinear(((colorHex >> 8) & 255) / 255);
    const b = ParticleFX.srgbToLinear((colorHex & 255) / 255);
    const items = this.sparkPool.items;
    const cap = this.sparkPool.capacity;
    for (let i = 0; i < count; i++) {
      if (items.length >= cap) items.shift();
      items.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: (Math.random() - 0.45) * speed * 1.5,
        vy: 2.5 + Math.random() * speed,
        vz: (Math.random() - 0.5) * speed * 0.8,
        r,
        g,
        b,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.28,
        startScale: 0.55 + Math.random() * 0.45,
        endScale: 0.08,
        gravity: 20,
        stepped: true,
        seed: Math.random() * 100,
      });
    }
  }

  spawnShockwave(pos: { x: number; y: number; z: number }, colorHex = 0xffbe5c, maxScale = 4.2): void {
    const r = ParticleFX.srgbToLinear(((colorHex >> 16) & 255) / 255);
    const g = ParticleFX.srgbToLinear(((colorHex >> 8) & 255) / 255);
    const b = ParticleFX.srgbToLinear((colorHex & 255) / 255);
    if (this.rings.length >= this.ringCapacity) this.rings.shift();
    this.rings.push({
      x: pos.x,
      y: pos.y + 0.3,
      z: pos.z + 0.15,
      r,
      g,
      b,
      life: 0,
      maxLife: 0.38,
      maxScale,
    });
  }

  private updatePool(pool: BillboardPool, dt: number, steppedT: number, baseOpacity: number): void {
    const items = pool.items;
    const prevCount = pool.geo.instanceCount;
    let i = items.length - 1;
    while (i >= 0) {
      const p = items[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        // O(1) swap-and-pop removal
        const lastIdx = items.length - 1;
        if (i !== lastIdx) items[i] = items[lastIdx];
        items.pop();
      } else {
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
      i--;
    }

    const count = items.length;
    pool.geo.instanceCount = count;
    if (count === 0) {
      if (prevCount !== 0) {
        pool.alphaAttr.needsUpdate = true;
      }
      return;
    }

    const posArr = pool.posArr;
    const scaleArr = pool.scaleArr;
    const colorArr = pool.colorArr;
    const alphaArr = pool.alphaArr;
    for (let k = 0; k < count; k++) {
      const p = items[k];
      const rawT = p.life / p.maxLife;
      const t = p.stepped ? Math.floor(rawT * 6) / 6 : rawT;
      const jitter = p.stepped ? 0.92 + (Math.sin(steppedT * 37 + p.seed) * 0.5 + 0.5) * 0.18 : 1.0;
      const sc = (p.startScale + (p.endScale - p.startScale) * t) * jitter;
      const i3 = k * 3;
      posArr[i3] = p.x;
      posArr[i3 + 1] = p.y;
      posArr[i3 + 2] = p.z;
      scaleArr[k] = sc;
      colorArr[i3] = p.r;
      colorArr[i3 + 1] = p.g;
      colorArr[i3 + 2] = p.b;
      alphaArr[k] = (1 - t) * baseOpacity;
    }
    pool.posAttr.needsUpdate = true;
    pool.scaleAttr.needsUpdate = true;
    pool.colorAttr.needsUpdate = true;
    pool.alphaAttr.needsUpdate = true;
  }

  update(dt: number): void {
    this.time += dt;
    // Quantized 12 fps time for Fortiche "on twos" flicker on volatile FX!
    const steppedT = Math.floor(this.time * 12) / 12;

    this.updatePool(this.smokePool, dt, steppedT, 0.72);
    this.updatePool(this.sparkPool, dt, steppedT, 1.0);

    // Update shockwave ring pool
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        const lastIdx = this.rings.length - 1;
        if (i !== lastIdx) this.rings[i] = this.rings[lastIdx];
        this.rings.pop();
      }
    }
    const rCount = this.rings.length;
    this.ringGeo.instanceCount = rCount;
    if (rCount > 0) {
      for (let k = 0; k < rCount; k++) {
        const r = this.rings[k];
        const t = r.life / r.maxLife;
        const k3 = k * 3;
        this.ringPosArr[k3] = r.x;
        this.ringPosArr[k3 + 1] = r.y;
        this.ringPosArr[k3 + 2] = r.z;
        this.ringScaleArr[k] = 0.5 + Math.pow(t, 0.55) * r.maxScale;
        this.ringColorArr[k3] = r.r;
        this.ringColorArr[k3 + 1] = r.g;
        this.ringColorArr[k3 + 2] = r.b;
        this.ringAlphaArr[k] = (1 - t) * 0.85;
      }
      this.ringPosAttr.needsUpdate = true;
      this.ringScaleAttr.needsUpdate = true;
      this.ringColorAttr.needsUpdate = true;
      this.ringAlphaAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.smokePool.items.length = 0;
    this.sparkPool.items.length = 0;
    this.rings.length = 0;
    this.smokePool.geo.dispose();
    this.smokePool.mat.dispose();
    this.sparkPool.geo.dispose();
    this.sparkPool.mat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
    this.smokeTex.dispose();
    this.sparkTex.dispose();
    this.scene.remove(this.group);
  }
}
