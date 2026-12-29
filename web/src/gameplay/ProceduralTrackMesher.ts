import * as THREE from 'three';
import type { DrawTool } from '../core/EventBus.ts';
import type { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import { SURFACE_SPECS, toolToSurface } from '../physics/SurfaceMaterials.ts';
import type { AssetLoader } from '../world/AssetLoader.ts';
import { mergeStaticMeshesByMaterial } from '../world/mergeStaticMeshes.ts';
import type RAPIER from '@dimforge/rapier3d-compat';

export interface Vec2 {
  x: number;
  y: number;
}

export interface GeneratedTrack {
  group: THREE.Group;
  collider: RAPIER.Collider | null;
  body: RAPIER.RigidBody | null;
  tool: DrawTool;
  points: Vec2[];
  dispose: () => void;
}

const DECK_WIDTH: Record<DrawTool, number> = {
  ramp: 5.2,
  bridge: 5.4,
  boost: 4.8,
};

const DECK_THICKNESS: Record<DrawTool, number> = {
  ramp: 0.44,
  bridge: 0.50,
  boost: 0.24,
};

/** Helper: places a crisp solid structural steel bar strictly between two 3D points (zero clipping/drift!). */
function addSteelMember(
  parent: THREE.Group,
  a: THREE.Vector3,
  b: THREE.Vector3,
  thicknessX: number,
  thicknessZ: number,
  mat: THREE.Material,
  unitBox: THREE.BufferGeometry,
  castShadow = true,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.08) return;
  const mesh = new THREE.Mesh(unitBox, mat);
  mesh.scale.set(len, thicknessX, thicknessZ);
  mesh.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  // Orient along (dx, dy) in XY plane (all truss members lie cleanly in front/rear truss planes!)
  mesh.rotation.z = Math.atan2(dy, dx);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

/**
 * Generates one seam-free extruded 3D driving ribbon with mitered smooth normals,
 * clean beveled curb rails (no stepped gaps!), an engineered **Warren Under-Deck
 * Steel Truss Arch** matching the user's exact sketch (`/` `\` diagonals + curved
 * bottom steel chord + riveted gusset plates + abutment piers), and a single welded
 * Rapier static trimesh collider so wheel raycasts never snag.
 */
export function buildProceduralTrack(
  tool: DrawTool,
  points: Vec2[],
  physics: PhysicsWorld,
  groundY: number,
  preview = false,
  loader?: AssetLoader,
  sharedPreviewMat?: THREE.Material,
): GeneratedTrack {
  const group = new THREE.Group();
  group.name = preview ? 'DrawnTrackPreview' : `DrawnTrack_${tool}`;

  if (points.length < 2) {
    return { group, collider: null, body: null, tool, points, dispose: () => {} };
  }

  const width = DECK_WIDTH[tool];
  const halfW = width * 0.5;
  const thick = DECK_THICKNESS[tool];
  const curbH = preview ? 0.1 : 0.16;
  const curbW = 0.24;

  // Compute smooth miter-averaged per-point normals in XY plane so edges NEVER step/tear!
  const normals: Vec2[] = [];
  const cumLen: number[] = [0];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    let nx = -ty / len;
    let ny = tx / len;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    normals.push({ x: nx, y: ny });
    if (i > 0) {
      cumLen.push(cumLen[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
  }
  const totalLen = cumLen[cumLen.length - 1] || 1;

  // Main solid slab + smooth continuous curb rails (shared mitered vertices -> ZERO broken corners!)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const colVerts: number[] = [];
  const colIndices: number[] = [];

  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    u0: number,
    u1: number,
    v0: number,
    v1: number,
  ) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const pt = (p: Vec2, n: Vec2, nOff: number, z: number): [number, number, number] => [
    p.x + n.x * nOff,
    p.y + n.y * nOff,
    z,
  ];

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const n0 = normals[i];
    const n1 = normals[i + 1];
    const u0 = cumLen[i] * 0.25;
    const u1 = cumLen[i + 1] * 0.25;

    const tl0 = pt(p0, n0, 0, -halfW);
    const tr0 = pt(p0, n0, 0, halfW);
    const br0 = pt(p0, n0, -thick, halfW);
    const bl0 = pt(p0, n0, -thick, -halfW);

    const tl1 = pt(p1, n1, 0, -halfW);
    const tr1 = pt(p1, n1, 0, halfW);
    const br1 = pt(p1, n1, -thick, halfW);
    const bl1 = pt(p1, n1, -thick, -halfW);

    // Top (+Y), Bottom (-Y), Front (+Z), Rear (-Z) — strict CCW outward winding!
    pushQuad(tl0, tr0, tr1, tl1, u0, u1, 0, 1);
    pushQuad(bl0, bl1, br1, br0, u0, u1, 0, 1);
    pushQuad(tr0, br0, br1, tr1, u0, u1, 0, 0.3);
    pushQuad(tl0, tl1, bl1, bl0, u0, u1, 0, 0.3);

    // Smooth mitered low curb rails keeping wheels & suspension 100% visible!
    if (!preview) {
      for (const side of [-1, 1] as const) {
        const zIn = side * (halfW - curbW);
        const zOut = side * halfW;
        const ctl0 = pt(p0, n0, curbH, zIn);
        const ctr0 = pt(p0, n0, curbH, zOut);
        const ctl1 = pt(p1, n1, curbH, zIn);
        const ctr1 = pt(p1, n1, curbH, zOut);
        const cbl0 = pt(p0, n0, -0.02, zIn);
        const cbr0 = pt(p0, n0, -0.02, zOut);
        const cbl1 = pt(p1, n1, -0.02, zIn);
        const cbr1 = pt(p1, n1, -0.02, zOut);

        if (side > 0) {
          pushQuad(ctl0, ctr0, ctr1, ctl1, u0, u1, 0, 0.16);
          pushQuad(ctr0, cbr0, cbr1, ctr1, u0, u1, 0, 0.16);
          pushQuad(ctl0, ctl1, cbl1, cbl0, u0, u1, 0, 0.16);
        } else {
          pushQuad(ctr0, ctl0, ctl1, ctr1, u0, u1, 0, 0.16);
          pushQuad(ctr0, ctr1, cbr1, cbr0, u0, u1, 0, 0.16);
          pushQuad(ctl0, cbl0, cbl1, ctl1, u0, u1, 0, 0.16);
        }
      }
    }

    // Continuous welded top (+Y) + bottom (-Y) collider ribbon (strict CCW outward normals!)
    const base = colVerts.length / 3;
    colVerts.push(...tl0, ...tl1, ...tr1, ...tr0, ...bl0, ...bl1, ...br1, ...br0);
    colIndices.push(base, base + 3, base + 2, base, base + 2, base + 1);
    colIndices.push(base + 4, base + 5, base + 6, base + 4, base + 6, base + 7);
  }

  // Smooth end caps (CCW outward: start faces -X, end faces +X)
  const capStart = points[0];
  const nStart = normals[0];
  const capEnd = points[points.length - 1];
  const nEnd = normals[points.length - 1];
  pushQuad(
    [capStart.x, capStart.y, -halfW],
    [capStart.x - nStart.x * thick, capStart.y - nStart.y * thick, -halfW],
    [capStart.x - nStart.x * thick, capStart.y - nStart.y * thick, halfW],
    [capStart.x, capStart.y, halfW],
    0, 1, 0, 1,
  );
  pushQuad(
    [capEnd.x, capEnd.y, halfW],
    [capEnd.x - nEnd.x * thick, capEnd.y - nEnd.y * thick, halfW],
    [capEnd.x - nEnd.x * thick, capEnd.y - nEnd.y * thick, -halfW],
    [capEnd.x, capEnd.y, -halfW],
    0, 1, 0, 1,
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const surfaceId = toolToSurface(tool);
  const spec = SURFACE_SPECS[surfaceId];
  const disposables: Array<{ dispose: () => void }> = [geo];

  let mat: THREE.Material;
  let ownsMat = true;
  if (preview) {
    if (sharedPreviewMat) {
      mat = sharedPreviewMat;
      ownsMat = false;
    } else {
      mat = new THREE.MeshBasicMaterial({
        color: 0x22f2e2,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    }
  } else if (loader) {
    const map = loader.loadTexture(
      tool === 'boost'
        ? './assets/textures/pbr/T_BoostStrip_Albedo.png'
        : tool === 'bridge'
          ? './assets/textures/hyper/T_RustSteel_Albedo.png'
          : './assets/textures/hyper/T_RoadDeck_Hyper_Albedo.png',
      true,
      1,
    );
    const normalMap = loader.loadTexture(
      tool === 'boost'
        ? './assets/textures/pbr/T_BoostStrip_Normal.png'
        : tool === 'bridge'
          ? './assets/textures/hyper/T_RustSteel_Normal.png'
          : './assets/textures/hyper/T_RoadDeck_Hyper_Normal.png',
      false,
      1,
    );
    const emissiveMap = tool === 'boost'
      ? loader.loadTexture('./assets/textures/pbr/T_BoostStrip_Emission.png', true, 1)
      : undefined;
    const deckOrm = tool === 'boost'
      ? undefined
      : loader.loadORM(
          tool === 'bridge'
            ? './assets/textures/hyper/T_RustSteel_ORM.webp'
            : './assets/textures/hyper/T_RoadDeck_Hyper_ORM.webp',
          1,
        );
    mat = new THREE.MeshStandardMaterial({
      color: tool === 'boost' ? 0xffffff : tool === 'bridge' ? 0x808990 : 0x7a7e7c,
      map,
      normalMap,
      normalScale: new THREE.Vector2(1.65, 1.65),
      ...(deckOrm ? { aoMap: deckOrm, aoMapIntensity: 0.65, roughnessMap: deckOrm } : {}),
      ...(deckOrm && tool === 'bridge' ? { metalnessMap: deckOrm } : {}),
      ...(emissiveMap ? { emissiveMap } : {}),
      roughness: deckOrm ? 1.0 : tool === 'boost' ? 0.24 : tool === 'bridge' ? 0.30 : 0.34,
      metalness: tool === 'bridge' ? 0.88 : tool === 'boost' ? 0.65 : 0.24,
      envMapIntensity: 1.75,
      emissive: tool === 'boost' ? new THREE.Color(0x1fd8f5) : new THREE.Color(0x000000),
      emissiveIntensity: tool === 'boost' ? 1.35 : 0,
    });
    // Wet puddle gloss, rust edge wear & damp moss streaking on player-drawn ramps/bridges!
    if (tool !== 'boost') {
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
varying vec3 vBrWp;
varying vec3 vBrWn;`)
          .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vBrWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
vBrWn = normalize(mat3(modelMatrix) * objectNormal);`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
varying vec3 vBrWp;
varying vec3 vBrWn;
float brHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float brNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(brHash(i), brHash(i+vec2(1,0)), f.x), mix(brHash(i+vec2(0,1)), brHash(i+vec2(1,1)), f.x), f.y);
}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
{
  float puddle = smoothstep(0.45, 0.72, brNoise(vBrWp.xz * 0.45 + vec2(1.3, 4.1)));
  float rust = smoothstep(0.50, 0.85, brNoise(vec2(vBrWp.x * 1.4, vBrWp.y * 0.9 + vBrWp.z * 1.2)));
  float edge = smoothstep(1.9, 2.55, abs(vBrWp.z));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.16, 0.08), rust * (0.28 + edge * 0.35));
  diffuseColor.rgb *= mix(1.0, 0.70, puddle * smoothstep(0.5, 0.9, vBrWn.y));
}`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  float puddleR = smoothstep(0.45, 0.72, brNoise(vBrWp.xz * 0.45 + vec2(1.3, 4.1)));
  roughnessFactor = mix(roughnessFactor, 0.07, puddleR * smoothstep(0.5, 0.9, vBrWn.y));
}`);
      };
      mat.customProgramCacheKey = () => `drawn_bridge_wet_${tool}`;
    }
  } else {
    mat = new THREE.MeshStandardMaterial({
      color: spec.colorHex,
      roughness: tool === 'boost' ? 0.28 : 0.72,
      metalness: tool === 'bridge' ? 0.55 : tool === 'boost' ? 0.65 : 0.15,
      emissive: tool === 'boost' ? new THREE.Color(0x0ab4cf) : new THREE.Color(0x000000),
      emissiveIntensity: tool === 'boost' ? 0.85 : 0,
    });
  }
  if (ownsMat) disposables.push(mat);

  const deckMesh = new THREE.Mesh(geo, mat);
  deckMesh.castShadow = !preview;
  deckMesh.receiveShadow = !preview;
  group.add(deckMesh);

  // ============================================================================
  // ENGINEERED UNDER-DECK WARREN STEEL TRUSS ARCH (Matches User's Sketch!)
  // ============================================================================
  if (!preview && tool !== 'boost') {
    const steelTex = loader?.loadTexture('./assets/textures/hyper/T_RustSteel_Albedo.png', true, 1);
    const steelNorm = loader?.loadTexture('./assets/textures/hyper/T_RustSteel_Normal.png', false, 1);
    const steelOrm = loader?.loadORM('./assets/textures/hyper/T_RustSteel_ORM.webp', 1);
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x6c5646,
      map: steelTex ?? undefined,
      normalMap: steelNorm ?? undefined,
      normalScale: new THREE.Vector2(1.7, 1.7),
      aoMap: steelOrm ?? undefined,
      aoMapIntensity: 0.65,
      roughnessMap: steelOrm ?? undefined,
      metalnessMap: steelOrm ?? undefined,
      roughness: steelOrm ? 1.0 : 0.48,
      metalness: steelOrm ? 0.90 : 0.58,
      envMapIntensity: 1.4,
    });
    steelMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
varying vec3 vTrWp;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vTrWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vTrWp;
float trsH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float trsN(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(trsH(i), trsH(i+vec2(1,0)), f.x), mix(trsH(i+vec2(0,1)), trsH(i+vec2(1,1)), f.x), f.y);
}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  float rust = smoothstep(0.42, 0.80, trsN(vec2(vTrWp.x * 2.8 + vTrWp.z * 1.4, vTrWp.y * 0.6)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.19, 0.08), rust * 0.52);
}`);
    };
    steelMat.customProgramCacheKey = () => 'drawn_truss_steel_rust_v1';
    const gussetMat = new THREE.MeshStandardMaterial({
      color: 0x3b4248,
      roughness: 0.44,
      metalness: 0.82,
    });
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const gussetGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.20, 6);
    gussetGeo.rotateX(Math.PI / 2);
    disposables.push(steelMat, gussetMat, unitBox, gussetGeo);

    // Sample uniform top-deck chord stations for clean symmetrical Warren triangles (/\/\/\/\)
    const bayCount = Math.max(4, Math.min(8, Math.round(totalLen / 2.2)));
    const topPts: Vec2[] = [];
    const botPts: Vec2[] = [];

    // Smooth curved arch depth profile matching the user's sketch:
    // Deepest anchored legs at left/right abutments, rising gracefully at mid-span!
    const isShortCantilever = totalLen < 8.5;
    for (let i = 0; i <= bayCount; i++) {
      const t = i / bayCount;
      const targetLen = t * totalLen;
      let seg = 0;
      while (seg < cumLen.length - 2 && cumLen[seg + 1] < targetLen) seg++;
      const sLen = cumLen[seg + 1] - cumLen[seg] || 1;
      const localT = Math.max(0, Math.min(1, (targetLen - cumLen[seg]) / sLen));
      const tx = THREE.MathUtils.lerp(points[seg].x, points[seg + 1].x, localT);
      const ty = THREE.MathUtils.lerp(points[seg].y, points[seg + 1].y, localT);
      const topY = ty - thick * 1.15;
      topPts.push({ x: tx, y: topY });

      // Arch belly curve: deep at abutments (2.5m), graceful shallow crown at mid-span (0.85m)!
      const archCurve = Math.sin(t * Math.PI);
      const depth = isShortCantilever
        ? THREE.MathUtils.lerp(2.3, 0.55, t)
        : THREE.MathUtils.lerp(2.6, 0.95, archCurve);
      botPts.push({ x: tx, y: Math.max(groundY + 0.6, topY - depth) });
    }

    // Build identical truss planes on BOTH camera side (+Z) and far side (-Z)!
    const trussZList = [-halfW + 0.24, halfW - 0.24];
    for (const tz of trussZList) {
      for (let i = 0; i <= bayCount; i++) {
        const tp = new THREE.Vector3(topPts[i].x, topPts[i].y, tz);
        const bp = new THREE.Vector3(botPts[i].x, botPts[i].y, tz);

        // Riveted steel gusset plate at top chord joint
        const gt = new THREE.Mesh(gussetGeo, gussetMat);
        gt.position.copy(tp);
        group.add(gt);

        // Thicker reinforced end vertical abutment stanchions + heavy lower chord joints
        if (i === 0 || i === bayCount) {
          addSteelMember(group, tp, bp, 0.40, 0.36, steelMat, unitBox);
        }

        if (i < bayCount) {
          const tpNext = new THREE.Vector3(topPts[i + 1].x, topPts[i + 1].y, tz);
          const bpNext = new THREE.Vector3(botPts[i + 1].x, botPts[i + 1].y, tz);
          // Beefier curved BOTTOM arch steel chord
          addSteelMember(group, bp, bpNext, 0.32, 0.30, steelMat, unitBox);
          // Thicker alternating Warren diagonal web struts (/\/\/\)
          if (i % 2 === 0) {
            addSteelMember(group, bp, tpNext, 0.24, 0.22, steelMat, unitBox);
          } else {
            addSteelMember(group, tp, bpNext, 0.24, 0.22, steelMat, unitBox);
          }
          // Gusset plate at bottom chord node
          const gb = new THREE.Mesh(gussetGeo, gussetMat);
          gb.position.copy(bp);
          gb.scale.setScalar(0.92);
          group.add(gb);
        }
      }
    }

    // Subtle transverse steel cross-beams connecting front & rear bottom chord nodes
    for (let i = 0; i <= bayCount; i += 2) {
      const cross = new THREE.Mesh(unitBox, gussetMat);
      cross.scale.set(0.18, 0.18, width - 0.52);
      cross.position.set(botPts[i].x, botPts[i].y, 0);
      group.add(cross);
    }

    // Clean bolted steel upper side rail plates (replaces scattered tiny yellow dots!)
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xc88d22,
      roughness: 0.48,
      metalness: 0.42,
    });
    disposables.push(trimMat);
    for (let i = 0; i < points.length - 1; i += 2) {
      const a = points[i];
      const b = points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const nx = (normals[i].x + normals[i + 1].x) * 0.5;
      const ny = (normals[i].y + normals[i + 1].y) * 0.5;
      const nLen = Math.hypot(nx, ny) || 1;
      for (const zSide of [-halfW - 0.035, halfW + 0.035]) {
        const plate = new THREE.Mesh(unitBox, trimMat);
        plate.scale.set(Math.min(0.45, len * 0.6), 0.12, 0.05);
        plate.position.set(
          (a.x + b.x) * 0.5 - (nx / nLen) * thick * 0.52,
          (a.y + b.y) * 0.5 - (ny / nLen) * thick * 0.52,
          zSide,
        );
        plate.rotation.z = ang;
        group.add(plate);
      }
    }
  } else if (!preview && tool === 'boost') {
    const chevMat = new THREE.MeshStandardMaterial({
      color: 0x22f2e2,
      emissive: new THREE.Color(0x22f2e2),
      emissiveIntensity: 1.5,
    });
    const chevGeo = new THREE.BoxGeometry(0.55, 0.06, width * 0.65);
    disposables.push(chevMat, chevGeo);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const chev = new THREE.Mesh(chevGeo, chevMat);
      chev.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 0.05, 0);
      chev.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
      group.add(chev);
    }
  }

  // Merge all non-preview truss bars, gussets, cross-beams & side plates by material!
  // Slashes 1 drawn bridge from ~80 draw calls down to 4 draw calls (~240+ saved across mirror passes!).
  if (!preview) {
    mergeStaticMeshesByMaterial(group, undefined, false);
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name.startsWith('Merged_')) {
        disposables.push(o.geometry);
      }
    });
  }

  let body: RAPIER.RigidBody | null = null;
  let collider: RAPIER.Collider | null = null;
  if (!preview && colVerts.length >= 9 && colIndices.length >= 3) {
    const rbDesc = physics.rapier.RigidBodyDesc.fixed();
    body = physics.world.createRigidBody(rbDesc);
    const colDesc = physics.rapier.ColliderDesc.trimesh(
      new Float32Array(colVerts),
      new Uint32Array(colIndices),
    )
      .setFriction(spec.dynamicFriction)
      .setRestitution(spec.restitution);
    collider = physics.world.createCollider(colDesc, body);
    physics.registerColliderMeta(collider, { tag: 'drawn_track', surface: surfaceId });
  }

  return {
    group,
    body,
    collider,
    tool,
    points,
    dispose: () => {
      if (collider) physics.unregisterColliderMeta(collider);
      if (body) physics.world.removeRigidBody(body);
      for (const d of disposables) d.dispose();
    },
  };
}
