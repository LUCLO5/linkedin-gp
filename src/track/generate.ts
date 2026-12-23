import { analyzeCareer, Field, Stage, yearsOfExperience } from '../career/analyze';
import type { CareerProfile } from '../career/types';
import { clamp, dcos, dsin, PI, smooth } from '../core/dmath';
import { hash32, Rng } from '../core/rng';
import { TRACK_CONFIG, TrackConfig } from './config';
import { solveRacingLine } from './racingLine';
import type { CertToken, Landmark, Ramp, SkillZone, Track, TrackStage, Turn } from './types';

const DEG = PI / 180;

/** Only what shapes the race goes into the id, in a fixed order, so equal data always gives an equal track. */
export function profileKey(p: CareerProfile): string {
  return JSON.stringify([
    p.name.trim(),
    p.asOf,
    p.positions.map((q) => [q.company, q.title, q.start, q.end]),
    p.education.map((e) => [e.school, e.degree, e.start, e.end]),
    p.certifications.map((c) => [c.name, c.date]),
    p.skills,
    p.milestones.map((m) => [m.title, m.date]),
  ]);
}
export const trackId = (p: CareerProfile) => {
  const k = profileKey(p);
  return (
    hash32(k).toString(36).padStart(7, '0') +
    hash32('b' + k)
      .toString(36)
      .padStart(7, '0')
      .slice(0, 3)
  );
};

/** How a line of work drives: [sweeper, esses, corner, kink] weights and a radius scale. */
const CHARACTER: Record<Field, { w: [number, number, number, number]; r: number }> = {
  finance: { w: [5, 2, 2, 1], r: 1.1 },
  engineering: { w: [1, 5, 3, 1], r: 0.92 },
  product: { w: [3, 3, 3, 1], r: 1 },
  design: { w: [4, 4, 1, 1], r: 1.05 },
  sales: { w: [5, 1, 2, 2], r: 1.15 },
  people: { w: [4, 3, 1, 2], r: 1.05 },
  operations: { w: [2, 2, 5, 1], r: 0.95 },
  health: { w: [3, 3, 3, 1], r: 1 },
  education: { w: [5, 2, 1, 2], r: 1.1 },
  general: { w: [3, 3, 2, 2], r: 1 },
};

interface Piece {
  len: number;
  angle: number;
}

class Layout {
  pieces: Piece[] = [];
  s = 0;
  local = 0;
  climbs: { s0: number; s1: number; dy: number }[] = [];
  turns: Turn[] = [];
  ramps: Ramp[] = [];
  bridges: [number, number][] = [];
  y: number;
  constructor(
    public rng: Rng,
    public cfg: TrackConfig,
  ) {
    this.y = cfg.altitude.start;
  }

  straight(len: number) {
    this.pieces.push({ len, angle: 0 });
    this.s += len;
  }
  arc(angle: number, radius: number) {
    const len = Math.abs(angle) * radius;
    if (Math.abs(angle) >= 18 * DEG)
      this.turns.push({ s0: this.s, s1: this.s + len, apex: this.s + len / 2, angle, radius });
    this.pieces.push({ len, angle });
    this.s += len;
    this.local += angle;
  }
  /** Picks the side that keeps the road heading onward, so it can never cross itself. */
  side(angle: number): 1 | -1 {
    const room = this.cfg.maxHeading;
    const l = this.local + angle <= room,
      r = this.local - angle >= -room;
    if (l && r) return this.rng.chance(0.5 - 0.3 * (this.local / room)) ? 1 : -1;
    return l ? 1 : r ? -1 : this.local > 0 ? -1 : 1;
  }
  turn(angle: number, radius: number) {
    this.arc(this.side(angle) * angle, radius);
  }
  raise(dy: number, run: number, from = this.s) {
    const next = clamp(this.y + dy, this.cfg.altitude.min, this.cfg.altitude.max);
    this.climbs.push({ s0: from, s1: from + run, dy: next - this.y });
    this.y = next;
  }
}

function layRole(L: Layout, budget: number, field: Field) {
  const { rng } = L;
  const c = CHARACTER[field];
  const end = L.s + budget;
  while (L.s < end) {
    const left = end - L.s;
    if (left < 90) {
      L.straight(left);
      break;
    }
    const total = c.w.reduce((a, b) => a + b, 0);
    let pick = rng.range(0, total),
      k = 0;
    while (k < 3 && pick > c.w[k]) {
      pick -= c.w[k];
      k++;
    }
    if (rng.chance(0.35)) L.raise(rng.range(-3, 3.5), 120);
    if (k === 0) {
      L.turn(rng.range(30, 62) * DEG, rng.range(120, 210) * c.r);
      L.straight(rng.range(40, 110));
    } else if (k === 1) {
      const a = rng.range(32, 50) * DEG,
        r = rng.range(66, 92) * c.r,
        d = L.side(a);
      L.arc(d * a, r);
      L.straight(rng.range(14, 26));
      L.arc(-d * a * 1.6, r);
      L.straight(rng.range(14, 26));
      L.arc(d * a * 0.6, r * 1.2);
      L.straight(rng.range(50, 110));
    } else if (k === 2) {
      L.straight(rng.range(30, 70));
      L.turn(rng.range(58, 84) * DEG, rng.range(56, 76) * c.r);
      L.straight(rng.range(60, 130));
    } else {
      L.turn(rng.range(16, 26) * DEG, rng.range(70, 110));
      L.straight(rng.range(70, 140));
    }
  }
}

function build(profile: CareerProfile, stages: Stage[], seed: number, cfg: TrackConfig): Track | null {
  const rng = new Rng(seed);
  const L = new Layout(rng, cfg);
  const years = yearsOfExperience(profile);
  const target = clamp(cfg.length.base + cfg.length.perYear * years, cfg.length.min, cfg.length.max);
  const weights = stages.map((s) => (s.kind === 'gap' ? 0 : Math.sqrt(s.months) * (s.kind === 'education' ? 0.6 : 1)));
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const out: TrackStage[] = [];

  stages.forEach((st, i) => {
    const s0 = L.s,
      turns0 = L.turns.length;
    let budget = Math.max(
      st.kind === 'education' ? cfg.length.minEducation : cfg.length.minPerRole,
      (target * weights[i]) / weightSum,
    );
    if (st.kind === 'education') {
      L.straight(190);
      layRole(L, budget - 190, 'education');
    } else if (st.kind === 'gap') {
      const b = cfg.bridge,
        len = clamp(b.base + b.perMonth * st.months, b.min, b.max);
      L.climbs.push({ s0: L.s, s1: L.s + len / 2, dy: b.arch }, { s0: L.s + len / 2, s1: L.s + len, dy: -b.arch });
      L.straight(len);
      L.straight(40);
    } else {
      if (st.transition === 'promotion') {
        const p = cfg.promotion,
          gained = Math.max(1, st.level - (stages[i - 1]?.level ?? 0));
        L.straight(30);
        L.raise(p.climb + p.perLevel * (gained - 1), p.climbRun);
        const r0 = L.s;
        L.straight(p.climbRun + p.kickerRun);
        L.ramps.push({ s0: r0, lip: L.s, label: st.title, stage: i });
        L.straight(p.landing);
      } else if (st.transition === 'change') {
        const c = cfg.change,
          a = rng.range(c.minAngle, c.maxAngle) * DEG;
        const dir = L.local >= 0 ? -1 : 1,
          setup = clamp(a / 2 - Math.abs(L.local), 0, 1);
        if (setup > 0.12) {
          L.arc(-dir * setup, 100);
          L.straight(rng.range(50, 90));
        }
        L.raise(-c.descend, 130);
        L.straight(50);
        L.arc(dir * a, c.radius);
        L.straight(80);
      } else if (st.transition === 'move') {
        const c = cfg.move,
          a = rng.range(c.minAngle, c.maxAngle) * DEG;
        L.raise(-c.descend, 120);
        L.straight(45);
        L.turn(a, c.radius);
        L.straight(60);
      } else L.straight(60);
      layRole(L, Math.max(90, budget - (L.s - s0)), st.field);
    }
    out.push({ ...st, index: i, s0, s1: L.s, turns: L.turns.length - turns0 });
  });
  const finishS = L.s + 30;
  out[out.length - 1].s1 = finishS;
  L.straight(30 + 240); // run-off past the line

  // --- sample the pieces ---
  const ds = cfg.sampleSpacing,
    n = Math.floor(L.s / ds) + 1;
  const raw = new Float64Array(n);
  {
    let a = 0;
    for (const p of L.pieces) {
      const k = p.len ? p.angle / p.len : 0;
      for (let i = Math.ceil(a / ds); i * ds < a + p.len && i < n; i++) raw[i] = k;
      a += p.len;
    }
  }
  const box = (src: Float64Array, w: number) => {
    const o = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let t = 0,
        c = 0;
      for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) {
        t += src[j];
        c++;
      }
      o[i] = t / c;
    }
    return o;
  };
  const kappa = box(box(raw, 4), 3);
  const bend = ((rng.chance(0.5) ? 1 : -1) * rng.range(30, 75) * DEG) / L.s;
  const x = new Float64Array(n),
    y = new Float64Array(n),
    z = new Float64Array(n),
    tx = new Float64Array(n),
    tz = new Float64Array(n),
    heading = new Float64Array(n);
  let h = 0;
  for (let i = 0; i < n; i++) {
    if (i * ds > 200 && i * ds < finishS) kappa[i] += bend;
    heading[i] = h;
    tx[i] = dsin(h);
    tz[i] = dcos(h);
    if (i < n - 1) {
      h += kappa[i] * ds;
      x[i + 1] = x[i] + dsin(h - (kappa[i] * ds) / 2) * ds;
      z[i + 1] = z[i] + dcos(h - (kappa[i] * ds) / 2) * ds;
    }
  }
  for (let i = 0; i < n; i++) {
    let e = cfg.altitude.start;
    const s = i * ds;
    for (const c of L.climbs) e += c.dy * smooth((s - c.s0) / (c.s1 - c.s0));
    y[i] = e;
  }
  const p = cfg.promotion;
  for (const r of L.ramps) {
    const peak = (p.kickerSlope * p.kickerRun) / 2;
    for (let i = 0; i < n; i++) {
      const s = i * ds,
        u = s - (r.lip - p.kickerRun);
      if (u > 0 && s <= r.lip) y[i] += (p.kickerSlope * u * u) / (2 * p.kickerRun);
      else if (s > r.lip && s < r.lip + 90) y[i] -= (p.drop - peak) * (1 - smooth((s - r.lip) / 90));
    }
  }
  // --- the road must never come near itself ---
  const clear = cfg.halfWidth * 2 + 16,
    skip = Math.ceil(90 / ds);
  for (let i = 0; i < n; i += 4)
    for (let j = i + skip; j < n; j += 4) {
      const dx = x[i] - x[j],
        dz = z[i] - z[j],
        d2 = dx * dx + dz * dz;
      if (d2 < clear * clear) return null;
      if (d2 > 40000) j += 40;
    }

  const bank = box(
    kappa.map((k) => clamp(-k * 6.5, -0.11, 0.11)),
    6,
  );
  const stageOf = new Uint8Array(n);
  for (const s of out) for (let i = Math.ceil(s.s0 / ds); i < n; i++) stageOf[i] = s.index;

  const track: Track = {
    id: trackId(profile),
    seed,
    n,
    ds,
    length: finishS - 60,
    half: cfg.halfWidth,
    x,
    y,
    z,
    tx,
    tz,
    heading,
    kappa,
    bank,
    line: new Float64Array(n),
    lineSpeed: new Float64Array(n),
    stageOf,
    stages: out,
    turns: L.turns,
    skills: [],
    certs: [],
    landmarks: [],
    ramps: L.ramps,
    startS: 60,
    finishS,
    difficulty: { score: 0, stars: 1, name: '' },
    climb: 0,
  };
  place(track, profile, rng, cfg);
  solveRacingLine(track, cfg.physicsHints);
  rate(track);
  for (let i = 1; i < n; i++) track.climb += Math.max(0, y[i] - y[i - 1]);
  return track;
}

/** Where on the road a calendar month falls. */
export function monthToS(t: Track, m: number): number {
  let best = t.stages[0];
  for (const s of t.stages) if (s.start <= m) best = s;
  const f = clamp((m - best.start) / Math.max(1, best.end - best.start), 0.12, 0.92);
  return best.s0 + (best.s1 - best.s0) * f;
}

function place(t: Track, p: CareerProfile, rng: Rng, cfg: TrackConfig) {
  const used: [number, number][] = t.ramps.map((r) => [r.lip - 70, r.lip + 150]);
  for (const s of t.stages) used.push([s.s0 - 24, s.s0 + 30]);
  used.push([0, t.startS + 80], [t.finishS - 60, 1e9]);
  const curv = (s: number) => Math.abs(t.kappa[clamp(Math.round(s / t.ds), 0, t.n - 1)]);
  const find = (s: number, len: number, maxK: number) => {
    for (let step = 0; step < 90; step++)
      for (const sg of [1, -1]) {
        const a = s + sg * step * 10,
          b = a + len;
        if (a < 0 || b > t.finishS) continue;
        if (used.some((u) => a < u[1] && b > u[0])) continue;
        if (curv(a) > maxK || curv(b) > maxK || curv((a + b) / 2) > maxK) continue;
        used.push([a - 14, b + 14]);
        return a;
      }
    return null;
  };
  const marks: Landmark[] = [];
  for (const m of [...p.milestones].sort((a, b) => a.date - b.date).slice(0, cfg.milestones.max)) {
    const s = find(monthToS(t, m.date), 30, 0.02);
    if (s !== null) marks.push({ s: s + 15, side: rng.chance(0.5) ? 1 : -1, label: m.title, date: m.date });
  }
  const zones: SkillZone[] = [],
    sk = p.skills.slice(0, cfg.skills.max);
  sk.forEach((label, i) => {
    const s = find(t.startS + (t.length * (i + 0.7)) / (sk.length + 0.4), cfg.skills.length, 0.004);
    if (s !== null) zones.push({ s0: s, s1: s + cfg.skills.length, d: rng.pick([-4, 0, 4]), label });
  });
  const certs: CertToken[] = [];
  p.certifications.slice(0, cfg.certifications.max).forEach((c, i, a) => {
    const at = c.date !== null ? monthToS(t, c.date) : t.startS + (t.length * (i + 1)) / (a.length + 1);
    const s = find(at, 10, 1);
    if (s !== null) certs.push({ s: s + 5, d: rng.pick([-5, -2.5, 2.5, 5]), label: c.name, date: c.date });
  });
  t.landmarks = marks.sort((a, b) => a.s - b.s);
  t.skills = zones.sort((a, b) => a.s0 - b.s0);
  t.certs = certs.sort((a, b) => a.s - b.s);
}

function rate(t: Track) {
  const km = t.length / 1000;
  let tight = 0;
  for (const u of t.turns) tight += clamp((130 - u.radius) / 85, 0, 1.1) * Math.abs(u.angle);
  let slow = 0,
    c = 0;
  for (let i = 0; i < t.n; i++)
    if (i * t.ds < t.finishS) {
      slow += t.lineSpeed[i];
      c++;
    }
  const score = clamp((tight / km) * 1.5 + (80 - slow / c) * 0.09 + t.ramps.length * 0.12 + km * 0.12, 0, 6);
  const stars = clamp(Math.round((score - 2.6) * 1.75), 1, 5);
  t.difficulty = {
    score,
    stars,
    name: ['Steady climb', 'Open road', 'Demanding', 'Relentless', 'Career-defining'][stars - 1],
  };
}

export function generateTrack(profile: CareerProfile, cfg: TrackConfig = TRACK_CONFIG): Track {
  const stages = analyzeCareer(profile);
  const base = hash32(profileKey(profile));
  for (let attempt = 0; attempt < 40; attempt++) {
    const t = build(profile, stages, (base + Math.imul(attempt, 0x9e3779b1)) >>> 0, cfg);
    if (t) return t;
  }
  throw new Error('This profile could not be laid out without the road crossing itself.');
}
