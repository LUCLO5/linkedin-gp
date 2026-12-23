import { clamp, datan2, dcos, dsin, wrapAngle } from '../core/dmath';
import type { Track } from '../track/types';

/**
 * Fixed-step arcade vehicle physics. No randomness, no wall clock and no engine-dependent maths:
 * a race is fully described by its track and one input byte per tick, which is what makes ghosts,
 * friend races and leaderboard checks possible.
 */
export const TICK = 1 / 120;

export const INPUT = { THROTTLE: 16, BRAKE: 32, DRIFT: 64, BOOST: 128 } as const;
/** Low nibble: steering, 0..14 with 7 centred. Positive steer turns left. */
export function packInput(steer: number, throttle: boolean, brake: boolean, drift: boolean, boost: boolean): number {
  return (
    (clamp(Math.round(steer * 7), -7, 7) + 7) |
    (throttle ? 16 : 0) |
    (brake ? 32 : 0) |
    (drift ? 64 : 0) |
    (boost ? 128 : 0)
  );
}

export const TUNING = {
  accel: 20,
  topSpeed: 80,
  boostAccel: 36,
  boostTop: 103,
  brake: 31,
  reverse: 9,
  coast: 2.5,
  gravity: 25,
  slope: 6,
  steerIn: 5.2,
  steerOut: 8.5,
  lowSpeedYaw: 0.085,
  gripYaw: 33,
  grip: 9.5,
  keep: 0.55,
  driftGrip: 2.5,
  driftKeep: 0.76,
  driftYaw: 1.2,
  driftMin: 16,
  tiers: [0.35, 0.8, 1.3],
  tierBoost: [0.55, 1.0, 1.6],
  tankSeconds: 2.6,
  carHalf: 1.05,
  bounce: 1.3,
};

export type SimEvent =
  | { type: 'wall'; power: number; side: number }
  | { type: 'land'; power: number }
  | { type: 'launch' }
  | { type: 'driftBoost'; tier: number }
  | { type: 'skill'; index: number }
  | { type: 'cert'; index: number }
  | { type: 'stage'; index: number }
  | { type: 'finish' };

export class VehicleSim {
  tick = 0;
  px = 0;
  pz = 0;
  py = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  h = 0;
  steer = 0;
  yawRate = 0;
  grounded = true;
  airTime = 0;
  drifting = 0;
  charge = 0;
  tank = 0.35;
  boostT = 0;
  boosting = false;
  i = 0;
  s = 0;
  d = 0;
  stage = 0;
  vf = 0;
  vl = 0;
  finished = false;
  finishTime = 0;
  topSpeed = 0;
  wallHits = 0;
  driftTime = 0;
  splits: number[] = [];
  skillsHit = new Set<number>();
  certsHit = new Set<number>();
  events: SimEvent[] = [];

  constructor(
    public track: Track,
    startOffset = 0,
  ) {
    const t = track;
    this.i = Math.round((t.startS - 6) / t.ds);
    this.px = t.x[this.i] + t.tz[this.i] * startOffset;
    this.pz = t.z[this.i] - t.tx[this.i] * startOffset;
    this.py = t.y[this.i];
    this.h = t.heading[this.i];
    this.locate();
    this.stage = t.stageOf[this.i];
    this.splits[this.stage] = 0;
  }

  get speed() {
    return Math.sqrt(this.vx * this.vx + this.vz * this.vz);
  }
  get time() {
    return this.finished ? this.finishTime : this.tick * TICK;
  }
  get tier() {
    let k = 0;
    for (const x of TUNING.tiers) if (this.charge >= x) k++;
    return k;
  }
  get progress() {
    return clamp((this.s - this.track.startS) / this.track.length, 0, 1);
  }

  private locate() {
    const t = this.track;
    for (let g = 0; g < 8; g++) {
      const a = (this.px - t.x[this.i]) * t.tx[this.i] + (this.pz - t.z[this.i]) * t.tz[this.i];
      if (a > t.ds && this.i < t.n - 2) this.i++;
      else if (a < 0 && this.i > 0) this.i--;
      else break;
    }
    const i = this.i,
      dx = this.px - t.x[i],
      dz = this.pz - t.z[i];
    this.s = i * t.ds + clamp(dx * t.tx[i] + dz * t.tz[i], 0, t.ds);
    this.d = dx * t.tz[i] - dz * t.tx[i];
  }

  /** Road surface height under the car's centre. */
  groundY(): number {
    const t = this.track,
      f = (this.s - this.i * t.ds) / t.ds,
      j = Math.min(t.n - 1, this.i + 1);
    return t.y[this.i] + (t.y[j] - t.y[this.i]) * f + this.d * (t.bank[this.i] + (t.bank[j] - t.bank[this.i]) * f);
  }

  step(input: number) {
    const T = TUNING,
      dt = TICK,
      t = this.track;
    this.events.length = 0;
    const want = ((input & 15) - 7) / 7;
    const throttle = (input & 16) !== 0,
      brake = (input & 32) !== 0,
      driftKey = (input & 64) !== 0,
      boostKey = (input & 128) !== 0;

    const rate = (Math.abs(want) < Math.abs(this.steer) || want * this.steer < 0 ? T.steerOut : T.steerIn) * dt;
    this.steer += clamp(want - this.steer, -rate, rate);

    let fx = dsin(this.h),
      fz = dcos(this.h);
    let vf = this.vx * fx + this.vz * fz,
      vl = this.vx * fz - this.vz * fx;

    // Drift state
    if (!this.drifting && driftKey && this.grounded && Math.abs(want) > 0.25 && vf > T.driftMin + 4) {
      this.drifting = want > 0 ? 1 : -1;
      this.charge = 0;
    } else if (this.drifting && (!driftKey || vf < T.driftMin)) this.endDrift(!driftKey);

    // Yaw
    const av = Math.max(Math.abs(vf), 1);
    let yaw = this.steer * Math.min(av * T.lowSpeedYaw, T.gripYaw / av) * (vf < 0 ? -1 : 1);
    if (this.drifting)
      yaw =
        this.drifting *
        (0.62 + 0.62 * this.steer * this.drifting) *
        Math.min(av * T.lowSpeedYaw, T.gripYaw / av) *
        T.driftYaw;
    else if (brake && vf > 12) yaw *= 1.12;
    if (!this.grounded) yaw *= 0.35;
    this.yawRate += (yaw - this.yawRate) * Math.min(1, 14 * dt);
    this.h = wrapAngle(this.h + this.yawRate * dt);
    fx = dsin(this.h);
    fz = dcos(this.h);
    vf = this.vx * fx + this.vz * fz;
    vl = this.vx * fz - this.vz * fx;

    // Boost
    const tankOn = boostKey && this.tank > 0 && vf > 4;
    if (tankOn) this.tank = Math.max(0, this.tank - dt / T.tankSeconds);
    this.boosting = tankOn || this.boostT > 0;
    this.boostT = Math.max(0, this.boostT - dt);

    if (this.grounded) {
      const before = Math.sqrt(vf * vf + vl * vl);
      const g = this.drifting ? T.driftGrip : T.grip;
      vl -= vl * Math.min(1, g * dt);
      const after = Math.sqrt(vf * vf + vl * vl);
      if (vf > 0) vf += (before - after) * (this.drifting ? T.driftKeep : T.keep);
      if (this.drifting) {
        this.charge += dt * clamp(Math.abs(vl) / 9, 0, 1.25);
        this.driftTime += dt;
      }

      const top = this.boosting ? T.boostTop : T.topSpeed,
        acc = this.boosting ? T.boostAccel : T.accel;
      if (throttle || this.boosting) {
        if (vf < top) {
          const r = Math.max(0, vf) / top;
          vf += acc * (1 - r * r * r) * dt;
        } else vf -= (vf - top) * 0.9 * dt;
      } else if (vf > 0) vf = Math.max(0, vf - (T.coast + vf * vf * 0.0012) * dt);
      else if (!brake) vf = Math.min(0, vf + 8 * dt);
      if (brake) vf = vf > 0.5 ? vf - T.brake * dt : Math.max(-T.reverse, vf - 9 * dt);
      const j = Math.min(t.n - 1, this.i + 1),
        grade = clamp((t.y[j] - t.y[this.i]) / t.ds, -0.2, 0.2);
      vf -= grade * T.slope * dt * (vf >= 0 ? 1 : -1);
    }
    this.vf = vf;
    this.vl = vl;
    this.vx = fx * vf + fz * vl;
    this.vz = fz * vf - fx * vl;
    this.px += this.vx * dt;
    this.pz += this.vz * dt;
    this.locate();

    // Track edge
    const lim = t.half - T.carHalf;
    if (Math.abs(this.d) > lim) {
      const i = this.i,
        side = this.d > 0 ? 1 : -1,
        nx = t.tz[i] * side,
        nz = -t.tx[i] * side;
      const over = Math.abs(this.d) - lim;
      this.px -= nx * over;
      this.pz -= nz * over;
      this.d = side * lim;
      const vn = this.vx * nx + this.vz * nz;
      if (vn > 0) {
        this.vx -= nx * vn * T.bounce;
        this.vz -= nz * vn * T.bounce;
        // A hit costs speed in proportion to its angle; leaning on the wall grinds speed away the whole time.
        const v0 = Math.max(1, this.speed),
          scrub = Math.max(0.3, 1 - clamp(vn / 24, 0, 0.68) - (Math.max(0, v0 - 18) * 0.55 * dt) / v0);
        this.vx *= scrub;
        this.vz *= scrub;
        const along = datan2(t.tx[i], t.tz[i]);
        this.h = wrapAngle(this.h + clamp(wrapAngle(along - this.h), -0.5, 0.5) * clamp(vn * 0.05, 0.02, 0.7));
        if (vn > 5) {
          this.drifting = 0;
          this.charge = 0;
          this.boostT = 0;
          this.wallHits++;
        }
        if (vn > 1.5) this.events.push({ type: 'wall', power: vn, side });
      }
    }

    // Height
    const gy = this.groundY();
    if (this.grounded) {
      const vyRoad = (gy - this.py) / dt;
      if (vyRoad < this.vy - 3.5) {
        this.grounded = false;
        this.airTime = 0;
        this.events.push({ type: 'launch' });
        if (this.drifting) this.endDrift(false);
        this.vy -= T.gravity * dt;
        this.py += this.vy * dt;
      } else {
        this.vy += (clamp(vyRoad, -20, 20) - this.vy) * 0.35;
        this.py = gy;
      }
    } else {
      this.airTime += dt;
      this.vy -= T.gravity * dt;
      this.py += this.vy * dt;
      if (this.py <= gy) {
        this.events.push({ type: 'land', power: -this.vy });
        this.py = gy;
        this.vy = 0;
        this.grounded = true;
      }
    }

    this.pickups();
    this.tick++;
    this.topSpeed = Math.max(this.topSpeed, this.speed);
    const st = t.stageOf[this.i];
    if (st > this.stage) {
      this.stage = st;
      this.splits[st] = this.tick * dt;
      this.events.push({ type: 'stage', index: st });
    }
    if (!this.finished && this.s >= t.finishS) {
      this.finished = true;
      this.finishTime = this.tick * dt - (this.s - t.finishS) / Math.max(1, this.speed);
      this.events.push({ type: 'finish' });
    }
  }

  private endDrift(released: boolean) {
    const k = this.tier;
    if (released && k > 0) {
      this.boostT = Math.max(this.boostT, TUNING.tierBoost[k - 1]);
      this.tank = Math.min(1, this.tank + 0.1 * k);
      this.events.push({ type: 'driftBoost', tier: k });
    }
    this.drifting = 0;
    this.charge = 0;
  }

  private pickups() {
    const t = this.track;
    if (this.finished) return;
    if (this.py - this.groundY() < 1.6)
      for (let k = 0; k < t.skills.length; k++) {
        const z = t.skills[k];
        if (this.s >= z.s0 && this.s <= z.s1 && Math.abs(this.d - z.d) < 3.3 && !this.skillsHit.has(k)) {
          this.skillsHit.add(k);
          this.tank = Math.min(1, this.tank + 0.22);
          this.boostT = Math.max(this.boostT, 0.45);
          this.events.push({ type: 'skill', index: k });
        }
      }
    for (let k = 0; k < t.certs.length; k++) {
      const c = t.certs[k];
      if (Math.abs(this.s - c.s) < 2.4 && Math.abs(this.d - c.d) < 2.7 && !this.certsHit.has(k)) {
        this.certsHit.add(k);
        this.tank = Math.min(1, this.tank + 0.3);
        this.events.push({ type: 'cert', index: k });
      }
    }
  }
}
