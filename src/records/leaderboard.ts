import { linkedInHref, sanitizeProfile } from '../career/sanitize';
import type { CareerProfile } from '../career/types';
import { replayRun } from '../physics/replay';
import type { Track } from '../track/types';
import { decodeInputString } from './challenge';
import { kv } from './store';

export interface Entry {
  id: string;
  name: string;
  /** A LinkedIn address the racer chose to show. Nobody has checked that it is theirs. */
  linkedin: string | null;
  time: number;
  inputs: string;
  at: number;
}
/** A career its owner opened for others to race. */
export interface SharedCareer extends Entry {
  board: string;
  profile: CareerProfile;
  racers: number;
}
export interface Post {
  board: string;
  name: string;
  linkedin: string | null;
  time: number;
  inputs: string;
  /** Sent only by the career's own racer, and only for their own track. */
  profile?: CareerProfile;
}
/** public: a server anyone can reach. shared: people invited to this page. device: here only. */
export type Scope = 'public' | 'shared' | 'device';
export interface LeaderboardService {
  scope: Scope;
  runs(board: string): Promise<Entry[]>;
  careers(): Promise<SharedCareer[]>;
  /** Resolves to the racer's place, when the service knows it. */
  submit(p: Post): Promise<number | null>;
  /** Deletes everything this device has posted. */
  removeMine(): Promise<void>;
}

/** Random, made on first post. It is what lets this device replace or delete its own entries. */
function playerKey(): string {
  let k = kv.get('player', '');
  if (!k) {
    k = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
    kv.set('player', k);
  }
  return k;
}

type Raw = Record<string, unknown>;
const entry = (r: Raw, id = String(r.id ?? '')): Entry | null => {
  const time = Number(r.time);
  if (!isFinite(time) || time <= 5 || typeof r.inputs !== 'string' || r.inputs.length > 60000) return null;
  return {
    id,
    name: String(r.name ?? 'Driver').slice(0, 24),
    linkedin: r.linkedin ? linkedInHref(String(r.linkedin)) : null,
    time,
    inputs: r.inputs,
    at: Number(r.at) || 0,
  };
};
const career = (r: Raw, id?: string): SharedCareer | null => {
  const e = entry(r, id);
  if (!e) return null;
  try {
    const profile = sanitizeProfile(typeof r.profile === 'string' ? JSON.parse(r.profile) : r.profile);
    return profile.positions.length
      ? { ...e, board: String(r.board ?? id), profile, racers: Math.max(1, Number(r.racers) || 1) }
      : null;
  } catch {
    return null;
  }
};
const keep = <T>(a: (T | null)[]) => a.filter((x): x is T => x !== null);
const fastest = (a: Entry[]) => a.sort((x, y) => x.time - y.time).slice(0, 20);

/* --- this device only --- */
const device: LeaderboardService = {
  scope: 'device',
  async runs(board) {
    return fastest(keep(kv.get<Raw[]>('lb:' + board, []).map((r) => entry(r))));
  },
  async careers() {
    return keep(kv.get<Raw[]>('careers', []).map((r) => career(r)));
  },
  async submit({ profile, ...p }) {
    const e: Entry = { ...p, id: String(Date.now()), at: Date.now() },
      all = fastest([...(await this.runs(p.board)), e]);
    kv.set('lb:' + p.board, all);
    kv.set('lb-boards', [...new Set([...kv.get<string[]>('lb-boards', []), p.board])]);
    if (profile)
      kv.set(
        'careers',
        [{ ...e, board: p.board, profile }, ...kv.get<Raw[]>('careers', []).filter((c) => c.board !== p.board)].slice(
          0,
          30,
        ),
      );
    return all.indexOf(e) + 1 || null;
  },
  async removeMine() {
    for (const b of kv.get<string[]>('lb-boards', [])) kv.del('lb:' + b);
    kv.del('lb-boards');
    kv.del('careers');
  },
};

/* --- the project's own server (worker/) --- */
async function call(method: string, path: string, body?: unknown): Promise<Raw> {
  const r = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = (await r.json().catch(() => ({}))) as Raw;
  if (!r.ok)
    throw new Error(typeof j.error === 'string' ? j.error : 'The leaderboard did not answer. Try again in a moment.');
  return j;
}
const list = (v: unknown) => (Array.isArray(v) ? (v as Raw[]) : []);
const server: LeaderboardService = {
  scope: 'public',
  runs: async (board) =>
    fastest(keep(list((await call('GET', '/api/runs?board=' + encodeURIComponent(board))).runs).map((r) => entry(r)))),
  careers: async () => keep(list((await call('GET', '/api/careers')).careers).map((r) => career(r))),
  submit: async (p) => Number((await call('POST', '/api/runs', { ...p, key: playerKey() })).rank) || null,
  removeMine: async () => void (await call('DELETE', '/api/runs', { key: playerKey() })),
};

/* --- the shared database a claude.ai artifact offers its page (only the parts used here) --- */
interface Snap {
  id: string;
  exists: boolean;
  data(): Raw | undefined;
}
interface Query {
  get(): Promise<{ docs: Snap[] }>;
  limit(n: number): Query;
}
interface Db {
  collection(p: string): Query & { orderBy(f: string, d?: string): Query };
  doc(p: string): { get(): Promise<Snap>; set(v: unknown): Promise<unknown>; delete(): Promise<unknown> };
}
const artifact = (db: Db): LeaderboardService => {
  // The key itself stays on the device; entries carry only its first few characters as an id.
  const me = () => 'p' + playerKey().slice(0, 16);
  const mine = () => kv.get<string[]>('posted', []);
  const write = async (path: string, v: unknown) => {
    await db.doc(path).set(v);
    kv.set('posted', [...new Set([...mine(), path])]);
  };
  return {
    scope: 'shared',
    async runs(board) {
      const q = await db.collection(`boards/${board}/runs`).orderBy('time', 'asc').limit(20).get();
      return fastest(keep(q.docs.map((d) => entry(d.data() ?? {}, d.id))));
    },
    async careers() {
      const q = await db.collection('careers').orderBy('at', 'desc').limit(30).get();
      return keep(q.docs.map((d) => career(d.data() ?? {}, d.id)));
    },
    async submit({ profile, ...p }) {
      const path = `boards/${p.board}/runs/${me()}`,
        old = await db.doc(path).get(),
        was = old.exists ? entry(old.data() ?? {}) : null;
      const e = {
        ...p,
        at: Date.now(),
        ...(was && was.time <= p.time ? { time: was.time, inputs: was.inputs, at: was.at } : {}),
      };
      await write(path, e);
      if (profile) await write('careers/' + p.board, { ...e, profile: JSON.stringify(profile) });
      const all = await this.runs(p.board),
        i = all.findIndex((x) => x.id === me());
      return i < 0 ? null : i + 1;
    },
    async removeMine() {
      for (const p of mine()) await db.doc(p).delete();
      kv.del('posted');
    },
  };
};

let service: Promise<LeaderboardService> | null = null;
/** Finds the widest leaderboard this copy of the game can reach. The interface says which one it got. */
export function leaderboard(): Promise<LeaderboardService> {
  return (service ??= (async () => {
    const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    if (c?.use) {
      const db = await Promise.race([
        c.use('db').catch(() => null),
        new Promise((r) => setTimeout(() => r(null), 12000)),
      ]);
      return db ? artifact(db as Db) : device;
    }
    const h = await call('GET', '/api/health').catch(() => null);
    return h?.game === 'linkedin-gp' ? server : device;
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
