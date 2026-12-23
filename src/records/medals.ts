import { botRun, Trajectory } from '../physics/replay';
import type { Track } from '../track/types';

export type Medal = 'gold' | 'silver' | 'bronze';
export interface Pace {
  medal: Medal;
  name: string;
  time: number;
  run: Trajectory;
}

/** Medal times are driven, not guessed: three pace cars race every new track before you do. */
export function paceCars(track: Track): Pace[] {
  const mk = (medal: Medal, name: string, runs: Trajectory[]): Pace => {
    const run = runs.reduce((a, b) => (b.time < a.time ? b : a));
    return { medal, name, run, time: run.time };
  };
  // Pushing harder is not always quicker, so gold is the best of three attempts.
  return [
    mk(
      'gold',
      'Gold pace',
      [0.98, 1.03, 1.08].map((k) => botRun(track, k, true)),
    ),
    mk('silver', 'Silver pace', [botRun(track, 0.93, false)]),
    mk('bronze', 'Bronze pace', [botRun(track, 0.8, false)]),
  ];
}
export function medalFor(time: number, paces: Pace[]): Medal | null {
  for (const p of paces) if (time <= p.time) return p.medal;
  return null;
}
export const fmtTime = (t: number | null | undefined) => {
  if (t == null || !isFinite(t)) return '--:--.---';
  const ms = Math.round(t * 1000),
    m = Math.floor(ms / 60000),
    s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
