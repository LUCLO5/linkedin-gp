import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fx, U } from './shared';
import { FONT } from './signs';

type Keys = [number, number][];
const along = (k: Keys, z: number) => {
  if (z <= k[0][0]) return k[0][1];
  if (z >= k[k.length - 1][0]) return k[k.length - 1][1];
  let i = 0;
  while (z > k[i + 1][0]) i++;
  const p0 = k[Math.max(0, i - 1)],
    p1 = k[i],
    p2 = k[i + 1],
    p3 = k[Math.min(k.length - 1, i + 2)],
    t = (z - p1[0]) / (p2[0] - p1[0]),
    h = p2[0] - p1[0];
  const m1 = ((p2[1] - p0[1]) / Math.max(1e-6, p2[0] - p0[0])) * h,
    m2 = ((p3[1] - p1[1]) / Math.max(1e-6, p3[0] - p1[0])) * h,
    a = t * t,
    b = a * t;
  return (2 * b - 3 * a + 1) * p1[1] + (b - 2 * a + t) * m1 + (3 * a - 2 * b) * p2[1] + (b - a) * m2;
};
const AX_F = 1.37,
  AX_R = -1.36,
  WR = 0.35,
  ARCH = 0.432,
  TAIL = -2.3,
  NOSE = 2.34;
/* The body is one lofted surface: half width, shoulder height and centre-line height along the car. */
const WIDTH: Keys = [
  [-2.3, 0.905],
  [-2.1, 0.965],
  [-1.38, 1.02],
  [-0.62, 0.95],
  [0.2, 0.925],
  [0.9, 0.95],
  [1.37, 0.99],
  [1.85, 0.93],
  [2.15, 0.8],
  [2.34, 0.6],
];
const SHOULDER: Keys = [
  [-2.3, 0.8],
  [-1.95, 0.868],
  [-1.38, 0.892],
  [-0.62, 0.735],
  [0.25, 0.662],
  [0.9, 0.7],
  [1.37, 0.752],
  [1.85, 0.63],
  [2.15, 0.5],
  [2.34, 0.42],
];
const TOP: Keys = [
  [-2.3, 0.915],
  [-2.18, 0.902],
  [-1.95, 0.862],
  [-1.6, 0.832],
  [-1, 0.8],
  [-0.5, 0.77],
  [0.3, 0.73],
  [0.9, 0.692],
  [1.37, 0.635],
  [1.85, 0.54],
  [2.15, 0.455],
  [2.34, 0.4],
];

function loft(zs: number[], section: (z: number) => [number, number][]): THREE.BufferGeometry {
  const rows = zs.map(section),
    m = rows[0].length,
    pos: number[] = [],
    idx: number[] = [];
  rows.forEach((r, i) => {
    for (const [x, y] of r) pos.push(x, y, zs[i]);
  });
  for (let i = 0; i < zs.length - 1; i++)
    for (let j = 0; j < m - 1; j++) {
      const a = i * m + j,
        b = a + m;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const spline = (pts: [number, number][], n: number) =>
  new THREE.SplineCurve(pts.map((p) => new THREE.Vector2(p[0], p[1])))
    .getPoints(n)
    .map((p) => [p.x, p.y] as [number, number]);
const both = (half: [number, number][]) => [
  ...half,
  ...half
    .slice(0, -1)
    .reverse()
    .map(([x, y]) => [-x, y] as [number, number]),
];

const RINGS = 168,
  HALF = 20;
function bodyGeo() {
  const zs = Array.from({ length: RINGS + 1 }, (_, i) => TAIL + ((NOSE - TAIL) * i) / RINGS);
  return loft(zs, (z) => {
    // The last hand's width at each end curls in, so the edges catch light like pressed metal.
    const e = Math.max(0, 1 - (z - TAIL) / 0.09, 1 - (NOSE - z) / 0.12),
      curl = 1 - Math.sqrt(Math.max(0, 1 - e * e));
    const w = along(WIDTH, z) - curl * 0.075,
      sh = along(SHOULDER, z) - curl * 0.05,
      tp = along(TOP, z) - curl * 0.045;
    let lo = (z > 1.95 ? 0.165 + (z - 1.95) * 0.16 : z < -1.86 ? 0.17 + (-1.86 - z) * 0.44 : 0.165) + curl * 0.04,
      arch = 0;
    for (const c of [AX_F, AX_R]) {
      const d = Math.abs(z - c);
      if (d < ARCH) {
        lo = Math.max(lo, WR + Math.sqrt(ARCH * ARCH - d * d));
        arch = 1;
      }
    }
    const scoop = arch ? 0 : Math.exp(-(((z + 0.12) / 0.6) ** 2)) * 0.1,
      h = sh - lo;
    return both(
      spline(
        [
          [w * 0.985, lo],
          [w - scoop * 0.35, lo + h * 0.24],
          [w - scoop, lo + h * 0.56],
          [w - scoop * 0.15, lo + h * 0.85],
          [w * 0.945, sh + 0.004],
          [w * 0.74, sh * 0.42 + tp * 0.58 - 0.016],
          [w * 0.4, tp - 0.014],
          [0, tp],
        ],
        HALF,
      ),
    );
  });
}
function capGeo() {
  const p = bodyGeo().attributes.position,
    m = HALF * 2 + 1,
    pos: number[] = [];
  for (const row of [0, RINGS])
    for (let j = 0; j < m - 1; j++) {
      const a = row * m + j,
        b = a + 1,
        z = p.getZ(a),
        y = (p.getY(row * m) + p.getY(row * m + HALF)) / 2,
        A = [p.getX(a), p.getY(a), z],
        B = [p.getX(b), p.getY(b), z],
        C = [0, y, z];
      pos.push(...(row ? [...C, ...B, ...A] : [...C, ...A, ...B]));
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
const ROOF: Keys = [
  [-1.78, 0.8],
  [-1.25, 0.97],
  [-0.65, 1.108],
  [-0.18, 1.146],
  [0.2, 1.095],
  [0.62, 0.92],
  [1.06, 0.68],
];
const CABIN: Keys = [
  [-1.78, 0.34],
  [-1.1, 0.62],
  [-0.4, 0.755],
  [0.2, 0.765],
  [0.7, 0.69],
  [1.06, 0.5],
];
const canopySection = (z: number): [number, number][] => {
  const r = along(ROOF, z),
    b = along(CABIN, z),
    f = along(TOP, z) - 0.05,
    h = Math.max(0.001, r - f);
  return [
    [b, f],
    [b * 0.95, f + h * 0.42],
    [b * 0.82, f + h * 0.8],
    [b * 0.6, f + h * 0.962],
    [b * 0.28, r],
    [0, r],
  ];
};
function canopyGeo() {
  return loft(
    Array.from({ length: 81 }, (_, i) => -1.78 + (2.84 * i) / 80),
    (z) => both(spline(canopySection(z), 16)),
  );
}
/** Painted roof panel laid over the glass, tapering into the engine cover. */
function roofGeo() {
  return loft(
    Array.from({ length: 41 }, (_, i) => -1.12 + (1.24 * i) / 40),
    (z) => {
      const c = canopySection(z),
        k = Math.min(1, (z + 1.12) / 0.3 + 0.35, (0.12 - z) / 0.1 + 0.6);
      return both(
        spline(
          [
            [c[3][0] * k, c[3][1] + 0.004 + (1 - k) * 0.03],
            [c[4][0] * k, c[4][1] + 0.008],
            [0, c[5][1] + 0.008],
          ],
          8,
        ),
      );
    },
  );
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
  const b = new THREE.BoxGeometry(w, h, d);
  b.rotateX(rx);
  b.rotateY(ry);
  b.rotateZ(rz);
  b.translate(x, y, z);
  return b;
};
/** Rounded slab facing backwards. */
const slab = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) => {
  const a = w / 2,
    b = h / 2,
    q = new THREE.Shape();
  q.moveTo(-a + r, -b);
  q.lineTo(a - r, -b);
  q.quadraticCurveTo(a, -b, a, -b + r);
  q.lineTo(a, b - r);
  q.quadraticCurveTo(a, b, a - r, b);
  q.lineTo(-a + r, b);
  q.quadraticCurveTo(-a, b, -a, b - r);
  q.lineTo(-a, -b + r);
  q.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ExtrudeGeometry(q, {
    depth: d,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 2,
    curveSegments: 6,
  });
  g.translate(x, y, z - d / 2);
  return g;
};
const merge = (geos: THREE.BufferGeometry[]) =>
  mergeGeometries(
    geos.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      n.deleteAttribute('uv');
      return n;
    }),
  )!;

let cache: Record<string, THREE.BufferGeometry> | null = null;
function parts() {
  if (cache) return cache;
  const sides = [1, -1];
  const trim = [
    box(1.3, 0.3, 4.1, 0, 0.32, 0),
    box(1.24, 0.2, 0.9, 0, 0.42, AX_F - 0.03),
    box(1.24, 0.42, 0.98, 0, 0.56, AX_R),
    // Splitter, skirts, nose intake
    slab(1.72, 0.03, 0.56, 0.01, 0, 0.125, 2.04),
    slab(1.3, 0.12, 0.1, 0.05, 0, 0.285, 2.285),
    ...sides.flatMap((q) => [
      box(0.09, 0.055, 1.74, q * 0.93, 0.145, 0.01),
      box(0.03, 0.13, 0.4, q * 0.85, 0.17, 2.02),
      box(0.26, 0.1, 0.12, q * 0.72, 0.33, 2.17, 0, q * 0.5),
    ]),
    // Gloss tail panel, diffuser and its fins
    slab(1.66, 0.17, 0.03, 0.06, 0, 0.7, TAIL - 0.005),
    slab(1.56, 0.2, 0.3, 0.06, 0, 0.42, -2.16),
    ...[-0.54, -0.27, 0.27, 0.54].map((x) => box(0.022, 0.15, 0.42, x, 0.235, -2.1, -0.24)),
    // Engine louvres and side intakes
    ...Array.from({ length: 6 }, (_, i) => {
      const z = -1.22 - i * 0.1;
      return box(
        0.72 - i * 0.035,
        0.014,
        0.05,
        0,
        along(TOP, z) + 0.012 + Math.max(0, along(ROOF, z) - along(TOP, z)) * 1.0,
        z,
        0.5,
      );
    }),
    ...sides.flatMap((q) => [
      box(0.05, 0.21, 0.34, q * 0.915, 0.56, -0.74, 0, q * 0.2, 0),
      box(0.24, 0.016, 0.2, q * 0.4, along(TOP, 1.5) - 0.005, 1.5, 0.22, q * -0.2),
    ]),
    // Mirror stalks
    ...sides.map((q) => box(0.2, 0.02, 0.05, q * 0.83, 0.82, 0.5, 0, 0, q * 0.3)),
  ];
  const mirrors = sides.map((q) => {
    const m = new THREE.SphereGeometry(0.1, 16, 12);
    m.scale(1.15, 0.6, 0.75);
    m.translate(q * 0.98, 0.86, 0.49);
    return m;
  });
  const lathe = (p: number[][]) =>
    new THREE.LatheGeometry(
      p.map((q) => new THREE.Vector2(q[0], q[1])),
      40,
    ).rotateZ(-Math.PI / 2);
  const tyre = lathe([
    [0.235, -0.15],
    [0.3, -0.163],
    [0.332, -0.145],
    [WR, -0.1],
    [WR, 0.1],
    [0.332, 0.145],
    [0.3, 0.163],
    [0.235, 0.15],
  ]);
  const rim: THREE.BufferGeometry[] = [
    lathe([
      [0.25, -0.14],
      [0.235, -0.06],
      [0.235, 0.1],
      [0.262, 0.152],
      [0.246, 0.156],
      [0.232, 0.125],
    ]),
  ];
  for (let k = 0; k < 5; k++)
    for (const off of [-0.15, 0.15]) {
      const b = new THREE.BoxGeometry(0.03, 0.225, 0.032);
      b.translate(0, 0.135, 0);
      b.rotateZ(-0.1);
      b.translate(0.12, 0, 0);
      b.rotateX((k / 5) * Math.PI * 2 + off);
      rim.push(b);
    }
  rim.push(new THREE.CylinderGeometry(0.052, 0.058, 0.05, 18).rotateZ(Math.PI / 2).translate(0.125, 0, 0));
  return (cache = {
    body: bodyGeo(),
    cap: capGeo(),
    canopy: canopyGeo(),
    roof: roofGeo(),
    trim: merge(trim),
    mirrors: merge(mirrors),
    tyre,
    rim: merge(rim),
    disc: new THREE.CylinderGeometry(0.195, 0.195, 0.03, 30).rotateZ(Math.PI / 2),
    caliper: box(0.09, 0.2, 0.1, 0, 0.1, -0.13, 0.9),
    head: merge(
      sides.flatMap((q) => [
        box(0.34, 0.02, 0.05, q * 0.62, 0.562, 2.0, 0.35, q * 0.42),
        box(0.2, 0.014, 0.05, q * 0.66, 0.5, 2.09, 0.3, q * 0.5),
      ]),
    ),
    tail: merge([
      slab(1.54, 0.022, 0.03, 0.01, 0, 0.752, TAIL - 0.026),
      ...sides.map((q) => slab(0.3, 0.05, 0.03, 0.02, q * 0.62, 0.69, TAIL - 0.026)),
    ]),
    pipes: merge(
      [0.17, -0.17].map((x) =>
        new THREE.CylinderGeometry(0.075, 0.075, 0.14, 24, 1, true)
          .rotateX(Math.PI / 2)
          .translate(x, 0.505, TAIL - 0.01),
      ),
    ),
    bores: merge(
      [0.17, -0.17].map((x) => new THREE.CircleGeometry(0.073, 24).rotateY(Math.PI).translate(x, 0.505, TAIL - 0.03)),
    ),
    plate: new THREE.PlaneGeometry(0.46, 0.105).rotateY(Math.PI).translate(0, 0.6, TAIL - 0.034),
    flame: new THREE.ConeGeometry(0.11, 1, 14, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2),
    shadow: new THREE.PlaneGeometry(3, 5.9).rotateX(-Math.PI / 2),
  });
}

export const PAINTS = [
  { name: 'Signal coral', hex: '#e8381f' },
  { name: 'Motorway blue', hex: '#0b57c4' },
  { name: 'Pearl', hex: '#eceae4' },
  { name: 'Hi-vis yellow', hex: '#ffbf14' },
  { name: 'Pine', hex: '#0f5a48' },
  { name: 'Graphite', hex: '#2b3038' },
];

/** Shut lines drawn from the car's own coordinates: doors, bonnet, engine cover. */
const paintFx = (m: THREE.MeshPhysicalMaterial) =>
  fx(m, 'paint', (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vO;\nfloat ln(float d){ float w = fwidth(d); return 1. - smoothstep(.003, .003 + w * 1.4, abs(d)); }',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float ax = abs(vO.x), side = step(.62, ax) * step(.24, vO.y), top = 1. - step(.66, ax);
        float l = max(ln(vO.z - .62 + (vO.y - .5) * .25), ln(vO.z + .56 - (vO.y - .5) * .3)) * side * step(vO.y, .72);
        l = max(l, ln(vO.z - 1.04 + ax * ax * .12) * top); l = max(l, ln(vO.z + 1.86) * step(.7, vO.y) * step(ax, .8)); l = max(l, ln(ax - .74 + (vO.z - 1.04) * .12) * step(1.04, vO.z) * step(vO.z, 2.05) * step(.45, vO.y));
        diffuseColor.rgb *= 1. - .8 * l;`,
      );
  });

export class CarVisual {
  root = new THREE.Group();
  body = new THREE.Group();
  private wheels: THREE.Group[] = [];
  private spin: THREE.Group[] = [];
  private flames: THREE.Mesh[] = [];
  private paint: THREE.MeshPhysicalMaterial | null = null;
  private tailMat: THREE.MeshStandardMaterial | null = null;
  private plateMat: THREE.MeshStandardMaterial | null = null;
  private shadow: THREE.Mesh;
  private mats: THREE.Material[] = [];
  private roll = 0;
  private pitch = 0;
  private lastV = 0;
  private slip = 0;
  private squash = 0;

  /** `hologram` draws a see-through replay in that colour. `fades` lets a solid rival thin out when it is in your way. */
  constructor(paint: string, opts: { hologram?: string; fades?: boolean } = {}) {
    const p = parts(),
      dbl = THREE.DoubleSide,
      ghost = opts.hologram;
    let mats: Record<string, THREE.Material>;
    if (ghost) {
      const m = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uC: { value: new THREE.Color(ghost) }, uA: { value: 1 }, uTime: U.uTime },
        vertexShader:
          'varying float vF; varying float vY; varying float vDz; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * normal); vF = pow(1. - abs(dot(n, normalize(-p.xyz))), 1.6); vY = (modelMatrix * vec4(position, 1.)).y; vDz = -p.z; gl_Position = projectionMatrix * p; }',
        fragmentShader:
          'uniform vec3 uC; uniform float uTime, uA; varying float vF, vY, vDz; void main(){ float s = .75 + .25 * step(.5, fract(vY * 14. - uTime * 1.5)); gl_FragColor = vec4(uC * (.12 + vF * 1.5) * s * uA * smoothstep(3., 9., vDz), 1.); }',
      });
      mats = Object.fromEntries(
        ['body', 'canopy', 'trim', 'mirrors', 'tyre', 'rim', 'head', 'tail', 'cap'].map((k) => [k, m]),
      );
    } else {
      const std = (o: THREE.MeshStandardMaterialParameters) => fx(new THREE.MeshStandardMaterial(o), 'plain');
      this.paint = paintFx(
        new THREE.MeshPhysicalMaterial({
          color: paint,
          metalness: 0.35,
          roughness: 0.36,
          clearcoat: 1,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.25,
          side: dbl,
        }),
      );
      const black = std({ color: '#0c0e11', roughness: 0.34, metalness: 0.4 });
      this.tailMat = std({ color: '#300', emissive: '#ff1408', emissiveIntensity: 2 });
      this.plateMat = std({ color: '#fff', roughness: 0.5 });
      mats = {
        body: this.paint,
        cap: this.paint,
        roof: this.paint,
        mirrors: this.paint,
        trim: black,
        tail: this.tailMat,
        plate: this.plateMat,
        canopy: fx(
          new THREE.MeshPhysicalMaterial({
            color: '#0a0d11',
            metalness: 0.1,
            roughness: 0.04,
            clearcoat: 1,
            clearcoatRoughness: 0.02,
            envMapIntensity: 1.7,
            side: dbl,
          }),
          'plain',
        ),
        tyre: std({ color: '#1b1c1f', roughness: 0.85, side: dbl }),
        rim: std({ color: '#aeb2b8', roughness: 0.26, metalness: 1, side: dbl }),
        disc: std({ color: '#55585d', roughness: 0.35, metalness: 1 }),
        caliper: std({ color: '#ffc72c', roughness: 0.4 }),
        head: std({ color: '#fff', emissive: '#e8f3ff', emissiveIntensity: 5 }),
        pipes: std({ color: '#9aa0a8', roughness: 0.2, metalness: 1, side: dbl }),
        bores: std({ color: '#050505', roughness: 1 }),
      };
    }
    this.mats = [...new Set(Object.values(mats))];
    if (opts.fades) for (const m of this.mats) m.transparent = true;
    const mesh = (k: string, parent: THREE.Object3D, wide = 1) => {
      if (!mats[k]) return;
      const m = new THREE.Mesh(p[k], mats[k]);
      m.scale.x = wide;
      m.castShadow = !ghost;
      m.receiveShadow = !ghost && k !== 'body';
      if (ghost) m.renderOrder = 6;
      parent.add(m);
    };
    for (const k of ['body', 'cap', 'canopy', 'roof', 'trim', 'mirrors', 'head', 'tail', 'pipes', 'bores', 'plate'])
      mesh(k, this.body);
    for (const [x, z, wide] of [
      [0.835, AX_F, 0.9],
      [-0.835, AX_F, 0.9],
      [0.85, AX_R, 1.12],
      [-0.85, AX_R, 1.12],
    ]) {
      const w = new THREE.Group(),
        s = new THREE.Group();
      w.position.set(x, WR, z);
      if (x < 0) s.scale.x = -1;
      mesh('tyre', s, wide);
      mesh('rim', s, wide);
      mesh('disc', s);
      if (!ghost) mesh('caliper', w);
      w.add(s);
      this.root.add(w);
      this.wheels.push(w);
      this.spin.push(s);
    }
    // Soft shade under the car. Without it a car looks pasted on however good its shadow is.
    this.shadow = new THREE.Mesh(
      p.shadow,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        uniforms: { uA: { value: ghost ? 0 : 0.78 } },
        vertexShader:
          'varying vec2 vQ; void main(){ vQ = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader:
          'uniform float uA; varying vec2 vQ; void main(){ vec2 q = max(abs(vQ) - vec2(.42, .62), 0.) / vec2(.58, .38); float a = smoothstep(1., 0., length(q)); gl_FragColor = vec4(0., 0., 0., a * a * uA); }',
      }),
    );
    this.shadow.position.y = 0.03;
    this.shadow.renderOrder = 4;
    this.root.add(this.shadow);
    if (!ghost && !opts.fades)
      for (const x of [0.17, -0.17]) {
        const m = new THREE.Mesh(
          p.flame,
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: dbl,
            uniforms: { ...U, uA: { value: 0 } },
            vertexShader:
              'varying float vL; void main(){ vL = -position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
            fragmentShader:
              'uniform float uA, uTime; varying float vL; void main(){ float f = .8 + .2 * sin(uTime * 90. + vL * 20.); vec3 c = mix(vec3(1.5, 3.5, 9.), vec3(7., 2., .5), smoothstep(.1, .8, vL)); gl_FragColor = vec4(c * pow(1. - vL, 1.5) * uA * f, 1.); }',
          }),
        );
        m.position.set(x, 0.505, TAIL - 0.05);
        m.visible = false;
        this.body.add(m);
        this.flames.push(m);
      }
    this.root.add(this.body);
  }
  /** Frees this car's materials; the geometry is shared by every car. */
  dispose() {
    this.root.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
    this.plateMat?.map?.dispose();
  }
  setPaint(hex: string) {
    this.paint?.color.set(hex);
  }
  setPlate(text: string) {
    if (!this.plateMat) return;
    const cv = document.createElement('canvas');
    cv.width = 368;
    cv.height = 84;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#f4f3ee';
    c.fillRect(0, 0, 368, 84);
    c.fillStyle = '#0a4ea3';
    c.fillRect(0, 0, 40, 84);
    c.fillStyle = '#14233a';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `900 66px ${FONT}`;
    c.fillText(text.toUpperCase().slice(0, 9), 204, 48, 310);
    this.plateMat.map?.dispose();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    this.plateMat.map = t;
    this.plateMat.needsUpdate = true;
  }
  setAlpha(a: number) {
    for (const m of this.mats) {
      const u = (m as THREE.ShaderMaterial).uniforms;
      if (u?.uA) u.uA.value = a;
      else m.opacity = a;
    }
    if (this.paint) (this.shadow.material as THREE.ShaderMaterial).uniforms.uA.value = 0.78 * a;
  }
  land(p: number) {
    this.squash = Math.min(0.13, p * 0.009);
  }

  /** Suspension, steering and light behaviour. Purely visual. */
  animate(
    dt: number,
    s: { v: number; steer: number; vl: number; yaw: number; brake: boolean; boost: boolean; air?: boolean },
  ) {
    const acc = dt > 0 ? (s.v - this.lastV) / dt : 0;
    this.lastV = s.v;
    const k = 1 - Math.exp(-dt * 9);
    this.roll += (THREE.MathUtils.clamp(s.yaw * s.v * 0.0022, -0.085, 0.085) - this.roll) * k;
    this.pitch += (THREE.MathUtils.clamp(-acc * 0.0016, -0.035, 0.045) - this.pitch) * k * 0.7;
    this.slip += (s.vl - this.slip) * k;
    this.squash *= Math.exp(-dt * 8);
    this.body.rotation.set(this.pitch, 0, this.roll);
    this.body.position.y = -this.squash + Math.sin(performance.now() * 0.05) * 0.0018 * Math.min(1, s.v / 40);
    this.shadow.visible = !s.air;
    this.spin.forEach((w) => (w.rotation.x += Math.min(s.v / WR, 95) * dt));
    const st = s.steer * 0.42 * Math.max(0.25, 1 - s.v / 110);
    this.wheels[0].rotation.y = this.wheels[1].rotation.y =
      st + (Math.abs(this.slip) > 6 ? THREE.MathUtils.clamp(this.slip * 0.025, -0.45, 0.45) : 0);
    if (this.tailMat) this.tailMat.emissiveIntensity = s.brake ? 9 : 1.6 + U.uNight.value * 1.5;
    for (const f of this.flames) {
      const a = (f.material as THREE.ShaderMaterial).uniforms.uA;
      a.value += ((s.boost ? 1 : 0) - a.value) * Math.min(1, dt * 12);
      f.visible = a.value > 0.02;
      f.scale.set(1, 1, 0.5 + a.value * (1.1 + Math.random() * 0.5));
    }
  }
}
