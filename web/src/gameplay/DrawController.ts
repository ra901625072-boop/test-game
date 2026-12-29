import * as THREE from 'three';
import type { DrawTool, DrawValidationState, EventBus } from '../core/EventBus.ts';
import type { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import type { AnchorDef, LevelDefinition } from '../world/levels/types.ts';
import type { AssetLoader } from '../world/AssetLoader.ts';
import { buildProceduralTrack, type GeneratedTrack, type Vec2 } from './ProceduralTrackMesher.ts';

const MAX_SLOPE_DEG: Record<DrawTool, number> = {
  ramp: 52,
  bridge: 45,
  boost: 50,
};

const MIN_LENGTH = 2.5;
const SAMPLE_DIST = 0.5;
const RESAMPLE_SPACING = 1.25;

function polylineLength(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

function chaikinSmooth(pts: Vec2[]): Vec2[] {
  if (pts.length < 3) return pts.slice();
  const out: Vec2[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    if (i > 0) out.push({ x: 0.75 * p.x + 0.25 * q.x, y: 0.75 * p.y + 0.25 * q.y });
    if (i < pts.length - 2) out.push({ x: 0.25 * p.x + 0.75 * q.x, y: 0.25 * p.y + 0.75 * q.y });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function perpendicularDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpSimplify(pts: Vec2[], eps: number): Vec2[] {
  if (pts.length <= 2) return pts.slice();
  let maxDist = 0;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpendicularDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > eps) {
    const left = rdpSimplify(pts.slice(0, index + 1), eps);
    const right = rdpSimplify(pts.slice(index), eps);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[pts.length - 1]];
}

function resampleUniform(pts: Vec2[], spacing: number): Vec2[] {
  const total = polylineLength(pts);
  if (total < 0.01 || pts.length < 2) return pts.slice();
  const count = Math.max(2, Math.round(total / spacing));
  const step = total / count;
  const out: Vec2[] = [pts[0]];
  let segIdx = 0;
  let segStart = 0;

  for (let s = 1; s < count; s++) {
    const target = s * step;
    while (segIdx < pts.length - 2) {
      const segLen = Math.hypot(
        pts[segIdx + 1].x - pts[segIdx].x,
        pts[segIdx + 1].y - pts[segIdx].y,
      );
      if (segStart + segLen >= target) break;
      segStart += segLen;
      segIdx++;
    }
    const a = pts[segIdx];
    const b = pts[segIdx + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const t = Math.max(0, Math.min(1, (target - segStart) / segLen));
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export class DrawController {
  private readonly planeZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNDC = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();

  private enabled = false;
  private anchorsAllowed = true;
  private drawing = false;
  public onBeforePointerDown: (() => boolean) | null = null;
  private activeTool: DrawTool = 'ramp';
  private level: LevelDefinition | null = null;
  private rawPoints: Vec2[] = [];
  private finalPoints: Vec2[] = [];
  private previewTrack: GeneratedTrack | null = null;
  private previewDirty = false;
  private readonly sharedPreviewMat = new THREE.MeshBasicMaterial({
    color: 0x22f2e2,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private builtTrack: GeneratedTrack | null = null;
  private anchorMeshes: THREE.Group[] = [];
  private trackParent: THREE.Group;
  private validation: DrawValidationState = {
    valid: false,
    reason: '',
    lengthMeters: 0,
    budgetMeters: 20,
    hasStroke: false,
  };
  private animTime = 0;

  private boundDown: (e: PointerEvent) => void;
  private boundMove: (e: PointerEvent) => void;
  private boundUp: (e: PointerEvent) => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
    private readonly bus: EventBus,
    private readonly loader?: AssetLoader,
  ) {
    this.trackParent = new THREE.Group();
    this.trackParent.name = 'DrawnTrackRoot';
    this.scene.add(this.trackParent);

    this.boundDown = (e) => this.onPointerDown(e);
    this.boundMove = (e) => this.onPointerMove(e);
    this.boundUp = () => this.onPointerUp();

    this.canvas.addEventListener('pointerdown', this.boundDown);
    window.addEventListener('pointermove', this.boundMove);
    window.addEventListener('pointerup', this.boundUp);
    window.addEventListener('pointercancel', this.boundUp);
  }

  setLevel(level: LevelDefinition): void {
    this.clearAll();
    this.level = level;
    this.activeTool = level.allowedTools[0] ?? 'ramp';
    this.bus.emit('toolChange', this.activeTool);
    this.rebuildAnchorVisuals();
    this.emitValidation({
      valid: false,
      reason: '',
      lengthMeters: 0,
      budgetMeters: level.inkBudgetMeters,
      hasStroke: false,
    });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.drawing = false;
    for (const g of this.anchorMeshes) g.visible = enabled && this.anchorsAllowed;
  }

  setAnchorsVisible(visible: boolean): void {
    this.anchorsAllowed = visible;
    for (const g of this.anchorMeshes) g.visible = this.enabled && visible;
  }

  setTool(tool: DrawTool): void {
    if (!this.level?.allowedTools.includes(tool)) return;
    this.activeTool = tool;
    this.bus.emit('toolChange', tool);
    if (this.finalPoints.length >= 2) {
      this.finalizeStroke(this.finalPoints);
    }
  }

  getTool(): DrawTool {
    return this.activeTool;
  }

  getValidation(): DrawValidationState {
    return this.validation;
  }

  hasBuiltTrack(): boolean {
    return this.builtTrack !== null && this.validation.valid;
  }

  isDrawingActive(): boolean {
    return this.drawing;
  }

  /** Programmatic stroke helper (used for onboarding tests or preset hints). */
  applyStrokePoints(points: Vec2[], tool?: DrawTool): DrawValidationState {
    if (!this.level) return this.validation;
    if (tool) this.activeTool = tool;
    this.rawPoints = points.slice();
    this.finalizeStroke(points);
    return this.validation;
  }

  clearAll(): void {
    this.drawing = false;
    this.rawPoints = [];
    this.finalPoints = [];
    this.disposePreview();
    this.disposeBuilt();
    this.clearAnchorVisuals();
    if (this.level) {
      this.emitValidation({
        valid: false,
        reason: '',
        lengthMeters: 0,
        budgetMeters: this.level.inkBudgetMeters,
        hasStroke: false,
      });
    }
  }

  clearStroke(): void {
    this.drawing = false;
    this.rawPoints = [];
    this.finalPoints = [];
    this.disposePreview();
    this.disposeBuilt();
    if (this.level) {
      this.emitValidation({
        valid: false,
        reason: '',
        lengthMeters: 0,
        budgetMeters: this.level.inkBudgetMeters,
        hasStroke: false,
      });
    }
  }

  update(dt: number): void {
    this.animTime += dt;
    if (this.previewDirty) {
      this.previewDirty = false;
      this.rebuildPreviewNow();
    }
    const pulse = 1 + Math.sin(this.animTime * 4.2) * 0.12;
    for (const g of this.anchorMeshes) {
      if (!g.visible) continue;
      const ring = g.getObjectByName('AnchorRing');
      if (ring) {
        ring.scale.setScalar(pulse);
      }
    }
  }

  private rebuildAnchorVisuals(): void {
    this.clearAnchorVisuals();
    if (!this.level) return;

    const ringGeo = new THREE.TorusGeometry(0.95, 0.12, 12, 32);
    const innerGeo = new THREE.RingGeometry(0.35, 0.55, 24);
    for (const anchor of this.level.anchors) {
      const group = new THREE.Group();
      group.position.set(anchor.x, anchor.y, 0.05);
      const isEnd = anchor.role === 'bridgeB' || anchor.role === 'end';
      const color = isEnd ? 0xffbe26 : 0x22f2e2;
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: new THREE.Color(color),
        emissiveIntensity: 1.5,
        roughness: 0.2,
        metalness: 0.1,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.name = 'AnchorRing';
      const inner = new THREE.Mesh(innerGeo, mat);
      group.add(ring, inner);
      // Place slightly in front of track depth too for readability
      this.scene.add(group);
      this.anchorMeshes.push(group);
    }
  }

  private clearAnchorVisuals(): void {
    for (const g of this.anchorMeshes) {
      g.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (obj.material instanceof THREE.Material) obj.material.dispose();
        }
      });
      this.scene.remove(g);
    }
    this.anchorMeshes = [];
  }

  private projectPointer(e: PointerEvent): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.planeZ, this.hitPoint);
    if (!hit || !this.level) return null;
    const b = this.level.drawBounds;
    return {
      x: Math.max(b.minX, Math.min(b.maxX, hit.x)),
      y: Math.max(b.minY, Math.min(b.maxY, hit.y)),
    };
  }

  private findNearestAnchor(pt: Vec2, roles: AnchorDef['role'][]): AnchorDef | null {
    if (!this.level) return null;
    let best: AnchorDef | null = null;
    let bestDist = Infinity;
    for (const a of this.level.anchors) {
      if (!roles.includes(a.role)) continue;
      const r = a.snapRadius ?? 2.6;
      const d = Math.hypot(pt.x - a.x, pt.y - a.y);
      if (d <= r && d < bestDist) {
        best = a;
        bestDist = d;
      }
    }
    return best;
  }

  private normalizeDirection(pts: Vec2[]): Vec2[] {
    if (pts.length >= 2 && pts[pts.length - 1].x < pts[0].x) {
      return pts.slice().reverse();
    }
    return pts;
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.onBeforePointerDown && this.onBeforePointerDown()) return;
    if (!this.enabled || !this.level || e.button !== 0) return;
    const pt = this.projectPointer(e);
    if (!pt) return;

    // Allow starting from ANY anchor (either side!) OR freely anywhere inside draw bounds
    const anchor = this.findNearestAnchor(pt, ['start', 'bridgeA', 'bridgeB', 'end', 'any']);
    const startPt = anchor ? { x: anchor.x, y: anchor.y } : pt;

    this.disposeBuilt();
    this.disposePreview();
    this.drawing = true;
    this.rawPoints = [startPt];
    this.canvas.setPointerCapture?.(e.pointerId);
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.enabled || !this.drawing || !this.level) return;
    const pt = this.projectPointer(e);
    if (!pt) return;

    const last = this.rawPoints[this.rawPoints.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < SAMPLE_DIST) return;

    // Allow drawing freely in ANY direction (left-to-right OR right-to-left!)
    const prospectiveLen = polylineLength(this.rawPoints) + Math.hypot(pt.x - last.x, pt.y - last.y);
    if (prospectiveLen > this.level.inkBudgetMeters) {
      const remain = this.level.inkBudgetMeters - polylineLength(this.rawPoints);
      if (remain <= 0.1) return;
      const d = Math.hypot(pt.x - last.x, pt.y - last.y) || 1;
      this.rawPoints.push({
        x: last.x + ((pt.x - last.x) / d) * remain,
        y: last.y + ((pt.y - last.y) / d) * remain,
      });
    } else {
      this.rawPoints.push(pt);
    }

    this.previewDirty = true;
  }

  private onPointerUp(): void {
    if (!this.drawing) return;
    this.drawing = false;
    this.previewDirty = false;
    this.finalizeStroke(this.rawPoints);
  }

  private validatePoints(pts: Vec2[]): DrawValidationState {
    if (!this.level) {
      return { valid: false, reason: 'NO_ANCHOR', lengthMeters: 0, budgetMeters: 20, hasStroke: false };
    }
    const budget = this.level.inkBudgetMeters;
    const len = polylineLength(pts);
    if (pts.length < 2 || len < MIN_LENGTH) {
      return { valid: false, reason: 'TOO_SHORT', lengthMeters: len, budgetMeters: budget, hasStroke: pts.length >= 2 };
    }
    if (len > budget + 0.35) {
      return { valid: false, reason: 'OVER_BUDGET', lengthMeters: len, budgetMeters: budget, hasStroke: true };
    }

    const maxSlope = MAX_SLOPE_DEG[this.activeTool];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      if (pts[i].y < this.level.killY + 1.5) {
        return { valid: false, reason: 'BELOW_FLOOR', lengthMeters: len, budgetMeters: budget, hasStroke: true };
      }
      if (dy > 0.05) {
        const slopeDeg = (Math.atan2(dy, Math.max(0.05, Math.abs(dx))) * 180) / Math.PI;
        if (slopeDeg > maxSlope) {
          return { valid: false, reason: 'TOO_STEEP', lengthMeters: len, budgetMeters: budget, hasStroke: true };
        }
      }
    }

    // Free bridge placement allowed from any side (snaps nicely when near anchors!)
    return { valid: true, reason: '', lengthMeters: len, budgetMeters: budget, hasStroke: true };
  }

  private rebuildPreviewNow(): void {
    if (!this.level || this.rawPoints.length < 2) return;
    const ordered = this.normalizeDirection(this.rawPoints);
    const smoothed = resampleUniform(rdpSimplify(chaikinSmooth(ordered), 0.16), RESAMPLE_SPACING);
    const val = this.validatePoints(smoothed);
    this.disposePreview();
    const color = val.valid
      ? val.lengthMeters > val.budgetMeters * 0.85
        ? 0xf59e0b
        : 0x22f2e2
      : 0xef4444;
    this.sharedPreviewMat.color.setHex(color);
    this.previewTrack = buildProceduralTrack(
      this.activeTool,
      smoothed,
      this.physics,
      this.level.groundY,
      true,
      this.loader,
      this.sharedPreviewMat,
    );
    this.trackParent.add(this.previewTrack.group);
    this.emitValidation(val);
  }

  private finalizeStroke(raw: Vec2[]): void {
    if (!this.level || raw.length < 2) return;
    const working = raw.slice();

    // Magnetically snap start & end if near any anchor on either side!
    const snapRoles: AnchorDef['role'][] = ['start', 'bridgeA', 'bridgeB', 'end', 'any'];
    const startSnap = this.findNearestAnchor(working[0], snapRoles);
    if (startSnap) working[0] = { x: startSnap.x, y: startSnap.y };
    const endSnap = this.findNearestAnchor(working[working.length - 1], snapRoles);
    if (endSnap) working[working.length - 1] = { x: endSnap.x, y: endSnap.y };

    // Automatically orient left-to-right (+X) so drawing from either side builds cleanly!
    const ordered = this.normalizeDirection(working);
    const smoothed = resampleUniform(rdpSimplify(chaikinSmooth(ordered), 0.16), RESAMPLE_SPACING);
    const val = this.validatePoints(smoothed);
    this.disposePreview();
    this.disposeBuilt();
    this.finalPoints = smoothed;

    if (val.valid) {
      this.builtTrack = buildProceduralTrack(this.activeTool, smoothed, this.physics, this.level.groundY, false, this.loader);
      this.trackParent.add(this.builtTrack.group);
    } else {
      // Keep red translucent preview so player immediately sees what failed (shared material!)
      this.sharedPreviewMat.color.setHex(0xef4444);
      this.previewTrack = buildProceduralTrack(
        this.activeTool,
        smoothed,
        this.physics,
        this.level.groundY,
        true,
        this.loader,
        this.sharedPreviewMat,
      );
      this.trackParent.add(this.previewTrack.group);
      if (val.reason === 'TOO_STEEP') this.bus.emit('toast', 'TOO STEEP — LOWER THE ANGLE');
    }

    this.emitValidation(val);
  }

  private emitValidation(v: DrawValidationState): void {
    this.validation = v;
    this.bus.emit('validationChange', v);
  }

  private disposePreview(): void {
    if (this.previewTrack) {
      this.trackParent.remove(this.previewTrack.group);
      this.previewTrack.dispose();
      this.previewTrack = null;
    }
  }

  private disposeBuilt(): void {
    if (this.builtTrack) {
      this.trackParent.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.builtTrack = null;
    }
  }

  dispose(): void {
    this.clearAll();
    this.sharedPreviewMat.dispose();
    this.canvas.removeEventListener('pointerdown', this.boundDown);
    window.removeEventListener('pointermove', this.boundMove);
    window.removeEventListener('pointerup', this.boundUp);
    window.removeEventListener('pointercancel', this.boundUp);
    this.scene.remove(this.trackParent);
  }
}
