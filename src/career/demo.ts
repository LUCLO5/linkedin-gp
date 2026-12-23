import { CareerProfile, ym } from './types';
import { Rng } from '../core/rng';

/** A made-up person. No real profile was read to build this. */
export const DEMO_PROFILE: CareerProfile = {
  name: 'Noor Castellan',
  headline: 'VP Product at Meridian Freight',
  slug: 'demo',
  asOf: ym(2026, 12),
  education: [
    {
      school: 'Harborview State University',
      degree: 'BSc Industrial Engineering',
      start: ym(2010, 9),
      end: ym(2014, 6),
    },
  ],
  positions: [
    { company: 'Kestrel Logistics', title: 'Operations Analyst', start: ym(2014, 8), end: ym(2016, 2) },
    { company: 'Kestrel Logistics', title: 'Senior Operations Analyst', start: ym(2016, 2), end: ym(2017, 9) },
    { company: 'Tidewater Labs', title: 'Product Manager', start: ym(2018, 5), end: ym(2020, 3) },
    { company: 'Tidewater Labs', title: 'Senior Product Manager', start: ym(2020, 3), end: ym(2021, 12) },
    { company: 'Meridian Freight', title: 'Director of Product', start: ym(2022, 1), end: ym(2024, 6) },
    { company: 'Meridian Freight', title: 'VP Product', start: ym(2024, 6), end: null },
  ],
  certifications: [
    { name: 'Lean Six Sigma Green Belt', issuer: 'ASQ', date: ym(2015, 10) },
    { name: 'Certified Scrum Product Owner', issuer: 'Scrum Alliance', date: ym(2018, 11) },
    { name: 'Pragmatic Management Level III', issuer: 'Pragmatic Institute', date: ym(2020, 9) },
    { name: 'SQL for Data Analysis', issuer: 'Online course', date: ym(2016, 8) },
  ],
  skills: ['Product strategy', 'SQL', 'Supply chain', 'Roadmapping', 'User research', 'Forecasting', 'Team leadership'],
  milestones: [
    { title: 'Launched live freight tracking', date: ym(2019, 9) },
    { title: 'Reached 1 million shipments', date: ym(2023, 5) },
  ],
};

const FIRST = [
  'Ines',
  'Tomasz',
  'Kofi',
  'Marguerite',
  'Hiro',
  'Leila',
  'Anders',
  'Camila',
  'Ravi',
  'Odette',
  'Mateo',
  'Sunniva',
];
const LAST = [
  'Varga',
  'Lindqvist',
  'Asante',
  'Belmonte',
  'Tanaka',
  'Haddad',
  'Quill',
  'Ferreira',
  'Menon',
  'Okonjo',
  'Drummond',
  'Solheim',
];
const CO = [
  'Northgate Capital',
  'Lumen & Finch',
  'Copperline Energy',
  'Atlas Robotics',
  'Saltmarsh Studio',
  'Pinnacle Audit',
  'Ferro Works',
  'Brightwater Health',
  'Orbit Foods',
  'Halcyon Rail',
];
const TRACKS: string[][] = [
  ['Junior Accountant', 'Senior Accountant', 'Finance Manager', 'Finance Director', 'CFO'],
  ['Software Engineer', 'Senior Software Engineer', 'Staff Engineer', 'Engineering Manager', 'VP Engineering'],
  ['Marketing Coordinator', 'Marketing Manager', 'Senior Marketing Manager', 'Head of Growth', 'CMO'],
  ['UX Designer', 'Senior UX Designer', 'Design Lead', 'Design Director', 'VP Design'],
  ['Operations Analyst', 'Project Manager', 'Senior Project Manager', 'Operations Director', 'COO'],
];
const SKILLS = [
  'Excel',
  'Negotiation',
  'Python',
  'Public speaking',
  'Budgeting',
  'Hiring',
  'Copywriting',
  'CAD',
  'Data analysis',
  'Coaching',
  'Figma',
  'Contracts',
];
const CERTS = [
  'PMP',
  'CPA',
  'AWS Solutions Architect',
  'Scrum Master',
  'CFA Level I',
  'Google Analytics',
  'First Aid at Work',
  'ISO 9001 Auditor',
];
const FEATS = [
  'Opened a second office',
  'Won industry award',
  'Shipped the big rewrite',
  'First keynote',
  'Hired a team of ten',
  'Closed the largest deal yet',
];

/** Everyone who opens the daily challenge on the same UTC date gets this same invented career. */
export function dailyProfile(day: string): CareerProfile {
  const r = new Rng('daily:' + day);
  let t = ym(2004 + r.int(0, 8), 7);
  const eduEnd = t - 1;
  let ladder = r.int(0, TRACKS.length - 1),
    rung = 0;
  const cos = [...CO];
  const take = () => cos.splice(r.int(0, cos.length - 1), 1)[0];
  let company = take();
  const positions = [];
  const n = r.int(5, 7);
  for (let i = 0; i < n; i++) {
    const len = r.int(13, 34);
    positions.push({ company, title: TRACKS[ladder][rung], start: t, end: i === n - 1 ? null : t + len });
    t += len;
    const roll = r.next();
    if (roll < 0.45) rung = Math.min(4, rung + 1);
    else {
      company = take();
      if (roll < 0.75) {
        ladder = (ladder + r.int(1, 4)) % 5;
        rung = Math.max(0, rung - r.int(0, 1));
      }
      if (r.chance(0.5)) t += r.int(4, 11);
    }
  }
  const asOf = t;
  const s0 = positions[0].start;
  const some = (a: string[], k: number) => {
    const c = [...a];
    return Array.from({ length: k }, () => c.splice(r.int(0, c.length - 1), 1)[0]);
  };
  const when = () => r.int(s0 + 6, asOf - 6);
  const name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
  return {
    name,
    headline: `Daily challenge, ${day}`,
    slug: 'daily-' + day,
    asOf,
    positions,
    education: [
      {
        school: r.pick(['Eastmoor College', 'Port Alder University', 'Fenwick Institute']),
        degree: 'Bachelor’s degree',
        start: eduEnd - 45,
        end: eduEnd,
      },
    ],
    certifications: some(CERTS, r.int(2, 4)).map((c) => ({ name: c, date: when() })),
    skills: some(SKILLS, r.int(5, 8)),
    milestones: some(FEATS, 2)
      .map((title) => ({ title, date: when() }))
      .sort((a, b) => a.date - b.date),
  };
}
export const utcDay = () => new Date().toISOString().slice(0, 10);
