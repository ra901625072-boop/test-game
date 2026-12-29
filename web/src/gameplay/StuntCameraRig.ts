import * as THREE from 'three';
import type { GamePhase } from '../core/EventBus.ts';
import type { LevelDefinition } from '../world/levels/types.ts';

export type CameraMode = 'cinema' | 'chase' | 'side';

export interface CameraUpdateContext {
  carPos: THREE.Vector3;
  carVel: THREE.Vector3;
  speedMps: number;
  grounded: number;
  boostActive: boolean;
  isDrawing: boolean;
  cleared: boolean;
  entryCarX?: number;
  entryCarY?: number;
  entryStage?: 'drive' | 'hold' | 'zoom' | 'done';
  entryProgress?: number; // 0..1 within active stage
}

/**
 * Hollywood / Forza Horizon-grade Cinematic Camera Director:
 *  - Sweeping establishing drone fly-in on level load (skips immediately on click/drag)
 *  - Gentle living handheld breathe during Draw (paused cleanly while dragging ink!)
 *  - 5-stage Active Run choreography: Launch Squat -> Slope Dutch Roll -> Apex Wide Orbit &
 *    subtle bullet-time hang-time -> Landing Suspension Dip -> Victory/Crash Hero Crane Orbit
 *  - Auto anamorphic cinema letterbox signal for Intro, Apex Air & Result moments
 *  - Switchable live Camera Modes: CINEMA (default), CHASE, SIDE (press V)
 */
export class StuntCameraRig {
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private desiredFov = 50;
  private desiredRoll = 0;
  private currentRoll = 0;

  private shakeMag = 0;
  private hitStopTimer = 0;
  private landingDip = 0;
  private landingDipVel = 0;
  private prevGrounded = 4;
  private airTime = 0;
  private runElapsed = 0;
  private introTimer = 0;
  private introDuration = 2.6;
  private introActive = false;
  private entryCinemaActive = false;
  private readonly zoomStartPos = new THREE.Vector3();
  private readonly zoomStartLook = new THREE.Vector3();
  private readonly tmpEndPos = new THREE.Vector3();
  private readonly tmpEndLook = new THREE.Vector3();
  private zoomStartFov = 37;
  private zoomStartRoll = -0.012;
  private zoomSnapshotTaken = false;

  private phase: GamePhase = 'draw';
  private mode: CameraMode = 'cinema';
  private level: LevelDefinition | null = null;
  private time = 0;
  private cinemaLetterbox = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  cycleMode(): CameraMode {
    const order: CameraMode[] = ['cinema', 'chase', 'side'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.mode;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  private getDrawFraming(): { posX: number; posY: number; posZ: number; lookX: number; lookY: number; lookZ: number; fov: number } {
    if (!this.level) {
      return { posX: 4, posY: 7.5, posZ: 44, lookX: 4, lookY: 3.4, lookZ: 0, fov: 36 };
    }
    const midX = (this.level.spawn.x + this.level.finishX) * 0.5;
    const span = this.level.finishX - this.level.spawn.x;
    let minDeckY = Math.min(this.level.spawn.y - 1.5, this.level.finishY);
    let maxDeckY = Math.max(this.level.spawn.y + 1.2, this.level.finishY + 5.5);
    for (const d of this.level.decks) {
      if (d.id === 'spike_pit') continue;
      minDeckY = Math.min(minDeckY, d.y1, d.y2);
      maxDeckY = Math.max(maxDeckY, d.y1 + 2.0, d.y2 + 2.0);
    }
    const deckMidY = (minDeckY + maxDeckY) * 0.5;
    const vertSpan = Math.max(7.5, maxDeckY - minDeckY);
    const isPortrait = this.camera.aspect < 0.9;
    // Widen portrait FOV gently (36 -> 46 deg) so draw distance stays grounded (~62-84m instead of 112-161m)
    // and perspective matches the painted horizon focal length cleanly across desktop, ultrawide & mobile!
    const fov = isPortrait ? 46 : 36;
    const baseDist = Math.min(60, Math.max(44, Math.max((span + 12) * 0.84, vertSpan * 3.8)));
    const aspectScale = isPortrait
      ? (1.72 / Math.max(0.42, this.camera.aspect)) * (Math.tan(THREE.MathUtils.degToRad(36 * 0.5)) / Math.tan(THREE.MathUtils.degToRad(fov * 0.5)))
      : Math.max(1.0, 1.72 / Math.max(0.55, this.camera.aspect));
    const drawZ = Math.min(115, baseDist * aspectScale);
    return {
      posX: midX,
      posY: deckMidY + (isPortrait ? 4.2 : 3.4),
      posZ: drawZ,
      lookX: midX,
      lookY: deckMidY - (isPortrait ? 0.2 : 0.55),
      lookZ: 0,
      fov,
    };
  }

  skipIntro(snapToDraw = true): void {
    const wasActive = this.introActive || this.entryCinemaActive;
    this.introActive = false;
    this.entryCinemaActive = false;
    this.zoomSnapshotTaken = false;
    this.cinemaLetterbox = 0;
    if (snapToDraw && wasActive && this.phase === 'draw' && this.level) {
      // Instant crisp snap to exact Draw framing — zero sluggish 35m lerp fly-back on skip!
      const f = this.getDrawFraming();
      this.camera.position.set(f.posX, f.posY, f.posZ);
      this.currentLook.set(f.lookX, f.lookY, f.lookZ);
      this.desiredPos.set(f.posX, f.posY, f.posZ);
      this.desiredLook.set(f.lookX, f.lookY, f.lookZ);
      this.camera.fov = f.fov;
      this.desiredFov = f.fov;
      this.currentRoll = 0;
      this.desiredRoll = 0;
      this.landingDip = 0;
      this.landingDipVel = 0;
      this.shakeMag = 0;
      this.camera.lookAt(this.currentLook);
      this.camera.updateProjectionMatrix();
    }
  }

  isIntroActive(): boolean {
    return this.introActive || this.entryCinemaActive;
  }

  /** Trigger a subtle tactile brake-stop camera punch when the entering car halts! */
  triggerBrakeSettle(): void {
    this.landingDipVel -= 1.25;
    this.shakeMag = Math.max(this.shakeMag, 0.16);
  }

  /** Snap initial cinematic close-up camera right onto the arriving car at frame 0! */
  startEntryCamera(startCarX: number, startCarY: number): void {
    this.introActive = true;
    this.entryCinemaActive = true;
    this.zoomSnapshotTaken = false;
    this.introTimer = 0;
    this.cinemaLetterbox = 1.0;
    this.landingDip = 0;
    this.landingDipVel = 0;
    this.shakeMag = 0;
    this.currentRoll = -0.028;
    this.desiredRoll = -0.028;
    this.camera.position.set(startCarX + 5.6, startCarY + 0.96, 8.5);
    this.currentLook.set(startCarX + 0.85, startCarY + 0.28, -0.3);
    this.camera.fov = 36;
    this.desiredFov = 36;
    this.camera.lookAt(this.currentLook);
    this.camera.rotation.z += this.currentRoll;
    this.camera.updateProjectionMatrix();
  }

  getLetterboxAmount(): number {
    return this.cinemaLetterbox;
  }

  setLevel(level: LevelDefinition, _playIntro = true): void {
    this.level = level;
    this.time = 0;
    this.runElapsed = 0;
    this.airTime = 0;
    this.prevGrounded = 4;
    this.landingDip = 0;
    this.landingDipVel = 0;
    this.currentRoll = 0;
    this.desiredRoll = 0;
    this.entryCinemaActive = false;
    this.zoomSnapshotTaken = false;
    this.introActive = false;
    this.cinemaLetterbox = 0;

    const f = this.getDrawFraming();
    this.camera.position.set(f.posX, f.posY, f.posZ);
    this.currentLook.set(f.lookX, f.lookY, f.lookZ);
    this.camera.fov = f.fov;
    this.camera.lookAt(this.currentLook);
    this.camera.updateProjectionMatrix();
  }

  setPhase(phase: GamePhase): void {
    const prev = this.phase;
    this.phase = phase;
    if (phase === 'title' && this.level) {
      // Snap cleanly to the heroic Title framing on first boot so there's zero jarring fly-jump
      if (prev === 'draw' && this.time < 0.2) {
        const cx = this.level.spawn.x;
        const cy = this.level.spawn.y - 1.24;
        this.camera.position.set(cx - 4.4, cy + 2.0, 13.8);
        this.currentLook.set(cx - 3.6, cy + 1.15, -14.0);
        this.camera.fov = 40;
        this.camera.lookAt(this.currentLook);
        this.camera.updateProjectionMatrix();
        this.cinemaLetterbox = 0.42;
      }
      this.introActive = false;
      this.entryCinemaActive = false;
      this.zoomSnapshotTaken = false;
    }
    if (phase === 'run' && prev !== 'run') {
      this.introActive = false;
      this.entryCinemaActive = false;
      this.zoomSnapshotTaken = false;
      this.runElapsed = 0;
      this.airTime = 0;
      this.prevGrounded = 4;
    }
    if (phase === 'draw') {
      this.landingDip = 0;
      this.landingDipVel = 0;
      this.desiredRoll = 0;
    }
  }

  triggerImpact(intensity: number, heavy: boolean): void {
    this.shakeMag = Math.max(this.shakeMag, 0.3 + intensity * 0.9);
    this.landingDipVel -= heavy ? 5.2 : 2.6;
    if (heavy) {
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.052);
    }
  }

  /** Dynamic timeScale: brief hit-stop on crashes, subtle bullet-time at high jump apex! */
  getTimeScale(dt: number, ctx?: { grounded: number; carPos: THREE.Vector3; carVel: THREE.Vector3 }): number {
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      return 0.08;
    }
    if (this.phase === 'result') return 0.42;
    if (
      this.phase === 'run' &&
      this.mode === 'cinema' &&
      ctx &&
      ctx.grounded === 0 &&
      this.airTime > 0.28 &&
      ctx.carPos.y > 3.2 &&
      Math.abs(ctx.carVel.y) < 3.6
    ) {
      // Subtle heroic hang-time slow-mo right over the stone arch apex!
      return 0.68;
    }
    return 1.0;
  }

  update(dt: number, ctx: CameraUpdateContext): void {
    this.time += dt;
    if (!this.level) return;

    const { carPos, carVel, speedMps, grounded, boostActive, isDrawing, cleared } = ctx;
    const midX = (this.level.spawn.x + this.level.finishX) * 0.5;
    let targetLetterbox = 0;

    // Track landing compression punch when wheels touch down after airtime!
    if (this.phase === 'run') {
      this.runElapsed += dt;
      if (grounded === 0) {
        this.airTime += dt;
      } else {
        if (this.prevGrounded === 0 && this.airTime > 0.35) {
          this.landingDipVel -= Math.min(7.5, 2.5 + this.airTime * 4.5);
          this.shakeMag = Math.max(this.shakeMag, Math.min(0.75, 0.2 + this.airTime * 0.35));
        }
        this.airTime = 0;
      }
      this.prevGrounded = grounded;
    }

    // Spring-damper vertical landing bounce recovery
    const springF = -this.landingDip * 55 - this.landingDipVel * 9.5;
    this.landingDipVel += springF * dt;
    this.landingDip += this.landingDipVel * dt;

    if (this.phase === 'title') {
      // Heroic asymmetric showroom framing: keeps orange stunt car gleaming on RIGHT-CENTER
      // with open sunlit lake/peaks on LEFT behind the Title lockup & PLAY CTA!
      const sway = Math.sin(this.time * 0.24) * 1.1;
      const swayY = Math.cos(this.time * 0.19) * 0.28;
      this.desiredPos.set(carPos.x - 4.4 + sway, carPos.y + 2.0 + swayY, 13.8);
      this.desiredLook.set(carPos.x - 3.6, carPos.y + 1.15, -14.0);
      this.desiredFov = 40;
      this.desiredRoll = Math.sin(this.time * 0.16) * 0.005;
      targetLetterbox = 0.42;
    } else if (this.phase === 'draw') {
      const df = this.getDrawFraming();
      const basePosX = df.posX;
      const basePosY = df.posY;
      const basePosZ = df.posZ;
      const baseLookX = df.lookX;
      const baseLookY = df.lookY;
      const baseLookZ = df.lookZ;

      if (this.entryCinemaActive && (!ctx.entryStage || ctx.entryStage === 'done')) {
        this.entryCinemaActive = false;
        this.introActive = false;
        this.zoomSnapshotTaken = false;
      }
      if (this.entryCinemaActive && ctx.entryStage && ctx.entryStage !== 'done') {
        const eCarX = ctx.entryCarX ?? carPos.x;
        const eCarY = ctx.entryCarY ?? carPos.y;
        const p = Math.min(1, Math.max(0, ctx.entryProgress ?? 0));
        if (ctx.entryStage === 'drive') {
          // Beat 1: Low telephoto 3/4 hero rail tracking arriving car (direct assignment — ZERO double-easing lag!)
          const ease = 1 - Math.pow(1 - p, 2.2);
          this.desiredPos.set(
            eCarX + THREE.MathUtils.lerp(5.6, 2.1, ease),
            eCarY + THREE.MathUtils.lerp(0.96, 1.32, ease),
            THREE.MathUtils.lerp(8.5, 9.3, ease),
          );
          this.desiredLook.set(
            eCarX + THREE.MathUtils.lerp(0.85, 1.35, ease),
            eCarY + THREE.MathUtils.lerp(0.28, 0.36, ease),
            -0.35,
          );
          this.desiredFov = THREE.MathUtils.lerp(36, 38.5, ease);
          this.desiredRoll = THREE.MathUtils.lerp(-0.028, -0.010, ease);
          targetLetterbox = 1.0;
          this.zoomSnapshotTaken = false;
        } else if (ctx.entryStage === 'hold') {
          // Beat 2: Tight crisp hero breath right as coilovers rebound from braking!
          const ease = p * p * (3 - 2 * p);
          this.desiredPos.set(
            eCarX + THREE.MathUtils.lerp(2.1, 1.6, ease),
            eCarY + THREE.MathUtils.lerp(1.32, 1.20, ease),
            THREE.MathUtils.lerp(9.3, 8.6, ease),
          );
          this.desiredLook.set(eCarX + THREE.MathUtils.lerp(1.35, 1.75, ease), eCarY + 0.38, -0.6);
          this.desiredFov = THREE.MathUtils.lerp(38.5, 36.5, ease);
          this.desiredRoll = THREE.MathUtils.lerp(-0.010, -0.004, ease);
          targetLetterbox = 1.0;
          this.zoomSnapshotTaken = false;
        } else {
          // Beat 3: Direct-synced smooth crane dolly-out (no FOV lerp lag!) revealing full-frame level design!
          if (!this.zoomSnapshotTaken) {
            this.zoomStartPos.copy(this.camera.position);
            this.zoomStartLook.copy(this.currentLook);
            this.zoomStartFov = this.camera.fov;
            this.zoomStartRoll = this.currentRoll;
            this.zoomSnapshotTaken = true;
          }
          // Smooth quintic ease-in-out curve for silk-smooth start & magnetic lock-in stop
          const t = p < 0.5 ? 16 * p * p * p * p * p : 1 - Math.pow(-2 * p + 2, 5) / 2;
          const endFov = df.fov;
          this.desiredPos.lerpVectors(this.zoomStartPos, this.tmpEndPos.set(basePosX, basePosY, basePosZ), t);
          this.desiredPos.y += Math.sin(t * Math.PI) * 1.8; // Graceful rising crane arc
          this.desiredLook.lerpVectors(this.zoomStartLook, this.tmpEndLook.set(baseLookX, baseLookY, baseLookZ), t);
          this.desiredFov = THREE.MathUtils.lerp(this.zoomStartFov, endFov, t) + Math.sin(t * Math.PI) * 2.2;
          this.desiredRoll = THREE.MathUtils.lerp(this.zoomStartRoll, 0, t);
          targetLetterbox = p < 0.25 ? 1.0 : Math.max(0, 1.0 - (p - 0.25) / 0.58);
          if (p >= 1) {
            this.entryCinemaActive = false;
            this.introActive = false;
            this.zoomSnapshotTaken = false;
          }
        }
      } else if (this.introActive) {
        this.introTimer += dt;
        const rawT = Math.min(1, this.introTimer / this.introDuration);
        // Smooth cubic ease-out crane arrival
        const t = 1 - Math.pow(1 - rawT, 3);
        this.desiredPos.set(
          THREE.MathUtils.lerp(midX - 8.5, basePosX, t),
          THREE.MathUtils.lerp(-2.0, basePosY, t),
          THREE.MathUtils.lerp(basePosZ + 4.5, basePosZ, t),
        );
        this.desiredLook.set(
          THREE.MathUtils.lerp(midX + 1.5, baseLookX, t),
          THREE.MathUtils.lerp(4.2, baseLookY, t),
          THREE.MathUtils.lerp(-20, baseLookZ, t),
        );
        this.desiredFov = THREE.MathUtils.lerp(44, df.fov, t);
        this.desiredRoll = (1 - t) * -0.015;
        targetLetterbox = rawT < 0.78 ? 1.0 : 0.0;
        if (rawT >= 1) this.introActive = false;
      } else {
        // Gentle living cinema breathe (frozen cleanly while dragging ink so draw precision is 100%!)
        const breathe = isDrawing ? 0 : 1;
        this.desiredPos.set(
          basePosX + Math.sin(this.time * 0.34) * 0.42 * breathe,
          basePosY + Math.cos(this.time * 0.46) * 0.16 * breathe,
          basePosZ + Math.sin(this.time * 0.22) * 0.5 * breathe,
        );
        this.desiredLook.set(baseLookX, baseLookY, baseLookZ);
        this.desiredFov = df.fov;
        this.desiredRoll = Math.sin(this.time * 0.26) * 0.004 * breathe;
        targetLetterbox = 0;
      }
    } else if (this.phase === 'run') {
      const speedN = THREE.MathUtils.clamp(speedMps / 34, 0, 1);
      const lookAhead = THREE.MathUtils.clamp(speedMps * 0.34, 4.0, 12.0);
      const slopeTilt = THREE.MathUtils.clamp(carVel.y / 28, -1, 1);

      if (this.mode === 'chase') {
        // Tight heroic Forza Horizon 3/4 rear close-up with boost FOV punch & safe cliff clearance!
        this.desiredPos.set(carPos.x - 6.8 - speedN * 1.1, Math.max(this.level.groundY + 3.0, carPos.y + 2.0 + slopeTilt * 0.42), 7.8);
        this.desiredLook.set(carPos.x + lookAhead * 0.52, carPos.y + 0.72, -1.5);
        this.desiredFov = boostActive ? 50 : THREE.MathUtils.lerp(42, 46, speedN);
        this.desiredRoll = -slopeTilt * 0.028;
      } else if (this.mode === 'side') {
        // Crisp close 2.5D side tracking camera
        this.desiredPos.set(carPos.x + lookAhead * 0.25, Math.max(this.level.groundY + 3.2, carPos.y + 2.1), 15.8);
        this.desiredLook.set(carPos.x + lookAhead * 0.35, carPos.y + 0.7, 0);
        this.desiredFov = boostActive ? 45 : 40;
        this.desiredRoll = 0;
      } else {
        // CINEMA DIRECTOR MODE — tight hero car close-ups with cohesive focal length!
        if (this.runElapsed < 0.7) {
          this.desiredPos.set(carPos.x - 4.2, Math.max(this.level.groundY + 2.5, carPos.y + 1.35), 9.6);
          this.desiredLook.set(carPos.x + 3.2, carPos.y + 0.75, -2.5);
          this.desiredFov = THREE.MathUtils.lerp(40, 44, this.runElapsed / 0.7);
          this.desiredRoll = -0.020;
          targetLetterbox = 0.78;
        } else if (grounded === 0 && this.airTime > 0.16 && carPos.y > 1.8) {
          this.desiredPos.set(carPos.x - 2.4, Math.max(this.level.groundY + 3.2, carPos.y + 0.65), 14.0);
          this.desiredLook.set(carPos.x + 2.6, carPos.y + 0.8, -6);
          this.desiredFov = boostActive ? 50 : 46;
          this.desiredRoll = slopeTilt * 0.028;
          targetLetterbox = 0.92;
        } else {
          this.desiredPos.set(
            carPos.x + lookAhead * 0.12 - 2.8,
            Math.max(this.level.groundY + 2.6, carPos.y + 1.55),
            THREE.MathUtils.lerp(9.8, 12.2, speedN),
          );
          this.desiredLook.set(carPos.x + lookAhead * 0.34, carPos.y + 0.72, -2.5);
          this.desiredFov = boostActive ? 50 : THREE.MathUtils.lerp(42, 46, speedN);
          this.desiredRoll = -slopeTilt * 0.022;
          targetLetterbox = boostActive ? 0.65 : 0.32;
        }
      }
    } else if (this.phase === 'result') {
      // Stage 5: Victory / Wreck sweeping crane orbit framed cleanly LEFT of right-docked Result card!
      targetLetterbox = 1.0;
      const focusX = Math.min(carPos.x, this.level.finishX + 4);
      if (cleared) {
        const orbit = Math.sin(this.time * 0.32) * 0.32;
        const gantryFocus = (focusX + this.level.finishX) * 0.5;
        this.desiredPos.set(gantryFocus - 0.8 + Math.sin(orbit) * 7.2, Math.max(this.level.finishY + 2.2, carPos.y + 2.5), 16.8 + Math.cos(orbit) * 1.8);
        this.desiredLook.set(gantryFocus + 5.8, Math.max(this.level.finishY + 1.4, carPos.y + 1.4), -3);
        this.desiredFov = 40;
        this.desiredRoll = Math.sin(this.time * 0.28) * 0.006;
      } else {
        const spiral = this.time * 0.38;
        this.desiredPos.set(carPos.x + Math.sin(spiral) * 9.0, Math.max(this.level.groundY + 2.8, carPos.y + 3.6), 14.0 + Math.cos(spiral) * 2.2);
        this.desiredLook.set(carPos.x + 4.8, Math.max(this.level.groundY + 1.2, carPos.y + 0.6), 0);
        this.desiredFov = 40;
        this.desiredRoll = 0.015;
      }
    } else {
      return;
    }

    const directEntryRail = this.entryCinemaActive && (ctx.entryStage === 'drive' || ctx.entryStage === 'hold' || ctx.entryStage === 'zoom');
    if (directEntryRail) {
      // Exact analytic rail lock during entry -> ZERO double-easing lag & crisp FOV sync!
      this.camera.position.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
      this.currentRoll = this.desiredRoll;
      this.camera.fov = this.desiredFov;
    } else {
      const posRate = this.introActive ? 3.2 : this.phase === 'run' ? 6.8 : 4.2;
      const lookRate = this.introActive ? 3.6 : this.phase === 'run' ? 8.5 : 5.0;
      this.camera.position.lerp(this.desiredPos, 1 - Math.exp(-posRate * dt));
      this.currentLook.lerp(this.desiredLook, 1 - Math.exp(-lookRate * dt));
    }

    // Apply physical landing suspension dip & impact micro-shake
    this.camera.position.y += this.landingDip;
    if (this.shakeMag > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeMag;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeMag;
      this.shakeMag *= Math.exp(-9.5 * dt);
    } else {
      this.shakeMag = 0;
    }

    this.camera.lookAt(this.currentLook);
    if (!directEntryRail) {
      this.currentRoll = THREE.MathUtils.lerp(this.currentRoll, this.desiredRoll, 1 - Math.exp(-5.0 * dt));
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, this.desiredFov, 1 - Math.exp(-4.5 * dt));
    }
    this.camera.rotation.z += this.currentRoll;
    this.camera.updateProjectionMatrix();

    // Smooth cinema letterbox transition (snappier during entry pullback)
    const lbRate = directEntryRail ? 9.5 : 4.5;
    this.cinemaLetterbox = THREE.MathUtils.lerp(this.cinemaLetterbox, targetLetterbox, 1 - Math.exp(-lbRate * dt));
  }
}
