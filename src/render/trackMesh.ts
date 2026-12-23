import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fmtDuration, fmtMonth, fmtRange } from '../career/types';
import type { Track } from '../track/types';
import { FIELD_COLOR, fx, HASH, SIGN, U } from './shared';
import { Rng } from '../core/rng';
import { fitText, FONT, roadPaint, signTexture, SignText } from './signs';

/** World position of a point s metres along, d metres left, h metres above the road. */
export function onTrack(t: Track, s: number, d: number, h: number, out = new THREE.Vector3()): THREE.Vector3 {
  const f = Math.max(0, Math.min(t.n - 1.001, s / t.ds)),
    i = Math.floor(f),
    u = f - i,
    j = i + 1;
  const m = (a: Float64Array) => a[i] + (a[j] - a[i]) * u;
  const tx = m(t.tx),
    tz = m(t.tz);
  return out.set(m(t.x) + tz * d, m(t.y) + d * m(t.bank) + h, m(t.z) - tx * d);
}
export const headingAt = (t: Track, s: number) => t.heading[Math.max(0, Math.min(t.n - 1, Math.round(s / t.ds)))];

type Pt = [d: number, h: number, u: number];
/** Sweeps an open cross-section along the road. */
function sweep(
  t: Track,
  i0: number,
  i1: number,
  profile: Pt[],
  step = 1,
  extra?: (i: number) => number[],
): THREE.BufferGeometry {
  const pos: number[] = [],
    uv: number[] = [],
    ex: number[] = [],
    idx: number[] = [],
    rows: number[] = [];
  for (let i = i0; i < i1; i += step) rows.push(i);
  rows.push(i1);
  const v = new THREE.Vector3();
  for (let k = 0; k < profile.length - 1; k++) {
    const base = pos.length / 3;
    for (const i of rows) {
      for (const p of [profile[k], profile[k + 1]]) {
        onTrack(t, i * t.ds, p[0], p[1], v);
        pos.push(v.x, v.y, v.z);
        uv.push(p[2], i * t.ds);
        if (extra) ex.push(...extra(i));
      }
    }
    for (let r = 0; r < rows.length - 1; r++) {
      const a = base + r * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (extra) g.setAttribute('aX', new THREE.Float32BufferAttribute(ex, 4));
  g.computeVertexNormals();
  return g;
}

export interface TrackVisual {
  group: THREE.Group;
  line: THREE.Group;
  certs: THREE.Object3D[];
  zones: THREE.Mesh[];
}

export function buildTrack(t: Track, quality: number): TrackVisual {
  const g = new THREE.Group(),
    line = new THREE.Group(),
    H = t.half;
  const stageCol = t.stages.map((s) => new THREE.Color(s.kind === 'gap' ? '#ffffff' : FIELD_COLOR[s.field]));
  const extra = (i: number) => {
    const c = stageCol[t.stageOf[i]],
      a = t.kappa[Math.max(0, i - 8)],
      b = t.kappa[Math.min(t.n - 1, i + 8)],
      k = Math.abs(a) > Math.abs(b) ? a : b;
    return [c.r, c.g, c.b, k * 100];
  };

  const road = fx(
    new THREE.MeshStandardMaterial({ color: '#66655f', roughness: 0.78, metalness: 0, side: THREE.DoubleSide }),
    'road',
    (s) => {
      s.uniforms.uMarks = { value: new THREE.Vector2(t.startS, t.finishS) };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aX; varying vec2 vR; varying float vK;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = uv; vK = aX.w;');
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\n${HASH}\nvarying vec2 vR; varying float vK; uniform vec2 uMarks; float wetK;`,
        )
        .replace(
          '#include <map_fragment>',
          `
        float ad = abs(vR.x), px = fwidth(vR.x) + .001, py = fwidth(vR.y) + .001;
        float grain = vn(vR * vec2(9., 7.)) * .5 + vn(vR * vec2(1.3, .12)) * .5;
        vec3 c = diffuseColor.rgb * (.8 + .36 * grain);
        c *= 1. - .16 * (smoothstep(1.3, .3, abs(ad - 2.2)));                       // tyre-worn lanes
        float edgeL = smoothstep(.1 + px, .1, abs(ad - 6.75));
        float dash = smoothstep(.09 + px, .09, abs(ad - 2.65)) * smoothstep(-py, py, 3. - mod(vR.y, 9.));
        c = mix(c, vec3(.9), max(edgeL, dash * .85));
        // Rumble strips on both sides of every real bend.
        float rum = smoothstep(6.98, 7.02, ad) * smoothstep(.55, .75, abs(vK)); c = mix(c, step(.5, fract(vR.y / 3.2)) > .5 ? vec3(.9) : vec3(.78, .09, .05), rum);
        // Seams and darker braking marks before them.
        c *= 1. - .1 * smoothstep(.06, .0, abs(fract(vR.y / 24.) - .5) * 24. - .02);
        for(int k = 0; k < 2; k++){ float m = (vR.y - (k == 0 ? uMarks.x : uMarks.y)) / 1.1; if(m > 0. && m < 4.) c = mod(floor(m) + floor(vR.x / 1.1 + 40.), 2.) < 1. ? vec3(.92) : vec3(.03); }
        diffuseColor.rgb = c; wetK = smoothstep(.62, .8, vn(vR * vec2(.32, .035) + 7.));`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .16, wetK * .75);');
    },
  );
  const barrier = fx(
    new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide }),
    'barrier',
    (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aX; varying vec4 vX; varying vec2 vR;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = uv; vX = aX;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vX; varying vec2 vR;')
        .replace(
          '#include <map_fragment>',
          `
        float side = sign(vR.x), h = abs(vR.x) - 1.; // 0 at the road, 1 on the lip, 2 at the outer foot
        vec3 c = mix(vec3(.2, .21, .23), vec3(.83, .83, .81), smoothstep(.2, .24, h)); c *= 1. - .35 * smoothstep(.03, .0, abs(fract(vR.y / 6.) - .5) - .0) * step(h, 1.); c = mix(c, vec3(.5, .52, .55), step(1., h));
        float outer = step(.0, -vX.w * side), sev = smoothstep(.75, 1.05, abs(vX.w)) * outer * step(h, 1.);
        float ch = step(.5, fract(vR.y / 5. + abs(h - .5) * .9 * -1.));
        c = mix(c, ch > .5 ? vec3(1., .6, .02) : vec3(.03), sev);
        diffuseColor.rgb = c;
        float led = smoothstep(1., 1.06, h) * (1. - smoothstep(1.3, 1.36, h));`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += mix(vX.rgb, vec3(1.), .12) * led * (1.1 + 2.6 * uNight);',
        );
    },
  );
  const deck = fx(
    new THREE.MeshStandardMaterial({ color: '#b9bcbf', roughness: 0.7, side: THREE.DoubleSide }),
    'plainDS',
  );

  const CH = 95;
  for (let a = 0; a < t.n - 1; a += CH) {
    const b = Math.min(t.n - 1, a + CH);
    const r = new THREE.Mesh(
      sweep(
        t,
        a,
        b,
        [
          [-H, 0, -H],
          [0, 0, 0],
          [H, 0, H],
        ],
        1,
        extra,
      ),
      road,
    );
    r.receiveShadow = true;
    g.add(r);
    const wall = (q: number): Pt[] => [
      [q * H, 0, q * 1],
      [q * (H + 0.12), 0.95, q * 2],
      [q * (H + 0.5), 0.95, q * 2.4],
      [q * (H + 0.7), -1.3, q * 3],
    ];
    const w = new THREE.Mesh(
      mergeGeometries([sweep(t, a, b, wall(1), 1, extra), sweep(t, a, b, wall(-1), 1, extra)])!,
      barrier,
    );
    w.castShadow = w.receiveShadow = true;
    g.add(w);
    const u = new THREE.Mesh(
      sweep(
        t,
        a,
        b,
        [
          [H + 0.7, -1.3, 0],
          [4.5, -2.3, 1],
          [-4.5, -2.3, 2],
          [-H - 0.7, -1.3, 3],
        ],
        2,
      ),
      deck,
    );
    u.castShadow = true;
    g.add(u);
  }

  // --- racing line ---
  const lm = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: U,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader:
      'attribute float aV; varying float vV; varying vec2 vR; varying float vD; void main(){ vV = aV; vR = uv; vec4 p = viewMatrix * vec4(position, 1.); vD = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform float uSpeed; varying float vV; varying vec2 vR; varying float vD;
      void main(){ float over = uSpeed - vV; vec3 go = vec3(.05, .75, .35), ease = vec3(1., .62, .05), stop = vec3(1., .1, .04);
        vec3 c = over < 0. ? mix(go, ease, smoothstep(-9., 0., over)) : mix(ease, stop, smoothstep(0., 9., over));
        float chev = fract((vR.y - abs(vR.x) * 1.6) / 5.), a = smoothstep(.0, .06, chev) * smoothstep(.62, .56, chev) * smoothstep(1., .8, abs(vR.x));
        gl_FragColor = vec4(c * 1.5, a * .62 * smoothstep(5., 14., vD) * smoothstep(230., 120., vD)); }`,
  });
  for (let a = 0; a < t.n - 1; a += CH) {
    const pos: number[] = [],
      uv: number[] = [],
      sp: number[] = [],
      idx: number[] = [],
      v = new THREE.Vector3(),
      b = Math.min(t.n - 1, a + CH);
    for (let i = a; i <= b; i++)
      for (const q of [-1, 1]) {
        onTrack(t, i * t.ds, t.line[i] + q * 0.75, 0.035, v);
        pos.push(v.x, v.y, v.z);
        uv.push(q, i * t.ds);
        sp.push(t.lineSpeed[i]);
      }
    for (let k = 0; k < b - a; k++) {
      const o = k * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    lg.setAttribute('aV', new THREE.Float32BufferAttribute(sp, 1));
    lg.setIndex(idx);
    const m = new THREE.Mesh(lg, lm);
    m.layers.set(1);
    m.renderOrder = 2;
    line.add(m);
  }
  g.add(line);

  supports(t, g, deck);
  roadside(t, g, quality);
  wallBanners(t, g);
  grandstands(t, g);
  t.stages.forEach((s) => {
    if (s.kind === 'gap') suspensionBridge(t, s.s0, s.s1 - 40, g);
  });
  gantries(t, g);

  // --- skill zones ---
  const zones: THREE.Mesh[] = [];
  const patch = (s0: number, s1: number, d: number, hw: number, h: number) => {
    const k0 = Math.floor(s0 / t.ds),
      k1 = Math.ceil(s1 / t.ds),
      pg = sweep(t, k0, k1, [
        [d - hw, h, 1],
        [d + hw, h, 0],
      ]);
    const u = pg.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setY(i, (u.getY(i) - k0 * t.ds) / ((k1 - k0) * t.ds));
    return pg;
  };
  for (const z of t.skills) {
    const zm = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      uniforms: { ...U, uHit: { value: 0 } },
      vertexShader:
        'varying vec2 vR; void main(){ vR = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float uTime, uHit; varying vec2 vR; void main(){ float x = abs(vR.x - .5) * 2.; float c = fract(vR.y * 6. - x * .45 - uTime * 2.2); float a = smoothstep(.5, .56, c) * smoothstep(1., .94, c); float e = smoothstep(.9, .96, x);
        vec3 col = mix(vec3(.05, .55, 1.), vec3(1., .78, .17), uHit); gl_FragColor = vec4(col * 2.2, max(a * .85, e) * smoothstep(0., .05, vR.y) * smoothstep(1., .95, vR.y)); }`,
    });
    const m = new THREE.Mesh(patch(z.s0, z.s1, z.d, 2.5, 0.04), zm);
    m.layers.set(1);
    m.renderOrder = 3;
    g.add(m);
    zones.push(m);
    const p = new THREE.Mesh(
      patch(z.s0 - 22, z.s0 - 3, z.d, 2.7, 0.035),
      fx(
        new THREE.MeshStandardMaterial({
          map: roadPaint(z.label),
          transparent: true,
          roughness: 0.6,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
          depthWrite: false,
        }),
        'paint',
      ),
    );
    p.renderOrder = 3;
    p.receiveShadow = true;
    p.layers.set(1);
    g.add(p);
  }

  // --- certifications ---
  const certs: THREE.Object3D[] = [];
  const gold = fx(
    new THREE.MeshStandardMaterial({
      color: '#ffb81f',
      metalness: 1,
      roughness: 0.18,
      emissive: '#ff9a00',
      emissiveIntensity: 0.35,
    }),
    'plain',
  );
  const seal = (() => {
    const s = new THREE.Shape();
    const N = 24;
    for (let i = 0; i <= N * 2; i++) {
      const r = i % 2 ? 1 : 0.88,
        a = (i / (N * 2)) * Math.PI * 2;
      i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(r, 0);
    }
    const h = new THREE.Path();
    for (let i = 0; i <= 10; i++) {
      const r = i % 2 ? 0.24 : 0.55,
        a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      i ? h.lineTo(Math.cos(a) * r, Math.sin(a) * r) : h.moveTo(0, 0.55);
    }
    s.holes.push(h);
    return new THREE.ExtrudeGeometry(s, {
      depth: 0.22,
      bevelEnabled: true,
      bevelSize: 0.05,
      bevelThickness: 0.05,
      bevelSegments: 2,
      curveSegments: 4,
    }).center();
  })();
  const halo = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3, 1.9, 0.5),
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const c of t.certs) {
    const o = new THREE.Group();
    const m = new THREE.Mesh(seal, gold);
    m.castShadow = true;
    m.scale.setScalar(1.15);
    o.add(m);
    const r = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.05, 6, 40), halo);
    o.add(r);
    onTrack(t, c.s, c.d, 1.75, o.position);
    o.rotation.y = headingAt(t, c.s);
    g.add(o);
    certs.push(o);
  }

  milestones(t, g);
  return { group: g, line, certs, zones };
}

function supports(t: Track, g: THREE.Group, mat: THREE.Material) {
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    P = new THREE.Vector3(),
    list: THREE.Matrix4[] = [],
    caps: THREE.Matrix4[] = [];
  for (let s = 20; s < (t.n - 2) * t.ds; s += 38) {
    const st = t.stages[t.stageOf[Math.round(s / t.ds)]];
    if (st.kind === 'gap' && s < st.s1 - 40) continue;
    onTrack(t, s, 0, -2.2, P);
    const top = P.y,
      h = top + 4;
    if (top < 2.8) continue;
    Q.setFromAxisAngle(up, headingAt(t, s));
    for (const q of [-1, 1]) {
      const p = onTrack(t, s, q * 3.1, 0, new THREE.Vector3());
      list.push(M.compose(new THREE.Vector3(p.x, top - h / 2, p.z), Q, new THREE.Vector3(1.5, h, 2.2)).clone());
    }
    caps.push(M.compose(new THREE.Vector3(P.x, top - 0.6, P.z), Q, new THREE.Vector3(11, 1.4, 2.8)).clone());
  }
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length + caps.length);
  [...list, ...caps].forEach((q, i) => m.setMatrixAt(i, q));
  m.castShadow = m.receiveShadow = true;
  m.computeBoundingSphere();
  g.add(m);
}

/** Time away becomes open water, crossed on a bridge as long as the break. */
function suspensionBridge(t: Track, s0: number, s1: number, g: THREE.Group) {
  const red = fx(new THREE.MeshStandardMaterial({ color: SIGN.coral, roughness: 0.42, metalness: 0.25 }), 'plain'),
    len = s1 - s0,
    H = t.half + 1.6;
  const parts: THREE.BufferGeometry[] = [],
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  const beam = (a: THREE.Vector3, b: THREE.Vector3, w: number, d = w) => {
    const c = a.clone().add(b).multiplyScalar(0.5),
      L = a.distanceTo(b),
      bx = new THREE.BoxGeometry(w, L, d);
    Q.setFromUnitVectors(up, b.clone().sub(a).normalize());
    bx.applyMatrix4(M.compose(c, Q, new THREE.Vector3(1, 1, 1)));
    parts.push(bx);
  };
  const post = (s: number, d: number, y0: number, y1: number, w: number, dp: number) => {
    const p = onTrack(t, s, d, 0),
      b = new THREE.BoxGeometry(w, y1 - y0, dp);
    b.applyMatrix4(
      M.compose(
        new THREE.Vector3(p.x, (y0 + y1) / 2, p.z),
        Q.setFromAxisAngle(up, headingAt(t, s)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    parts.push(b);
  };
  const towers = [s0 + len * 0.2, s1 - len * 0.2],
    rise = Math.min(70, 26 + len * 0.1),
    deckY = onTrack(t, (s0 + s1) / 2, 0, 0).y;
  for (const s of towers) {
    for (const q of [-1, 1]) {
      post(s, q * H, -20, deckY + rise, 2.4, 3.4);
    }
    for (const f of [0.36, 0.68, 1]) {
      const y = deckY + rise * f;
      const a = onTrack(t, s, -H, 0),
        b = onTrack(t, s, H, 0);
      a.y = b.y = y - 1.4;
      beam(a, b, 2.6, 1.9);
    }
    for (const [f0, f1] of [
      [0.38, 0.66],
      [0.7, 0.98],
    ])
      for (const q of [-1, 1]) {
        const a = onTrack(t, s, -q * H, 0),
          b = onTrack(t, s, q * H, 0);
        a.y = deckY + rise * f0;
        b.y = deckY + rise * f1;
        beam(a, b, 0.6);
      }
  }
  const cable = (s: number) => {
    const [a, b] = towers,
      top = deckY + rise,
      low = deckY + 3.5;
    if (s < a) {
      const f = (s - s0) / (a - s0);
      return low - 2 + (top - low + 2) * f * f;
    }
    if (s > b) {
      const f = (s1 - s) / (s1 - b);
      return low - 2 + (top - low + 2) * f * f;
    }
    const f = (s - (a + b) / 2) / ((b - a) / 2);
    return low + (top - low) * f * f;
  };
  for (const q of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 60; k++) {
      const s = s0 + (len * k) / 60,
        p = onTrack(t, s, q * H, 0);
      p.y = cable(s);
      pts.push(p);
    }
    parts.push(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.34, 6)
        .toNonIndexed()
        .deleteAttribute('uv') as THREE.BufferGeometry,
    );
    for (let s = s0 + 8; s < s1; s += 9) {
      const a = onTrack(t, s, q * H, 0),
        b = a.clone();
      b.y = cable(s);
      if (b.y - a.y > 1) beam(a, b, 0.13);
    }
  }
  const all = mergeGeometries(
    parts.map((p) => {
      const n = p.index ? p.toNonIndexed() : p;
      n.deleteAttribute('uv');
      return n;
    }),
  )!;
  const m = new THREE.Mesh(all, red);
  m.castShadow = true;
  g.add(m);
}

const steel = () => fx(new THREE.MeshStandardMaterial({ color: '#8d959d', roughness: 0.4, metalness: 0.75 }), 'plain');
function panel(tex: THREE.Texture, w: number, h: number) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    fx(
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.4,
        roughness: 0.42,
        emissive: '#ffffff',
        emissiveMap: tex,
        emissiveIntensity: 0.28,
      }),
      'sign',
    ),
  );
  return m;
}

function gantries(t: Track, g: THREE.Group) {
  const st = steel();
  const make = (s: number, text: SignText, wide = 13.5) => {
    const o = new THREE.Group(),
      W = t.half + 1.9,
      y = 7.4;
    const parts: THREE.BufferGeometry[] = [];
    const bx = (w: number, h: number, d: number, x: number, yy: number, z: number, r = 0) => {
      const b = new THREE.BoxGeometry(w, h, d);
      if (r) b.rotateZ(r);
      b.translate(x, yy, z);
      parts.push(b);
    };
    for (const q of [-1, 1]) {
      bx(0.55, y + 6.6, 0.55, q * W, (y + 6.6) / 2 - 3, 0);
      bx(0.55, y + 6.6, 0.55, q * W, (y + 6.6) / 2 - 3, 1.5);
    }
    for (const yy of [y + 0.5, y + 2.6]) for (const z of [0, 1.5]) bx(W * 2, 0.24, 0.24, 0, yy, z);
    const n = 12;
    for (let k = 0; k < n; k++)
      bx(0.13, 2.72, 0.13, -W + (W * 2 * (k + 0.5)) / n, y + 1.55, 0, (k % 2 ? 1 : -1) * 0.62);
    const m = new THREE.Mesh(mergeGeometries(parts)!, st);
    m.castShadow = true;
    o.add(m);
    const p = panel(signTexture(text), wide, (wide * 360) / 1024);
    p.position.set(0, y + 1.7, -0.32);
    p.rotation.y = Math.PI;
    p.castShadow = true;
    o.add(p);
    onTrack(t, s, 0, 0, o.position);
    o.rotation.y = headingAt(t, s);
    g.add(o);
  };
  t.stages.forEach((s, i) => {
    if (i === 0)
      return make(t.startS + 2, { tab: 'Start', title: s.place, sub: s.title, foot: fmtRange(s.start, s.end) });
    if (s.kind === 'gap')
      return make(s.s0 + 4, {
        tab: 'Career break',
        tabColor: SIGN.coral,
        title: fmtDuration(s.months),
        sub: 'Open water ahead',
        foot: fmtRange(s.start, s.end),
        bg: SIGN.deep,
      });
    const tab =
      s.transition === 'promotion'
        ? 'Promoted'
        : s.transition === 'change'
          ? 'New direction'
          : s.transition === 'move'
            ? 'New employer'
            : 'First job';
    make(s.s0 + 4, { tab, title: s.place, sub: s.title, foot: `${fmtRange(s.start, s.ongoing ? null : s.end)}` });
  });
  make(t.finishS, {
    tab: 'Finish',
    title: 'Today',
    sub: t.stages[t.stages.length - 1].title,
    foot: t.stages[t.stages.length - 1].place,
  });
  // Bend boards on the outside of the tightest corners.
  for (const u of t.turns) {
    if (u.radius > 95) continue;
    const side = u.angle > 0 ? -1 : 1,
      cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const c = cv.getContext('2d')!;
    c.fillStyle = SIGN.yellow;
    c.beginPath();
    c.roundRect(0, 0, 256, 256, 26);
    c.fill();
    c.lineWidth = 46;
    c.lineJoin = 'miter';
    c.strokeStyle = '#14171c';
    const q = u.angle > 0 ? -1 : 1;
    c.beginPath();
    c.moveTo(128 - q * 42, 40);
    c.lineTo(128 + q * 46, 128);
    c.lineTo(128 - q * 42, 216);
    c.stroke();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = fx(
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.4,
        emissive: '#fff',
        emissiveMap: tex,
        emissiveIntensity: 0.4,
        side: THREE.DoubleSide,
      }),
      'sign',
    );
    for (const k of [0.32, 0.5, 0.68]) {
      const s = u.s0 + (u.s1 - u.s0) * k,
        m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), mat);
      onTrack(t, s, side * (t.half + 0.45), 2.5, m.position);
      m.lookAt(onTrack(t, u.s0 - 20, 0, 2.5));
      g.add(m);
    }
  }
}

/** Milestones: a ring sixty metres across that the road drives through. */
function milestones(t: Track, g: THREE.Group) {
  t.landmarks.forEach((l, i) => {
    const o = new THREE.Group(),
      R = 30;
    const shell = fx(new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.22, metalness: 0.85 }), 'plain');
    const glow = fx(
      new THREE.MeshStandardMaterial({
        color: '#fff',
        emissive: i % 2 ? '#ffb52e' : '#36a3ff',
        emissiveIntensity: 3.2,
      }),
      'plain',
    );
    const arc = new THREE.Mesh(new THREE.TorusGeometry(R, 1.7, 4, 90), shell);
    arc.scale.z = 2.4;
    arc.castShadow = true;
    o.add(arc);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(R - 1.75, 0.22, 6, 90), glow);
    o.add(inner);
    const fins: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2,
        b = new THREE.BoxGeometry(0.7, 5 + 3.5 * Math.sin(k * 0.94) ** 2, 2.2);
      b.translate(0, R + 4.4, 0);
      b.rotateZ(a);
      fins.push(b);
    }
    const f = new THREE.Mesh(mergeGeometries(fins)!, shell);
    f.castShadow = true;
    o.add(f);
    const p = panel(signTexture({ tab: 'Milestone', title: l.label, foot: fmtMonth(l.date) }), 15, (15 * 360) / 1024);
    p.position.set(0, 13, -2.6);
    p.rotation.y = Math.PI;
    o.add(p);
    onTrack(t, l.s, 0, 16, o.position);
    o.rotation.y = headingAt(t, l.s);
    g.add(o);
  });
}

const up = new THREE.Vector3(0, 1, 0);
const place = (t: Track, s: number, d: number, h: number, turn = 0, size = new THREE.Vector3(1, 1, 1)) =>
  new THREE.Matrix4().compose(
    onTrack(t, s, d, h),
    new THREE.Quaternion().setFromAxisAngle(up, headingAt(t, s) + turn),
    size,
  );
function instances(geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], shadow: boolean) {
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((q, i) => m.setMatrixAt(i, q));
  m.castShadow = shadow;
  m.computeBoundingSphere();
  return m;
}
const solid = (parts: THREE.BufferGeometry[]) =>
  mergeGeometries(
    parts.map((p) => {
      const n = p.index ? p.toNonIndexed() : p;
      n.deleteAttribute('uv');
      return n;
    }),
  )!;

/** Lamps and flags right at the edge of the road: the things whose passing tells you how fast you are going. */
function roadside(t: Track, g: THREE.Group, quality: number) {
  const pole = solid([
    new THREE.CylinderGeometry(0.09, 0.15, 9.4, 8).translate(0, 4.7, 0),
    new THREE.CylinderGeometry(0.06, 0.08, 3.6, 6).rotateZ(Math.PI / 2 - 0.14).translate(-1.7, 9.5, 0),
    new THREE.BoxGeometry(1.5, 0.12, 0.42).rotateZ(-0.1).translate(-3.5, 9.72, 0),
  ]);
  const lamp = new THREE.BoxGeometry(1.3, 0.05, 0.32).rotateZ(-0.1).translate(-3.5, 9.64, 0),
    flag = new THREE.PlaneGeometry(1.15, 3.3, 5, 1).translate(0.78, 6.6, 0);
  const lampMat = fx(
    new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffd9a0', emissiveIntensity: 1 }),
    'lamp',
    (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance *= .5 + 9. * uNight;',
      );
    },
  );
  const step = quality > 1 ? 34 : 50;
  const chunks = 6,
    per = Math.ceil(t.finishS / chunks);
  for (let c = 0; c < chunks; c++) {
    const poles: THREE.Matrix4[] = [],
      flags = new Map<string, THREE.Matrix4[]>();
    for (let s = c * per + 20, k = 0; s < Math.min(t.finishS + 200, (c + 1) * per); s += step, k++) {
      const st = t.stages[t.stageOf[Math.min(t.n - 1, Math.round(s / t.ds))]];
      if (st.kind === 'gap') continue;
      const side = k % 2 ? 1 : -1,
        m = place(t, s, side * (t.half + 0.42), 0.6, side > 0 ? 0 : Math.PI);
      // The arm reaches back over the road from whichever side it stands on.
      poles.push(
        place(t, s, side * (t.half + 0.42), 0.6, side > 0 ? Math.PI : 0).multiply(
          new THREE.Matrix4().makeScale(-1, 1, -1),
        ),
      );
      const col = FIELD_COLOR[st.field];
      flags.set(col, [...(flags.get(col) ?? []), m]);
    }
    if (!poles.length) continue;
    const p = instances(pole, steel(), poles, quality > 1),
      l = instances(lamp, lampMat, poles, false);
    p.layers.set(1);
    l.layers.set(1);
    g.add(p, l);
    for (const [col, list] of flags) {
      const mat = fx(
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.8, side: THREE.DoubleSide }),
        'flag',
        (s) => {
          s.vertexShader = s.vertexShader
            .replace('#include <common>', 'uniform float uTime;\n#include <common>')
            .replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\nfloat fk = max(0., position.x - .2); transformed.z += sin(uTime * 5. - position.x * 4. + instanceMatrix[3].x) * .22 * fk;',
            );
        },
      );
      const f = instances(flag, mat, list, false);
      f.layers.set(1);
      g.add(f);
    }
  }
}

/** Trackside advertising, except that every sponsor is somewhere you worked. */
function wallBanners(t: Track, g: THREE.Group) {
  for (const st of t.stages) {
    if (st.kind === 'gap') continue;
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 64;
    const c = cv.getContext('2d')!,
      col = FIELD_COLOR[st.field],
      light = ['education', 'people', 'general'].includes(st.field);
    c.fillStyle = col;
    c.fillRect(0, 0, 1024, 64);
    c.fillStyle = light ? '#10233f' : '#fff';
    c.textBaseline = 'middle';
    const f = fitText(c, st.place, 960, 50, 900, 1, 20);
    c.font = `900 ${f.size}px ${FONT}`;
    const w = c.measureText(f.lines[0]).width + 60;
    const n = Math.max(1, Math.round(1024 / w)),
      gap = 1024 / n;
    for (let i = 0; i < n; i++) c.fillText(f.lines[0], i * gap + (gap - w + 60) / 2, 36);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = fx(
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.55,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      'banner',
    );
    const parts: THREE.BufferGeometry[] = [],
      len = 12;
    for (let s = st.s0 + 44; s < st.s1 - 40; s += 74)
      for (const q of [-1, 1]) {
        const k0 = Math.round(s / t.ds),
          k1 = k0 + len;
        if (k1 >= t.n || Math.abs(t.kappa[k0]) > 0.006 || Math.abs(t.kappa[k1]) > 0.006) continue;
        const b = sweep(t, k0, k1, [
            [q * (t.half - 0.01), 0.25, 0],
            [q * (t.half + 0.1), 0.88, 1],
          ]),
          u = b.attributes.uv;
        for (let i = 0; i < u.count; i++) {
          const y = u.getX(i),
            x = (u.getY(i) - k0 * t.ds) / (len * t.ds);
          u.setXY(i, q > 0 ? x : 1 - x, y);
        }
        // Read left to right from the driver's seat on either wall.
        parts.push(b);
      }
    if (!parts.length) continue;
    const m = new THREE.Mesh(mergeGeometries(parts)!, mat);
    m.receiveShadow = true;
    m.layers.set(1);
    g.add(m);
  }
}

/** Two stands full of people at the start, two at the line. */
function grandstands(t: Track, g: THREE.Group) {
  const seat: THREE.BufferGeometry[] = [],
    ROWS = 9,
    L = 58;
  for (let r = 0; r < ROWS; r++)
    seat.push(new THREE.BoxGeometry(1.5, 0.9 + r * 0.85 + 6, L).translate(r * 1.5, (0.9 + r * 0.85 - 6) / 2, 0));
  seat.push(new THREE.BoxGeometry(17, 0.35, L + 4).rotateZ(-0.1).translate(6.2, 14.6, 0));
  for (const z of [-26, -9, 9, 26])
    seat.push(
      new THREE.BoxGeometry(0.5, 21, 0.5).translate(13.6, 4.5, z),
      new THREE.BoxGeometry(0.3, 9, 0.3).rotateZ(1.1).translate(9.8, 12.4, z),
    );
  const base = solid(seat),
    white = fx(new THREE.MeshStandardMaterial({ color: '#eceae5', roughness: 0.6 }), 'plain');
  const person = solid([
    new THREE.CapsuleGeometry(0.24, 0.5, 1, 5).translate(0, 0.45, 0),
    new THREE.IcosahedronGeometry(0.16, 0).translate(0, 1.02, 0),
  ]);
  const crowd = fx(new THREE.MeshStandardMaterial({ roughness: 0.9 }), 'crowd', (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', 'uniform float uTime;\n#include <common>')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.y += max(0., sin(uTime * 7. + instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 1.7)) * .28;',
      );
  });
  const rng = new Rng(t.seed ^ 0x77),
    cols = ['#0a4ea3', '#ffffff', '#ffc72c', '#ee4e34', '#1c2a40', '#7fb0b6', '#d9d4c8'],
    stands: THREE.Matrix4[] = [],
    people: THREE.Matrix4[] = [],
    tint: THREE.Color[] = [];
  for (const s of [t.startS + 34, t.finishS - 44])
    for (const q of [-1, 1]) {
      const m = place(t, s, q * (t.half + 4.2), 0.2, q > 0 ? 0 : Math.PI);
      stands.push(m);
      for (let r = 0; r < ROWS; r++)
        for (let z = -L / 2 + 1; z < L / 2 - 1; z += 0.85) {
          if (rng.chance(0.22)) continue;
          const k = rng.range(0.72, 0.9);
          people.push(
            m
              .clone()
              .multiply(
                new THREE.Matrix4().compose(
                  new THREE.Vector3(r * 1.5, 0.9 + r * 0.85, z + rng.range(-0.15, 0.15)),
                  new THREE.Quaternion(),
                  new THREE.Vector3(k, k, k),
                ),
              ),
          );
          tint.push(new THREE.Color(rng.pick(cols)));
        }
    }
  const st = instances(base, white, stands, true);
  st.receiveShadow = true;
  g.add(st);
  const half = Math.floor(people.length / 2);
  for (const [a, b] of [
    [0, half],
    [half, people.length],
  ]) {
    const c = instances(person, crowd, people.slice(a, b), false);
    tint.slice(a, b).forEach((x, i) => c.setColorAt(i, x));
    c.layers.set(1);
    g.add(c);
  }
}
