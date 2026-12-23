import { PointerEvent, RefObject, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { GameEngine, GameEvent, Hud as HudState } from '../game/engine';
import { fmtTime } from '../records/medals';
import type { Track } from '../track/types';
import type { Settings } from './App';
import { stageColor } from './map';

export interface HudHandle {
  frame(h: HudState): void;
  event(e: GameEvent): void;
  reset(): void;
}
interface Note {
  id: number;
  kind: string;
  title: string;
  sub?: string;
}
interface Props {
  ref: RefObject<HudHandle | null>;
  track: Track;
  engine: GameEngine;
  settings: Settings;
  set: (s: Partial<Settings>) => void;
  against: string;
  paused: boolean;
  intro: boolean;
  onQuit: () => void;
  onRestart: () => void;
}
let nid = 0;
/** How far the thumb travels for full lock, in CSS pixels. */
const REACH = 58;
const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not every phone has it */
  }
};

export function Hud({ ref, track, engine, settings, set, against, paused, intro, onQuit, onRestart }: Props) {
  const el = useRef<Record<string, HTMLElement | null>>({}),
    last = useRef<Record<string, string>>({});
  const [notes, setNotes] = useState<Note[]>([]),
    [split, setSplit] = useState<{ t: number; d: number | null } | null>(null),
    [stage, setStage] = useState(0),
    [soon, setSoon] = useState<string | null>(null);
  const at = (k: string) => (e: HTMLElement | null) => {
    if (el.current[k] !== e && k === 'soonD') delete last.current[k];
    el.current[k] = e;
  };
  const touch = matchMedia('(pointer: coarse)').matches;

  // Direct DOM writes: these change every frame and never need a React render.
  const text = (k: string, v: string) => {
    if (last.current[k] === v || !el.current[k]) return;
    last.current[k] = v;
    el.current[k].textContent = v;
  };
  const css = (k: string, p: string, v: string) => {
    if (last.current[k + p] === v) return;
    last.current[k + p] = v;
    el.current[k]?.style.setProperty(p, v);
  };
  const cls = (k: string, c: string, on: boolean) => {
    const id = k + '.' + c;
    if (last.current[id] === String(on)) return;
    last.current[id] = String(on);
    el.current[k]?.classList.toggle(c, on);
  };
  useEffect(() => {
    last.current = {};
  }, [paused, intro]);

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        setNotes([]);
        setSplit(null);
        setStage(0);
        setSoon(null);
        last.current = {};
      },
      event(e) {
        if (e.type === 'stage') {
          setStage(e.index);
          setSoon(null);
          setSplit({ t: e.time, d: e.delta });
          setTimeout(() => setSplit((s) => (s?.t === e.time ? null : s)), 1900);
        }
        if (e.type === 'note') {
          const n = { id: ++nid, kind: e.kind, title: e.title, sub: e.sub };
          setNotes((o) => [...o.slice(-2), n]);
          setTimeout(() => setNotes((o) => o.filter((x) => x.id !== n.id)), 2000);
          if (touch) buzz(e.kind === 'boost' ? 25 : 12);
        }
      },
      frame(h) {
        const u = settings.mph ? 2.23694 : 3.6;
        text('time', fmtTime(h.time));
        text('speed', String(Math.round(h.speed * u)));
        text('gear', String(h.gear));
        text('pos', String(h.position));
        text('field', `/${h.field}`);
        css('rpm', '--v', h.rpm.toFixed(2));
        css('boost', '--v', h.boost.toFixed(2));
        cls('boost', 'on', h.boosting);
        css('fire', '--v', h.boost.toFixed(2));
        cls('fire', 'fire', h.boosting);
        css('drift', '--v', h.charge.toFixed(2));
        cls('drift', 'on', h.drifting);
        css('drift', '--c', ['#fff', '#5fc0ff', '#ffc72c', '#ff7ab0'][h.tier]);
        css('car', 'left', `${(h.progress * 100).toFixed(2)}%`);
        // The next thing in the career takes over the title line as you close in on it.
        const near = h.next && h.next.dist < 260 && h.time > 1 ? h.next.label : null;
        setSoon((s) => (s === near ? s : near));
        if (near)
          text(
            'soonD',
            `${Math.round((h.next!.dist * (settings.mph ? 1.09361 : 1)) / 10) * 10} ${settings.mph ? 'yd' : 'm'}`,
          );
        const t = h.turn;
        cls('turn', 'show', !!t);
        if (t) {
          cls('turn', 'left', t.dir > 0);
          cls('turn', 'fast', t.tooFast);
          text('turnV', String(Math.round((t.speed * u) / 5) * 5));
        }
        text(
          'count',
          engine.phase === 'countdown' ? String(h.count || 1) : engine.phase === 'race' && h.time < 0.9 ? 'Go' : '',
        );
      },
    }),
    [settings, engine, touch],
  );

  const s = track.stages[stage],
    pct = (v: number) => `${(Math.max(0, Math.min(1, (v - track.startS) / track.length)) * 100).toFixed(2)}%`;

  // --- touch ---
  const origin = useRef(0);
  const steerFrom = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    origin.current = e.clientX;
    const b = e.currentTarget.getBoundingClientRect(),
      k = el.current.stick!;
    k.style.left = `${Math.max(60, e.clientX - b.left)}px`;
    k.style.top = `${Math.min(b.height - 60, e.clientY - b.top)}px`;
    k.style.setProperty('--x', '0');
  };
  const steerTo = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    let x = (e.clientX - origin.current) / REACH;
    // The centre follows an over-stretched thumb, so changing direction is instant.
    if (Math.abs(x) > 1) {
      origin.current = e.clientX - Math.sign(x) * REACH;
      x = Math.sign(x);
    }
    engine.input.touch.steer = -Math.sign(x) * Math.abs(x) ** 1.35;
    el.current.stick!.style.setProperty('--x', x.toFixed(2));
  };
  const steerEnd = () => {
    engine.input.touch.steer = 0;
    const k = el.current.stick;
    if (k) {
      k.style.left = k.style.top = '';
      k.style.setProperty('--x', '0');
    }
  };
  const hold = (k: 'brake' | 'drift' | 'boost') => {
    const off = (e: PointerEvent<HTMLElement>) => {
      engine.input.touch[k] = false;
      e.currentTarget.classList.remove('on');
    };
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.classList.add('on');
        engine.input.touch[k] = true;
        buzz(8);
      },
      onPointerUp: off,
      onPointerCancel: off,
      onLostPointerCapture: off,
      onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
    };
  };
  useEffect(() => {
    engine.input.touch.active = touch;
    return () => {
      engine.input.touch.active = false;
      engine.input.clear();
    };
  }, [engine, touch]);

  const toggle = (k: 'line' | 'notes' | 'assist', label: string) => (
    <label>
      <input type="checkbox" checked={settings[k]} onChange={(e) => set({ [k]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <div className={'hud' + (touch ? ' touch' : '')}>
      {intro ? (
        <button className="skip" onClick={() => engine.skipIntro()}>
          {touch ? 'Skip' : 'Press Enter to skip'}
        </button>
      ) : (
        <>
          <div className="tl">
            <div className="pos">
              <b ref={at('pos')}>1</b>
              <span ref={at('field')} />
            </div>
            <div className="time" ref={at('time')}>
              0:00.000
            </div>
          </div>
          <div className="line">
            <div className="strip">
              {track.stages.map((x) => (
                <i
                  key={x.index}
                  style={{
                    left: pct(x.s0),
                    right: `calc(100% - ${pct(x.s1)})`,
                    background: stageColor(x),
                    opacity: x.index === stage ? 1 : 0.55,
                  }}
                />
              ))}
              {track.landmarks.map((l) => (
                <em key={l.s} style={{ left: pct(l.s) }} />
              ))}
              <u ref={at('car')} />
            </div>
            {settings.notes && (
              <div className={'now' + (soon ? ' soon' : '')}>
                <b>{soon ?? (s.kind === 'gap' ? 'Career break' : s.title)}</b>
                {soon ? (
                  <span key="d" ref={at('soonD')} />
                ) : (
                  <span key="p">{s.kind === 'gap' ? 'Open water' : s.place}</span>
                )}
              </div>
            )}
          </div>
          {split && (
            <div className={'split ' + (split.d === null ? '' : split.d <= 0 ? 'up' : 'down')}>
              <b>
                {split.d === null ? fmtTime(split.t) : `${split.d <= 0 ? '−' : '+'}${Math.abs(split.d).toFixed(2)}`}
              </b>
              <span>{split.d === null ? 'split' : `against ${against}`}</span>
            </div>
          )}
          <div className="turn" ref={at('turn')}>
            <div>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 21v-7a5 5 0 0 1 5-5h4V4l7 7-7 7v-5h-4a1 1 0 0 0-1 1v7z" />
              </svg>
              <b ref={at('turnV')} />
            </div>
          </div>
          {settings.notes && (
            <div className="notes">
              {notes.map((n) => (
                <div key={n.id} className={n.kind}>
                  <b>{n.title}</b>
                  {n.sub && <span>{n.sub}</span>}
                </div>
              ))}
            </div>
          )}
          <div className="cluster">
            <div className="num">
              <b ref={at('speed')}>0</b>
              <span>{settings.mph ? 'mph' : 'km/h'}</span>
              <em ref={at('gear')}>1</em>
            </div>
            <div className="drift" ref={at('drift')}>
              <i />
            </div>
            <div className="rpm" ref={at('rpm')}>
              <i />
            </div>
            <div className="boost" ref={at('boost')}>
              <i />
              <span>Boost</span>
            </div>
          </div>
          <div className="count" ref={at('count')} aria-live="assertive" />
          {touch && (
            <>
              <div
                className="zone"
                onPointerDown={steerFrom}
                onPointerMove={steerTo}
                onPointerUp={steerEnd}
                onPointerCancel={steerEnd}
                onContextMenu={(e) => e.preventDefault()}
              >
                <div className="stick" ref={at('stick')}>
                  <i />
                </div>
              </div>
              <div className="btns">
                <button {...hold('boost')} className="b" ref={at('fire')}>
                  Boost
                </button>
                <button {...hold('brake')} className="s">
                  Brake
                </button>
                <button {...hold('drift')} className="d">
                  Drift
                </button>
              </div>
            </>
          )}
          <button className="pausebtn" aria-label="Pause" onClick={() => engine.setPaused(true)}>
            <svg viewBox="0 0 24 24">
              <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
            </svg>
          </button>
        </>
      )}
      {paused && (
        <div className="veil">
          <div className="panel solo">
            <h2>Paused</h2>
            <button className="go big" autoFocus onClick={() => engine.setPaused(false)}>
              Continue
            </button>
            <button className="ghost" onClick={onRestart}>
              Restart
            </button>
            <button className="ghost" onClick={onQuit}>
              Leave the race
            </button>
            <div className="toggles">
              {toggle('assist', 'Driving help')}
              {toggle('line', 'Racing line')}
              {toggle('notes', 'Career notes')}
              <label>
                <input type="checkbox" checked={!settings.muted} onChange={(e) => set({ muted: !e.target.checked })} />
                Sound
              </label>
            </div>
            {!touch && (
              <p className="keys">
                <kbd>R</kbd> restart <kbd>V</kbd> camera <kbd>L</kbd> racing line <kbd>C</kbd> career notes <kbd>M</kbd>{' '}
                sound
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
