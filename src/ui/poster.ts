import type { RaceResult } from '../game/engine';
import { fmtTime, Medal } from '../records/medals';
import { fitText, FONT } from '../render/signs';
import type { Track } from '../track/types';
import { mapGeo, stageColor } from './map';

export const MEDAL_COLOR: Record<Medal, string> = { gold: '#ffc72c', silver: '#dfe7ee', bronze: '#dc9152' };

/** 1080 × 1350 results poster: the real finish-line frame on top, the career as a circuit below. */
export function drawPoster(
  t: Track,
  name: string,
  r: RaceResult,
  medal: Medal | null,
  still: HTMLCanvasElement | null,
): HTMLCanvasElement {
  const W = 1080,
    H = 1350,
    cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#0a4ea3';
  c.fillRect(0, 0, W, H);
  const top = 560;
  if (still) {
    const k = Math.max(W / still.width, top / still.height),
      w = still.width * k,
      h = still.height * k;
    c.drawImage(still, (W - w) / 2, (top - h) * 0.6, w, h);
  } else {
    const g = c.createLinearGradient(0, 0, 0, top);
    g.addColorStop(0, '#34508a');
    g.addColorStop(1, '#ffae6c');
    c.fillStyle = g;
    c.fillRect(0, 0, W, top);
  }
  const sh = c.createLinearGradient(0, 0, 0, 260);
  sh.addColorStop(0, 'rgba(6,30,66,.8)');
  sh.addColorStop(1, 'rgba(6,30,66,0)');
  c.fillStyle = sh;
  c.fillRect(0, 0, W, 260);
  c.fillStyle = '#fff';
  c.textBaseline = 'alphabetic';
  const nm = fitText(c, name, W - 120, 92, 900, 1, 40);
  c.font = `900 ${nm.size}px ${FONT}`;
  c.fillText(nm.lines[0], 60, 122);
  c.font = `600 38px ${FONT}`;
  c.fillText('raced their career on LinkedIn GP', 60, 174);
  // Sign border
  c.fillStyle = '#0a4ea3';
  c.fillRect(0, top, W, H - top);
  c.strokeStyle = '#fff';
  c.lineWidth = 9;
  c.beginPath();
  c.roundRect(28, top + 28, W - 56, H - top - 56, 36);
  c.stroke();
  // Time
  c.fillStyle = '#fff';
  c.font = `900 150px ${FONT}`;
  c.fillText(fmtTime(r.time), 74, top + 192);
  const tw = c.measureText(fmtTime(r.time)).width;
  if (medal) {
    const x = Math.min(W - 160, 74 + tw + 110),
      y = top + 138;
    c.fillStyle = MEDAL_COLOR[medal];
    c.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2,
        q = i % 2 ? 62 : 55;
      c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    c.fill();
    c.fillStyle = '#14233a';
    c.textAlign = 'center';
    c.font = `900 30px ${FONT}`;
    c.fillText(medal[0].toUpperCase() + medal.slice(1), x, y + 11);
    c.textAlign = 'left';
  }
  // Circuit
  c.save();
  c.translate(60, top + 220);
  const g = mapGeo(t, W - 120, 300, 26);
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = '#062f66';
  c.lineWidth = 30;
  c.stroke(new Path2D(g.path(t.startS, t.finishS)));
  c.strokeStyle = '#fff';
  c.lineWidth = 19;
  c.stroke(new Path2D(g.path(t.startS, t.finishS)));
  c.lineWidth = 11;
  for (const s of t.stages) {
    c.strokeStyle = stageColor(s);
    c.stroke(new Path2D(g.path(s.s0, s.s1)));
  }
  for (const l of t.landmarks) {
    const p = g.pt(l.s);
    c.fillStyle = '#ffc72c';
    c.strokeStyle = '#062f66';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(p[0], p[1], 12, 0, 7);
    c.fill();
    c.stroke();
  }
  c.restore();
  // Figures
  const promos = t.stages.filter((s) => s.transition === 'promotion').length,
    figs: [string, string][] = [
      [`${(t.length / 1000).toFixed(1)} km`, 'of career'],
      [String(t.turns.length), 'turns'],
      [String(promos), promos === 1 ? 'promotion' : 'promotions'],
      [String(t.landmarks.length), t.landmarks.length === 1 ? 'milestone' : 'milestones'],
      [t.difficulty.name, 'difficulty'],
    ];
  let big = 50;
  const total = () =>
    figs.reduce((t, [a, b]) => {
      c.font = `900 ${big}px ${FONT}`;
      const p = c.measureText(a).width;
      c.font = `600 28px ${FONT}`;
      return t + Math.max(p, c.measureText(b).width) + 42;
    }, -42);
  while (big > 30 && total() > W - 148) big -= 2;
  let x = 74;
  const y = top + 610;
  for (const [a, b] of figs) {
    c.fillStyle = '#fff';
    c.font = `900 ${big}px ${FONT}`;
    c.fillText(a, x, y);
    const w1 = c.measureText(a).width;
    c.font = `600 28px ${FONT}`;
    c.fillStyle = '#cfe0f7';
    c.fillText(b, x, y + 38);
    x += Math.max(w1, c.measureText(b).width) + 42;
  }
  // Career line
  const roles = t.stages.filter((s) => s.kind === 'role'),
    last = roles[roles.length - 1],
    first = roles[0];
  c.fillStyle = '#fff';
  const line =
    first && last
      ? first === last
        ? `${last.title}, ${last.place}`
        : `${first.title} at ${first.place} to ${last.title} at ${last.place}`
      : '';
  const f = fitText(c, line, W - 160, 30, 600, 1, 22);
  c.font = `600 ${f.size}px ${FONT}`;
  c.fillText(f.lines[0], 74, H - 62);
  return cv;
}
