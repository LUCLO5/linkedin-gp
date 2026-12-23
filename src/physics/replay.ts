import type { Track } from '../track/types';
import { botInput } from './bot';
import { TICK, VehicleSim } from './vehicle';

/** Run-length encoded input bytes: [input, varint tick count]... */
export class InputLog {
  bytes: number[] = [];
  cur = -1;
  private count = 0;
  push(b: number) {
    if (b === this.cur) this.count++;
    else {
      this.flush();
      this.cur = b;
      this.count = 1;
    }
  }
  private flush() {
    if (this.count) {
      this.bytes.push(this.cur);
      let c = this.count;
      while (c > 127) {
        this.bytes.push((c & 127) | 128);
        c >>>= 7;
      }
      this.bytes.push(c);
    }
    this.count = 0;
  }
  finish(): Uint8Array {
    this.flush();
    this.cur = -1;
    return Uint8Array.from(this.bytes);
  }
}
export function* decodeInputs(b: Uint8Array): Generator<number> {
  let i = 0,
    total = 0;
  while (i < b.length) {
    const v = b[i++];
    let c = 0,
      sh = 0;
    while (i < b.length) {
      const q = b[i++];
      c += (q & 127) * 2 ** sh;
      sh += 7;
      if (q < 128) break;
    }
    for (let k = 0; k < c && total < MAX_TICKS; k++, total++) yield v;
  }
}
/** Ten minutes. Anything longer is not a race. */
export const MAX_TICKS = 72000;

const EVERY = 4,
  STRIDE = 8;
/** Positions sampled at 30 Hz from a simulated run, for drawing a ghost car. */
export class Trajectory {
  data: number[] = [];
  time = 0;
  splits: number[] = [];
  topSpeed = 0;
  record(s: VehicleSim) {
    if (s.tick % EVERY === 0) this.data.push(s.px, s.py, s.pz, s.h, s.s, s.d, s.speed, s.drifting ? 1 : 0);
  }
  get frames() {
    return this.data.length / STRIDE;
  }
  at(time: number, out: GhostPose): GhostPose {
    const f = Math.max(0, Math.min(this.frames - 1.001, time / (TICK * EVERY))),
      i = Math.floor(f),
      u = f - i,
      a = i * STRIDE,
      b = a + STRIDE,
      D = this.data;
    const m = (k: number) => D[a + k] + ((D[b + k] ?? D[a + k]) - D[a + k]) * u;
    out.x = m(0);
    out.y = m(1);
    out.z = m(2);
    out.s = m(4);
    out.d = m(5);
    out.v = m(6);
    let dh = (D[b + 3] ?? D[a + 3]) - D[a + 3];
    if (dh > Math.PI) dh -= 2 * Math.PI;
    else if (dh < -Math.PI) dh += 2 * Math.PI;
    out.h = D[a + 3] + dh * u;
    return out;
  }
}
export interface GhostPose {
  x: number;
  y: number;
  z: number;
  h: number;
  s: number;
  d: number;
  v: number;
}
export const newPose = (): GhostPose => ({ x: 0, y: 0, z: 0, h: 0, s: 0, d: 0, v: 0 });

/** Re-runs a stored race. Returns null when the inputs never reach the finish. */
export function replayRun(track: Track, inputs: Uint8Array): Trajectory | null {
  const sim = new VehicleSim(track),
    tr = new Trajectory();
  tr.record(sim);
  for (const b of decodeInputs(inputs)) {
    sim.step(b);
    tr.record(sim);
    if (sim.finished) break;
  }
  if (!sim.finished) return null;
  tr.time = sim.finishTime;
  tr.splits = sim.splits;
  tr.topSpeed = sim.topSpeed;
  return tr;
}

export function botRun(track: Track, skill: number, boosts: boolean): Trajectory & { inputs: Uint8Array } {
  const sim = new VehicleSim(track),
    tr = new Trajectory(),
    log = new InputLog();
  tr.record(sim);
  while (!sim.finished && sim.tick < MAX_TICKS) {
    const b = botInput(sim, skill, boosts);
    log.push(b);
    sim.step(b);
    tr.record(sim);
  }
  tr.time = sim.finished ? sim.finishTime : Infinity;
  tr.splits = sim.splits;
  tr.topSpeed = sim.topSpeed;
  return Object.assign(tr, { inputs: log.finish() });
}
