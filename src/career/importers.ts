import { strFromU8, unzipSync } from 'fflate';
import { CareerProfile, Certification, Education, parseMonth, Position, thisMonth, ym } from './types';

/**
 * LinkedIn does not let other sites read a profile from its URL. The two exports it gives members do
 * work: "Save to PDF" on the profile page, and the data archive under Settings. Files are read in the
 * browser; nothing here makes a network request with their contents.
 */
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

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x)) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x)) rows.push(row);
  const head = rows.shift()?.map((h) => h.trim().toLowerCase()) ?? [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** Files from the LinkedIn data archive, matched by name. */
export function profileFromCsvs(files: Record<string, string>): CareerProfile {
  const p = emptyProfile();
  for (const [path, text] of Object.entries(files)) {
    const name = path.split('/').pop()!.toLowerCase();
    const rows = () => parseCsv(text);
    if (name.startsWith('profile') && !name.includes('summary')) {
      const r = rows()[0];
      if (r) {
        p.name = [r['first name'], r['last name']].filter(Boolean).join(' ');
        p.headline = r['headline'] ?? '';
      }
    } else if (name.startsWith('positions')) {
      for (const r of rows()) {
        const st = parseMonth(r['started on']);
        if (st !== null)
          p.positions.push({
            company: r['company name'],
            title: r['title'],
            start: st,
            end: parseMonth(r['finished on']),
            location: r['location'],
          });
      }
    } else if (name.startsWith('education')) {
      for (const r of rows())
        p.education.push({
          school: r['school name'],
          degree: r['degree name'] ?? '',
          start: parseMonth(r['start date']),
          end: parseMonth(r['end date']),
        });
    } else if (name.startsWith('skills'))
      p.skills.push(
        ...rows()
          .map((r) => r['name'])
          .filter(Boolean),
      );
    else if (name.startsWith('certifications'))
      for (const r of rows())
        p.certifications.push({ name: r['name'], issuer: r['authority'], date: parseMonth(r['started on']) });
    else if (name.startsWith('honors'))
      for (const r of rows()) {
        const d = parseMonth(r['issued on']);
        if (d !== null) p.milestones.push({ title: r['title'], date: d });
      }
  }
  return tidy(p);
}

export interface PdfRun {
  x: number;
  y: number;
  size: number;
  text: string;
  page: number;
}
const DATE = /((?:[A-Za-z]{3,9}\.?\s+)?\d{4})\s*[-–—]\s*(Present|(?:[A-Za-z]{3,9}\.?\s+)?\d{4})/;

/** LinkedIn's "Save to PDF" layout: a sidebar on the left, the career on the right. */
export function profileFromPdfRuns(runs: PdfRun[]): CareerProfile {
  const p = emptyProfile();
  const lines = (side: boolean) => {
    const out: { text: string; size: number; key: number; x: number }[] = [];
    for (const r of runs
      .filter((r) => r.x < 200 === side && r.text.trim())
      .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)) {
      const key = r.page * 10000 - r.y,
        last = out[out.length - 1];
      if (last && Math.abs(last.key - key) < 3) {
        last.text += (/\s$/.test(last.text) || /^\s/.test(r.text) ? '' : ' ') + r.text;
        last.size = Math.max(last.size, r.size);
      } else out.push({ text: r.text, size: r.size, key, x: r.x });
    }
    return out
      .map((l) => ({
        ...l,
        text: l.text
          .replace(/\u00a0/g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      }))
      .filter((l) => l.text && !/^Page \d+ of \d+$/i.test(l.text));
  };

  let sec = '';
  for (const l of lines(true)) {
    if (
      /^(contact|top skills|skills|languages|certifications|honors-awards|honors & awards|publications|patents)$/i.test(
        l.text,
      )
    ) {
      sec = l.text.toLowerCase();
      continue;
    }
    if (sec.includes('skills')) p.skills.push(l.text);
    else if (sec === 'certifications') {
      const prev = p.certifications[p.certifications.length - 1];
      // Long names wrap: a line that starts lower-case or follows a dangling word continues the one above.
      if (prev && (/^[a-z(&]/.test(l.text) || /\b(of|and|for|in|the|with|to)$|[,(&-]$/i.test(prev.name)))
        prev.name += ' ' + l.text;
      else p.certifications.push({ name: l.text, date: null });
    }
  }

  const main = lines(false);
  const top = main.findIndex((l) => /^(summary|experience|education)$/i.test(l.text));
  const head = main.slice(0, top < 0 ? 0 : top);
  if (head.length) {
    const big = head.reduce((a, b) => (b.size > a.size ? b : a));
    p.name = big.text;
    const rest = head.filter((l) => l !== big);
    if (rest.length > 1) rest.pop();
    /* the last line is the location */ p.headline = rest
      .slice(0, 2)
      .map((l) => l.text)
      .join(' ')
      .slice(0, 120);
  }
  sec = '';
  let company = '';
  const body = main.slice(Math.max(0, top));
  for (let i = 0; i < body.length; i++) {
    const l = body[i];
    if (/^(summary|experience|education)$/i.test(l.text)) {
      sec = l.text.toLowerCase();
      company = '';
      continue;
    }
    if (sec === 'experience') {
      const m = l.text.match(DATE);
      if (
        !m ||
        i === 0 ||
        l.text
          .replace(DATE, '')
          .replace(/\(.*?\)/g, '')
          .trim().length > 3
      )
        continue;
      const title = body[i - 1];
      const above = body[i - 2],
        above2 = body[i - 3];
      // Company, then an optional total-duration line when it holds several roles.
      const dur = /^\d+\s+(year|month|yr|mo)/i;
      if (above && dur.test(above.text) && above2) company = above2.text;
      else if (above && !/^(experience)$/i.test(above.text) && above.size > title.size + 0.2) company = above.text;
      else if (!company && above) company = above.text;
      const start = parseMonth(m[1]);
      if (start !== null)
        p.positions.push({ company: company || 'Company', title: title.text, start, end: parseMonth(m[2]) });
    } else if (sec === 'education') {
      const m = l.text.match(
        /\(?\s*((?:[A-Za-z]{3,9}\.?\s+)?\d{4})\s*[-–—]\s*((?:[A-Za-z]{3,9}\.?\s+)?\d{4}|Present)\s*\)?/i,
      );
      if (!m) continue;
      const deg = l.text
        .slice(0, m.index)
        .replace(/[·•(\s]+$/, '')
        .trim();
      const school = body[i - 1]?.text ?? '';
      p.education.push({ school, degree: deg, start: parseMonth(m[1]), end: parseMonth(m[2]) });
    }
  }
  return tidy(p);
}

async function readPdf(buf: ArrayBuffer): Promise<CareerProfile> {
  const pdf = await import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdf.getDocument({ data: new Uint8Array(buf) }).promise;
  const runs: PdfRun[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const c = await (await doc.getPage(n)).getTextContent();
    for (const it of c.items)
      if ('str' in it)
        runs.push({
          x: it.transform[4],
          y: it.transform[5],
          size: Math.abs(it.transform[3]) || it.height,
          text: it.str,
          page: n,
        });
  }
  return profileFromPdfRuns(runs);
}

export async function importFiles(files: File[]): Promise<CareerProfile> {
  const csv: Record<string, string> = {};
  for (const f of files) {
    if (f.size > 60e6) throw new Error(`${f.name} is larger than 60 MB. Unzip it and choose just the CSV files.`);
    const n = f.name.toLowerCase();
    if (n.endsWith('.pdf')) {
      const p = await readPdf(await f.arrayBuffer());
      if (!p.positions.length)
        throw new Error(
          `No dated jobs were found in ${f.name}. Use the PDF from your own profile page (More, then Save to PDF), or type your jobs in below.`,
        );
      return p;
    }
    if (n.endsWith('.json')) return sanitizeProfile(JSON.parse(await f.text()));
    if (n.endsWith('.zip')) {
      const wanted = /(^|\/)(profile|positions|education|skills|certifications|honors)[^/]*\.csv$/i;
      const z = unzipSync(new Uint8Array(await f.arrayBuffer()), {
        filter: (e) => wanted.test(e.name) && e.originalSize < 8e6,
      });
      for (const [k, v] of Object.entries(z)) csv[k] = strFromU8(v);
    } else if (n.endsWith('.csv')) csv[f.name] = await f.text();
  }
  if (!Object.keys(csv).length) throw new Error('Choose the profile PDF, the data archive ZIP, or its CSV files.');
  const p = profileFromCsvs(csv);
  if (!p.positions.length)
    throw new Error('No Positions.csv was found. Include it along with Education, Skills and Certifications.');
  return p;
}

function tidy(p: CareerProfile): CareerProfile {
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
  return tidy({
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
export const cleanProfile = tidy;
