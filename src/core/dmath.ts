/**
 * Deterministic maths.
 *
 * Browsers are free to round Math.sin / Math.cos / Math.atan2 differently, and a one-bit difference
 * grows over a 60 second race. These use only + - * / and sqrt, which IEEE 754 fixes exactly, so the
 * same profile builds the same track and the same inputs replay to the same finish time everywhere.
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;

export function wrapAngle(a: number): number {
  const n = Math.floor((a + PI) / TAU);
  return a - n * TAU;
}

export function dsin(x: number): number {
  let a = wrapAngle(x);
  if (a > PI / 2) a = PI - a;
  else if (a < -PI / 2) a = -PI - a;
  const q = a * a;
  return (
    a * (1 + q * (-1 / 6 + q * (1 / 120 + q * (-1 / 5040 + q * (1 / 362880 + q * (-1 / 39916800 + q / 6227020800))))))
  );
}

export const dcos = (x: number) => dsin(x + PI / 2);

function atan01(z: number): number {
  // Halve the argument twice, then a short series.
  let k = 1;
  for (let i = 0; i < 2; i++) {
    z = z / (1 + Math.sqrt(1 + z * z));
    k *= 2;
  }
  const q = z * z;
  return k * z * (1 + q * (-1 / 3 + q * (1 / 5 + q * (-1 / 7 + q * (1 / 9 + q * (-1 / 11 + q / 13))))));
}

export function datan2(y: number, x: number): number {
  const ax = Math.abs(x),
    ay = Math.abs(y);
  if (ax === 0 && ay === 0) return 0;
  let a = ax >= ay ? atan01(ay / ax) : PI / 2 - atan01(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
