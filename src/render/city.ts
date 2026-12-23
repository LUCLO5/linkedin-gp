import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng';
import type { Track } from '../track/types';
import { fx, HASH, U } from './shared';

const CELL = 46,
  QUAY = 2.4;

/** Unit tower (1 × 1 footprint, 1 tall). uv.x runs round the wall in footprint units, uv.y is height. */
function prism(
  sides: [number, number][],
  y0: number,
  y1: number,
  opts: { twist?: number; top?: number; steps?: number } = {},
): THREE.BufferGeometry {
  const { twist = 0, top = 1, steps = 1 } = opts,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const at = (p: [number, number], f: number): [number, number] => {
    const s = 1 + (top - 1) * f,
      a = twist * f,
      c = Math.cos(a),
      n = Math.sin(a);
    return [(p[0] * c - p[1] * n) * s, (p[0] * n + p[1] * c) * s];
  };
  let run = 0;
  for (let k = 0; k < sides.length; k++) {
    const a = sides[k],
      b = sides[(k + 1) % sides.length],
      w = Math.hypot(b[0] - a[0], b[1] - a[1]),
      base = pos.length / 3;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps,
        y = y0 + (y1 - y0) * f,
        p = at(a, f),
        q = at(b, f);
      pos.push(p[0], y, p[1], q[0], y, q[1]);
      uv.push(run, y, run + w, y);
    }
    for (let s = 0; s < steps; s++) {
      const o = base + s * 2;
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    }
    run += w;
  }
  const c = pos.length / 3;
  pos.push(0, y1, 0);
  uv.push(0, -9);
  for (const s of sides) {
    const p = at(s, 1);
    pos.push(p[0], y1, p[1]);
    uv.push(0, -9);
  }
  for (let k = 0; k < sides.length; k++) idx.push(c, c + 1 + ((k + 1) % sides.length), c + 1 + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}
const rect = (w: number, d = w): [number, number][] =>
  [
    [-w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
    [w / 2, -d / 2],
  ].reverse() as [number, number][];
const cham = (w: number, c: number): [number, number][] => {
  const h = w / 2,
    k = h - c;
  return [
    [-k, -h],
    [k, -h],
    [h, -k],
    [h, k],
    [k, h],
    [-k, h],
    [-h, k],
    [-h, -k],
  ];
};
const ring = (n: number, r: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * r, Math.sin((i / n) * 2 * Math.PI) * r]);

const smoothRound = (g: THREE.BufferGeometry) => {
  const p = g.attributes.position,
    n = g.attributes.normal;
  for (let i = 0; i < p.count; i++)
    if (n.getY(i) < 0.5) {
      const l = Math.hypot(p.getX(i), p.getZ(i)) || 1;
      n.setXYZ(i, p.getX(i) / l, n.getY(i), p.getZ(i) / l);
    }
  return g;
};
const SHAPES: { geo: () => THREE.BufferGeometry; tall: boolean }[] = [
  { tall: false, geo: () => prism(rect(1), 0, 1) },
  {
    tall: true,
    geo: () =>
      mergeGeometries([
        prism(rect(1), 0, 0.42),
        prism(rect(0.8), 0.42, 0.74),
        prism(rect(0.56), 0.74, 0.93),
        prism(rect(0.3), 0.93, 1),
      ])!,
  },
  { tall: true, geo: () => smoothRound(prism(ring(26, 0.5), 0, 1)) },
  { tall: true, geo: () => prism(cham(0.92, 0.2), 0, 1, { twist: 1.15, top: 0.78, steps: 26 }) },
  {
    tall: true,
    geo: () =>
      mergeGeometries([
        prism(cham(1, 0.14), 0, 0.86, { top: 0.72, steps: 1 }),
        prism(cham(0.72, 0.14), 0.86, 1, { top: 0.12 }),
      ])!,
  },
  {
    tall: true,
    geo: () => {
      const a = prism(rect(0.42, 1), 0, 1),
        b = prism(rect(0.42, 1), 0, 0.86),
        c = prism(rect(0.2, 0.4), 0.6, 0.66);
      a.translate(-0.29, 0, 0);
      b.translate(0.29, 0, 0);
      return mergeGeometries([a, b, c])!;
    },
  },
];

function facade() {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.6, envMapIntensity: 1.15 });
  return fx(m, 'facade', (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aB; varying vec4 vB; varying vec2 vF; varying float vTop;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vB = aB; vTop = step(uv.y, -1.); vF = vec2(uv.x * (abs(normal.x) > abs(normal.z) ? sc.z : sc.x), position.y * sc.y);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${HASH}\nvarying vec4 vB; varying vec2 vF; varying float vTop; vec2 cellId; float glassK; float litK;`,
      )
      .replace(
        '#include <map_fragment>',
        `
        float style = vB.y; vec2 px = fwidth(vF);
        vec2 mod_ = style < 1. ? vec2(1.7, 3.8) : style < 2. ? vec2(6.5, 4.) : style < 3. ? vec2(1.25, 7.6) : vec2(3.1, 3.5);
        vec2 q = vF / mod_, id = floor(q), f = fract(q); cellId = id;
        vec2 edge = style < 1. ? vec2(.05, .07) : style < 2. ? vec2(.02, .3) : style < 3. ? vec2(.2, .05) : vec2(.24, .24);
        vec2 aa = px / mod_ * .75;
        vec2 e2 = smoothstep(edge - aa, edge + aa, f) * (1. - smoothstep(1. - edge - aa, 1. - edge + aa, f));
        vec2 avg = 1. - 2. * edge; e2 = mix(e2, avg, smoothstep(.35, 1., aa * 1.6));
        glassK = e2.x * e2.y * (1. - vTop) * smoothstep(3., 5., vF.y);
        // A mechanical floor every so often breaks up the repeat.
        float mech = step(.93, h11(floor(vF.y / (mod_.y * 9.)) + vB.x * 91.)) * step(fract(vF.y / (mod_.y * 9.)), .12); glassK *= 1. - mech;
        vec3 glass = diffuseColor.rgb; float w = h21(id + vB.x * 57.);
        glass *= .82 + .36 * mix(w, .5, smoothstep(.3, 1., max(aa.x, aa.y)));
        vec3 frame = style < 1. ? glass * .55 + .1 : style < 2. ? vec3(.74, .73, .7) : style < 3. ? vec3(.86, .85, .82) : mix(vec3(.66, .5, .4), vec3(.8, .76, .7), vB.x);
        diffuseColor.rgb = mix(frame, glass, glassK);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .43, .44), vTop);
        float lit = step(h21(id * 1.7 + vB.x * 33.), vB.z * (.12 + .62 * uNight)); litK = lit * smoothstep(.05, .5, uNight) * glassK;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.75, .07, glassK);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(.0, .92, glassK);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        { float far = 1. - smoothstep(150., 900., length(vViewPosition)); vec2 j = vec2(h21(cellId + 3.1), h21(cellId + 8.7)) - .5; normal = normalize(normal + vec3(j * .035 * far, 0.) * glassK); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `
        vec3 warm = mix(vec3(1., .62, .28), vec3(.75, .88, 1.), step(.72, h21(cellId + vB.x)));
        totalEmissiveRadiance += warm * litK * 1.5 * uNight;`,
      )
      // Lower floors sit in the city's own shade.
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight *= mix(.5, 1., smoothstep(0., 55., vF.y + vTop * 90.));\n#include <opaque_fragment>`,
      );
  });
}

const PALETTES: Record<string, string[]> = {
  education: ['#a5b7bd', '#8fa9b8', '#b7ab9b'],
  finance: ['#3f8f86', '#4a9aa8', '#2d6f77', '#7fb5a8'],
  engineering: ['#3c7fc0', '#5a9bd6', '#2c5f9e', '#84b4d8'],
  product: ['#5f8fc0', '#4f9cb8', '#93a9c4', '#6fa3a8', '#4c7ba6'],
  design: ['#b98f8c', '#a27c8c', '#c4a596', '#7f9fc4'],
  sales: ['#b89a72', '#c9b08a', '#5c94b8', '#a08468'],
  people: ['#c4ad66', '#6aa1b8', '#a89a6c', '#8bb8c4'],
  operations: ['#a88674', '#5b8fae', '#8f7f80', '#8aa8b8', '#4f7f98'],
  health: ['#53a8a4', '#7cc0bb', '#4c8fa8', '#a4d0cc'],
  general: ['#5f93b8', '#7faac4', '#4a7aa0', '#9ab8c8'],
};

export interface City {
  group: THREE.Group;
  count: number;
  /** Small things worth hiding once they are far away. */ detail: THREE.InstancedMesh[];
}

export function buildCity(t: Track, quality: number): City {
  const detail: THREE.InstancedMesh[] = [],
    g = new THREE.Group(),
    rng = new Rng(t.seed ^ 0x51ed),
    key = (a: number, b: number) => a * 4096 + b;
  // 1. Claim land around every stretch of road that is not a bridge.
  const reach = quality > 1 ? 7 : quality > 0 ? 6 : 5;
  const cells = new Map<number, { cx: number; cz: number; d: number; i: number }>();
  for (let i = 0; i < t.n; i += 6) {
    const st = t.stages[t.stageOf[i]];
    if (st.kind === 'gap') continue;
    const s = i * t.ds,
      nextGap = t.stages[st.index + 1]?.kind === 'gap',
      prevGap = t.stages[st.index - 1]?.kind === 'gap';
    const edge = Math.min(nextGap ? st.s1 - s : 1e9, prevGap ? s - st.s0 : 1e9),
      rad = Math.min(reach, 1 + Math.floor(edge / 34));
    const cx = Math.round(t.x[i] / CELL),
      cz = Math.round(t.z[i] / CELL);
    for (let a = -rad; a <= rad; a++)
      for (let b = -rad; b <= rad; b++) {
        if (a * a + b * b > rad * rad + 1) continue;
        const k = key(cx + a + 2048, cz + b + 2048),
          dx = (cx + a) * CELL - t.x[i],
          dz = (cz + b) * CELL - t.z[i],
          d = Math.hypot(dx, dz),
          old = cells.get(k);
        if (!old || d < old.d) cells.set(k, { cx: cx + a, cz: cz + b, d, i });
      }
  }
  // A bridge crosses open water: take back any land that crept under it.
  for (let i = 0; i < t.n; i += 6) {
    const st = t.stages[t.stageOf[i]];
    if (st.kind !== 'gap') continue;
    const s = i * t.ds;
    if (s < st.s0 + 24 || s > st.s1 - 64) continue;
    const cx = Math.round(t.x[i] / CELL),
      cz = Math.round(t.z[i] / CELL);
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) cells.delete(key(cx + a + 2048, cz + b + 2048));
  }
  const closest = (x: number, z: number, hint: number) => {
    let best = 1e9,
      at = hint;
    for (let i = Math.max(0, hint - 90); i < Math.min(t.n, hint + 90); i += 3) {
      const d = (t.x[i] - x) ** 2 + (t.z[i] - z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    return { d: Math.sqrt(best), i: at };
  };

  // 2. Fill it. Everything is bucketed by position along the road so off-screen districts cost nothing.
  const BUCKET = 190,
    buckets = Math.ceil(t.n / BUCKET);
  type Inst = { m: THREE.Matrix4; c: THREE.Color; b: number[] };
  const towers: Inst[][][] = Array.from({ length: buckets }, () => SHAPES.map(() => []));
  const slabs: Inst[][] = Array.from({ length: buckets }, () => []),
    trees: Inst[][] = Array.from({ length: buckets }, () => []),
    roofs: Inst[][] = Array.from({ length: buckets }, () => []);
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    P = new THREE.Vector3(),
    S = new THREE.Vector3(),
    UP = new THREE.Vector3(0, 1, 0);
  const inst = (
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    ry: number,
    c: string,
    b: number[] = [0, 0, 0, 0],
  ): Inst => ({
    m: M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, ry), S.set(sx, sy, sz)).clone(),
    c: new THREE.Color(c),
    b,
  });
  let count = 0;
  const beacons: number[] = [];
  for (const [, c] of [...cells].sort((a, b) => a[0] - b[0])) {
    const x = c.cx * CELL,
      z = c.cz * CELL,
      near = closest(x, z, c.i),
      st = t.stages[t.stageOf[near.i]],
      bi = Math.min(buckets - 1, Math.floor(near.i / BUCKET));
    const campus = st.kind === 'education',
      park = campus ? rng.chance(0.55) : rng.chance(0.07);
    slabs[bi].push(
      inst(x, QUAY - 6, z, CELL + 0.02, 6, CELL + 0.02, 0, park ? '#7fa35c' : '#c9c6bd', [park ? 1 : 0, 0, 0, 0]),
    );
    const road = near.d - t.half - 5;
    const plant = (n: number) => {
      for (let k = 0; k < n; k++) {
        const tx = x + rng.range(-20, 20),
          tz = z + rng.range(-20, 20);
        if (closest(tx, tz, near.i).d < t.half + 5) continue;
        const h = rng.range(6, 11);
        trees[bi].push(
          inst(
            tx,
            QUAY,
            tz,
            h * 0.75,
            h,
            h * 0.75,
            rng.range(0, 6),
            rng.pick(['#4f7d3a', '#648c3e', '#3f6e42', '#7a9445']),
          ),
        );
      }
    };
    if (park) plant(quality > 0 ? 9 : 5);
    const foot = Math.min(32, (road - 1.5) * 1.42);
    if (foot < 11) {
      if (!park && road > -8) plant(3);
      continue;
    }
    if (park && rng.chance(0.75)) continue;
    const lev = st.level,
      far = Math.min(1, near.d / 330);
    const r = rng.next();
    let h = campus ? rng.range(12, 34) : 22 + lev * 4 + r * r * r * (105 + lev * 20) * (1.1 - far * 0.45);
    const tall = !campus && foot > 22 && rng.chance(0.035 + lev * 0.006);
    if (tall) h = rng.range(210, 330) + lev * 14;
    if (near.i * t.ds > t.finishS - 300 && !tall) h *= 1.2;
    const shape = h > 70 ? (rng.chance(0.24) ? 0 : 1 + rng.int(0, SHAPES.length - 2)) : rng.chance(0.75) ? 0 : 2;
    const style = campus
      ? 3.5
      : shape === 3 || shape === 2
        ? rng.pick([0.5, 2.5])
        : rng.pick([0.5, 0.5, 1.5, 2.5, 3.5]);
    const w = foot * rng.range(0.82, 1),
      d = foot * rng.range(0.82, 1),
      col = rng.pick(PALETTES[campus ? 'education' : st.field]);
    towers[bi][shape].push(inst(x, QUAY - 0.1, z, w, h, d, 0, col, [rng.next(), style, rng.range(0.25, 0.75), 0]));
    count++;
    if (shape === 0 && h > 24 && quality > 0)
      roofs[bi].push(
        inst(
          x + rng.range(-4, 4),
          QUAY + h - 0.1,
          z + rng.range(-4, 4),
          w * 0.35,
          rng.range(2.5, 5),
          d * 0.3,
          0,
          '#9a9c9c',
        ),
      );
    if (h > 150) {
      roofs[bi].push(inst(x, QUAY + h - 0.2, z, 0.9, h * 0.13, 0.9, 0, '#d9dde0'));
      beacons.push(x, QUAY + h * 1.13, z);
    }
  }

  const glass = facade();
  const ground = fx(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), 'ground', (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aB; varying vec3 vL; varying float vPark;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvL = vec3(position.x, normal.y, position.z); vPark = aB.x;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HASH}\nvarying vec3 vL; varying float vPark;`)
      .replace(
        '#include <map_fragment>',
        `
      vec2 a = abs(vL.xz) * ${CELL.toFixed(1)}; float e = ${(CELL / 2).toFixed(1)} - max(a.x, a.y);
      float street = 1. - smoothstep(4.6, 4.8, e), kerb = smoothstep(4.8, 5., e) * (1. - smoothstep(6.8, 7., e));
      float along = max(a.x, a.y) == a.x ? vWP.z : vWP.x;
      float dash = (1. - smoothstep(.1, .2, e)) * step(.5, fract(along / 7.));
      vec3 base = diffuseColor.rgb * (.86 + .22 * vn(vWP.xz * .22));
      if(vL.y > .5){ base = mix(base, vec3(.15, .16, .175), street); base = mix(base, vec3(.62), kerb); base = mix(base, vec3(.85), dash * street); }
      else base = vec3(.45, .44, .42) * (.8 + .3 * vn(vec2(along * .3, vWP.y * 2.)));
      diffuseColor.rgb = base;`,
      );
  });
  const leaf = fx(new THREE.MeshStandardMaterial({ roughness: 0.9 }), 'leaf', (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat sw = sin(uTime * 1.3 + instanceMatrix[3].x) * .02 * position.y; transformed.x += sw;',
      )
      .replace('varying vec3 vWP;', 'varying vec3 vWP; uniform float uTime;');
  });
  const plain = fx(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.3 }), 'plain');

  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const treeGeo = (() => {
    const col = (geo: THREE.BufferGeometry, c: number) => {
      const n = geo.attributes.position.count;
      geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(c), 3));
      return geo;
    };
    const jr = new Rng(5);
    const crown = (r: number, y: number, x: number, z: number) => {
      const c = new THREE.IcosahedronGeometry(r, 1),
        p = c.attributes.position,
        n = c.attributes.normal,
        tint: number[] = [];
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i) * 31 + p.getY(i) * 47 + p.getZ(i) * 23,
          k = 1 + 0.16 * Math.sin(a) * Math.cos(a * 1.7 + 2);
        p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * 0.86 * k + y, p.getZ(i) * k + z);
        n.setXYZ(i, n.getX(i) + jr.range(-0.5, 0.5), n.getY(i) + jr.range(-0.3, 0.6), n.getZ(i) + jr.range(-0.5, 0.5));
        const s = 0.45 + 0.6 * Math.max(0, Math.min(1, (p.getY(i) - 0.35) / 0.6)) + jr.range(-0.1, 0.1);
        tint.push(s, s, s * 0.85);
      }
      c.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      return c;
    };
    return mergeGeometries([
      col(new THREE.CylinderGeometry(0.03, 0.05, 0.5, 5).toNonIndexed().translate(0, 0.25, 0), 0.35),
      crown(0.3, 0.72, 0, 0),
      crown(0.21, 0.52, 0.22, 0.1),
      crown(0.2, 0.56, -0.22, -0.1),
      crown(0.19, 0.5, 0.02, -0.24),
      crown(0.19, 0.58, -0.05, 0.24),
    ])!;
  })();
  leaf.vertexColors = true;
  const add = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    list: Inst[],
    cast: boolean,
    recv: boolean,
    layer = 0,
  ) => {
    if (!list.length) return;
    const gg = geo.clone(),
      m = new THREE.InstancedMesh(gg, mat, list.length),
      b = new Float32Array(list.length * 4);
    list.forEach((q, i) => {
      m.setMatrixAt(i, q.m);
      m.setColorAt(i, q.c);
      b.set(q.b, i * 4);
    });
    gg.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4));
    m.castShadow = cast;
    m.receiveShadow = recv;
    m.computeBoundingSphere();
    m.layers.set(layer);
    m.matrixAutoUpdate = false;
    g.add(m);
    if (layer) detail.push(m);
  };
  const geos = SHAPES.map((s) => s.geo());
  for (let b = 0; b < buckets; b++) {
    geos.forEach((geo, k) => add(geo, glass, towers[b][k], true, true));
    add(box, ground, slabs[b], false, true);
    add(treeGeo, leaf, trees[b], quality > 0, false, 1);
    add(box, plain, roofs[b], false, false, 1);
  }
  if (beacons.length) {
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(beacons, 3));
    const pts = new THREE.Points(
      bg,
      new THREE.ShaderMaterial({
        uniforms: U,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader:
          'uniform float uTime; varying float vA; void main(){ vec4 p = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; vA = .3 + .7 * step(.5, fract(uTime * .5 + position.x * .013)); gl_PointSize = clamp(2600. / -p.z, 2., 16.); }',
        fragmentShader:
          'uniform float uNight; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(3., .35, .2) * vA * (.4 + uNight) * pow(max(0., 1. - d), 2.), 1.); }',
      }),
    );
    pts.frustumCulled = false;
    pts.layers.set(1);
    g.add(pts);
  }
  return { group: g, count, detail };
}
