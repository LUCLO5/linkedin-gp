import { DragEvent, useEffect, useState } from 'react';
import { cleanProfile, emptyProfile, importFiles, profileFromText } from '../career/importers';
import { CareerProfile, Month, monthInput, parseMonth, thisMonth } from '../career/types';

const blankJob = () => ({ company: '', title: '', start: null as Month | null, end: null as Month | null });
type Job = ReturnType<typeof blankJob>;
type Draft = Omit<CareerProfile, 'positions' | 'milestones'> & {
  positions: Job[];
  milestones: { title: string; date: Month | null }[];
};

function MonthField({
  value,
  onChange,
  label,
  disabled,
}: {
  value: Month | null;
  onChange: (m: Month | null) => void;
  label: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(monthInput(value));
  useEffect(() => {
    if (parseMonth(text) !== value) setText(monthInput(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label>
      {label}
      <input
        type="month"
        min="1950-01"
        max="2099-12"
        placeholder="2021-03"
        value={disabled ? '' : text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseMonth(e.target.value));
        }}
      />
    </label>
  );
}

export function ImportScreen({
  link,
  saved,
  onBack,
  onUse,
  onForget,
}: {
  link: { slug: string; guess: string } | null;
  saved: CareerProfile | null;
  onBack: () => void;
  onUse: (p: CareerProfile) => void;
  onForget: () => void;
}) {
  const start = (): Draft => {
    const base =
      link && saved && saved.slug !== link.slug
        ? { ...emptyProfile(), name: link.guess, slug: link.slug }
        : (saved ?? { ...emptyProfile(), name: link?.guess ?? '', slug: link?.slug });
    return { ...base, positions: base.positions.length ? base.positions : [blankJob()] };
  };
  const [d, setD] = useState<Draft>(start),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [read, setRead] = useState(''),
    [over, setOver] = useState(false),
    [skills, setSkills] = useState(() => d.skills.join(', ')),
    [pasted, setPasted] = useState('');
  const up = (p: Partial<Draft>) => setD((o) => ({ ...o, ...p }));
  const list = <K extends 'positions' | 'education' | 'certifications' | 'milestones'>(
    k: K,
    i: number,
    v: Partial<Draft[K][number]>,
  ) => up({ [k]: d[k].map((x, j) => (j === i ? { ...x, ...v } : x)) } as Partial<Draft>);
  const drop = (k: 'positions' | 'education' | 'certifications' | 'milestones', i: number) =>
    up({ [k]: (d[k] as unknown[]).filter((_, j) => j !== i) } as Partial<Draft>);

  const take = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setErr('');
    try {
      const p = await importFiles(files);
      setD({ ...p, slug: link?.slug, milestones: p.milestones });
      setSkills(p.skills.join(', '));
      setRead(
        `Read ${p.positions.length} jobs, ${p.education.length} schools, ${p.skills.length} skills and ${p.certifications.length} certifications. Check them below.`,
      );
    } catch (e) {
      setErr((e as Error).message || 'That file could not be read.');
    } finally {
      setBusy(false);
    }
  };
  const paste = () => {
    const p = profileFromText(pasted);
    setErr('');
    if (!p.positions.length)
      return setErr(
        'No jobs with dates were found in that text. Copy the Experience section, including the dates, or add your jobs below.',
      );
    setD((o) => ({ ...p, name: p.name === 'Unnamed driver' ? o.name : p.name, slug: link?.slug }));
    setSkills(p.skills.join(', '));
    setRead(
      `Read ${p.positions.length} jobs, ${p.education.length} schools and ${p.skills.length} skills. Check them below.`,
    );
  };
  const build = () => {
    const jobs = d.positions.filter((p) => p.title.trim() || p.company.trim());
    if (!jobs.length) return setErr('Add at least one job. It becomes the first stretch of road.');
    const bad = jobs.find((p) => p.start === null);
    if (bad) return setErr(`Add a start month for ${bad.title || bad.company}.`);
    const rev = jobs.find((p) => p.end !== null && p.end < p.start!);
    if (rev) return setErr(`${rev.title || rev.company} ends before it starts. Check the months.`);
    onUse(
      cleanProfile({
        ...d,
        asOf: thisMonth(),
        skills: skills.split(/[,\n]/),
        positions: jobs.map((p) => ({ ...p, start: p.start! })),
        education: d.education.filter((e) => e.school.trim()),
        certifications: d.certifications.filter((c) => c.name.trim()),
        milestones: d.milestones.flatMap((m) =>
          m.title.trim() && m.date !== null ? [{ title: m.title, date: m.date }] : [],
        ),
      }),
    );
  };
  return (
    <main className="sheet">
      <div className="sheet-in">
        <header>
          <button className="ghost" onClick={onBack}>
            Back
          </button>
          <h1>Build your track</h1>
        </header>
        {link && (
          <p className="lead">
            LinkedIn does not let other sites read a profile from its link, so nothing was fetched from linkedin.com/in/
            {link.slug}. Bring the details over yourself instead. It takes about a minute.
          </p>
        )}
        <div
          className={'drop' + (over ? ' over' : '')}
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e: DragEvent) => {
            e.preventDefault();
            setOver(false);
            void take([...e.dataTransfer.files]);
          }}
        >
          <div>
            <b>Fastest: your profile as a PDF</b>
            <p>On a computer, open your LinkedIn profile, choose Resources (or More), then Save to PDF.</p>
          </div>
          <div>
            <b>Most complete: your data archive</b>
            <p>
              In LinkedIn settings, open Data privacy, then Get a copy of your data. Choose the ZIP it sends you. It
              includes certification dates.
            </p>
          </div>
          <label className="go file">
            {busy ? 'Reading…' : 'Choose file'}
            <input
              type="file"
              multiple
              accept=".pdf,.zip,.csv,.json"
              disabled={busy}
              onChange={(e) => {
                void take([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
          </label>
          <small>Files are read inside this page and never uploaded. Your career is saved only on this device.</small>
          <div className="paste">
            <label>
              No file? Open your profile, select everything on the page, copy it, and paste it here.
              <textarea id="f-paste" rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} />
            </label>
            <button className="go" disabled={!pasted.trim()} onClick={paste}>
              Read my jobs
            </button>
          </div>
        </div>
        {read && (
          <p className="ok" role="status">
            {read}
          </p>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}

        <section>
          <h2>You</h2>
          <div className="grid2">
            <label>
              Name
              <input id="f-name" value={d.name} onChange={(e) => up({ name: e.target.value })} />
            </label>
            <label>
              Headline
              <input id="f-head" value={d.headline} onChange={(e) => up({ headline: e.target.value })} />
            </label>
          </div>
        </section>
        <section>
          <h2>Jobs</h2>
          {d.positions.map((p, i) => (
            <div className="item" key={i}>
              <div className="grid2">
                <label>
                  Title
                  <input
                    value={p.title}
                    placeholder="Senior Analyst"
                    onChange={(e) => list('positions', i, { title: e.target.value })}
                  />
                </label>
                <label>
                  Company
                  <input value={p.company} onChange={(e) => list('positions', i, { company: e.target.value })} />
                </label>
                <MonthField label="Started" value={p.start} onChange={(m) => list('positions', i, { start: m })} />
                <MonthField
                  label="Ended (empty if current)"
                  value={p.end}
                  onChange={(m) => list('positions', i, { end: m })}
                />
              </div>
              <button className="del" onClick={() => drop('positions', i)}>
                Remove {p.title || 'job'}
              </button>
            </div>
          ))}
          <button className="ghost" onClick={() => up({ positions: [...d.positions, blankJob()] })}>
            Add a job
          </button>
          <p className="hint">
            A new title at the same company counts as a promotion and builds a ramp. List each title separately.
          </p>
        </section>
        <section>
          <h2>Education</h2>
          {d.education.map((p, i) => (
            <div className="item" key={i}>
              <div className="grid2">
                <label>
                  School
                  <input value={p.school} onChange={(e) => list('education', i, { school: e.target.value })} />
                </label>
                <label>
                  Degree
                  <input value={p.degree} onChange={(e) => list('education', i, { degree: e.target.value })} />
                </label>
                <MonthField label="Started" value={p.start} onChange={(m) => list('education', i, { start: m })} />
                <MonthField label="Finished" value={p.end} onChange={(m) => list('education', i, { end: m })} />
              </div>
              <button className="del" onClick={() => drop('education', i)}>
                Remove {p.school || 'school'}
              </button>
            </div>
          ))}
          <button
            className="ghost"
            onClick={() => up({ education: [...d.education, { school: '', degree: '', start: null, end: null }] })}
          >
            Add a school
          </button>
        </section>
        <section>
          <h2>Skills</h2>
          <label>
            Separate with commas. Up to 12 become boost pads.
            <textarea id="f-skills" rows={2} value={skills} onChange={(e) => setSkills(e.target.value)} />
          </label>
        </section>
        <section>
          <h2>Certifications</h2>
          {d.certifications.map((c, i) => (
            <div className="item" key={i}>
              <div className="grid2">
                <label>
                  Name
                  <input value={c.name} onChange={(e) => list('certifications', i, { name: e.target.value })} />
                </label>
                <MonthField
                  label="Earned (optional)"
                  value={c.date}
                  onChange={(m) => list('certifications', i, { date: m })}
                />
              </div>
              <button className="del" onClick={() => drop('certifications', i)}>
                Remove {c.name || 'certification'}
              </button>
            </div>
          ))}
          <button
            className="ghost"
            onClick={() => up({ certifications: [...d.certifications, { name: '', date: null }] })}
          >
            Add a certification
          </button>
        </section>
        <section>
          <h2>Milestones</h2>
          {d.milestones.map((c, i) => (
            <div className="item" key={i}>
              <div className="grid2">
                <label>
                  What happened
                  <input
                    value={c.title}
                    placeholder="Closed our first round"
                    onChange={(e) => list('milestones', i, { title: e.target.value })}
                  />
                </label>
                <MonthField label="When" value={c.date} onChange={(m) => list('milestones', i, { date: m })} />
              </div>
              <button className="del" onClick={() => drop('milestones', i)}>
                Remove {c.title || 'milestone'}
              </button>
            </div>
          ))}
          <button className="ghost" onClick={() => up({ milestones: [...d.milestones, { title: '', date: null }] })}>
            Add a milestone
          </button>
          <p className="hint">LinkedIn has no field for these. Each one becomes a giant ring you drive through.</p>
        </section>
        <div className="row foot">
          {saved && (
            <button
              className="del"
              onClick={() => {
                onForget();
                setD({ ...emptyProfile(), positions: [blankJob()] });
                setSkills('');
                setRead('Your saved career was removed from this device.');
              }}
            >
              Delete my saved career
            </button>
          )}
          <button className="go big" onClick={build}>
            Build my track
          </button>
        </div>
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
      </div>
    </main>
  );
}
