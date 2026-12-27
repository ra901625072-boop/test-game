import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MOBILE_WEBP_TEXTURES, WEBP_TEXTURES } from './generatedTextureManifest.ts';

export class AssetLoader {
  private readonly gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private readonly texLoader = new THREE.TextureLoader();
  private readonly gltfCache = new Map<string, Promise<GLTF>>();
  private readonly texCache = new Map<string, THREE.Texture>();
  private anisotropy = 4;
  private useMobileTextures = false;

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
      const img = tex.image as { width?: number } | null | undefined;
      if (img && typeof img.width === 'number' && img.width > 0) {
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
    if (existing) return existing;

    const tex = this.texLoader.load(resolved);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = this.anisotropy;
    this.texCache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const tex of this.texCache.values()) tex.dispose();
    this.texCache.clear();
    this.gltfCache.clear();
  }
}
