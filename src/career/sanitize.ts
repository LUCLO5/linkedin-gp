import { CareerProfile, Certification, Education, Position, thisMonth, ym } from './types';

export function parseLinkedInUrl(input: string): { slug: string; guess: string } | null {
  const m = input.trim().match(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!m) return null;
  let slug = m[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    /* keep the raw slug */
  }
  const guess = slug
    .replace(/-[0-9a-f]*\d[0-9a-f]*$/i, '')
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
  return { slug, guess };
}

/** The public address of a profile, or null when the text is not one. */
export const linkedInHref = (input: string): string | null => {
  const u = parseLinkedInUrl(input);
  return u && /^[\p{L}\p{N}._~%-]{3,100}$/u.test(u.slug)
    ? `https://www.linkedin.com/in/${encodeURIComponent(u.slug)}`
    : null;
};

export const emptyProfile = (): CareerProfile => ({
  name: '',
  headline: '',
  positions: [],
  education: [],
  certifications: [],
  skills: [],
  milestones: [],
  asOf: thisMonth(),
});

/** Trims, bounds and de-duplicates a profile. Running it twice changes nothing. */
export function cleanProfile(p: CareerProfile): CareerProfile {
  const cut = (s: string | undefined, n = 90) =>
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
  const month = (m: unknown) =>
    typeof m === 'number' && isFinite(m) && m > ym(1940) && m < ym(2100) ? Math.round(m) : null;
  const asOf = Math.max(month(p.asOf) ?? thisMonth(), ...p.positions.map((q) => month(q.start) ?? 0));
  return {
    name: cut(p.name, 60) || 'Unnamed driver',
    headline: cut(p.headline, 120),
    slug: p.slug ? cut(p.slug, 80) : undefined,
    asOf,
    positions: p.positions
      .flatMap((q): Position[] => {
        const s = month(q.start);
        if (s === null) return [];
        const e = month(q.end);
        return [
          {
            company: cut(q.company) || 'Company',
            title: cut(q.title) || 'Role',
            start: s,
            end: e !== null ? Math.max(e, s + 1) : null,
          },
        ];
      })
      .slice(0, 24),
    education: p.education
      .map((e): Education => ({
        school: cut(e.school) || 'School',
        degree: cut(e.degree),
        start: month(e.start),
        end: month(e.end),
      }))
      .slice(0, 8),
    certifications: p.certifications
      .map((c): Certification => ({
        name: cut(c.name) || 'Certification',
        issuer: c.issuer ? cut(c.issuer, 60) : undefined,
        date: month(c.date),
      }))
      .slice(0, 24),
    skills: [...new Set(p.skills.map((s) => cut(s, 40)).filter(Boolean))].slice(0, 24),
    milestones: p.milestones
      .flatMap((m) => {
        const d = month(m.date);
        return d === null ? [] : [{ title: cut(m.title) || 'Milestone', date: d }];
      })
      .slice(0, 12),
  };
}

/** For anything that arrived from outside: a JSON file or a friend's race code. */
export function sanitizeProfile(raw: unknown): CareerProfile {
  const r = (raw ?? {}) as Partial<CareerProfile>;
  const arr = <T>(a: unknown) => (Array.isArray(a) ? a.filter((x) => x != null) : []) as T[];
  return cleanProfile({
    ...emptyProfile(),
    name: String(r.name ?? ''),
    headline: String(r.headline ?? ''),
    asOf: Number(r.asOf) || thisMonth(),
    slug: typeof r.slug === 'string' ? r.slug : undefined,
    positions: arr(r.positions),
    education: arr(r.education),
    certifications: arr(r.certifications),
    skills: arr<unknown>(r.skills).map(String),
    milestones: arr(r.milestones),
  });
}
