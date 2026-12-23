import type { Track } from '../track/types';
import { decodeInputString } from './challenge';
import { replayRun } from '../physics/replay';
import { kv } from './store';

export interface Entry {
  id: string;
  name: string;
  time: number;
  inputs: string;
  at: number;
}
export interface LeaderboardService {
  scope: 'shared' | 'device';
  list(board: string): Promise<Entry[]>;
  submit(board: string, e: Omit<Entry, 'id'>): Promise<void>;
}

const clean = (id: string, r: Record<string, unknown>): Entry | null => {
  const time = Number(r.time);
  if (!isFinite(time) || time <= 5 || typeof r.inputs !== 'string' || r.inputs.length > 60000) return null;
  return { id, name: String(r.name ?? 'Driver').slice(0, 24), time, inputs: r.inputs, at: Number(r.at) || 0 };
};
const top = (a: Entry[]) => a.sort((x, y) => x.time - y.time).slice(0, 20);

const device: LeaderboardService = {
  scope: 'device',
  async list(board) {
    return top([...kv.get<Entry[]>('lb:' + board, [])]);
  },
  async submit(board, e) {
    const a = kv.get<Entry[]>('lb:' + board, []);
    a.push({ ...e, id: String(Date.now()) });
    kv.set('lb:' + board, top(a));
  },
};

/* Minimal shape of the shared database a claude.ai artifact offers its page. */
interface Snap {
  id: string;
  data(): Record<string, unknown> | undefined;
}
interface Query {
  get(): Promise<{ docs: Snap[] }>;
  limit(n: number): Query;
}
interface Collection extends Query {
  doc(id?: string): { set(v: unknown): Promise<unknown> };
  orderBy(f: string, d?: string): Query;
}
interface Db {
  collection(p: string): Collection;
  doc(p: string): { set(v: unknown): Promise<unknown> };
}

const shared = (db: Db): LeaderboardService => ({
  scope: 'shared',
  async list(board) {
    const q = await db.collection(`boards/${board}/runs`).orderBy('time', 'asc').limit(20).get();
    return top(q.docs.flatMap((d) => clean(d.id, d.data() ?? {}) ?? []));
  },
  async submit(board, e) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await db.doc(`boards/${board}/runs/${id}`).set({ ...e });
  },
});

let service: Promise<LeaderboardService> | null = null;
/** Shared when the page's host offers a database, this device otherwise. The interface says which. */
export function leaderboard(): Promise<LeaderboardService> {
  return (service ??= (async () => {
    const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    if (!c?.use) return device;
    const db = await Promise.race([
      c.use('db').catch(() => null),
      new Promise((r) => setTimeout(() => r(null), 12000)),
    ]);
    return db ? shared(db as Db) : device;
  })());
}

/** A listed time counts only if its inputs, driven again on this track, reach the line in that time. */
export function verify(track: Track, e: Entry): boolean {
  try {
    const r = replayRun(track, decodeInputString(e.inputs));
    return !!r && Math.abs(r.time - e.time) < 0.002;
  } catch {
    return false;
  }
}
