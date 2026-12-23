import { createElement, FormEvent, useMemo, useState } from 'react';
import { yearsOfExperience } from '../career/analyze';
import { parseLinkedInUrl } from '../career/importers';
import { CareerProfile, fmtDuration, fmtRange } from '../career/types';
import { fmtTime, Pace } from '../records/medals';
import { getPB } from '../records/store';
import { PAINTS } from '../render/car';
import type { Track } from '../track/types';
import type { Rival, Settings } from './App';
import { mapGeo, stageColor } from './map';

export const Arrow = ({ dir = 'right' }: { dir?: 'right' | 'left' | 'up' }) => (
  <svg className={'arrow ' + dir} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M13 3l9 9-9 9v-6H2V9h11z" />
  </svg>
);

export function Menu(p: {
  saved: CareerProfile | null;
  settings: Settings;
  set: (s: Partial<Settings>) => void;
  notice: string;
  onUrl: (v: string) => void;
  onDemo: () => void;
  onSaved: () => void;
  onEdit: () => void;
  onFriend: () => void;
  onDaily: () => void;
  onBoards: () => void;
}) {
  const [url, setUrl] = useState(''),
    [err, setErr] = useState('');
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (!parseLinkedInUrl(url)) {
      setErr('Paste a profile link that looks like linkedin.com/in/your-name.');
      return;
    }
    p.onUrl(url);
  };
  return (
    <main className="menu">
      <header>
        <h1>LinkedIn GP</h1>
        <p>
          Your career is the racetrack. Promotions are ramps, breaks are bridges, and a change of direction is exactly
          that.
        </p>
      </header>
      <div className="panel">
        {p.notice && (
          <p className="err" role="alert">
            {p.notice}
          </p>
        )}
        <div className="play">
          {p.saved ? (
            <button className="go" onClick={p.onSaved}>
              Race my career <Arrow />
            </button>
          ) : (
            <button className="go" onClick={p.onDemo}>
              Race the demo <Arrow />
            </button>
          )}
        </div>
        {!p.saved && (
          <>
            <p className="or">or race your own</p>
            <form onSubmit={go} className="url">
              <div>
                <input
                  id="li-url"
                  aria-label="Your LinkedIn profile link"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="linkedin.com/in/your-name"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setErr('');
                  }}
                  aria-invalid={!!err}
                  aria-describedby="li-err"
                />
                <button className="ghost">Build my track</button>
              </div>
              {err && (
                <p id="li-err" className="err" role="alert">
                  {err}
                </p>
              )}
            </form>
          </>
        )}
        <nav className="tiles" aria-label="Other ways to race">
          <button onClick={p.onDaily}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 13v4M10 15h4" />
            </svg>
            Daily track
          </button>
          <button onClick={p.onFriend}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 21V4M5 4h9l-2 4 2 4H5M14 21l5-5M19 21l-5-5" />
            </svg>
            Race a friend
          </button>
          <button onClick={p.onBoards}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 20v-7h6v7M9 20V5h6v15M15 20v-9h6v9M2 20h20" />
            </svg>
            Leaderboards
          </button>
        </nav>
        <details className="more">
          <summary>Car and settings</summary>
          <div className="garage">
            <fieldset>
              <legend>Paint</legend>
              {PAINTS.map((c) => (
                <label key={c.hex} className="swatch" title={c.name}>
                  <input
                    type="radio"
                    name="paint"
                    checked={p.settings.paint === c.hex}
                    onChange={() => p.set({ paint: c.hex })}
                    aria-label={c.name}
                  />
                  <i style={{ background: c.hex }} />
                </label>
              ))}
            </fieldset>
            <button className="chip" onClick={() => p.set({ mph: !p.settings.mph })}>
              {p.settings.mph ? 'mph' : 'km/h'}
            </button>
            <button
              className="chip"
              aria-pressed={!p.settings.muted}
              onClick={() => p.set({ muted: !p.settings.muted })}
            >
              {p.settings.muted ? 'Sound off' : 'Sound on'}
            </button>
            <button className="chip" onClick={p.onEdit}>
              {p.saved ? 'Edit my career' : 'Type my career in'}
            </button>
            {p.saved && (
              <button className="chip" onClick={p.onDemo}>
                Demo track
              </button>
            )}
            <button
              className="chip"
              aria-pressed={p.settings.assist}
              onClick={() => p.set({ assist: !p.settings.assist })}
            >
              {p.settings.assist ? 'Driving help on' : 'Driving help off'}
            </button>
            {createElement('claude-share')}
          </div>
        </details>
      </div>
      <footer>An independent project inspired by git.gp. Not made by or affiliated with LinkedIn.</footer>
    </main>
  );
}

export function CareerMap({
  track,
  active,
  onPick,
  w = 640,
  h = 300,
}: {
  track: Track;
  active?: number | null;
  onPick?: (i: number) => void;
  w?: number;
  h?: number;
}) {
  const g = useMemo(() => mapGeo(track, w, h, 24), [track, w, h]),
    a = g.pt(track.startS),
    b = g.pt(track.finishS);
  return (
    <svg className="map" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Map of the career track">
      <path d={g.path(track.startS, track.finishS)} className="edge" />
      <path d={g.path(track.startS, track.finishS)} className="tar" />
      {track.stages.map((s) => (
        <g
          key={s.index}
          className={'seg' + (active === s.index ? ' on' : '')}
          onClick={() => onPick?.(s.index)}
          onPointerEnter={(e) => e.pointerType === 'mouse' && onPick?.(s.index)}
        >
          <path d={g.path(s.s0, s.s1)} className="hit" />
          <path
            d={g.path(s.s0, s.s1)}
            stroke={stageColor(s)}
            strokeDasharray={s.kind === 'gap' ? '3 5' : undefined}
            className="line"
          />
        </g>
      ))}
      {track.landmarks.map((l) => {
        const q = g.pt(l.s);
        return (
          <circle key={l.s} cx={q[0]} cy={q[1]} r="7" className="mark">
            <title>{l.label}</title>
          </circle>
        );
      })}
      <circle cx={a[0]} cy={a[1]} r="6" className="end" />
      <rect x={b[0] - 6} y={b[1] - 6} width="12" height="12" className="end" />
    </svg>
  );
}

export function Preview({
  track,
  profile,
  paces,
  rival,
  onBack,
  onRace,
}: {
  track: Track;
  profile: CareerProfile;
  paces: Pace[];
  rival: Rival;
  onBack: () => void;
  onRace: () => void;
}) {
  const [sel, setSel] = useState<number | null>(null),
    s = sel === null ? null : track.stages[sel],
    pb = getPB(track.id),
    touch = matchMedia('(pointer: coarse)').matches;
  const gaps = track.stages.filter((x) => x.kind === 'gap').length,
    count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  return (
    <main className="menu preview">
      <header>
        <h1>{profile.name}</h1>
        <p>{profile.headline}</p>
      </header>
      <div className="panel">
        <CareerMap track={track} active={sel} onPick={setSel} h={250} />
        <p className="mapnote">
          {s ? (
            <>
              <b>{s.kind === 'gap' ? `${fmtDuration(s.months)} between jobs` : s.title}</b>{' '}
              {s.kind === 'gap' ? 'became a bridge over open water' : s.place},{' '}
              {fmtRange(s.start, s.ongoing ? null : s.end)}
            </>
          ) : (
            'Tap a stretch of road to see which part of the career it is.'
          )}
        </p>
        <ul className="facts">
          <li>
            {(track.length / 1000).toFixed(1)} km from {yearsOfExperience(profile).toFixed(1)} years of work
          </li>
          <li>{count(track.turns.length, 'turn')}</li>
          <li>{count(track.ramps.length, 'promotion ramp')}</li>
          <li>{count(gaps, 'bridge')}</li>
          <li>{count(track.certs.length, 'certification')} to collect</li>
          <li>{count(track.skills.length, 'skill boost')}</li>
        </ul>
        <div className="diff" aria-label={`Difficulty ${track.difficulty.stars} of 5`}>
          <b>{track.difficulty.name}</b>
          <span>
            {[1, 2, 3, 4, 5].map((i) => (
              <i key={i} className={i <= track.difficulty.stars ? 'on' : ''} />
            ))}
          </span>
        </div>
        <table className="pace">
          <tbody>
            {paces.map((p) => (
              <tr key={p.medal}>
                <th>
                  <i className={'dot ' + p.medal} />
                  {p.medal[0].toUpperCase() + p.medal.slice(1)}
                </th>
                <td>{fmtTime(p.time)}</td>
              </tr>
            ))}
            {pb && (
              <tr>
                <th>
                  <i className="dot you" />
                  Your best
                </th>
                <td>{fmtTime(pb.time)}</td>
              </tr>
            )}
            {rival && (
              <tr>
                <th>
                  <i className="dot rival" />
                  {rival.name}
                </th>
                <td>{fmtTime(rival.time)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="row">
          <button className="ghost" onClick={onBack}>
            Back
          </button>
          <button className="go big" onClick={onRace}>
            Race
          </button>
        </div>
        <p className="keys">
          {touch ? (
            'The car accelerates by itself. Slide your left thumb to steer. Hold Drift in a corner, let go for a boost.'
          ) : (
            <>
              <kbd>W</kbd>
              <kbd>A</kbd>
              <kbd>S</kbd>
              <kbd>D</kbd> or arrows to drive. Hold <kbd>Shift</kbd> in a corner to drift, let go for a boost.{' '}
              <kbd>Space</kbd> spends the boost meter.
            </>
          )}
        </p>
      </div>
    </main>
  );
}
