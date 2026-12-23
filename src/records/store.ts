/** Personal records, kept in this browser only. Works (without memory) when storage is blocked. */
export interface RaceRecord {
  time: number;
  splits: number[];
  inputs: string;
  at: number;
}
const PREFIX = 'lgp:';
const mem = new Map<string, string>();
export const kv = {
  get<T>(k: string, fallback: T): T {
    let v: string | null = null;
    try {
      v = localStorage.getItem(PREFIX + k);
    } catch {
      /* blocked */
    }
    v ??= mem.get(k) ?? null;
    if (v === null) return fallback;
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  },
  set(k: string, v: unknown) {
    const s = JSON.stringify(v);
    mem.set(k, s);
    try {
      localStorage.setItem(PREFIX + k, s);
    } catch {
      /* full or blocked */
    }
  },
  del(k: string) {
    mem.delete(k);
    try {
      localStorage.removeItem(PREFIX + k);
    } catch {
      /* blocked */
    }
  },
};
export const getPB = (track: string) => kv.get<RaceRecord | null>('pb:' + track, null);
export const getSectors = (track: string) => kv.get<(number | null)[]>('sec:' + track, []);

export function saveRun(
  track: string,
  r: RaceRecord,
  sectors: number[],
): { newPB: boolean; previous: number | null; bestSectors: boolean[] } {
  const old = getPB(track),
    best = getSectors(track);
  const bestSectors = sectors.map((s, i) => best[i] == null || s < best[i]! - 1e-6);
  kv.set(
    'sec:' + track,
    sectors.map((s, i) => (best[i] == null ? s : Math.min(best[i]!, s))),
  );
  const newPB = !old || r.time < old.time;
  if (newPB) kv.set('pb:' + track, r);
  return { newPB, previous: old?.time ?? null, bestSectors };
}
