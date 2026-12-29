# Sketch & Wreck: Stunt Lab (`web/`) — Verified Photorealistic Architecture Guide

> **Purpose:** Authoritative technical reference matching the live verified **Sketch & Wreck: Stunt Lab** web architecture across all 7 active biomes (`rainforest`, `hot_desert`, `alpine`, `savanna`, `taiga`, `wetland`, `mangrove`) and the feature-flagged `volcanic` stub.

---

## 1. Current Verified Stack & Entry Points

- **Root:** `web/` (`UnityProject/` untouched; source assets & manifests in `BlenderSource/`).
- **Build / Dev Commands** *(invokes `node ./node_modules/...` directly so the `&` in the Windows path never breaks `.cmd` shims)*:
  ```powershell
  cd "d:\hardik\Youtube playble\Sketch & Wreck Stunt Lab\web"
  npm run dev     # Vite dev server
  npm run build   # tsc --noEmit && vite build -> web/dist/ ([prune-dist] strips duplicate PNG/JPG masters)
  ```
- **Stack:** Vite 6 + TypeScript 5.7 (`strict`), **Three.js `^0.172.0`** (`RGBELoader`, `EffectComposer`, `OutputPass`, `AgXToneMapping` / `NeutralToneMapping`, `PCFSoftShadowMap` desktop / `PCFShadowMap` mobile, `KTX2Loader` + `MeshoptDecoder`), **`@dimforge/rapier3d-compat`** (`120 Hz` fixed sub-step, CCD), procedural **WebAudio** (engine RPM + ambient filtered-noise wind bed), and `localStorage` persistence.
- **Note on Removed Legacy Modules:** Earlier prototype modules (`PhotorealCanyon.ts`, `PhotorealSkyDome.ts`, `Water.js` planar lake) were retired and replaced by the unified dual-plate cyclorama dome ([CycloramaBackdropWorld.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/CycloramaBackdropWorld.ts)) and GPU-instanced weather engine ([WeatherDirector.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/WeatherDirector.ts)).

---

## 2. Core Rendering Pipeline (Phases 0–6 Verified)

| Subsystem | Live Implementation | Key File(s) |
| :--- | :--- | :--- |
| **Unified Linear Color Pipeline** | `EffectComposer` (`RenderPass -> [sanitizePass + alpha-safe bloom on desktop high/ultra] -> ArcaneGradePass -> OutputPass`) runs across **all quality tiers (`ultra`/`high`/`medium`/`low`), mobile, and `parityNeutral`** so color grading never disappears mid-session or on ABR demotion. `bloomPass.materialHighPassFilter` skips `texel.a < 0.5` (dome alpha `0.0`), preventing sky bloom-bleed. `ArcaneGradePass` uses a neutral-first filmic curve (`uBypass` emits opaque `a=1.0` for `NeutralToneMapping` parity; `baseCA = 0.0`, `uCA <= 0.0014`). | [Engine.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/core/Engine.ts), [ArcaneGradePass.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/shaders/ArcaneGradePass.ts) |
| **Real Equirectangular HDRI IBL** | 9 Radiance `.hdr` probes (`512×256`, RGBE) in `web/public/assets/hdri/` (`env_<biome>.hdr` + `studio_automotive.hdr`) loaded via `RGBELoader` → `PMREMGenerator.fromEquirectangular(...)` with immediate disposal of raw HDR + generator, LRU cache (`MAX_CACHED_ENVS = 3`), and context-loss recovery. | [Engine.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/core/Engine.ts), [GarageScene.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/GarageScene.ts) |
| **Camera-Locked Cyclorama & Horizon Sync** | `420m` `SphereGeometry` dome dynamically locked to `camera.position` via `syncCamera(camera)` (`frustumCulled = false`), eliminating clipping on `16:9`, `21:9` ultrawide, and `9:19.5` portrait mobile. Exact column-major `inverseAgX()` / `inverseNeutral()` pre-compensation keeps 8-bit LDR plates matched 1:1 against foreground PBR. Per-biome `elevMin`/`elevMax`/`horizonOffsetY` align horizons cleanly. Low-poly rock abutment wedges & floating billboard ferns were removed so steel H-beam viaducts + `68m` approach road slabs span cleanly over uninterrupted painted plates. `env_volcanic` is safely guarded behind `VOLCANIC_PLATES_READY = false` with a procedural stub texture. | [CycloramaBackdropWorld.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/CycloramaBackdropWorld.ts), [StuntCameraRig.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/gameplay/StuntCameraRig.ts) |
| **Unified GPU-Instanced Weather** | Single `WeatherDirector` handles all 8 biomes in linear HDR (zero `#include <tonemapping_fragment>` / `<colorspace_fragment>`), scaling instance counts via `qualityScale` (`1.0 / 0.72 / 0.48`, halved on mobile) with zero shader recompiles. Shared live `gustEnvelope` & `currentWind` drive `alpine` rotating dendritic snowflakes (`T_VFX_Snowflake.webp`) + spindrift + glints, `hot_desert` surge-envelope sandstorm curtains + alkali silt + saltating grains + heat haze, `rainforest` camera-aligned backlit rain streaks + deck ripples + edge drips, plus `savanna`/`taiga`/`wetland`/`mangrove`/flagged `volcanic`, finish-banner cloth, and `AudioEngine.updateWind(...)`. | [WeatherDirector.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/WeatherDirector.ts), [AudioEngine.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/core/AudioEngine.ts) |
| **PBR / Packed ORM & Streaming** | 9 glTF-packed `*_ORM.webp` maps (`R=AO, G=Roughness, B=Metallic`, `NoColorSpace`, `channel = 0`) wired across hero tire rubber, steel piers/trusses, decks, player-drawn bridges/ramps, crates, barriers, and drums. OpenGL `+Y` normal orientation enforced across all textures & Python generators (`T_Asphalt_Normal.webp` −29.1%, `T_MountainRock_Hyper_Normal.webp` −84.2%). Self-hosted Basis Universal transcoder staged in `web/public/basis/` and wired via `KTX2Loader` + `MeshoptDecoder`. Backdrop plates use an LRU cache (`MAX_BACKDROP_TEX = 4`) to bound VRAM across biome switches. | [AssetLoader.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/AssetLoader.ts), [DestructibleProps.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/gameplay/DestructibleProps.ts), [ProceduralTrackMesher.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/gameplay/ProceduralTrackMesher.ts) |
| **Foreground Shading & Grounding** | True 3-part H-beam steel piers extend to `gY = -44.0` with biome-aware weathering (waterline darkening strictly restricted to wet biomes). Chamfered brushed PBR metallic gold coins/stars (`MeshPhysicalMaterial`, zero cartoon outlines). Lit, shadow-receiving, fog-participating double-sided PBR finish gantry banner (`sheen: 0.45`, wind-wave `onBeforeCompile`). `GarageScene` resets `renderer.info` cleanly before rendering (`19` draw calls flat). | [GameLoop.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/gameplay/GameLoop.ts), [VehicleRig.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/gameplay/VehicleRig.ts), [GarageScene.ts](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/world/GarageScene.ts) |

---

## 3. Staged Assets (`web/public/assets/`)

- **HDRIs (`hdri/`):** `env_rainforest.hdr`, `env_hot_desert.hdr`, `env_alpine.hdr`, `env_savanna.hdr`, `env_taiga.hdr`, `env_wetland.hdr`, `env_mangrove.hdr`, `env_volcanic.hdr`, `studio_automotive.hdr`.
- **Models (`models/`):** `stunt_car_hero.glb` (`0.18 MB`, Meshopt, 13 materials, 395 nodes, 0 embedded images) + fleet GLBs + `hex_coin.glb` + `l09_factory_kit.glb`.
- **Packed ORM maps:** `hyper/T_{RoadDeck_Hyper,RustSteel,WoodCrate_Hyper,OilDrum,WetConcrete,Tire,MountainRock_Hyper}_ORM.webp`, `desert/T_{ConcreteDeck,RustedSteel}_ORM.webp`.
- **Basis Transcoder:** `web/public/basis/basis_transcoder.{js,wasm}` (self-hosted, served HTTP `200`).
- **VFX Sprites (`vfx/`):** `T_Arcane_SmokePuff.webp`, `T_Arcane_SparkStreak.webp`, `T_VFX_Snowflake.webp` (6-fold dendritic crystal RGBA sprite).
- **Backdrops (`backdrops/`):** Active biome center/side `.webp` plates (+ `_mob.webp` mobile variants). `rf_center_ravine*.webp` cleaned of watermark.

---

## 4. Verification & Tooling Guardrails

1. **Three.js Version Contract:** Keep strictly compatible with pinned **`three ^0.172.0`** (`RGBELoader`, `EffectComposer`, `OutputPass`, `SRGBColorSpace` / `NoColorSpace`). Rename `RGBELoader` → `HDRLoader` only when upgrading to r180+.
2. **Debug Handle (`window.__pipelineDebug`):** Exposes `getStats()`, `getQualityInfo()`, `setParityNeutral(bool)`, `loadLevel(id)`, `setCameraMode(m)`, `setPhase(p)`, `setCameraDebug(pos, look, fov)`, `setQualityMode(m)`, `setQuality(q)`, `skipEntry()`, `preloadBiomeEnv(b)`, `openGarage(bool)`, `getEntryState()`.
3. **Mobile Compositing Hygiene:** `backdrop-filter` blur is disabled inside `@media (max-width: 820px), (hover: none) and (pointer: coarse)` in [styles.css](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/web/src/ui/styles.css).
4. **OpenGL `+Y` Normals & `channel = 0`:** All normal maps must remain OpenGL `+Y` (green up). `aoMap` on single-UV meshes requires `tex.channel = 0` (handled by `AssetLoader.loadORM`).
5. **Draw-Phase Accuracy & Garage Skins:** Keep draw breathe frozen when `isDrawingActive()` is true, and preserve `CarPaint_Primary` / `CarAccent_Cyan` material names in `VehicleRig.ts` and `GarageScene.ts`.
6. **External-Tool-Gated Follow-Ups (When Installed):**
   - **Blender:** Consolidate `stunt_car_hero.glb` from `13` materials down to `<= 2` atlased slots, author `LOD1`/`LOD2` chains and `UCX_*` collision hulls, and export `glb_master` (tracked in [stunt_car_hero_manifest.json](file:///d:/hardik/Youtube%20playble/Sketch%20&%20Wreck%20Stunt%20Lab/BlenderSource/Vehicles/stunt_car_hero_manifest.json)).
   - **KTX-Software (`toktx`) & `gltf_validator`:** Encode `UASTC + zstd` normal/ORM and `ETC1S` diffuse `.ktx2` textures once `toktx` is installed on `PATH` (`KTX2Loader` + `web/public/basis/` are already wired).
   - **Volcanic Biome:** Flip `VOLCANIC_PLATES_READY = true` in `CycloramaBackdropWorld.ts` and `platesReady: true` in `environments/registry.ts` once `vl_center_caldera.webp` and `vl_side_basalt.webp` are staged.
