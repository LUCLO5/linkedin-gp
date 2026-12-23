import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { sanitizeProfile } from '../career/importers';
import type { CareerProfile } from '../career/types';

/** A friend race in one string: the career that builds the track, plus the inputs that drive the ghost. */
export interface Challenge {
  profile: CareerProfile;
  driver: string;
  time: number;
  inputs: Uint8Array | null;
}

const enc = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const dec = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const encodeInputs = enc,
  decodeInputString = dec;

export function encodeChallenge(c: Challenge): string {
  const p = c.profile;
  const json = JSON.stringify({
    v: 1,
    d: c.driver,
    t: Math.round(c.time * 1000),
    p: { ...p, slug: undefined },
    i: c.inputs ? enc(c.inputs) : '',
  });
  return 'LGP1.' + enc(deflateSync(strToU8(json), { level: 9 }));
}
export function decodeChallenge(code: string): Challenge {
  const m = code.replace(/\s+/g, '').match(/LGP1\.([A-Za-z0-9_-]+)/);
  if (!m)
    throw new Error(
      'That is not a race code. It starts with LGP1 and your friend copies it from their results screen.',
    );
  try {
    const out = inflateSync(dec(m[1]), { out: new Uint8Array(400000) });
    const o = JSON.parse(strFromU8(out));
    return {
      profile: sanitizeProfile(o.p),
      driver: String(o.d || 'Friend').slice(0, 40),
      time: Number(o.t) / 1000,
      inputs: o.i ? dec(String(o.i)) : null,
    };
  } catch {
    throw new Error('This race code is cut short. Ask your friend to copy the whole thing again.');
  }
}
