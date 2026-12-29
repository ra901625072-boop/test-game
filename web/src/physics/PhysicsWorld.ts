import RAPIER from '@dimforge/rapier3d-compat';
import type { SurfaceId } from '../physics/SurfaceMaterials.ts';

export interface ColliderMeta {
  tag: 'static_track' | 'drawn_track' | 'vehicle' | 'crate' | 'drum' | 'barrier' | 'cone' | 'spikes' | 'part' | 'finish';
  surface?: SurfaceId;
  entityId?: string;
}

export class PhysicsWorld {
  public rapier!: typeof RAPIER;
  public world!: RAPIER.World;
  public readonly fixedDt = 1 / 120; // 120 Hz fixed sub-stepping per Doc/02
  private accumulator = 0;
  private colliderMeta = new Map<number, ColliderMeta>();
  public readonly gravity = { x: 0, y: -9.81, z: 0 };

  async init(): Promise<void> {
    await RAPIER.init();
    this.rapier = RAPIER;
    this.world = new RAPIER.World(this.gravity);
    // Increase solver iterations for crisp crate collisions & hard landings
    this.world.timestep = this.fixedDt;
    const params = this.world.integrationParameters;
    params.numSolverIterations = 8;
    params.numAdditionalFrictionIterations = 4;
  }

  setSolverProfile(lean: boolean): void {
    if (!this.world) return;
    const params = this.world.integrationParameters;
    params.numSolverIterations = lean ? 6 : 8;
    params.numAdditionalFrictionIterations = lean ? 2 : 4;
  }

  setGravityScale(scale: number): void {
    this.world.gravity.y = -9.81 * scale;
  }

  registerColliderMeta(collider: RAPIER.Collider, meta: ColliderMeta): void {
    this.colliderMeta.set(collider.handle, meta);
  }

  unregisterColliderMeta(collider: RAPIER.Collider): void {
    this.colliderMeta.delete(collider.handle);
  }

  getColliderMeta(colliderHandle: number): ColliderMeta | undefined {
    return this.colliderMeta.get(colliderHandle);
  }

  /** Step physics with fixed 120 Hz sub-steps. Calls onSubStep before each step for suspension/drive forces. */
  step(frameDt: number, timeScale: number, onSubStep: (dt: number) => void): void {
    const clampedDt = Math.min(frameDt, 0.05) * timeScale;
    this.accumulator += clampedDt;
    let steps = 0;
    const maxSteps = 6;
    while (this.accumulator >= this.fixedDt && steps < maxSteps) {
      onSubStep(this.fixedDt);
      this.world.step();
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === maxSteps) {
      this.accumulator = 0;
    }
  }

  resetAccumulator(): void {
    this.accumulator = 0;
  }

  dispose(): void {
    this.colliderMeta.clear();
    if (this.world) {
      this.world.free();
    }
  }
}
