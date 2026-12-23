import { DEMO_PROFILE } from '../src/career/demo';
import { linkedInHref, sanitizeProfile } from '../src/career/sanitize';
import { trackId } from '../src/track/generate';

/* The few parts of the Workers runtime this file uses. */
interface Statement {
  bind(...v: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface Env {
  DB: { prepare(sql: string): Statement; batch(s: Statement[]): Promise<unknown> };
  WRITES?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

class Refused extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS runs (board TEXT NOT NULL, owner TEXT NOT NULL, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, linkedin TEXT, time REAL NOT NULL, inputs TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (board, owner))',
  'CREATE INDEX IF NOT EXISTS runs_by_time ON runs (board, time)',
  'CREATE TABLE IF NOT EXISTS careers (board TEXT PRIMARY KEY, owner TEXT NOT NULL, profile TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS careers_by_date ON careers (at)',
];
let ready: Promise<unknown> | null = null;
const prepare = (env: Env) =>
  (ready ??= env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => {
    ready = null;
    throw e;
  }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });

const DEMO_BOARD = 'demo-' + trackId(DEMO_PROFILE);
const MAX_BODY = 90_000;

function checkBoard(board: unknown): string {
  if (typeof board !== 'string' || !/^(demo|daily|track)-[a-z0-9-]{6,24}$/.test(board))
    throw new Refused(400, 'Unknown leaderboard.');
  return board;
}

/** Yesterday stays open so a lap that crosses midnight UTC can still be posted. */
function openForPosting(board: string): boolean {
  if (board.startsWith('daily-')) {
    const day = (ms: number) => 'daily-' + new Date(ms).toISOString().slice(0, 10);
    return board === day(Date.now()) || board === day(Date.now() - 86_400_000);
  }
  return board.startsWith('track-') || board === DEMO_BOARD;
}

/** Adds up a recorded lap's ticks. A posted time has to be exactly as long as the lap that came with it. */
function ticksOf(inputs: string): number {
  let raw: string;
  try {
    raw = atob(inputs.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return -1;
  }
  let total = 0;
  for (let i = 0; i < raw.length;) {
    i++;
    let n = 0,
      shift = 0;
    for (;;) {
      if (i >= raw.length || shift > 21) return -1;
      const b = raw.charCodeAt(i++);
      n += (b & 127) * 2 ** shift;
      shift += 7;
      if (b < 128) break;
    }
    total += n;
  }
  return total;
}

async function ownerOf(key: unknown): Promise<string> {
  if (typeof key !== 'string' || !/^[a-f0-9]{32,64}$/.test(key))
    throw new Refused(400, 'This device has no player key.');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Refused(413, 'That is too much data for one lap.');
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object') return v;
  } catch {
    /* refused below */
  }
  throw new Refused(400, 'That request could not be read.');
}

async function post(req: Request, env: Env): Promise<Response> {
  const b = await readBody(req);
  const owner = await ownerOf(b.key),
    board = checkBoard(b.board);
  if (!openForPosting(board)) throw new Refused(410, 'That leaderboard is closed.');
  // Drop control and direction-changing characters, which could disguise a name.
  const name = String(b.name ?? '')
    .replace(/[\p{C}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  if (!name) throw new Refused(400, 'Enter a name.');
  const linkedin = b.linkedin ? linkedInHref(String(b.linkedin)) : null;
  if (b.linkedin && !linkedin) throw new Refused(400, 'That is not a LinkedIn profile link.');
  const time = Number(b.time),
    inputs = String(b.inputs ?? '');
  if (!(time > 5 && time < 600) || !/^[A-Za-z0-9_-]{4,60000}$/.test(inputs))
    throw new Refused(400, 'That lap is not complete.');
  if (Math.abs(ticksOf(inputs) - time * 120) > 1.5) throw new Refused(400, 'The time does not match the lap.');

  const writes: Statement[] = [],
    now = Date.now();
  if (board.startsWith('track-')) {
    if (b.profile) {
      const profile = sanitizeProfile(b.profile);
      delete profile.slug;
      if (!profile.positions.length || 'track-' + trackId(profile) !== board)
        throw new Refused(400, 'That career does not match the track.');
      // The first device to share a career keeps it; nobody else can overwrite it.
      writes.push(
        env.DB.prepare(
          'INSERT INTO careers (board, owner, profile, at) VALUES (?, ?, ?, ?) ON CONFLICT (board) DO UPDATE SET at = excluded.at WHERE careers.owner = excluded.owner',
        ).bind(board, owner, JSON.stringify(profile), now),
      );
    } else if (!(await env.DB.prepare('SELECT 1 AS x FROM careers WHERE board = ?').bind(board).first())) {
      throw new Refused(403, 'Only the person whose career this is can put it on the public leaderboard.');
    }
  }
  writes.push(
    env.DB.prepare(
      `INSERT INTO runs (board, owner, id, name, linkedin, time, inputs, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (board, owner) DO UPDATE SET name = excluded.name, linkedin = excluded.linkedin,
         inputs = CASE WHEN excluded.time < runs.time THEN excluded.inputs ELSE runs.inputs END,
         at = CASE WHEN excluded.time < runs.time THEN excluded.at ELSE runs.at END,
         time = MIN(excluded.time, runs.time)`,
    ).bind(board, owner, crypto.randomUUID(), name, linkedin, time, inputs, now),
  );
  await env.DB.batch(writes);
  const rank = await env.DB.prepare(
    'SELECT COUNT(*) + 1 AS n FROM runs WHERE board = ? AND time < (SELECT time FROM runs WHERE board = ? AND owner = ?)',
  )
    .bind(board, board, owner)
    .first<{ n: number }>();
  return json({ ok: true, rank: rank?.n ?? null });
}

async function removeMine(req: Request, env: Env): Promise<Response> {
  const owner = await ownerOf((await readBody(req)).key);
  // Taking a career down also takes down everyone's laps on it, since the track is gone.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM runs WHERE owner = ? OR board IN (SELECT board FROM careers WHERE owner = ?)').bind(
      owner,
      owner,
    ),
    env.DB.prepare('DELETE FROM careers WHERE owner = ?').bind(owner),
  ]);
  return json({ ok: true });
}

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url),
    path = url.pathname;
  if (path === '/api/health') return json({ ok: true, game: 'linkedin-gp' });
  if (req.method !== 'GET') {
    const from = req.headers.get('origin');
    if (from && from !== url.origin) throw new Refused(403, 'Post from the game itself.');
    const ok = await env.WRITES?.limit({ key: req.headers.get('cf-connecting-ip') ?? 'local' });
    if (ok && !ok.success) throw new Refused(429, 'Too many posts in a row. Wait a minute and try again.');
  }
  await prepare(env);
  if (path === '/api/runs' && req.method === 'POST') return post(req, env);
  if (path === '/api/runs' && req.method === 'DELETE') return removeMine(req, env);
  if (path === '/api/runs' && req.method === 'GET') {
    const q = await env.DB.prepare(
      'SELECT id, name, linkedin, time, inputs, at FROM runs WHERE board = ? ORDER BY time LIMIT 20',
    )
      .bind(checkBoard(url.searchParams.get('board')))
      .all();
    return json({ runs: q.results });
  }
  if (path === '/api/careers' && req.method === 'GET') {
    const q = await env.DB.prepare(
      `SELECT r.id, r.name, r.linkedin, r.time, r.inputs, r.at, c.board, c.profile, (SELECT COUNT(*) FROM runs n WHERE n.board = c.board) AS racers
       FROM careers c JOIN runs r ON r.board = c.board AND r.owner = c.owner ORDER BY c.at DESC LIMIT 30`,
    ).all<{ profile: string }>();
    return json({ careers: q.results.map((r) => ({ ...r, profile: JSON.parse(r.profile) })) });
  }
  throw new Refused(404, 'Nothing here.');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await route(req, env);
    } catch (e) {
      if (e instanceof Refused) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'The leaderboard had a problem. Try again in a moment.' }, 500);
    }
  },
};
