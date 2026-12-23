import { describe, expect, test } from 'vitest';
import { analyzeCareer } from '../src/career/analyze';
import { DEMO_PROFILE, dailyProfile } from '../src/career/demo';
import {
  emptyProfile,
  parseLinkedInUrl,
  profileFromCsvs,
  profileFromText,
  sanitizeProfile,
} from '../src/career/importers';
import { CareerProfile, ym } from '../src/career/types';
import { datan2, dcos, dsin } from '../src/core/dmath';
import { assistInput } from '../src/physics/assist';
import { botInput } from '../src/physics/bot';
import { botRun, InputLog, replayRun } from '../src/physics/replay';
import { packInput, VehicleSim } from '../src/physics/vehicle';
import { decodeChallenge, encodeChallenge } from '../src/records/challenge';
import { paceCars } from '../src/records/medals';
import { generateTrack } from '../src/track/generate';

const days = Array.from(
  { length: 60 },
  (_, i) => `2027-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
);
const minimal: CareerProfile = {
  ...emptyProfile(),
  name: 'First Job',
  asOf: ym(2026, 12),
  positions: [{ company: 'A', title: 'Intern', start: ym(2026, 9), end: null }],
};
const long: CareerProfile = {
  ...emptyProfile(),
  name: 'Long',
  asOf: ym(2026, 12),
  positions: Array.from({ length: 22 }, (_, i) => ({
    company: 'Co' + (i >> 1),
    title: ['Analyst', 'Senior Analyst', 'Nurse', 'Software Engineer'][i % 4],
    start: ym(1986) + i * 22,
    end: i === 21 ? null : ym(1986) + i * 22 + (i % 3 ? 22 : 14),
  })),
};

test('deterministic maths matches the platform closely', () => {
  for (let a = -20; a < 20; a += 0.0371) {
    expect(dsin(a)).toBeCloseTo(Math.sin(a), 8);
    expect(dcos(a)).toBeCloseTo(Math.cos(a), 8);
    expect(datan2(dsin(a), dcos(a))).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a)), 7);
  }
});

describe('track generation', () => {
  test('same data, same track; different data, different track', () => {
    const a = generateTrack(DEMO_PROFILE),
      b = generateTrack(structuredClone(DEMO_PROFILE));
    expect(a).toEqual(b);
    const c = structuredClone(DEMO_PROFILE);
    c.positions[2].end = ym(2020, 4);
    expect(generateTrack(c).id).not.toBe(a.id);
  });
  test('career events map to track features', () => {
    const t = generateTrack(DEMO_PROFILE),
      st = analyzeCareer(DEMO_PROFILE);
    expect(t.stages[0].kind).toBe('education');
    expect(t.ramps.length).toBe(st.filter((s) => s.transition === 'promotion').length);
    expect(st.filter((s) => s.kind === 'gap').length).toBe(1);
    expect(t.skills.length).toBe(DEMO_PROFILE.skills.length);
    expect(t.certs.length).toBe(DEMO_PROFILE.certifications.length);
    expect(t.landmarks.length).toBe(2);
    expect(t.y[Math.round(t.finishS / t.ds)]).toBeGreaterThan(t.y[0] + 10);
  });
  test('60 daily careers, a first job and a 40 year career: never self-crossing, all drivable, medals in order', () => {
    for (const p of [minimal, long, DEMO_PROFILE, ...days.map(dailyProfile)]) {
      const t = generateTrack(p);
      let near = 1e9;
      for (let i = 0; i < t.n; i += 6)
        for (let j = i + 60; j < t.n; j += 6) near = Math.min(near, Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]));
      expect(near).toBeGreaterThan(24);
      const [g, s, b] = paceCars(t).map((x) => x.time);
      expect(b).toBeLessThan(600);
      expect(g).toBeLessThan(s);
      expect(s).toBeLessThan(b);
    }
  });
});

describe('driving', () => {
  const t = generateTrack(DEMO_PROFILE);
  test('the car never leaves the road', () => {
    const sim = new VehicleSim(t);
    let r = 1;
    for (let i = 0; i < 20000 && !sim.finished; i++) {
      r = (r * 48271) % 2147483647;
      const q = i % 40 === 0 ? r : 0;
      if (q) last = packInput((q % 15) / 7 - 1, true, q % 11 === 0, q % 5 === 0, q % 3 === 0);
      sim.step(last);
      expect(Math.abs(sim.d)).toBeLessThanOrEqual(t.half);
      expect(Number.isFinite(sim.px + sim.py + sim.pz)).toBe(true);
      expect(sim.py).toBeGreaterThan(sim.groundY() - 0.5);
    }
  });
  let last = 23;
  test('holding full throttle and bouncing off walls is costs seconds, even with perfect steering', () => {
    const sim = new VehicleSim(t);
    while (!sim.finished && sim.tick < 40000) {
      const i = botInput(sim, 9);
      sim.step((i & 15) | 16);
    }
    console.log(
      'flat out',
      sim.finishTime,
      'walls',
      sim.wallHits,
      'paces',
      paceCars(t).map((p) => p.time),
    );
    expect(sim.finishTime).toBeGreaterThan(paceCars(t)[0].time + 3);
  });
  test('driving help rescues a late, wobbly thumb', () => {
    // A quarter second behind the road, over-correcting, never braking.
    const lap = (help: boolean) => {
      const sim = new VehicleSim(t),
        late: number[] = [];
      while (!sim.finished && sim.tick < 40000) {
        late.push((botInput(sim, 1) & 15) - 7);
        const raw = late[Math.max(0, late.length - 30)] / 7 + Math.sin(sim.tick * 0.021) * 0.3;
        const b = packInput(Math.max(-1, Math.min(1, raw)), true, false, false, false);
        sim.step(help ? assistInput(sim, b) : b);
      }
      return { time: sim.finishTime, walls: sim.wallHits };
    };
    const off = lap(false),
      on = lap(true);
    console.log('sloppy thumb', off, 'with help', on);
    expect(on.walls).toBeLessThan(off.walls);
    expect(on.time).toBeLessThan(off.time);
  });
  test('ramps fly and drifts charge a boost', () => {
    let air = 0;
    const sim = new VehicleSim(t);
    while (!sim.finished) {
      sim.step(botInput(sim, 1));
      air = Math.max(air, sim.airTime);
    }
    expect(air).toBeGreaterThan(0.6);
    const d = new VehicleSim(t);
    for (let i = 0; i < 260; i++) d.step(packInput(0, true, false, false, false));
    let tier = 0;
    for (let i = 0; i < 80; i++) {
      d.step(packInput(1, true, false, true, false));
      tier = Math.max(tier, d.tier);
    }
    d.step(packInput(0, true, false, false, false));
    expect(tier).toBeGreaterThan(0);
    expect(d.boosting).toBe(true);
  });
  test('recorded inputs replay to the same time, and race codes survive a round trip', () => {
    const b = botRun(t, 0.95, true),
      again = replayRun(t, b.inputs)!;
    expect(again.time).toBe(b.time);
    const code = encodeChallenge({ profile: DEMO_PROFILE, driver: 'Ann', time: b.time, inputs: b.inputs }),
      c = decodeChallenge('  ' + code + '\n');
    expect(replayRun(generateTrack(c.profile), c.inputs!)!.time).toBe(b.time);
    console.log('code chars', code.length);
    expect(() => decodeChallenge(code.slice(0, 300))).toThrow();
    expect(replayRun(t, new InputLog().finish())).toBeNull();
  });
});

describe('import', () => {
  test('profile links', () => {
    expect(parseLinkedInUrl('https://www.linkedin.com/in/jane-q-doe-4a12b3/?x=1')).toEqual({
      slug: 'jane-q-doe-4a12b3',
      guess: 'Jane Q Doe',
    });
    expect(parseLinkedInUrl('https://evil.com/in/x')).toBeNull();
  });
  test('data archive CSVs', () => {
    const p = profileFromCsvs({
      'Profile.csv': 'First Name,Last Name,Headline\nJane,Doe,"Audit, etc."',
      'x/Positions.csv':
        'Company Name,Title,Description,Location,Started On,Finished On\r\nAcme,Analyst,"multi\nline ""q""",Waco,Jan 2019,Mar 2021\r\nAcme,Senior Analyst,,,Mar 2021,',
      'Skills.csv': 'Name\nExcel\nSQL',
      'Certifications.csv': 'Name,Url,Authority,Started On,Finished On,License Number\nCPA,,TX,May 2022,,',
      'Education.csv': 'School Name,Start Date,End Date,Notes,Degree Name,Activities\nState U,2014,2018,,BBA,',
    });
    expect(p.name).toBe('Jane Doe');
    expect(p.positions).toHaveLength(2);
    expect(p.positions[1]).toMatchObject({ title: 'Senior Analyst', start: ym(2021, 3), end: null });
    expect(p.skills).toEqual(['Excel', 'SQL']);
    expect(p.certifications[0].date).toBe(ym(2022, 5));
  });
  test('text copied from a profile page', () => {
    const dup = (l: string) => l + '\n' + l;
    const p = profileFromText(
      [
        'Riley Marchetti',
        'Audit Associate at Dunmore & Pike',
        '500+ connections',
        'Experience',
        'Dunmore & Pike logo',
        dup('Dunmore & Pike'),
        dup('Full-time · 2 yrs 4 mos'),
        'Senior Audit Associate',
        'Senior Audit Associate',
        dup('Jan 2026 - Present · 1 yr'),
        'Dallas, Texas',
        'Audit Associate',
        'Full-time',
        'Sep 2024 - Jan 2026 · 1 yr 5 mos',
        'Led fieldwork.',
        dup('Project Intern'),
        dup('Brazos Custom Homes · Internship'),
        dup('May 2022 - Dec 2023 · 1 yr 8 mos'),
        'Education',
        'Fenwick University',
        'BBA, Accounting',
        'Aug 2020 – May 2024',
        'Licenses & certifications',
        'Certified Fraud Examiner',
        'ACFE',
        'Issued Mar 2025 · Expires Mar 2028',
        'Skills',
        'Auditing',
        '3 endorsements',
        'Excel',
      ].join('\n'),
    );
    expect(p.positions.map((q) => [q.title, q.company, q.start, q.end])).toEqual([
      ['Senior Audit Associate', 'Dunmore & Pike', ym(2026, 1), null],
      ['Audit Associate', 'Dunmore & Pike', ym(2024, 9), ym(2026, 1)],
      ['Project Intern', 'Brazos Custom Homes', ym(2022, 5), ym(2023, 12)],
    ]);
    expect(p).toMatchObject({
      name: 'Riley Marchetti',
      headline: 'Audit Associate at Dunmore & Pike',
      skills: ['Auditing', 'Excel'],
    });
    expect(p.education[0]).toMatchObject({ school: 'Fenwick University', degree: 'BBA, Accounting' });
    expect(p.certifications[0]).toMatchObject({ name: 'Certified Fraud Examiner', issuer: 'ACFE', date: ym(2025, 3) });
  });
  test('hostile input is tamed', () => {
    const p = sanitizeProfile({
      name: '<img>'.repeat(99),
      positions: [
        { title: 5, company: null, start: 1e99 },
        { title: 'A', company: 'B', start: ym(2020), end: ym(2010) },
      ],
      skills: [null, {}, 'x'],
    });
    expect(p.positions).toHaveLength(1);
    expect(p.positions[0].end).toBe(ym(2020) + 1);
    expect(p.name.length).toBeLessThanOrEqual(60);
    generateTrack(p);
  });
});
