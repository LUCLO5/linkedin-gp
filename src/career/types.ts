/** Months are counted from year 0: year * 12 + (month - 1). */
export type Month = number;

export interface Position {
  company: string;
  title: string;
  start: Month;
  end: Month | null;
  location?: string;
}
export interface Education {
  school: string;
  degree: string;
  start: Month | null;
  end: Month | null;
}
export interface Certification {
  name: string;
  issuer?: string;
  date: Month | null;
}
export interface Milestone {
  title: string;
  date: Month;
}

export interface CareerProfile {
  name: string;
  headline: string;
  slug?: string;
  positions: Position[];
  education: Education[];
  certifications: Certification[];
  skills: string[];
  milestones: Milestone[];
  /** The month "present" means. Frozen at import so the track does not drift as time passes. */
  asOf: Month;
}

export const ym = (y: number, m = 1): Month => y * 12 + (m - 1);
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtMonth = (m: Month | null) =>
  m === null ? 'Present' : `${NAMES[((m % 12) + 12) % 12]} ${Math.floor(m / 12)}`;
export const fmtRange = (a: Month | null, b: Month | null) =>
  a === null ? fmtMonth(b) : `${fmtMonth(a)} to ${b === null ? 'present' : fmtMonth(b)}`;
export function fmtDuration(months: number): string {
  const y = Math.floor(months / 12),
    m = Math.round(months % 12);
  return [y ? `${y} yr` : '', m ? `${m} mo` : ''].filter(Boolean).join(' ') || '1 mo';
}

/** "2021-03", "Mar 2021", "March 2021", "3/2021", "2021" */
export function parseMonth(s: string | undefined | null): Month | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  if (!t || /present|current|now/.test(t)) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})/);
  if (m) return ym(+m[1], Math.min(12, Math.max(1, +m[2])));
  m = t.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return ym(+m[2], Math.min(12, Math.max(1, +m[1])));
  m = t.match(/([a-z]{3})[a-z.]*\s+(?:\d{1,2},?\s+)?(\d{4})/);
  if (m) {
    const i = NAMES.findIndex((n) => n.toLowerCase() === m![1]);
    return ym(+m[2], i < 0 ? 1 : i + 1);
  }
  m = t.match(/(\d{4})/);
  return m ? ym(+m[1], 1) : null;
}
export const monthInput = (m: Month | null) =>
  m === null ? '' : `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
export const thisMonth = (): Month => {
  const d = new Date();
  return ym(d.getFullYear(), d.getMonth() + 1);
};
