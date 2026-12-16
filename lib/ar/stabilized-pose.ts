import * as THREE from "three";

/**
 * Jitter-free pose smoothing for a tracked album page.
 *
 * Filtering the 16 numbers of a 4×4 matrix one by one bends the rotation part out of shape
 * (skew, shrinking, drift). Instead each pose is split into position, orientation and scale,
 * each part is smoothed in its own space, and the result is put back together as a clean
 * rotation + translation + scale matrix.
 *
 *   position     3-axis One-Euro filter: heavy smoothing when still, little lag when moving
 *   orientation  quaternion SLERP whose step grows with angular speed (steady hands → 0.12,
 *                a deliberate page tilt → 0.65), per 1/30 s, so it feels the same on slow and fast phones
 *   scale        the same One-Euro filter as position
 *
 * PoseGlide then runs every rendered frame: the tracker only reports 10–25 poses a second on most
 * phones, so the page eases toward the newest pose at 60 fps instead of jumping between them, and
 * holds perfectly still while the remaining change is sub-pixel noise.
 */

export interface OneEuroParams {
  /** Cutoff (Hz) when still. Lower = smoother, more lag. */
  minCutoff: number;
  /** How fast the cutoff rises with speed. Higher = less lag when moving. */
  beta: number;
  /** Cutoff (Hz) for the speed estimate itself. */
  dCutoff: number;
}

export interface PoseSmoothingParams extends OneEuroParams {
  /** SLERP step when the page is held still. */
  slerpMin: number;
  /** SLERP step during a fast, intentional tilt. */
  slerpMax: number;
  /** Angular speed (rad/s) at or below which the page counts as still. */
  slowRadPerSec: number;
  /** Angular speed (rad/s) at or above which the page counts as tilting. */
  fastRadPerSec: number;
  /** A gap longer than this (seconds) restarts the filters instead of gliding from a stale pose. */
  resetAfterSec: number;
}

export const DEFAULT_POSE_SMOOTHING: PoseSmoothingParams = {
  minCutoff: 1.2,
  beta: 0.04,
  dCutoff: 1.0,
  slerpMin: 0.12,
  slerpMax: 0.65,
  // Tracker noise on a still page is ~0.1 rad/s; a real hand tilt is above 0.15 rad/s.
  slowRadPerSec: 0.15,
  fastRadPerSec: 1.5,
  resetAfterSec: 0.5,
};

const smoothingFactor = (dt: number, cutoff: number) => {
  const r = 2 * Math.PI * cutoff * dt;
  return r / (r + 1);
};

/** One-Euro filter for a single number (Casiez et al., 2012). */
export class OneEuroFilter {
  private readonly p: OneEuroParams;
  private x: number | null = null;
  private dx = 0;

  constructor(p: OneEuroParams) {
    this.p = p;
  }

  reset(): void {
    this.x = null;
    this.dx = 0;
  }

  filter(value: number, dt: number): number {
    if (this.x === null || dt <= 0) {
      this.x = value;
      this.dx = 0;
      return value;
    }
    const rawDx = (value - this.x) / dt;
    this.dx += smoothingFactor(dt, this.p.dCutoff) * (rawDx - this.dx);
    const cutoff = this.p.minCutoff + this.p.beta * Math.abs(this.dx);
    this.x += smoothingFactor(dt, cutoff) * (value - this.x);
    return this.x;
  }
}

/** One-Euro filter on each axis of a vector. */
export class OneEuroVector3 {
  private readonly axes: [OneEuroFilter, OneEuroFilter, OneEuroFilter];

  constructor(p: OneEuroParams) {
    this.axes = [new OneEuroFilter(p), new OneEuroFilter(p), new OneEuroFilter(p)];
  }

  reset(): void {
    for (const a of this.axes) a.reset();
  }

  filter(v: THREE.Vector3, dt: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.axes[0].filter(v.x, dt), this.axes[1].filter(v.y, dt), this.axes[2].filter(v.z, dt));
  }
}

/** Smooths a stream of rigid poses for one tracked target. */
export class StabilizedPoseTracker {
  private readonly p: PoseSmoothingParams;
  private readonly position: OneEuroVector3;
  private readonly scale: OneEuroVector3;
  private readonly q = new THREE.Quaternion();
  private hasPose = false;
  private lastTime = 0;

  // scratch objects: no allocations per frame
  private readonly inPos = new THREE.Vector3();
  private readonly inQuat = new THREE.Quaternion();
  private readonly inScale = new THREE.Vector3();
  private readonly outPos = new THREE.Vector3();
  private readonly outScale = new THREE.Vector3();

  constructor(params: Partial<PoseSmoothingParams> = {}) {
    this.p = { ...DEFAULT_POSE_SMOOTHING, ...params };
    this.position = new OneEuroVector3(this.p);
    this.scale = new OneEuroVector3(this.p);
  }

  /** Forget the history: the next pose is taken as is (use when the target is found again). */
  reset(): void {
    this.hasPose = false;
    this.position.reset();
    this.scale.reset();
  }

  /** The SLERP step for a given angular speed: eased between slerpMin and slerpMax. */
  slerpAlpha(radPerSec: number): number {
    const { slowRadPerSec: lo, fastRadPerSec: hi, slerpMin, slerpMax } = this.p;
    const t = Math.min(1, Math.max(0, (radPerSec - lo) / (hi - lo)));
    const eased = t * t * (3 - 2 * t);
    return slerpMin + (slerpMax - slerpMin) * eased;
  }

  /**
   * Feeds one raw pose and writes the smoothed pose to `out`.
   * @param timeMs a monotonic timestamp (performance.now()).
   */
  update(raw: THREE.Matrix4, timeMs: number, out: THREE.Matrix4): THREE.Matrix4 {
    raw.decompose(this.inPos, this.inQuat, this.inScale);
    const dt = (timeMs - this.lastTime) / 1000;
    this.lastTime = timeMs;

    if (!this.hasPose || dt <= 0 || dt > this.p.resetAfterSec) {
      this.reset();
      this.hasPose = true;
      this.q.copy(this.inQuat);
      this.position.filter(this.inPos, 0, this.outPos);
      this.scale.filter(this.inScale, 0, this.outScale);
      return out.compose(this.outPos, this.q, this.outScale);
    }

    // Take the short way round: q and -q are the same rotation.
    if (this.q.dot(this.inQuat) < 0) this.inQuat.set(-this.inQuat.x, -this.inQuat.y, -this.inQuat.z, -this.inQuat.w);
    const radPerSec = this.q.angleTo(this.inQuat) / dt;
    // The step is tuned for 30 updates a second; scale it to the real interval.
    const alpha = 1 - Math.pow(1 - this.slerpAlpha(radPerSec), Math.min(4, dt * 30));
    this.q.slerp(this.inQuat, alpha).normalize();

    this.position.filter(this.inPos, dt, this.outPos);
    this.scale.filter(this.inScale, dt, this.outScale);
    return out.compose(this.outPos, this.q, this.outScale);
  }
}

export interface GlideParams {
  /** How quickly the shown pose catches up while only small changes remain (1/s). 20 ≈ 50 ms. */
  rate: number;
  /** Catch-up speed once the page is clearly moving (1/s). 60 ≈ 17 ms: no visible trailing. */
  fastRate: number;
  /** Position changes under this fraction of the page width count as noise while still. */
  stillPosition: number;
  /** Rotation changes under this angle (radians) count as noise while still. */
  stillAngle: number;
}

export const DEFAULT_GLIDE: GlideParams = { rate: 20, fastRate: 60, stillPosition: 0.002, stillAngle: 0.0026 };

const smoothstep = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/**
 * Per-frame glide from the shown pose to the newest tracked pose, with a soft deadband:
 * changes below the noise floor fade to zero movement (no shimmer on a still album),
 * real movement passes through in full.
 */
export class PoseGlide {
  private readonly p: GlideParams;
  private readonly curPos = new THREE.Vector3();
  private readonly curQuat = new THREE.Quaternion();
  private readonly curScale = new THREE.Vector3();
  private readonly goalPos = new THREE.Vector3();
  private readonly goalQuat = new THREE.Quaternion();
  private readonly goalScale = new THREE.Vector3();
  private has = false;

  constructor(params: Partial<GlideParams> = {}) {
    this.p = { ...DEFAULT_GLIDE, ...params };
  }

  /** Jump straight to `goal` (a page just found). */
  snap(goal: THREE.Matrix4, out: THREE.Matrix4): THREE.Matrix4 {
    goal.decompose(this.curPos, this.curQuat, this.curScale);
    this.has = true;
    return out.copy(goal);
  }

  reset(): void {
    this.has = false;
  }

  /** Moves the shown pose toward `goal` for a frame of `dtSec`; writes it to `out`. */
  step(goal: THREE.Matrix4, dtSec: number, out: THREE.Matrix4): THREE.Matrix4 {
    if (!this.has) return this.snap(goal, out);
    goal.decompose(this.goalPos, this.goalQuat, this.goalScale);
    const dt = Math.min(dtSec, 0.1);
    const width = Math.max(1e-6, Math.abs(this.goalScale.x));
    const posNoise = this.p.stillPosition * width;
    const posGap = this.curPos.distanceTo(this.goalPos);
    const rotGap = this.curQuat.angleTo(this.goalQuat);
    // Gap well above the noise floor = the page is really moving: catch up fast. Near it: glide gently.
    const rateFor = (gap: number, noise: number) => this.p.rate + (this.p.fastRate - this.p.rate) * smoothstep((gap - 3 * noise) / (12 * noise));
    const posA = (1 - Math.exp(-rateFor(posGap, posNoise) * dt)) * smoothstep((posGap - posNoise) / (2 * posNoise));
    const rotA = (1 - Math.exp(-rateFor(rotGap, this.p.stillAngle) * dt)) * smoothstep((rotGap - this.p.stillAngle) / (2 * this.p.stillAngle));
    this.curPos.lerp(this.goalPos, posA);
    this.curScale.lerp(this.goalScale, posA);
    this.curQuat.slerp(this.goalQuat, rotA).normalize();
    return out.compose(this.curPos, this.curQuat, this.curScale);
  }
}

/**
 * Two-threshold switch that stops a video from flickering on brief glare or a shaky hand.
 * It turns on at `lockAt` and turns off only after the score stays below `unlockBelow`
 * for `holdMs` in a row. Between the two thresholds it keeps its current state.
 */
export class Hysteresis {
  readonly lockAt: number;
  readonly unlockBelow: number;
  readonly holdMs: number;
  private on = false;
  private lowSince: number | null = null;

  constructor(lockAt = 0.72, unlockBelow = 0.42, holdMs = 450) {
    this.lockAt = lockAt;
    this.unlockBelow = unlockBelow;
    this.holdMs = holdMs;
  }

  get locked(): boolean {
    return this.on;
  }

  /** Feeds a confidence score (0–1); returns whether the target is locked. */
  update(score: number, timeMs: number): boolean {
    if (score >= this.lockAt) {
      this.on = true;
      this.lowSince = null;
    } else if (score < this.unlockBelow) {
      this.lowSince ??= timeMs;
      if (this.on && timeMs - this.lowSince >= this.holdMs) this.on = false;
    } else {
      this.lowSince = null;
    }
    return this.on;
  }

  reset(): void {
    this.on = false;
    this.lowSince = null;
  }
}
