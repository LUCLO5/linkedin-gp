import { useEffect, useState } from 'react';
import { DEMO_PROFILE, dailyProfile, utcDay } from '../career/demo';
import type { CareerProfile } from '../career/types';
import { Entry, leaderboard, verify } from '../records/leaderboard';
import { fmtTime, medalFor, Pace, paceCars } from '../records/medals';
import { generateTrack } from '../track/generate';
import type { Track } from '../track/types';
import { boardOf } from './App';

export function Boards({
  onBack,
  current,
  onRace,
}: {
  onBack: () => void;
  current: { profile: CareerProfile; track: Track } | null;
  onRace: (p: CareerProfile, e: Entry) => void;
}) {
  const [tab, setTab] = useState<'daily' | 'demo' | 'mine'>('daily'),
    [rows, setRows] = useState<Entry[] | null>(null),
    [err, setErr] = useState(''),
    [scope, setScope] = useState(''),
    [paces, setPaces] = useState<Pace[]>([]);
  const profile = tab === 'daily' ? dailyProfile(utcDay()) : tab === 'demo' ? DEMO_PROFILE : current!.profile;
  useEffect(() => {
    let on = true;
    setRows(null);
    setErr('');
    void (async () => {
      try {
        const lb = await leaderboard();
        if (!on) return;
        setScope(lb.scope);
        const t = tab === 'mine' ? current!.track : generateTrack(profile);
        setPaces(paceCars(t));
        const all = await lb.list(boardOf(t).id);
        const good: Entry[] = [];
        for (const e of all) {
          if (!on) return;
          if (verify(t, e)) good.push(e);
          await new Promise((r) => setTimeout(r));
        }
        if (on) setRows(good);
      } catch {
        if (on) setErr('The leaderboard did not answer. Check the connection and open this page again.');
      }
    })();
    return () => {
      on = false;
    };
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <main className="sheet">
      <div className="sheet-in narrow">
        <header>
          <button className="ghost" onClick={onBack}>
            Back
          </button>
          <h1>Leaderboards</h1>
        </header>
        <div className="tabs" role="tablist">
          {(
            [['daily', 'Daily'], ['demo', 'Demo track'], ...(current ? [['mine', current.profile.name]] : [])] as [
              'daily' | 'demo' | 'mine',
              string,
            ][]
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        {err ? (
          <p className="err" role="alert">
            {err}
          </p>
        ) : rows === null ? (
          <p role="status">Checking times…</p>
        ) : rows.length === 0 ? (
          <p className="lead">
            Nobody has posted a time here yet. Finish a race on this track and choose Post my time.
          </p>
        ) : (
          <ol className="board">
            {rows.map((e, i) => {
              const m = medalFor(e.time, paces);
              return (
                <li key={e.id}>
                  <b className="n">{i + 1}</b>
                  <i className={'dot ' + (m ?? '')} />
                  <span>{e.name}</span>
                  <time>{fmtTime(e.time)}</time>
                  <button className="ghost" onClick={() => onRace(profile, e)}>
                    Race
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        <p className="hint">
          {scope === 'shared'
            ? 'Shared with everyone who can open this page. Each lap is driven again from its recorded inputs, and any that miss their posted time are left out.'
            : scope === 'device'
              ? 'This copy of the game has no shared database, so these are times posted on this device.'
              : ''}
        </p>
      </div>
    </main>
  );
}
