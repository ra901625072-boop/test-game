# Sketch & Wreck: Stunt Lab (`web/`) — Photorealistic Level Upgrade Playbook

> **Purpose:** Complete technical reference of every realism, lighting, shader, asset, camera, physics, and UI upgrade already engineered and verified on benchmark level **`L01 — First Jump`** (`http://localhost:5173/`).  
> **For Future Agents:** Read this document **first** before upgrading **`L02–L20`** (**Canyon**, **Industrial Yard**, **Frozen Run**) so every level reaches the exact same photorealistic standard without re-debugging solved issues.

---

## 1. Current Verified Stack & Entry Points

- **Root:** `web/` (`UnityProject/` and `BlenderSource/` remain untouched).
- **Build / Dev Commands** *(note: `package.json` invokes `node ./node_modules/...` directly because the `&` in the Windows workspace path breaks standard `.cmd` shims)*:
  ```powershell
  cd "d:\hardik\Youtube playble\Sketch & Wreck Stunt Lab\web"
  npm run dev     # Vite dev server at http://localhost:5173/
  npm run build   # tsc --noEmit && vite build -> web/dist/
  ```
- **Stack:** Vite 6 + TypeScript (`strict`), **Three.js `^0.172.0`** (`SRGBColorSpace`, `ACESFilmicToneMapping`, `PCFSoftShadowMap`, `Water.js`, `PMREMGenerator`, `EffectComposer`), **`@dimforge/rapier3d-compat`** (`120 Hz` fixed sub-step, CCD), procedural **WebAudio**, and `localStorage` persistence.
- **Boot Level:** `web/src/main.ts` currently boots directly into **`l01_first_jump`** (`draw` phase) to showcase the flagship photorealistic benchmark.

---

## 2. All Implemented Upgrades (Benchmark: `L01 — First Jump`)

| # | Area | Exact Change Implemented | Key File(s) |
| --- | --- | --- | --- |
| **1** | **Bridge, Pier & End-Plate Steel** | - True **3-part H-beam steel columns** (outer flange + recessed web + inner flange).<br>- **Transverse cross-ties**, diagonal knee braces, riveted cap plates, **bolted base plates + 4 corner anchor bolts**.<br>- **Deck-edge flange bolts** via `InstancedMesh`.<br>- **Bolted rusted-steel jump-lip end-plates** (eliminates flat cream ends).<br>- Custom `onBeforeCompile` shader on `steelMatRaw` adding **vertical rust drip streaks, subtle iron wear, and damp waterline algae grime** (zero white scratch dots!).<br>- Aspect-correct UV tiling on **45° diagonal hazard aprons**. | [GameLoop.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/GameLoop.ts) |
| **2** | **Engineered Player-Drawn Bridge (Warren Truss Arch)** | - Replaced tangled overlapping bars with a **clean curved bottom steel arch chord** + symmetrical alternating **`/\/\/\` Warren web diagonals**, vertical abutment end stanchions, **riveted gusset plates**, and transverse cross-beams.<br>- Smooth miter-averaged normals along the slab & low side curbs (`0.16m`) with **zero stepped/broken corner seams** and bolted yellow steel marker plates.<br>- Uses `T_RoadDeck_Hyper` (ramp) / `T_RustSteel` (bridge) / `T_BoostStrip` (boost) normal-mapped PBR textures.<br>- Welded single Rapier trimesh collider so wheel raycasts never snag. | [ProceduralTrackMesher.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/ProceduralTrackMesher.ts) |
| **3** | **Real-Time Planar Mirror Lake (`Water.js`)** | - Three.js `Water.js` (`1024×1024` planar mirror RT) reflecting snow peaks, granite arch, wooded island, pine banks, piers, footings, clouds, and balloons live.<br>- Procedural **seamless `512×512` capillary wave normal map** (`createSeamlessWaterNormals(512)`), `waterColor: 0x0a2538`, `sunColor: 0xffc85e`, `distortionScale: 0.88`, `size: 13.5`, flowing at `time * 0.62`.<br>- Additive **golden sunrise glitter ribbon** across the left lake surface.<br>- **Animated pulsing white shoreline foam rings** around every submerged concrete pier footing. | [PhotorealCanyon.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/world/PhotorealCanyon.ts), [GameLoop.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/GameLoop.ts) |
| **4** | **Alpine Mountains (`96×96` Ridged FBM)** | - 7 high-density procedural displaced mountain meshes (`96×96`) matching the silhouette framing around the left sunrise notch.<br>- Custom **triplanar slope + elevation PBR shader** blending `T_MountainRock_Hyper` (steep dark granite), **`T_Snow`** (sunlit snow caps + `uSnowNorm` sparkle), **dual-frequency rock fissure cracks**, pine forest base, **warm sunlit left flanks vs. cool slate-blue shadowed right slopes**. | [PhotorealCanyon.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/world/PhotorealCanyon.ts) |
| **5** | **Granite Rock Arch + Wooded Island** | - `84×22` displaced `TubeGeometry` using weathered grey-tan **`T_MountainRock_Hyper_Albedo/Normal`** (`0xc2b29c`) — **NOT** terracotta sandstone!<br>- Custom `onBeforeCompile` adds **horizontal sedimentary stone strata, sharp fracture cracks, damp green moss on upper ledges, deep underside soffit self-shadowing**, and dark damp bases at waterline.<br>- Added **small mossy wooded pine island** centered inside the arch gap (`x: -1.5, z: -86`). | [PhotorealCanyon.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/world/PhotorealCanyon.ts) |
| **6** | **Botanical & Geological Micro-Detail** | - **56 `InstancedMesh` shoreline & arch-base talus boulders**.<br>- **Alpha-cutout multi-card conifer pine trees** (`T_PineNeedle_Alpha.png`, 4 crossed tiers on textured trunks — zero plastic cones!) with subtle wind sway.<br>- **Wild grass & arch-crest scrub tufts** (`T_CliffGrass_Alpha.png`).<br>- Grey mossy shoreline rock banks (`0x8f887a`). | [PhotorealCanyon.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/world/PhotorealCanyon.ts) |
| **7** | **Sky, God-Rays, Birds, Balloons & Motes** | - `PhotorealSkyDome.ts`: Azure zenith → soft horizon → left golden sunrise notch (`-0.56, 0.21, -0.80`), **3-octave self-shadowed cumulus clouds** with golden rims, restrained HDR Mie glow (zero neon blowout).<br>- 4 feathered additive **golden morning god-ray shafts** fanning from the left saddle.<br>- **3 gore-striped canvas hot-air balloons** (sewn bands, rigging cables, wicker basket, burner glow) gently bobbing & tilting in wind.<br>- **6 soaring animated 3D birds** flapping across the sky near the right balloon.<br>- **70 drifting golden morning pollen/dust motes** + soft valley mist ribbons. | [PhotorealSkyDome.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/shaders/PhotorealSkyDome.ts), [PhotorealCanyon.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/world/PhotorealCanyon.ts) |
| **8** | **4096×4096 Shadows, Multi-Zone Bounce & Contact AO** | - `L01` sun directional light uses **`4096×4096` `PCFSoftShadowMap`** (`radius: 2.1`, `bias: -0.00025`, `normalBias: 0.014`, tight `64m × 33m` frustum ≈ `1.5 cm/texel`).<br>- Every guardrail, stanchion, brace, cross-tie, crate band, drum, and footing casts & receives shadows.<br>- **Warm golden water-bounce up-fill** (`0xffbe6b`, `0.88`) lights deck soffits & recessed H-beam web channels.<br>- **Practical local lights**: cyan pool at anchor, twin crimson lights on finish gantry beacons, warm headlight spill ahead of car.<br>- **Contact AO decals/strips** under car, bottom crates, oil drum, gantry plinths, and deck soffit overhangs.<br>- `PMREMGenerator` environment studio dome tuned to left sunrise + cool opposing sky (`environmentIntensity: 1.25`). | [GameLoop.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/GameLoop.ts), [Engine.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/core/Engine.ts) |
| **9** | **Hero Car & Props** | - Seamless sculpted `stunt_car_hero.glb` (zero C-pillar gap) with **`T_Tire_Albedo/Normal`** treaded rubber, **dark smoked reflective glass** (`roughness: 0.04`, `envMapIntensity: 2.2`), metallic clearcoat orange paint (`metalness: 0.78`, `roughness: 0.16`, `clearcoat: 1.0`), **yellow coilover suspension struts**, contact AO shadow decal, and stepped `14 fps` exhaust flame.<br>- **Wooden crates:** `T_WoodCrate_Hyper_Albedo/Normal` + 3D diagonal timber cross-brace + iron corner L-brackets + bottom Contact AO.<br>- **55-gal oil drum:** `T_OilDrum_Albedo/Normal` + 4 rolled steel chime hoops + top bung caps + Contact AO.<br>- **Collectibles:** Beveled `hex_coin.glb` medallions + stars with `envMapIntensity: 2.0` gold sheen + **thin sleek halo shockwave** on pickup (doesn't cover car!).<br>- **Finish Gantry:** Hero riveted steel `SM_L09_FinishGantry_Hero` with checkered banner & twin glowing beacons. | [VehicleRig.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/VehicleRig.ts), [DestructibleProps.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/DestructibleProps.ts), [ParticleFX.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/shaders/ParticleFX.ts) |
| **10** | **5-Stage Cinematic Camera & Side-Docked Result UI** | - **Intro Drone Fly-In (`2.6s`, skippable):** Sweeps smoothly from inside the gorge (`x = midX - 8.5, y = -2.0, z = drawZ + 4.5`) with immediate letterbox bars.<br>- **Draw Breathe:** Subtle float frozen cleanly when `isDrawingActive()` is true.<br>- **Tight Hero Close-Up Active Run:** `CINEMA` pulls to **`z ~ 9.6m–13.8m`** (launch close-up whip → slope Dutch roll → close mid-air apex w/ `0.68×` slow-mo → landing spring-damper compression dip).<br>- **Live Camera Switcher (`V` key / `CAM: CINEMA` pill):** `CINEMA` / `CHASE` / `SIDE`.<br>- **Auto 2.39:1 Anamorphic Letterbox Bars** (`z-index: 6` under HUD controls at `z-index: 12`).<br>- **Right-Side Docked Result Overlay (`LEVEL CLEAR` / `WRECKED`)** with transparent backdrop so the **hero car, finish gantry & vista stay 100% visible** on the left-center! | [StuntCameraRig.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/gameplay/StuntCameraRig.ts), [UIManager.ts](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/ui/UIManager.ts), [styles.css](file:///d:/hardik/Youtube%20playble/Sketch%20%26%20Wreck%20Stunt%20Lab/web/src/ui/styles.css) |

---

## 3. Staged Hyper-Real PBR Assets Ready for All Levels (`web/public/assets/`)

- **Models (`.glb`):** `stunt_car_hero.glb` (520 KB), `hex_coin.glb` (21 KB), `l09_factory_kit.glb` (2.1 MB), `canyon_kit.glb` (7.0 MB), `frozen_kit.glb` (59 KB), `props_kit.glb` (5.2 MB).
- **Hyper PBR Maps (`web/public/assets/textures/hyper/`):**
  - `T_MountainRock_Hyper_Albedo/Normal.png` (grey granite cliffs, arches, boulders)
  - `T_Sandstone_Hyper_Albedo/Normal.png` (warm canyon mesas)
  - `T_Snow_Albedo/Normal.png` (alpine caps & Frozen Run)
  - `T_RoadDeck_Hyper_Albedo/Normal.png` (planked/asphalt decks & drawn ramps)
  - `T_RustSteel_Albedo/Normal.png` (piers, girders, Warren trusses, drawn bridges)
  - `T_WetConcrete_Albedo/Normal.png` (submerged footings, barriers, aprons)
  - `T_WoodCrate_Hyper_Albedo/Normal.png` (crates)
  - `T_OilDrum_Albedo/Normal.png` (55-gal red/white drums)
  - `T_Tire_Albedo/Normal.png` (vehicle tire tread)
  - `T_PineNeedle_Alpha.png` & `T_CliffGrass_Alpha.png` (alpha-cutout foliage)
  - `T_Hazard_Albedo/Normal.png` & `T_CheckerBanner_Hyper_Albedo.png`
- **VFX Sprites (`web/public/assets/textures/vfx/`):** `T_Arcane_SmokePuff.png`, `T_Arcane_SparkStreak.png`, `T_VFX_SoftSmoke.png`, `T_VFX_Snowflake.png`.
- **Fonts (`web/public/assets/ui/fonts/`):** `Rajdhani` (Medium/SemiBold/Bold) & `ShareTechMono-Regular.ttf`.

---

## 4. How to Roll This Photorealism Out to the Next Levels (`L02–L20`)

### A. Canyon Campaign (`L02–L08`, `L17–L20`) — **COMPLETED & VERIFIED**
1. **Parameterized `createPhotorealSkyDome(sunDir, variant)` & `buildPhotorealCanyon(envGroup, loader, groundY, variant)`** for `'day' | 'sunset' | 'dusk'`:
   - **Day (`L01–L04`):** Exact flagship alpine sunrise palette (`zenith: 0.14/0.34/0.62`, `waterColor: 0x0a2538`, `sunColor: 0xffc85e`).
   - **Sunset (`L05–L08`):** Lower sun elevation (`0.13`), violet-blue zenith (`0.16, 0.24, 0.48`), warm amber horizon (`1.0, 0.56, 0.30`), amber-lavender lake reflections, warm bounce fill.
   - **Dusk (`L17–L20`):** Deep indigo zenith (`0.08, 0.11, 0.24`), glowing amber-rose horizon break (`0.88, 0.44, 0.28`), dramatic local `PointLight` pools around **Stunt Rings**, **Boost Pads**, anchors, gantry beacons, and stronger car headlight spill.
2. **Sculpted `L02 — High Arc` Monolith Pillar (`d.id === 'pillar'`):** Replaced boxy dirt slab with a displaced weathered granite rock monolith (`T_MountainRock_Hyper_Albedo/Normal`, horizontal strata, cracks, moss cap, waterline algae staining, shoreline white foam ring, cliff grass tufts, and compact bolted hazard clearance bar) while preserving the exact Rapier physics collider.
3. **Timber Trestle Material (`d.surface === 'timber'`):** Upgraded `L03`/`L04`/`L07` timber decks to `T_WoodCrate_Hyper_Albedo/Normal` with dark weathered wood tint.
4. **Dynamic Tight Shadow Frustum & Cleanup:** `4096×4096` shadows dynamically span `[spawn.x - 12 .. finishX + 9]` across all Canyon levels, `runTimer` resets in `loadLevel()`, `#ov-result` hides cleanly behind modal overlays (`Levels`/`Pause`/`Settings`), and `levelDisposables` + `chimneyTops` dispose cleanly on level switch.
5. **Arch/Island Clearance:** Rock arch stays at `z = -58` and wooded island at `z = -86`, keeping `L02`'s monolith pillar and `L17–L20`'s fiery Stunt Rings 100% unobstructed.

### B. Industrial Yard (`L09–L12`)
1. Keep `l09_factory_kit.glb` skyline & wet puddle `ArcaneWaterShader` (or upgrade to a `Water.js` puddle mirror under the wet concrete yard!).
2. Apply **`4096×4096` tight-frustum shadows**, **3-part H-beam piers with rust drip `onBeforeCompile`**, **bolted end-plates**, **Contact AO decals**, and **`steelMatRaw` puddle reflections** from `L01` across all Industrial levels.
3. Add **sodium-vapor volumetric lamp cones** matching `L01`'s morning god-rays (warm orange `AdditiveBlending` sprites beneath factory sconces).
4. Add **water-level splash / spark bursts** when car wrecks or drums detonate!

### C. Frozen Run (`L13–L16`)
1. Reuse the **96×96 displaced mountain builder** from `PhotorealCanyon.ts` with `snowMask` pushed lower (`0.16–0.50`) so peaks are dramatic snow-covered blue-slate glaciers (never reuse `SM_Env_GlacierPeak` from `frozen_kit.glb` — it is oversized low-poly pyramids!).
2. Upgrade the frozen lake floor with **`Water.js` low-distortion ice glaze** OR higher-resolution crystalline crack normal maps, paired with `T_Snow` normal-mapped deck drifts and **`0.02` dynamic ice friction**.
3. Keep `fx.populateSnowfall(...)` active and add **3-part frosted steel piers** + **icicle clusters** hanging beneath deck overhangs (`SM_Env_IcicleCluster`).

---

## 5. Critical Gotchas Already Solved (Do Not Regress!)

1. **RGB Chromatic Aberration Rainbow Bug:** `Engine.ts` had `baseCA = 0.0008` × `4.0` in `ArcaneGradePass.ts`, plus `impact` spikes hit `0.012` causing huge magenta/cyan fringes. **Always keep idle `baseCA = 0.0`**, clamp `uCA <= 0.0014`, and call `engine.resetPostFX()` on `loadLevel()` and `retry()`.
2. **Oversized Blender GLB Meshes:**
   - `SM_Env_AlpinePeak` is `109m × 110m × 57m` — must stay at scale `0.55–0.72` at `z <= -110` so it never clips `z = 0`.
   - `SM_Env_GlacierPeak` is `56m × 42m` flat low-poly triangles — use procedural `96×96` mountains instead!
3. **White Flecks on Rusted Steel Piers:** Never mix bright `0.72` grey scratch noise above `0.84` into pier albedo — use subtle `0.9–1.08` roughness/albedo wear only.
4. **Arch Color:** `T_Sandstone_Hyper` reads too red/terracotta for an alpine lake arch — use **`T_MountainRock_Hyper_Albedo/Normal` (`0xc2b29c`)** with the moss/strata/crack shader.
5. **Draw Accuracy vs. Camera Breathe:** Always gate draw-phase handheld breathe with `isDrawing ? 0 : 1` so raycasting onto `Z = 0` never shifts under the player's cursor.
6. **Intro Camera Void Clip:** Keep `setLevel(..., playIntro = true)` starting camera inside the corridor (`z = drawZ + 4.5, x = midX - 8.5`) and initialize `cinemaLetterbox = 1.0` so Frame 0 has zero sky-dome edge leaks.
7. **Garage Skin Swap Bug:** Keep `name: 'CarPaint_Primary'` and `name: 'CarAccent_Cyan'` on replacement `MeshPhysicalMaterial` instances in both `VehicleRig.ts` and `GarageScene.ts`, otherwise cycling skins stops matching after the first swap.
8. **Windows `&` Path in `npm` Scripts:** Keep `node ./node_modules/typescript/bin/tsc` and `node ./node_modules/vite/bin/vite.js` in `web/package.json`.
9. **Result Overlay Occlusion:** Keep `#ov-result` right-side docked (`.result-backdrop`) with transparent background so the hero car & finish gantry stay visible on the left-center!

---

## 6. Remaining Optional Polish Backlog (#12, #14, #15, #18–#20)
- **#12 Finish Gate:** Animated vertex-wave cloth shader on the checkered banner + additive glass beacon lens flare sprites.
- **#15 Water Splash VFX:** Trigger multi-sprite foam splash + upward spray when car/debris hits `y <= level.groundY`.
- **#16 Suspension Polish:** Slightly soften landing damper & accentuate nose-dive braking pitch in close-up `CHASE` view.
- **#18 Post-Processing:** Optional subtle bokeh/DoF toggle & SSAO contact toggle in `Settings` (`Ultra` preset).
- **#20 UI Contrast:** Audit mobile (`375px–768px`) bottom button spacing alongside `CAM: CINEMA`, `CLEAR`, and `GO`.
