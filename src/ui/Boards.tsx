import { useEffect, useState } from 'react';
import { DEMO_PROFILE, dailyProfile, utcDay } from '../career/demo';
import type { CareerProfile } from '../career/types';
import { Entry, leaderboard, Scope, SharedCareer, verify } from '../records/leaderboard';
import { fmtTime, medalFor, Pace, paceCars } from '../records/medals';
import { generateTrack } from '../track/generate';
import type { Track } from '../track/types';
import { boardOf } from './App';

type Tab = 'daily' | 'demo' | 'careers' | 'here';

/** Opens the racer's profile on LinkedIn, where the visitor can send an invitation themselves. */
const Connect = ({ e }: { e: Entry }) =>
  e.linkedin ? (
    <a
      className="ghost connect"
      href={e.linkedin}
      target="_blank"
      rel="noopener noreferrer nofollow"
      aria-label={`Connect with ${e.name} on LinkedIn`}
    >
      Connect
    </a>
  ) : null;

export function Boards({
  onBack,
  current,
  onRace,
}: {
  onBack: () => void;
  current: { profile: CareerProfile; track: Track } | null;
  onRace: (p: CareerProfile, e: Entry) => void;
}) {
  const [tab, setTab] = useState<Tab>('daily'),
    [rows, setRows] = useState<Entry[] | null>(null),
    [careers, setCareers] = useState<SharedCareer[] | null>(null);
  const [err, setErr] = useState(''),
    [scope, setScope] = useState<Scope | ''>(''),
    [paces, setPaces] = useState<Pace[]>([]),
    [turn, setTurn] = useState(0),
    [asking, setAsking] = useState(false),
    [said, setSaid] = useState('');
  const profile = tab === 'daily' ? dailyProfile(utcDay()) : tab === 'here' && current ? current.profile : DEMO_PROFILE;

  useEffect(() => {
    let on = true;
    setRows(null);
    setCareers(null);
    setErr('');
    void (async () => {
      try {
        const lb = await leaderboard();
        if (!on) return;
        setScope(lb.scope);
        if (tab === 'careers') {
          const c = await lb.careers();
          if (on) setCareers(c);
          return;
        }
        const t = tab === 'here' && current ? current.track : generateTrack(profile),
          all = await lb.runs(boardOf(t).id),
          good: Entry[] = [];
        if (!on) return;
        setPaces(paceCars(t));
        for (const e of all) {
          if (!on) return;
          if (verify(t, e)) good.push(e);
          await new Promise((r) => setTimeout(r));
        }
        if (on) setRows(good);
      } catch (e) {
        if (on) setErr((e as Error).message || 'The leaderboard did not answer. Check the connection and try again.');
      }
    })();
    return () => {
      on = false;
    };
  }, [tab, turn]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async () => {
    setAsking(false);
    try {
      await (await leaderboard()).removeMine();
      setSaid('Everything you posted has been deleted.');
      setTurn((n) => n + 1);
    } catch (e) {
      setSaid((e as Error).message || 'Your posts were not deleted. Try again in a moment.');
    }
  };
  const tabs: [Tab, string][] = [
    ['daily', 'Daily'],
    ['demo', 'Demo track'],
    ['careers', 'Careers'],
    ...(current ? [['here', 'This track'] as [Tab, string]] : []),
  ];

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
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        {err ? (
          <>
            <p className="err" role="alert">
              {err}
            </p>
            <button className="ghost retry" onClick={() => setTurn((n) => n + 1)}>
              Try again
            </button>
          </>
        ) : tab === 'careers' ? (
          careers === null ? (
            <p role="status">Loading careers…</p>
          ) : careers.length === 0 ? (
            <p className="lead">
              Nobody has opened their career for racing yet. Build your track, finish a lap and choose Post my time to
              be first.
            </p>
          ) : (
            <ul className="board">
              {careers.map((c) => {
                const last = c.profile.positions.reduce((a, b) => (b.start >= a.start ? b : a));
                return (
                  <li key={c.board} className="wide">
                    <div className="who">
                      <b>{c.name}</b>
                      <small>
                        {last.title}, {last.company}
                      </small>
                      <small>
                        {fmtTime(c.time)} on their own track, {c.racers} {c.racers === 1 ? 'racer' : 'racers'}
                      </small>
                    </div>
                    <div className="do">
                      <button className="ghost" onClick={() => onRace(c.profile, c)}>
                        Race
                      </button>
                      <Connect e={c} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : rows === null ? (
          <p role="status">Checking times…</p>
        ) : rows.length === 0 ? (
          <p className="lead">
            Nobody has posted a time here yet. Finish a race on this track and choose Post my time.
          </p>
        ) : (
          <ol className="board">
            {rows.map((e, i) => (
              <li key={e.id}>
                <b className="n">{i + 1}</b>
                <div className="who">
                  <b>{e.name}</b>
                  <time>
                    <i className={'dot ' + (medalFor(e.time, paces) ?? '')} />
                    {fmtTime(e.time)}
                  </time>
                </div>
                <div className="do">
                  <button className="ghost" onClick={() => onRace(profile, e)}>
                    Race
                  </button>
                  <Connect e={e} />
                </div>
              </li>
            ))}
          </ol>
        )}
        <p className="hint">
          {scope === 'public'
            ? 'Public: anyone with the game sees these.'
            : scope === 'shared'
              ? 'Shared with the people who can open this page.'
              : scope === 'device'
                ? 'This copy of the game has no server, so these are times posted on this device.'
                : ''}{' '}
          {scope &&
            (tab === 'careers'
              ? 'These are careers people chose to share.'
              : 'Each lap is driven again from its recorded inputs, and any that miss their posted time are left out.')}
          {scope && ' Racers add their own names and LinkedIn links, and nobody checks them.'}
        </p>
        {asking ? (
          <div className="poster-name">
            <p>Delete every time and career you posted from this device? This cannot be undone.</p>
            <div className="row">
              <button className="go" onClick={() => void remove()}>
                Delete my posts
              </button>
              <button className="ghost" onClick={() => setAsking(false)}>
                Keep them
              </button>
            </div>
          </div>
        ) : (
          <button
            className="del"
            onClick={() => {
              setSaid('');
              setAsking(true);
            }}
          >
            Delete my posts
          </button>
        )}
        {said && (
          <p className="say" role="status">
            {said}
          </p>
        )}
      </div>
    </main>
  );
}
