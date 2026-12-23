import { clamp, datan2, wrapAngle } from '../core/dmath';
import { packInput, VehicleSim } from './vehicle';

/** Follows the racing line. `skill` scales how close to the limit it dares to run. */
export function botInput(sim: VehicleSim, skill: number, boosts = false): number {
  const t = sim.track,
    v = sim.speed;
  const j = clamp(sim.i + Math.round((7 + v * 0.24) / t.ds), 0, t.n - 1);
  const x = t.x[j] + t.tz[j] * t.line[j],
    z = t.z[j] - t.tx[j] * t.line[j];
  const e = wrapAngle(datan2(x - sim.px, z - sim.pz) - sim.h);
  const steer = clamp((e * Math.max(v, 12)) / 11, -1, 1);
  const k = clamp(sim.i + Math.round((v * 0.1) / t.ds), 0, t.n - 1);
  const target = t.lineSpeed[k] * skill;
  const far = t.lineSpeed[clamp(sim.i + Math.round((v * 1.3) / t.ds), 0, t.n - 1)];
  const boost = boosts && sim.tank > 0.12 && far > 76 && t.lineSpeed[k] > 78 && Math.abs(e) < 0.05 && sim.grounded;
  return packInput(steer, v < target, v > target + 3, false, boost);
}
