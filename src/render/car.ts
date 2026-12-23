import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fx, U } from './shared';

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
const AX_F = 1.36,
  AX_R = -1.34,
  WR = 0.345,
  ARCH = 0.425;
const WIDTH: Keys = [
  [-2.24, 0.84],
  [-2.05, 0.93],
  [-1.34, 1.02],
  [-0.6, 0.945],
  [0.3, 0.915],
  [0.9, 0.94],
  [1.36, 0.975],
  [1.9, 0.9],
  [2.2, 0.72],
  [2.32, 0.52],
];
const SHOULDER: Keys = [
  [-2.24, 0.78],
  [-1.9, 0.86],
  [-1.34, 0.9],
  [-0.6, 0.76],
  [0.3, 0.68],
  [0.9, 0.72],
  [1.36, 0.765],
  [1.9, 0.62],
  [2.2, 0.46],
  [2.32, 0.39],
];
const TOP: Keys = [
  [-2.24, 0.83],
  [-1.9, 0.86],
  [-1.34, 0.83],
  [-0.6, 0.78],
  [0.3, 0.74],
  [0.9, 0.7],
  [1.36, 0.645],
  [1.9, 0.53],
  [2.2, 0.42],
  [2.32, 0.375],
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

function bodyGeo() {
  const zs: number[] = [];
  for (let i = 0; i <= 230; i++) zs.push(-2.24 + (4.56 * i) / 230);
  return loft(zs, (z) => {
    const w = along(WIDTH, z),
      sh = along(SHOULDER, z),
      tp = along(TOP, z);
    let lo = z > 1.9 ? 0.17 + (z - 1.9) * 0.12 : z < -1.8 ? 0.19 + (-1.8 - z) * 0.62 : 0.17,
      arch = 0;
    for (const c of [AX_F, AX_R]) {
      const d = Math.abs(z - c);
      if (d < ARCH) {
        lo = Math.max(lo, WR + Math.sqrt(ARCH * ARCH - d * d));
        arch = 1;
      }
    }
    const mid = Math.exp(-(((z + 0.05) / 0.62) ** 2)) * 0.085 * (arch ? 0 : 1),
      h = sh - lo;
    return both(
      spline(
        [
          [w * 0.985, lo],
          [w - mid * 0.5, lo + h * 0.3],
          [w - mid, lo + h * 0.56],
          [w * 0.995 - mid * 0.25, lo + h * 0.84],
          [w * 0.93, sh + 0.004],
          [w * 0.72, sh * 0.45 + tp * 0.55 - 0.012],
          [w * 0.38, tp - 0.018],
          [0, tp],
        ],
        26,
      ),
    );
  });
}
/** Closes the open ends of the body shell. */
function capGeo() {
  const g = bodyGeo(),
    p = g.attributes.position,
    m = 53,
    pos: number[] = [];
  for (const [row, z] of [
    [0, -2.225],
    [230, 2.3],
  ])
    for (let j = 0; j < m - 1; j++) {
      const a = row * m + j,
        b = a + 1;
      pos.push(0, (p.getY(row * m) + p.getY(row * m + 26)) / 2, z, p.getX(a), p.getY(a), z, p.getX(b), p.getY(b), z);
    }
  const c = new THREE.BufferGeometry();
  c.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  c.computeVertexNormals();
  return c;
}
function canopyGeo() {
  const Z0 = -1.72,
    Z1 = 1.02,
    zs: number[] = [];
  for (let i = 0; i <= 70; i++) zs.push(Z0 + ((Z1 - Z0) * i) / 70);
  const roof: Keys = [
      [Z0, 0.79],
      [-1.2, 0.965],
      [-0.6, 1.115],
      [-0.15, 1.155],
      [0.2, 1.1],
      [0.6, 0.93],
      [Z1, 0.69],
    ],
    base: Keys = [
      [Z0, 0.3],
      [-1.1, 0.6],
      [-0.4, 0.75],
      [0.2, 0.76],
      [0.7, 0.68],
      [Z1, 0.46],
    ];
  return loft(zs, (z) => {
    const r = along(roof, z),
      b = along(base, z),
      f = along(TOP, z) - 0.05,
      h = Math.max(0.001, r - f);
    return both(
      spline(
        [
          [b, f],
          [b * 0.95, f + h * 0.4],
          [b * 0.8, f + h * 0.8],
          [b * 0.56, f + h * 0.965],
          [b * 0.25, r],
          [0, r],
        ],
        14,
      ),
    );
  });
}
const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
  const b = new THREE.BoxGeometry(w, h, d);
  b.rotateX(rx);
  b.rotateY(ry);
  b.rotateZ(rz);
  b.translate(x, y, z);
  return b;
};

let cache: Record<string, THREE.BufferGeometry> | null = null;
function parts() {
  if (cache) return cache;
  const trim: THREE.BufferGeometry[] = [
    boxAt(1.3, 0.3, 4.1, 0, 0.32, 0),
    boxAt(1.26, 0.3, 0.95, 0, 0.47, AX_F),
    boxAt(1.26, 0.44, 0.95, 0, 0.56, AX_R),
    boxAt(1.76, 0.045, 0.5, 0, 0.13, 2.04),
    boxAt(0.05, 0.16, 0.42, 0.86, 0.18, 2.0),
    boxAt(0.05, 0.16, 0.42, -0.86, 0.18, 2.0),
    boxAt(0.07, 0.07, 1.7, 0.94, 0.15, 0.02),
    boxAt(0.07, 0.07, 1.7, -0.94, 0.15, 0.02),
    boxAt(1.6, 0.2, 0.14, 0, 0.52, -2.16),
    boxAt(1.2, 0.16, 0.3, 0, 0.37, -2.06),
    boxAt(1.42, 0.16, 0.16, 0, 0.29, 2.2),
    ...[-0.6, -0.36, -0.12, 0.12, 0.36, 0.6].map((x) => boxAt(0.025, 0.13, 0.46, x, 0.27, -2.02, -0.22)),
    // Wing
    boxAt(0.035, 0.3, 0.2, 0.5, 0.98, -1.98, -0.2),
    boxAt(0.035, 0.3, 0.2, -0.5, 0.98, -1.98, -0.2),
    boxAt(1.86, 0.035, 0.36, 0, 1.13, -2.06, 0.13),
    boxAt(0.025, 0.2, 0.42, 0.93, 1.1, -2.06),
    boxAt(0.025, 0.2, 0.42, -0.93, 1.1, -2.06),
    // Side intakes, bonnet vents, mirrors' arms
    boxAt(0.05, 0.2, 0.46, 0.9, 0.56, -0.72, 0, 0.12),
    boxAt(0.05, 0.2, 0.46, -0.9, 0.56, -0.72, 0, -0.12),
    boxAt(0.3, 0.02, 0.24, 0.36, 0.615, 1.45, 0.24),
    boxAt(0.3, 0.02, 0.24, -0.36, 0.615, 1.45, 0.24),
  ];
  const mir = [1, -1].map((q) => {
    const m = new THREE.SphereGeometry(0.1, 14, 10);
    m.scale(1.1, 0.62, 0.8);
    m.translate(q * 0.93, 0.86, 0.5);
    return m;
  });
  const fin = boxAt(0.03, 0.12, 0.8, 0, 1.03, -1.0, 0.27);
  const tyre = new THREE.LatheGeometry(
    [
      [0.2, -0.15],
      [0.3, -0.16],
      [0.335, -0.13],
      [WR, -0.08],
      [WR, 0.08],
      [0.335, 0.13],
      [0.3, 0.16],
      [0.2, 0.15],
    ].map((p) => new THREE.Vector2(p[0], p[1])),
    36,
  ).rotateZ(Math.PI / 2);
  const rimP: THREE.BufferGeometry[] = [
    new THREE.LatheGeometry(
      [
        [0.262, -0.14],
        [0.245, -0.05],
        [0.245, 0.11],
        [0.268, 0.155],
        [0.255, 0.155],
      ].map((p) => new THREE.Vector2(p[0], p[1])),
      36,
    ).rotateZ(-Math.PI / 2),
  ];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    for (const off of [-0.11, 0.11]) {
      const b = new THREE.BoxGeometry(0.026, 0.21, 0.02);
      b.translate(0.125, 0.155, 0);
      b.rotateX(a + off * 0.8);
      rimP.push(b);
    }
  }
  rimP.push(new THREE.CylinderGeometry(0.05, 0.06, 0.05, 16).rotateZ(Math.PI / 2).translate(0.12, 0, 0));
  const cap = capGeo();
  const strip = (geos: THREE.BufferGeometry[]) =>
    mergeGeometries(
      geos.map((g) => {
        const n = g.index ? g.toNonIndexed() : g;
        n.deleteAttribute('uv');
        return n;
      }),
    )!;
  return (cache = {
    body: bodyGeo(),
    canopy: canopyGeo(),
    trim: strip(trim),
    cap,
    mirrors: strip([...mir, fin]),
    tyre,
    rim: strip(rimP),
    disc: new THREE.CylinderGeometry(0.19, 0.19, 0.03, 28).rotateZ(Math.PI / 2),
    caliper: boxAt(0.09, 0.2, 0.1, 0, 0.1, -0.13, 0.9),
    head: strip(
      [1, -1].flatMap((q) => [
        boxAt(0.36, 0.022, 0.05, q * 0.58, 0.545, 2.02, 0.35, q * 0.42),
        boxAt(0.2, 0.018, 0.05, q * 0.62, 0.475, 2.1, 0.3, q * 0.5),
      ]),
    ),
    tail: strip([
      boxAt(1.62, 0.035, 0.05, 0, 0.72, -2.235),
      boxAt(0.3, 0.08, 0.05, 0.62, 0.64, -2.215, 0, -0.1),
      boxAt(0.3, 0.08, 0.05, -0.62, 0.64, -2.215, 0, 0.1),
    ]),
    pipes: strip(
      [0.2, -0.2].map((x) =>
        new THREE.CylinderGeometry(0.07, 0.07, 0.16, 18, 1, true).rotateX(Math.PI / 2).translate(x, 0.44, -2.25),
      ),
    ),
    flame: new THREE.ConeGeometry(0.11, 1, 14, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2),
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

export class CarVisual {
  root = new THREE.Group();
  body = new THREE.Group();
  private wheels: THREE.Group[] = [];
  private spin: THREE.Group[] = [];
  private flames: THREE.Mesh[] = [];
  private paint: THREE.MeshPhysicalMaterial | null = null;
  private tailMat: THREE.MeshStandardMaterial | null = null;
  private roll = 0;
  private pitch = 0;
  private lastV = 0;
  private slip = 0;
  private squash = 0;

  constructor(paint: string, ghost?: string) {
    const p = parts(),
      dbl = THREE.DoubleSide;
    let mats: Record<string, THREE.Material>;
    if (ghost) {
      const c = new THREE.Color(ghost);
      const m = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uC: { value: c }, uA: { value: 1 }, uTime: U.uTime },
        vertexShader:
          'varying float vF; varying float vY; varying float vDz; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * normal); vF = pow(1. - abs(dot(n, normalize(-p.xyz))), 1.6); vY = (modelMatrix * vec4(position, 1.)).y; vDz = -p.z; gl_Position = projectionMatrix * p; }',
        fragmentShader:
          'uniform vec3 uC; uniform float uTime, uA; varying float vF, vY, vDz; void main(){ float s = .75 + .25 * step(.5, fract(vY * 14. - uTime * 1.5)); gl_FragColor = vec4(uC * (.12 + vF * 1.5) * s * uA * smoothstep(3., 9., vDz), 1.); }',
      });
      mats = Object.fromEntries(
        ['body', 'canopy', 'trim', 'mirrors', 'tyre', 'rim', 'head', 'tail', 'cap'].map((k) => [k, m]),
      );
    } else {
      this.paint = fx(
        new THREE.MeshPhysicalMaterial({
          color: paint,
          metalness: 0.45,
          roughness: 0.32,
          clearcoat: 1,
          clearcoatRoughness: 0.03,
          envMapIntensity: 1.35,
          side: dbl,
        }),
        'plain',
      );
      const black = fx(new THREE.MeshStandardMaterial({ color: '#0d0f12', roughness: 0.5, metalness: 0.3 }), 'plain');
      this.tailMat = fx(
        new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff1408', emissiveIntensity: 2 }),
        'plain',
      );
      mats = {
        cap: fx(new THREE.MeshStandardMaterial({ color: '#0d0f12', roughness: 0.6, side: dbl }), 'plain'),
        body: this.paint,
        mirrors: this.paint,
        trim: black,
        tail: this.tailMat,
        canopy: fx(
          new THREE.MeshPhysicalMaterial({
            color: '#07090c',
            metalness: 0.2,
            roughness: 0.05,
            clearcoat: 1,
            clearcoatRoughness: 0.02,
            envMapIntensity: 1.6,
            side: dbl,
          }),
          'plain',
        ),
        tyre: fx(new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.88, side: dbl }), 'plain'),
        rim: fx(
          new THREE.MeshStandardMaterial({ color: '#c9ccd1', roughness: 0.22, metalness: 1, side: dbl }),
          'plain',
        ),
        disc: fx(new THREE.MeshStandardMaterial({ color: '#6b6e73', roughness: 0.35, metalness: 1 }), 'plain'),
        caliper: fx(new THREE.MeshStandardMaterial({ color: '#ffc72c', roughness: 0.4 }), 'plain'),
        head: fx(new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#e8f3ff', emissiveIntensity: 5 }), 'plain'),
        pipes: fx(
          new THREE.MeshStandardMaterial({ color: '#777c84', roughness: 0.25, metalness: 1, side: dbl }),
          'plain',
        ),
      };
    }
    const mesh = (k: string, parent: THREE.Object3D) => {
      if (!mats[k]) return;
      const m = new THREE.Mesh(p[k], mats[k]);
      m.castShadow = !ghost;
      m.receiveShadow = !ghost && k !== 'body';
      if (ghost) m.renderOrder = 6;
      parent.add(m);
    };
    for (const k of ['body', 'canopy', 'trim', 'mirrors', 'head', 'tail', 'pipes', 'cap']) mesh(k, this.body);
    for (const [x, z] of [
      [0.83, AX_F],
      [-0.83, AX_F],
      [0.87, AX_R],
      [-0.87, AX_R],
    ]) {
      const w = new THREE.Group(),
        s = new THREE.Group();
      w.position.set(x, WR, z);
      if (x < 0) s.scale.x = -1;
      mesh('tyre', s);
      mesh('rim', s);
      mesh('disc', s);
      if (!ghost) mesh('caliper', w);
      w.add(s);
      this.root.add(w);
      this.wheels.push(w);
      this.spin.push(s);
    }
    if (!ghost)
      for (const x of [0.2, -0.2]) {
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
        m.position.set(x, 0.44, -2.28);
        m.visible = false;
        this.body.add(m);
        this.flames.push(m);
      }
    this.root.add(this.body);
  }
  /** Frees this car's materials; the geometry is shared by every car. */
  dispose() {
    this.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      m?.dispose();
    });
  }
  setPaint(hex: string) {
    this.paint?.color.set(hex);
  }
  setAlpha(a: number) {
    this.body.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial;
      if (m?.uniforms?.uC) m.uniforms.uA.value = a;
    });
  }
  land(p: number) {
    this.squash = Math.min(0.13, p * 0.009);
  }

  /** Suspension, steering and light behaviour. Purely visual. */
  animate(dt: number, s: { v: number; steer: number; vl: number; yaw: number; brake: boolean; boost: boolean }) {
    const acc = dt > 0 ? (s.v - this.lastV) / dt : 0;
    this.lastV = s.v;
    const k = 1 - Math.exp(-dt * 9);
    this.roll += (THREE.MathUtils.clamp(s.yaw * s.v * 0.0022, -0.085, 0.085) - this.roll) * k;
    this.pitch += (THREE.MathUtils.clamp(-acc * 0.0016, -0.035, 0.045) - this.pitch) * k * 0.7;
    this.slip += (s.vl - this.slip) * k;
    this.squash *= Math.exp(-dt * 8);
    this.body.rotation.set(this.pitch, 0, this.roll);
    this.body.position.y = -this.squash + Math.sin(performance.now() * 0.05) * 0.0018 * Math.min(1, s.v / 40);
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
