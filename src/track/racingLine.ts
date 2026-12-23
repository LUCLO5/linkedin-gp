import { clamp } from '../core/dmath';
import type { Track } from './types';

/** Relaxes a path inside the road edges, then works out the speed each point can carry. */
export function solveRacingLine(t: Track, p: { grip: number; brake: number; topSpeed: number }) {
  const { n } = t;
  const o = t.line,
    lim = t.half - 2.1;
  const nx = (i: number) => t.tz[i],
    nz = (i: number) => -t.tx[i];
  for (const step of [16, 8, 4, 2, 1]) {
    for (let it = 0; it < 90; it++) {
      for (let i = step; i < n - step; i += step) {
        const a = i - step,
          b = i + step;
        const mx = (t.x[a] + nx(a) * o[a] + t.x[b] + nx(b) * o[b]) / 2 - t.x[i];
        const mz = (t.z[a] + nz(a) * o[a] + t.z[b] + nz(b) * o[b]) / 2 - t.z[i];
        o[i] = clamp(o[i] + (mx * nx(i) + mz * nz(i) - o[i]) * 0.9, -lim, lim);
      }
    }
    if (step > 1)
      for (let i = 0; i + step < n; i += step)
        for (let j = 1; j < step; j++) o[i + j] = o[i] + (o[i + step] - o[i]) * (j / step);
  }
  const v = t.lineSpeed,
    w = 4;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w),
      b = Math.min(n - 1, i + w);
    const ax = t.x[a] + nx(a) * o[a],
      az = t.z[a] + nz(a) * o[a],
      bx = t.x[i] + nx(i) * o[i],
      bz = t.z[i] + nz(i) * o[i];
    const cx = t.x[b] + nx(b) * o[b],
      cz = t.z[b] + nz(b) * o[b];
    const ab = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2),
      bc = Math.sqrt((cx - bx) ** 2 + (cz - bz) ** 2),
      ca = Math.sqrt((cx - ax) ** 2 + (cz - az) ** 2);
    const area2 = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
    const k = ab * bc * ca > 1e-6 ? (2 * area2) / (ab * bc * ca) : 0;
    v[i] = Math.min(p.topSpeed, Math.sqrt(p.grip / Math.max(k, 1e-5)));
  }
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * p.brake * t.ds));
}
