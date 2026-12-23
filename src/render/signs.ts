import * as THREE from 'three';
import { SIGN } from './shared';

export const FONT = 'Overpass, "Highway Gothic", "Arial Narrow", Arial, sans-serif';
export interface SignText {
  tab?: string;
  tabColor?: string;
  title: string;
  sub?: string;
  foot?: string;
  bg?: string;
}

/** Wraps and shrinks until the text fits, so long job titles stay readable at speed. */
export function fitText(
  c: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  size: number,
  weight: number,
  maxLines: number,
  min = 20,
): { lines: string[]; size: number } {
  for (let s = size; ; s -= 4) {
    c.font = `${weight} ${s}px ${FONT}`;
    const lines: string[] = [];
    let cur = '';
    for (const w of text.split(' ')) {
      const n = cur ? cur + ' ' + w : w;
      if (cur && c.measureText(n).width > maxW) {
        lines.push(cur);
        cur = w;
      } else cur = n;
    }
    lines.push(cur);
    if ((lines.length <= maxLines && lines.every((l) => c.measureText(l).width <= maxW)) || s <= min) {
      const out = lines.slice(0, maxLines);
      out.forEach((l, i) => {
        const cut = i === maxLines - 1 && lines.length > maxLines;
        if (!cut && c.measureText(l).width <= maxW) return;
        let q = l;
        while (q.length > 3 && c.measureText(q + '…').width > maxW) q = q.slice(0, -1);
        out[i] = q.trimEnd() + '…';
      });
      return { lines: out, size: s };
    }
  }
}
function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

function texture(cv: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A motorway panel: white border, tab for the kind of junction, place first, role under it. */
export function signTexture(s: SignText, w = 1024, h = 360): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!,
    top = s.tab ? 62 : 6;
  if (s.tab) {
    c.font = `800 38px ${FONT}`;
    const tw = c.measureText(s.tab).width + 52;
    c.fillStyle = s.tabColor ?? SIGN.yellow;
    rr(c, w - tw - 26, 4, tw, 76, 14);
    c.fill();
    c.fillStyle = s.tabColor && s.tabColor !== SIGN.yellow ? '#fff' : '#14171c';
    c.textBaseline = 'middle';
    c.fillText(s.tab, w - tw, 38);
  }
  c.fillStyle = '#fff';
  rr(c, 4, top, w - 8, h - top - 6, 30);
  c.fill();
  c.fillStyle = s.bg ?? SIGN.blue;
  rr(c, 14, top + 10, w - 28, h - top - 26, 22);
  c.fill();
  c.fillStyle = '#fff';
  c.textBaseline = 'alphabetic';
  const foot = s.foot ? 46 : 0,
    inner = h - top - 26 - foot;
  const a = fitText(c, s.title, w - 110, s.sub ? 104 : 124, 800, s.sub ? 1 : 2, 40);
  c.font = `800 ${a.size}px ${FONT}`;
  const b = s.sub ? fitText(c, s.sub, w - 110, 62, 600, 1, 30) : null;
  const total = a.lines.length * a.size * 0.98 + (b ? b.size * 1.12 : 0);
  let y = top + 10 + (inner - total) / 2 + a.size * 0.8;
  c.font = `800 ${a.size}px ${FONT}`;
  for (const l of a.lines) {
    c.fillText(l, 55, y);
    y += a.size * 0.98;
  }
  if (b) {
    c.font = `600 ${b.size}px ${FONT}`;
    c.fillStyle = '#d7e6fb';
    c.fillText(b.lines[0], 55, y - a.size * 0.98 + b.size * 1.22);
  }
  if (s.foot) {
    c.font = `600 36px ${FONT}`;
    c.fillStyle = '#fff';
    c.fillText(s.foot, 55, h - 38);
  }
  return texture(cv);
}

/** Letters painted on the tarmac, stretched along the road the way real lane markings are. */
export function roadPaint(text: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const f = fitText(c, text, 490, 190, 900, 3, 60);
  c.font = `900 ${f.size}px ${FONT}`;
  const lh = 512 / (f.lines.length + 0.15);
  f.lines.forEach((l, i) => {
    c.save();
    c.translate(256, lh * (i + 0.58));
    c.scale(1, Math.min(2.4, (lh * 0.95) / f.size));
    c.fillText(l, 0, 0);
    c.restore();
  });
  return texture(cv);
}
