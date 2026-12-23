import { useEffect, useMemo, useState } from 'react';
import { linkedInHref } from '../career/sanitize';
import { CareerProfile, fmtDuration, fmtMonth, fmtRange } from '../career/types';
import { encodeChallenge, encodeInputs } from '../records/challenge';
import { leaderboard } from '../records/leaderboard';
import { fmtTime } from '../records/medals';
import { getSectors, kv } from '../records/store';
import type { Track } from '../track/types';
import { boardOf, Finish, Rival, Settings } from './App';
import { stageColor } from './map';
import { CareerMap } from './Menu';
import { drawPoster } from './poster';

type Downloads = { save(f: { filename: string; data: Blob }): Promise<unknown> };
/** Hosts that sandbox downloads offer their own; everywhere else a plain link works. */
async function saveBlob(blob: Blob, filename: string): Promise<boolean> {
  const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (c?.use) {
    const d = (await c.use('downloads').catch(() => null)) as Downloads | null;
    if (!d) return false;
    await d.save({ filename, data: blob });
    return true;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

export function Results({
  mine,
  track,
  profile,
  finish,
  rival,
  settings,
  onAgain,
  onMenu,
}: {
  mine: boolean;
  track: Track;
  profile: CareerProfile;
  finish: Finish;
  rival: Rival;
  settings: Settings;
  onAgain: () => void;
  onMenu: () => void;
}) {
  const { result: r, medal, newPB, previous } = finish,
    [sel, setSel] = useState<number>(track.stages.length - 1),
    [say, setSay] = useState(''),
    [fallback, setFallback] = useState(''),
    [name, setName] = useState(() => kv.get('driver', '')),
    [posted, setPosted] = useState(false),
    [shareName, setShareName] = useState(false),
    [busy, setBusy] = useState(false),
    [link, setLink] = useState(
      () => kv.get('linkedin', '') || (mine && profile.slug ? `linkedin.com/in/${profile.slug}` : ''),
    );
  const best = getSectors(track.id),
    sectors = track.stages.map((s, i) => ({
      s,
      t: (r.splits[i + 1] ?? r.time) - (r.splits[i] ?? 0),
      best: finish.bestSectors[i],
      pb: best[i],
    }));
  const poster = useMemo(
    () => drawPoster(track, profile.name, r, medal, finish.still),
    [track, profile, r, medal, finish.still],
  );
  const [img, setImg] = useState('');
  useEffect(() => {
    try {
      setImg(poster.toDataURL('image/jpeg', 0.92));
    } catch {
      setImg('');
    }
  }, [poster]);
  const s = track.stages[sel],
    sec = sectors[sel],
    speed = Math.round(r.topSpeed * (settings.mph ? 2.23694 : 3.6)),
    u = settings.mph ? 'mph' : 'km/h';
  const inside = <T extends { s: number } | { s0: number }>(a: T[]) =>
    a.filter((x) => {
      const q = 's' in x ? x.s : x.s0;
      return q >= s.s0 && q < s.s1;
    });
  const copy = async (t: string, ok: string) => {
    setFallback('');
    try {
      await navigator.clipboard.writeText(t);
      setSay(ok);
    } catch {
      setFallback(t);
      setSay('Copying is blocked here. Select the text below and copy it.');
    }
  };
  const code = () =>
    copy(
      encodeChallenge({ profile, driver: name.trim() || profile.name, time: r.time, inputs: r.inputs }),
      'Race code copied. It contains the jobs, dates and skills on this track, so send it to people you trust with them.',
    );
  const brag = () =>
    copy(
      `I raced ${mine ? 'my' : `${profile.name}’s`} career in ${fmtTime(r.time)}${medal ? ` and took ${medal}` : ''}. ${(track.length / 1000).toFixed(1)} km, ${track.turns.length} turns, ${track.ramps.length} promotion ramps. LinkedIn GP`,
      'Result copied.',
    );
  const save = async () => {
    const b = await new Promise<Blob | null>((q) => poster.toBlob(q, 'image/png'));
    try {
      setSay(
        b && (await saveBlob(b, 'linkedin-gp-result.png'))
          ? 'Poster saved.'
          : 'Saving is not available here. Press and hold the poster to save it.',
      );
    } catch {
      setSay('The poster was not saved.');
    }
  };
  const board = boardOf(track),
    // Another person's career stays theirs: a lap on it can be posted only if they opened it themselves.
    sharing = mine && board.kind === 'track';
  const post = async () => {
    const n = name.trim(),
      li = link.trim() ? linkedInHref(link) : null;
    if (!n) return setSay('Enter the name to show on the leaderboard.');
    if (link.trim() && !li)
      return setSay(
        'That LinkedIn link does not look right. It should be like linkedin.com/in/your-name, or leave it empty.',
      );
    setBusy(true);
    try {
      const lb = await leaderboard(),
        rank = await lb.submit({
          board: board.id,
          name: n.slice(0, 24),
          linkedin: li,
          time: r.time,
          inputs: encodeInputs(r.inputs),
          profile: sharing ? { ...profile, slug: undefined } : undefined,
        });
      kv.set('driver', n);
      kv.set('linkedin', li ?? '');
      setPosted(true);
      setShareName(false);
      setSay(
        (lb.scope === 'device' ? 'Posted on this device. This copy of the game has no server.' : 'Posted.') +
          (rank ? ` Your best here is in place ${rank}.` : ''),
      );
    } catch (e) {
      setSay((e as Error).message || 'Your time was not posted. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="sheet results">
      <div className="sheet-in">
        <section className="top">
          <div className="big">
            <p>{profile.name}</p>
            <h1>{fmtTime(r.time)}</h1>
            <p className="verdict">
              {medal && <span className={'medal ' + medal}>{medal[0].toUpperCase() + medal.slice(1)}</span>}
              {newPB
                ? previous
                  ? `New personal best, ${(previous - r.time).toFixed(3)} s faster`
                  : 'First time on this track'
                : `${(r.time - previous!).toFixed(3)} s off your best`}
              {rival &&
                `. ${r.time < rival.time ? `You beat ${rival.name} by` : `${rival.name} won by`} ${Math.abs(r.time - rival.time).toFixed(3)} s`}
            </p>
          </div>
          <div className="row">
            <button className="go big" autoFocus onClick={onAgain}>
              Race again
            </button>
            <button className="ghost" onClick={onMenu}>
              Menu
            </button>
          </div>
        </section>
        <dl className="stats">
          <div>
            <dt>Finished</dt>
            <dd>
              {r.position} of {r.field}
            </dd>
          </div>
          <div>
            <dt>Track length</dt>
            <dd>{(track.length / 1000).toFixed(2)} km</dd>
          </div>
          <div>
            <dt>Turns</dt>
            <dd>{track.turns.length}</dd>
          </div>
          <div>
            <dt>Milestones</dt>
            <dd>{track.landmarks.length}</dd>
          </div>
          <div>
            <dt>Top speed</dt>
            <dd>
              {speed} {u}
            </dd>
          </div>
          <div>
            <dt>Skills hit</dt>
            <dd>
              {r.skills} of {track.skills.length}
            </dd>
          </div>
          <div>
            <dt>Certifications</dt>
            <dd>
              {r.certs} of {track.certs.length}
            </dd>
          </div>
          <div>
            <dt>Wall hits</dt>
            <dd>{r.wallHits}</dd>
          </div>
        </dl>
        <section className="career">
          <h2>{mine ? 'Your career, as driven' : 'The career, as driven'}</h2>
          <CareerMap track={track} active={sel} onPick={setSel} h={290} />
          <div className="detail" style={{ borderColor: stageColor(s) }}>
            <h3>{s.kind === 'gap' ? `${fmtDuration(s.months)} between jobs` : s.title}</h3>
            <p>
              {s.kind === 'gap' ? 'Open water, crossed by bridge' : s.place},{' '}
              {fmtRange(s.start, s.ongoing ? null : s.end)}
            </p>
            <p>
              {
                {
                  start: s.kind === 'education' ? 'Where the road starts.' : 'First job.',
                  promotion: 'A promotion, built as a climb and a launch ramp.',
                  change: 'A change of field, built as the sharpest corner on the track.',
                  move:
                    s.kind === 'gap'
                      ? `Every month away added length to the bridge.`
                      : 'A new employer, built as a sweeping bend.',
                }[s.transition]
              }{' '}
              {Math.round(s.s1 - s.s0)} m, {s.turns} {s.turns === 1 ? 'turn' : 'turns'}. You took {sec.t.toFixed(2)} s
              {sec.best ? ', your best yet here' : sec.pb != null ? `; your best is ${sec.pb.toFixed(2)} s` : ''}.
            </p>
            {[
              ...inside(track.landmarks).map((l) => `Milestone: ${l.label}, ${fmtMonth(l.date)}`),
              ...inside(track.certs).map((l) => `Certification: ${l.label}`),
              ...inside(track.skills).map((l) => `Skill: ${l.label}`),
            ].map((x) => (
              <span className="tagline" key={x}>
                {x}
              </span>
            ))}
          </div>
          <ol className="sectors">
            {sectors.map(({ s: q, t, best: b }) => (
              <li key={q.index}>
                <button aria-pressed={sel === q.index} onClick={() => setSel(q.index)}>
                  <i style={{ background: stageColor(q) }} />
                  <span>{q.kind === 'gap' ? 'Career break' : q.title}</span>
                  <time className={b ? 'best' : ''}>{t.toFixed(2)}</time>
                </button>
              </li>
            ))}
          </ol>
          <p className="hint">Times in yellow are your best for that sector.</p>
        </section>
        <section className="share">
          <div>{img && <img src={img} alt={`Results poster: ${profile.name}, ${fmtTime(r.time)}`} />}</div>
          <div className="acts">
            <h2>Share it</h2>
            <button className="go" onClick={() => void save()}>
              Save poster
            </button>
            <button className="ghost" onClick={() => void code()}>
              Copy race code
            </button>
            <button className="ghost" onClick={() => void brag()}>
              Copy result as text
            </button>
            {!posted &&
              (shareName ? (
                <div className="poster-name">
                  <label>
                    Name on the leaderboard
                    <input id="lb-name" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                  <label>
                    LinkedIn link, so people can connect with you (optional)
                    <input
                      id="lb-link"
                      inputMode="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="linkedin.com/in/your-name"
                      value={link}
                      onChange={(e) => setLink(e.target.value)}
                    />
                  </label>
                  <p className="hint">
                    {sharing
                      ? 'This makes your name, link and lap public, along with the career on this track: jobs, dates, education, skills and certifications. Other people can then race it.'
                      : 'This makes your name, link and lap public.'}{' '}
                    You can delete it from Leaderboards on this device.
                  </p>
                  <button className="go" disabled={busy} onClick={() => void post()}>
                    {busy ? 'Posting…' : sharing ? 'Post and share my career' : 'Post my time'}
                  </button>
                </div>
              ) : (
                <button className="ghost" onClick={() => setShareName(true)}>
                  Post my time
                </button>
              ))}
            {say && (
              <p role="status" className="say">
                {say}
              </p>
            )}
            {fallback && <textarea readOnly rows={4} value={fallback} onFocus={(e) => e.target.select()} />}
          </div>
        </section>
      </div>
    </main>
  );
}
