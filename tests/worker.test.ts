import { beforeAll, describe, expect, test } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { DEMO_PROFILE } from '../src/career/demo';
import { linkedInHref } from '../src/career/sanitize';
import { botRun } from '../src/physics/replay';
import { encodeInputs } from '../src/records/challenge';
import { generateTrack, trackId } from '../src/track/generate';
import worker from '../worker';

/** Real SQLite behind the small part of the D1 interface the Worker uses. */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql: string) => {
    let v: never[] = [];
    const s = {
      bind: (...a: unknown[]) => ((v = a as never[]), s),
      all: async <T>() => ({ results: db.prepare(sql).all(...v) as T[] }),
      first: async <T>() => (db.prepare(sql).get(...v) as T) ?? null,
      run: async () => db.prepare(sql).run(...v),
    };
    return s;
  };
  return {
    prepare,
    batch: async (a: { run(): Promise<unknown> }[]) => {
      for (const s of a) await s.run();
    },
  };
}

const env = { DB: fakeD1() };
const call = async (method: string, path: string, body?: unknown, origin = 'https://gp.test') => {
  const r = await worker.fetch(
    new Request('https://gp.test' + path, {
      method,
      headers: { origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};
const ann = 'a'.repeat(48),
  bob = 'b'.repeat(48);
const mine = { ...DEMO_PROFILE, name: 'Ann Real', slug: undefined };
const board = 'track-' + trackId(mine),
  demo = 'demo-' + trackId(DEMO_PROFILE);
let fast: { time: number; inputs: string }, slow: typeof fast;
beforeAll(() => {
  const lap = (t: ReturnType<typeof generateTrack>, k: number) => {
    const r = botRun(t, k, true);
    return { time: r.time, inputs: encodeInputs(r.inputs) };
  };
  const t = generateTrack(DEMO_PROFILE);
  fast = lap(t, 1);
  slow = lap(t, 0.85);
});

describe('leaderboard server', () => {
  test('stores a lap, keeps the best one, ranks racers and shows LinkedIn links', async () => {
    expect(
      (
        await call('POST', '/api/runs', {
          key: ann,
          board: demo,
          name: ' Ann\u202e ',
          linkedin: 'linkedin.com/in/ann-lee/',
          ...slow,
        })
      ).body.rank,
    ).toBe(1);
    expect((await call('POST', '/api/runs', { key: bob, board: demo, name: 'Bob', ...fast })).body.rank).toBe(1);
    let runs = (await call('GET', '/api/runs?board=' + demo)).body.runs;
    expect(runs.map((r: any) => r.name)).toEqual(['Bob', 'Ann']);
    expect(runs[1].linkedin).toBe('https://www.linkedin.com/in/ann-lee');
    expect(JSON.stringify(runs)).not.toContain('owner');
    await call('POST', '/api/runs', { key: bob, board: demo, name: 'Bobby', ...slow });
    runs = (await call('GET', '/api/runs?board=' + demo)).body.runs;
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ name: 'Bobby', time: fast.time, inputs: fast.inputs });
  });
  test('refuses altered times, closed boards, bad links, bad keys and other sites', async () => {
    const ok = { key: ann, board: demo, name: 'Ann', ...fast };
    const st = async (b: unknown, o?: string) => (await call('POST', '/api/runs', b, o)).status;
    expect(await st({ ...ok, time: fast.time - 3 })).toBe(400);
    expect(await st({ ...ok, board: 'daily-2020-01-01' })).toBe(410);
    expect(await st({ ...ok, board: 'demo-aaaaaaaaaa' })).toBe(410);
    expect(await st({ ...ok, linkedin: 'https://evil.test/in/ann' })).toBe(400);
    expect(await st({ ...ok, key: 'x' })).toBe(400);
    expect(await st({ ...ok, name: ' ' })).toBe(400);
    expect(await st(ok, 'https://evil.test')).toBe(403);
    expect(linkedInHref('javascript:alert(1)')).toBeNull();
    expect((await call('GET', "/api/runs?board=x' OR 1=1")).status).toBe(400);
  });
  test('a career is shared only by the person racing it, and comes down with everything on it', async () => {
    const lap = { ...fast, board, name: 'Bob', key: bob };
    expect((await call('POST', '/api/runs', lap)).status).toBe(403);
    expect((await call('POST', '/api/runs', { ...lap, profile: DEMO_PROFILE })).status).toBe(400);
    expect(
      (await call('POST', '/api/runs', { ...lap, key: ann, name: 'Ann', profile: { ...mine, slug: 'secret' } })).status,
    ).toBe(200);
    expect((await call('POST', '/api/runs', lap)).status).toBe(200);
    const c = (await call('GET', '/api/careers')).body.careers;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ name: 'Ann', racers: 2 });
    expect(c[0].profile.slug).toBeUndefined();
    expect('track-' + trackId(c[0].profile)).toBe(board);
    expect((await call('DELETE', '/api/runs', { key: ann })).status).toBe(200);
    expect((await call('GET', '/api/careers')).body.careers).toHaveLength(0);
    expect((await call('GET', '/api/runs?board=' + board)).body.runs).toHaveLength(0);
    expect((await call('GET', '/api/runs?board=' + demo)).body.runs.map((r: any) => r.name)).toEqual(['Bobby']);
  });
});
