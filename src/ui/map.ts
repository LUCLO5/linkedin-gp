import type { Track } from '../track/types';
import { FIELD_COLOR } from '../render/shared';

export interface MapGeo {
  w: number;
  h: number;
  pt: (s: number) => [number, number];
  path: (s0: number, s1: number) => string;
  scale: number;
}
/** Fits the track into a box, rotated so that start-to-finish runs along the box's long side. */
export function mapGeo(t: Track, w: number, h: number, pad: number): MapGeo {
  const n = Math.floor(t.finishS / t.ds),
    i0 = Math.floor(t.startS / t.ds),
    a = Math.atan2(t.z[n] - t.z[i0], t.x[n] - t.x[i0]) - (w >= h ? 0 : -Math.PI / 2);
  const c = Math.cos(-a),
    q = Math.sin(-a),
    X = new Float64Array(n + 1),
    Y = new Float64Array(n + 1);
  let x0 = 1e9,
    x1 = -1e9,
    y0 = 1e9,
    y1 = -1e9;
  for (let i = i0; i <= n; i++) {
    X[i] = t.x[i] * c - t.z[i] * q;
    Y[i] = t.x[i] * q + t.z[i] * c;
    x0 = Math.min(x0, X[i]);
    x1 = Math.max(x1, X[i]);
    y0 = Math.min(y0, Y[i]);
    y1 = Math.max(y1, Y[i]);
  }
  const k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0)),
    ox = (w - (x1 - x0) * k) / 2,
    oy = (h - (y1 - y0) * k) / 2;
  const at = (i: number): [number, number] => {
    i = Math.max(i0, Math.min(n, i));
    return [ox + (X[i] - x0) * k, oy + (Y[i] - y0) * k];
  };
  return {
    w,
    h,
    scale: k,
    pt: (s) => at(Math.round(s / t.ds)),
    path: (s0, s1) => {
      let d = '';
      const a0 = Math.max(i0, Math.floor(s0 / t.ds)),
        b0 = Math.min(n, Math.ceil(s1 / t.ds));
      for (let i = a0; ; i = Math.min(b0, i + 4)) {
        const p = at(i);
        d += `${d ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
        if (i >= b0) break;
      }
      return d;
    },
  };
}
export const stageColor = (s: { kind: string; field: string }) => (s.kind === 'gap' ? '#7fd3f2' : FIELD_COLOR[s.field]);
