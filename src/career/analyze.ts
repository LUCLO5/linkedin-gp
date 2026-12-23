import { CareerProfile, Month, Position } from './types';

export type Field =
  | 'finance'
  | 'engineering'
  | 'product'
  | 'design'
  | 'sales'
  | 'people'
  | 'operations'
  | 'health'
  | 'education'
  | 'general';

const FIELD_WORDS: [Field, RegExp][] = [
  ['finance', /account|audit|tax|financ|invest|treasur|controller|cpa|bank|equity|actuar|trader|bookkeep/i],
  ['design', /design|creative|ux|ui\b|art |artist|architect(?!.*(software|solution|cloud))|brand|writer|editor/i],
  ['product', /product|program manager|scrum/i],
  [
    'engineering',
    /engineer|develop|software|data|devops|scientist|machine learning|programmer|technolog|cto|it\b|solutions architect/i,
  ],
  ['sales', /sales|account executive|business development|marketing|growth|customer|partnership|realtor/i],
  ['people', /recruit|human resources|\bhr\b|talent|people/i],
  ['health', /nurse|physician|doctor|clinic|medical|pharma|therap|health/i],
  ['education', /teach|professor|tutor|lecturer|research|instructor/i],
  [
    'operations',
    /operation|logistic|supply|project manager|superintendent|construction|coordinator|administrat|manager|analyst|consult/i,
  ],
];
export const classifyField = (title: string): Field => FIELD_WORDS.find(([, r]) => r.test(title))?.[0] ?? 'general';

/** 0 = intern, 8 = founder / chief executive. */
export function seniority(title: string): number {
  const t = title;
  if (/\b(founder|ceo|chief|cfo|cto|coo|cpo|cmo|president|owner)\b/i.test(t) && !/vice president|\bvp\b/i.test(t))
    return 8;
  if (/\bvp\b|vice president|partner\b/i.test(t)) return 7;
  if (/director|head of/i.test(t)) return 6;
  if (/principal|staff|senior manager/i.test(t)) return 5;
  if (/manager|\blead\b|supervisor/i.test(t)) return 4;
  if (/senior|\bsr\b|\biii\b/i.test(t)) return 3;
  if (/intern\b|trainee|apprentice|student/i.test(t)) return 0;
  if (/associate|junior|\bjr\b|assistant|coordinator/i.test(t)) return 1;
  return 2;
}

export type Transition = 'start' | 'promotion' | 'move' | 'change';

export interface Stage {
  kind: 'education' | 'role' | 'gap';
  title: string;
  place: string;
  start: Month;
  end: Month;
  ongoing: boolean;
  months: number;
  field: Field;
  level: number;
  transition: Transition;
}

const GAP_MONTHS = 2;

/** Turns a raw profile into the ordered list of stages that the track generator lays down. */
export function analyzeCareer(p: CareerProfile): Stage[] {
  const stages: Stage[] = [];
  const pos = [...p.positions].sort(
    (a, b) => a.start - b.start || (a.end ?? 1e9) - (b.end ?? 1e9) || (a.title < b.title ? -1 : 1),
  );
  const edu = [...p.education].sort((a, b) => (a.end ?? a.start ?? 0) - (b.end ?? b.start ?? 0));
  const firstStart = pos[0]?.start ?? p.asOf;

  const eduEnd = edu[0]?.end ?? firstStart;
  const eduStart = edu[0]?.start ?? eduEnd - 48;
  stages.push({
    kind: 'education',
    title: edu[0]?.degree || (edu.length ? 'Studies' : 'Starting out'),
    place: edu[0]?.school ?? 'Start of the road',
    start: eduStart,
    end: eduEnd,
    ongoing: false,
    months: Math.max(1, eduEnd - eduStart),
    field: 'education',
    level: 0,
    transition: 'start',
  });

  let coveredTo: Month | null = null;
  let prev: Position | null = null;
  pos.forEach((q, i) => {
    const end = q.end ?? p.asOf;
    if (coveredTo !== null && q.start - coveredTo >= GAP_MONTHS) {
      stages.push({
        kind: 'gap',
        title: 'Career break',
        place: 'Open water',
        start: coveredTo,
        end: q.start,
        ongoing: false,
        months: q.start - coveredTo,
        field: 'general',
        level: seniority(prev!.title),
        transition: 'move',
      });
    }
    const field = classifyField(q.title),
      level = seniority(q.title);
    let transition: Transition = 'start';
    if (prev) {
      const same = norm(prev.company) === norm(q.company);
      const pl = seniority(prev.title),
        pf = classifyField(prev.title);
      if (same && level >= pl) transition = 'promotion';
      else if (pf !== field) transition = 'change';
      else transition = 'move';
    }
    // A role that a promotion replaced ends where the next begins; overlapping jobs keep their real dates in the label.
    const next = pos[i + 1];
    const span = next && next.start < end ? Math.max(1, next.start - q.start) : Math.max(1, end - q.start);
    stages.push({
      kind: 'role',
      title: q.title,
      place: q.company,
      start: q.start,
      end,
      ongoing: q.end === null,
      months: span,
      field,
      level,
      transition,
    });
    coveredTo = Math.max(coveredTo ?? 0, end);
    prev = q;
  });
  return stages;
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function yearsOfExperience(p: CareerProfile): number {
  const spans = p.positions.map((q) => [q.start, q.end ?? p.asOf]).sort((a, b) => a[0] - b[0]);
  let total = 0,
    to = -1;
  for (const [a, b] of spans) {
    const s = Math.max(a, to);
    if (b > s) {
      total += b - s;
      to = b;
    }
  }
  return total / 12;
}
