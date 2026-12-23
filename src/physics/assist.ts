import { clamp } from '../core/dmath';
import { botInput } from './bot';
import { INPUT, packInput, VehicleSim } from './vehicle';

/**
 * Driving help. It changes the inputs, never the physics, so an assisted lap replays like any other.
 * It leans toward the racing line when your thumb is lazy and eases off when a corner is coming too fast.
 */
export function assistInput(s: VehicleSim, b: number): number {
  if (s.drifting || b & INPUT.DRIFT || !(b & INPUT.THROTTLE)) return b;
  const mine = ((b & 15) - 7) / 7,
    line = ((botInput(s, 1) & 15) - 7) / 7;
  const steer = clamp(mine + line * 0.85 * (1 - 0.45 * Math.abs(mine)), -1, 1);
  const t = s.track,
    over = s.speed - t.lineSpeed[clamp(s.i + Math.round((s.speed * 0.2) / t.ds), 0, t.n - 1)];
  return packInput(steer, over < 2, (b & INPUT.BRAKE) !== 0 || over > 4, false, (b & INPUT.BOOST) !== 0 && over < 2);
}
