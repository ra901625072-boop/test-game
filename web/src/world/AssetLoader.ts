import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MOBILE_WEBP_TEXTURES, WEBP_TEXTURES } from './generatedTextureManifest.ts';

export class AssetLoader {
  private readonly gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private ktx2Loader: KTX2Loader | null = null;
  private readonly texLoader = new THREE.TextureLoader();
  private readonly gltfCache = new Map<string, Promise<GLTF>>();
  private readonly texCache = new Map<string, THREE.Texture>();
  private readonly backdropLru = new Map<string, THREE.Texture>();
  private static readonly MAX_BACKDROP_TEX = 4; // Active biome (2 plates) + 1 warm previous biome
  private anisotropy = 4;
  private useMobileTextures = false;

  /** Attach WebGLRenderer once so KTX2Loader (Basis Universal UASTC/ETC1S) can self-host from ./basis/. */
  attachRenderer(renderer: THREE.WebGLRenderer): void {
    if (this.ktx2Loader) return;
    try {
      this.ktx2Loader = new KTX2Loader()
        .setTranscoderPath('./basis/')
        .detectSupport(renderer);
      this.gltfLoader.setKTX2Loader(this.ktx2Loader);
    } catch (err) {
      console.warn('[AssetLoader] KTX2Loader init skipped:', err);
    }
  }

  /** Enables <=1024px/512px mobile WebP variants for lean devices (4x lower GPU VRAM). */
  setUseMobileTextures(enabled: boolean): void {
    this.useMobileTextures = enabled;
  }

  isUsingMobileTextures(): boolean {
    return this.useMobileTextures;
  }

  private resolveTextureUrl(url: string): string {
    if (!url.endsWith('.png')) return url;
    const key = url.startsWith('./') ? url : `./${url.replace(/^\//, '')}`;
    if (this.useMobileTextures && MOBILE_WEBP_TEXTURES.has(key)) {
      return url.replace(/\.png$/i, '_mob.webp');
    }
    if (WEBP_TEXTURES.has(key)) {
      return url.replace(/\.png$/i, '.webp');
    }
    return url;
  }

  setAnisotropy(level: number): void {
    const clamped = Math.max(1, Math.min(8, Math.round(level)));
    if (this.anisotropy === clamped) return;
    this.anisotropy = clamped;
    for (const tex of this.texCache.values()) {
      tex.anisotropy = clamped;
      // Avoid WebGL warnings for textures still downloading before first upload
      const img = tex.image as { width?: number; complete?: boolean; naturalWidth?: number } | null | undefined;
      if (img && (img.complete === undefined ? (img.width ?? 0) > 0 : img.complete && (img.naturalWidth ?? 0) > 0)) {
        tex.needsUpdate = true;
      }
    }
  }

  loadGLTF(url: string): Promise<GLTF> {
    let cached = this.gltfCache.get(url);
    if (!cached) {
      cached = new Promise<GLTF>((resolve, reject) => {
        this.gltfLoader.load(url, resolve, undefined, reject);
      });
      this.gltfCache.set(url, cached);
    }
    return cached;
  }

  loadTexture(url: string, srgb = true, repeat = 1): THREE.Texture {
    const resolved = this.resolveTextureUrl(url);
    const key = `${resolved}_${srgb}_${repeat}`;
    const existing = this.texCache.get(key);
    if (existing) {
      if (this.backdropLru.has(key)) {
        // Touch LRU order so active biome plates stay warm
        this.backdropLru.delete(key);
        this.backdropLru.set(key, existing);
      }
      return existing;
    }

    const tex = this.texLoader.load(resolved);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = this.anisotropy;
    this.texCache.set(key, tex);

    if (resolved.includes('/backdrops/')) {
      this.backdropLru.set(key, tex);
      while (this.backdropLru.size > AssetLoader.MAX_BACKDROP_TEX) {
        const oldestKey = this.backdropLru.keys().next().value;
        if (!oldestKey) break;
        const oldestTex = this.backdropLru.get(oldestKey);
        this.backdropLru.delete(oldestKey);
        this.texCache.delete(oldestKey);
        oldestTex?.dispose();
      }
    }
    return tex;
  }

  /** Loads a linear Non-Color packed glTF ORM texture (R=AO, G=Roughness, B=Metallic) bound to UV0. */
  loadORM(url: string, repeat = 1): THREE.Texture {
    const tex = this.loadTexture(url, false, repeat);
    // Single-UV meshes (BoxGeometry/CylinderGeometry/GLB) need channel=0 so aoMap reads UV0 cleanly in r172!
    tex.channel = 0;
    return tex;
  }

  dispose(): void {
    for (const tex of this.texCache.values()) tex.dispose();
    this.texCache.clear();
    this.backdropLru.clear();
    this.gltfCache.clear();
    this.ktx2Loader?.dispose();
    this.ktx2Loader = null;
  }
}
