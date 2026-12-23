import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_PROFILE, dailyProfile, utcDay } from '../career/demo';
import { parseLinkedInUrl, sanitizeProfile } from '../career/importers';
import type { CareerProfile } from '../career/types';
import { GameEngine, GameEvent, GhostEntry, pickQuality, RaceResult } from '../game/engine';
import { replayRun, Trajectory } from '../physics/replay';
import { Challenge, decodeInputString, encodeInputs } from '../records/challenge';
import { Entry } from '../records/leaderboard';
import { Medal, medalFor } from '../records/medals';
import { getPB, kv, saveRun } from '../records/store';
import { PAINTS } from '../render/car';
import { trackId } from '../track/generate';
import type { Track } from '../track/types';
import { Boards } from './Boards';
import { FriendScreen } from './Friend';
import { Hud, HudHandle } from './Hud';
import { ImportScreen } from './ImportScreen';
import { Menu, Preview } from './Menu';
import { Results } from './Results';

export type Screen = 'loading' | 'menu' | 'import' | 'friend' | 'boards' | 'preview' | 'race' | 'results';
export interface Settings {
  paint: string;
  mph: boolean;
  muted: boolean;
  notes: boolean;
  line: boolean;
  /** Light steering and corner-speed help. On by default on phones. */
  assist: boolean;
}
export interface Finish {
  result: RaceResult;
  medal: Medal | null;
  newPB: boolean;
  previous: number | null;
  bestSectors: boolean[];
  still: HTMLCanvasElement | null;
}
export type Rival = { name: string; run: Trajectory; time: number } | null;

const defaults: Settings = {
  paint: PAINTS[0].hex,
  mph: /^en-(US|GB|LR)/.test(navigator.language),
  muted: false,
  notes: true,
  line: true,
  assist: matchMedia('(pointer: coarse)').matches,
};
/** Which leaderboard a track belongs to. Goes by the track itself, so a friend's race code for the demo still posts to the demo board. */
export function boardOf(t: Track): { kind: 'demo' | 'daily' | 'track'; id: string } {
  if (t.id === trackId(DEMO_PROFILE)) return { kind: 'demo', id: 'demo-' + t.id };
  const day = utcDay();
  if (t.id === trackId(dailyProfile(day))) return { kind: 'daily', id: 'daily-' + day };
  return { kind: 'track', id: 'track-' + t.id };
}

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<GameEngine | null>(null),
    hud = useRef<HudHandle>(null);
  const [screen, setScreen] = useState<Screen>('loading'),
    [load, setLoad] = useState({ label: 'Starting', f: 0 }),
    [fail, setFail] = useState('');
  const [track, setTrack] = useState<Track | null>(null),
    [profile, setProfile] = useState<CareerProfile>(DEMO_PROFILE);
  const [saved, setSaved] = useState<CareerProfile | null>(() => {
    const p = kv.get<unknown>('profile', null);
    return p ? sanitizeProfile(p) : null;
  });
  const [draft, setDraft] = useState<{ slug: string; guess: string } | null>(null);
  const [settings, setSettings] = useState<Settings>(() => ({
    ...defaults,
    ...kv.get<Partial<Settings>>('settings', {}),
  }));
  const [rival, setRival] = useState<Rival>(null),
    [finish, setFinish] = useState<Finish | null>(null),
    [paused, setPaused] = useState(false),
    [lost, setLost] = useState(false),
    [introOn, setIntroOn] = useState(false),
    [against, setAgainst] = useState('gold pace');
  const pending = useRef(0);
  const live = useRef({ profile, rival, settings, seenIntro: '' });
  live.current.profile = profile;
  live.current.rival = rival;
  live.current.settings = settings;

  const set = useCallback(
    (s: Partial<Settings>) =>
      setSettings((o) => {
        const n = { ...o, ...s };
        kv.set('settings', n);
        return n;
      }),
    [],
  );
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.setPaint(settings.paint);
    e.sound.setMuted(settings.muted);
    e.assist = settings.assist;
    if (e.showLine !== settings.line) e.setLine(settings.line);
  }, [settings, screen]);

  const loadProfile = useCallback(async (p: CareerProfile, next: Screen, r: ((t: Track) => Rival) | null = null) => {
    const e = engine.current!;
    setScreen('loading');
    setLoad({ label: 'Reading the career', f: 0.02 });
    try {
      const t = await e.load(p, (label, f) => setLoad({ label, f }));
      setTrack(t);
      setProfile(p);
      setRival(r ? r(t) : null);
      e.attract();
      setScreen(next);
      return t;
    } catch (x) {
      setFail((x as Error).message);
      setScreen('menu');
      return null;
    }
  }, []);

  const onEvent = useCallback((ev: GameEvent) => {
    const e = engine.current!;
    hud.current?.event(ev);
    if (ev.type === 'phase') setIntroOn(ev.phase === 'intro');
    if (ev.type === 'action') {
      if (ev.action === 'pause') setPaused(e.paused);
      else if (ev.action === 'restart') startRace(false);
      else if (ev.action === 'notes') set({ notes: !live.current.settings.notes });
      else if (ev.action === 'mute') set({ muted: !live.current.settings.muted });
      else if (ev.action === 'line') set({ line: e.showLine });
    }
    if (ev.type === 'finish') {
      const t = e.track!,
        r = ev.result,
        sectors = t.stages.map((_, i) => (r.splits[i + 1] ?? r.time) - (r.splits[i] ?? 0));
      const s = saveRun(
        t.id,
        { time: r.time, splits: r.splits, inputs: encodeInputs(r.inputs), at: Date.now() },
        sectors,
      );
      const done = { result: r, medal: medalFor(r.time, e.paces), ...s };
      pending.current = window.setTimeout(() => {
        let still: HTMLCanvasElement | null = null;
        try {
          still = e.capture();
        } catch {
          /* the poster draws its own sky */
        }
        setFinish({ ...done, still });
        setScreen('results');
      }, 2300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startRace = useCallback((intro = true) => {
    const e = engine.current!,
      t = e.track!;
    clearTimeout(pending.current);
    e.sound.unlock();
    setFinish(null);
    setPaused(false);
    const ghosts: GhostEntry[] = e.paces.map((p) => ({
      name: p.name,
      color: { gold: '#e2a30f', silver: '#c3cad1', bronze: '#a45a2c' }[p.medal],
      solid: true,
      run: p.run,
    }));
    const pb = getPB(t.id);
    let compare: Trajectory | null = e.paces[0].run;
    if (pb) {
      const run = replayRun(t, decodeInputString(pb.inputs));
      if (run) {
        ghosts.push({ name: 'Your best', color: '#5fc0ff', run });
        compare = run;
      }
    }
    const r = live.current.rival;
    if (r) {
      ghosts.push({ name: r.name, color: '#ff7ab0', run: r.run });
      compare = r.run;
    }
    const first = live.current.seenIntro !== t.id;
    live.current.seenIntro = t.id;
    e.start({ ghosts, compare, intro: intro && first });
    setAgainst(r ? r.name : compare === e.paces[0].run ? 'gold pace' : 'your best');
    hud.current?.reset();
    setScreen('race');
  }, []);

  useEffect(() => {
    let e: GameEngine;
    try {
      e = new GameEngine(canvas.current!, pickQuality());
    } catch {
      setFail(
        'This game needs WebGL 2, and the browser did not provide it. Turn on hardware acceleration or try another browser.',
      );
      return;
    }
    engine.current = e;
    e.onEvent = onEvent;
    e.onLost = () => setLost(true);
    e.onFrame = (h) => hud.current?.frame(h);
    if (location.hash === '#debug') (window as unknown as { __lgp: GameEngine }).__lgp = e;
    else e.run();
    void Promise.race([
      document.fonts.load('800 60px Overpass').then(() => document.fonts.load('900 60px Overpass')),
      new Promise((r) => setTimeout(r, 2500)),
    ]).finally(() => loadProfile(DEMO_PROFILE, 'menu'));
    return () => e.stop();
  }, [loadProfile, onEvent]);

  const menu = () => {
    clearTimeout(pending.current);
    setFinish(null);
    setPaused(false);
    setRival(null);
    engine.current?.attract();
    setScreen('menu');
  };
  const openUrl = (v: string) => {
    const u = parseLinkedInUrl(v);
    setDraft(u);
    setScreen('import');
  };
  const useProfile = (p: CareerProfile) => {
    kv.set('profile', p);
    setSaved(p);
    void loadProfile(p, 'preview');
  };
  const useChallenge = (c: Challenge) =>
    loadProfile(c.profile, 'preview', (t) => {
      const run = c.inputs ? replayRun(t, c.inputs) : null;
      return run ? { name: c.driver, run, time: run.time } : null;
    });
  const raceEntry = (p: CareerProfile, en: Entry) =>
    loadProfile(p, 'preview', (t) => {
      const run = replayRun(t, decodeInputString(en.inputs));
      return run ? { name: en.name, run, time: run.time } : null;
    });

  useEffect(() => {
    if (engine.current)
      engine.current.covered =
        screen === 'import' || screen === 'friend' || screen === 'boards' || screen === 'results';
  }, [screen]);

  if (lost)
    return (
      <div className="stage">
        <main className="panel solo">
          <h1>The graphics stopped</h1>
          <p>The browser took the 3D view away, usually to free up memory. Your career and best times are saved.</p>
          <button className="go big" onClick={() => location.reload()}>
            Reload the game
          </button>
        </main>
      </div>
    );
  if (fail && !engine.current)
    return (
      <div className="stage">
        <main className="panel solo">
          <h1>The race can’t start here</h1>
          <p>{fail}</p>
        </main>
      </div>
    );
  return (
    <div className="stage" data-screen={screen}>
      <canvas ref={canvas} aria-label="3D race view" />
      {screen === 'loading' && (
        <div className="loading" role="status">
          <div className="loadsign">
            <b>{load.label}</b>
            <div className="bar">
              <i style={{ width: `${load.f * 100}%` }} />
            </div>
          </div>
        </div>
      )}
      {screen === 'menu' && (
        <Menu
          saved={saved}
          settings={settings}
          set={set}
          notice={fail}
          onUrl={openUrl}
          onDemo={() => {
            setFail('');
            profile.slug === 'demo' && track ? setScreen('preview') : void loadProfile(DEMO_PROFILE, 'preview');
          }}
          onSaved={() => saved && void loadProfile(saved, 'preview')}
          onEdit={() => {
            setDraft(null);
            setScreen('import');
          }}
          onFriend={() => setScreen('friend')}
          onDaily={() => void loadProfile(dailyProfile(utcDay()), 'preview')}
          onBoards={() => setScreen('boards')}
        />
      )}
      {screen === 'import' && (
        <ImportScreen
          link={draft}
          saved={saved}
          onBack={() => setScreen('menu')}
          onUse={useProfile}
          onForget={() => {
            kv.del('profile');
            setSaved(null);
          }}
        />
      )}
      {screen === 'friend' && <FriendScreen onBack={() => setScreen('menu')} onRace={(c) => void useChallenge(c)} />}
      {screen === 'boards' && (
        <Boards
          onBack={() => setScreen('menu')}
          current={track && boardOf(track).kind === 'track' ? { profile, track } : null}
          onRace={(p, e) => void raceEntry(p, e)}
        />
      )}
      {screen === 'preview' && track && (
        <Preview
          track={track}
          profile={profile}
          paces={engine.current!.paces}
          rival={rival}
          onBack={menu}
          onRace={() => startRace(true)}
        />
      )}
      {screen === 'race' && track && (
        <Hud
          ref={hud}
          track={track}
          engine={engine.current!}
          settings={settings}
          set={set}
          against={against}
          paused={paused}
          intro={introOn}
          onQuit={menu}
          onRestart={() => startRace(false)}
        />
      )}
      {screen === 'results' && track && finish && (
        <Results
          mine={profile === saved}
          track={track}
          profile={profile}
          finish={finish}
          rival={rival}
          settings={settings}
          onAgain={() => startRace(false)}
          onMenu={menu}
        />
      )}
    </div>
  );
}
