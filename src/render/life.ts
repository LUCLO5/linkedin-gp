import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng';
import type { Track } from '../track/types';
import { fx, U } from './shared';
import { headingAt, onTrack } from './trackMesh';

/** Air taxis between the towers, sails on the water, gulls over the bridges. */
export class Life {
  group = new THREE.Group();
  private cabs: { s: number; d: number; h: number; v: number }[] = [];
  private cab: THREE.InstancedMesh;
  private glow: THREE.InstancedMesh;
  private boats: { x: number; z: number; r: number; v: number }[] = [];
  private boat: THREE.InstancedMesh;
  private M = new THREE.Matrix4();
  private Q = new THREE.Quaternion();
  private E = new THREE.Euler();
  private P = new THREE.Vector3();
  private S = new THREE.Vector3(1, 1, 1);
  constructor(
    private t: Track,
    quality: number,
  ) {
    const r = new Rng(t.seed ^ 0x11fe),
      n = quality > 0 ? 70 : 34;
    for (let i = 0; i < n; i++) {
      const lane = r.pick([-1, 1]);
      this.cabs.push({
        s: r.range(0, t.finishS),
        d: lane * r.pick([23, 23, 69, 115]),
        h: r.pick([26, 44, 70, 104]),
        v: lane * r.range(17, 30),
      });
    }
    const strip = (g: THREE.BufferGeometry) => {
      const q = g.index ? g.toNonIndexed() : g;
      q.deleteAttribute('uv');
      return q;
    };
    const hull = mergeGeometries(
      [
        new THREE.CapsuleGeometry(1, 3.2, 4, 10).rotateX(Math.PI / 2).scale(1, 0.72, 1),
        new THREE.BoxGeometry(4.6, 0.14, 1.1),
        new THREE.BoxGeometry(0.14, 1.3, 1).translate(0, 0.8, -2.2),
      ].map(strip),
    )!;
    this.cab = new THREE.InstancedMesh(
      hull,
      fx(new THREE.MeshStandardMaterial({ color: '#f1f3f4', roughness: 0.25, metalness: 0.4 }), 'plain'),
      n,
    );
    this.glow = new THREE.InstancedMesh(
      mergeGeometries(
        [
          new THREE.BoxGeometry(1.2, 0.25, 0.3).translate(0, 0, -2.75),
          new THREE.BoxGeometry(0.4, 0.1, 0.4).translate(2.3, 0, 0),
          new THREE.BoxGeometry(0.4, 0.1, 0.4).translate(-2.3, 0, 0),
        ].map(strip),
      )!,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 1.1, 0.5) }),
      n,
    );
    const sail = new THREE.BufferGeometry();
    sail.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 1.6, 0.2, 0, 12.5, 0.1, 0.5, 1.8, -4.4, 0, 1.6, 0.6, 0, 10.5, 0.4, 0.4, 1.4, 3.7],
        3,
      ),
    );
    sail.computeVertexNormals();
    const hullB = new THREE.CapsuleGeometry(1.15, 6, 3, 8)
      .rotateX(Math.PI / 2)
      .scale(1, 0.75, 1)
      .translate(0, 0.45, 0);
    this.boat = new THREE.InstancedMesh(
      mergeGeometries([
        sail,
        strip(hullB),
        strip(new THREE.CylinderGeometry(0.07, 0.09, 12.8, 5).translate(0, 6.6, 0.15)),
      ])!,
      fx(new THREE.MeshStandardMaterial({ color: '#fbfaf6', roughness: 0.6, side: THREE.DoubleSide }), 'plain'),
      quality > 0 ? 44 : 20,
    );
    for (let i = 0; i < this.boat.count; i++) {
      let p = this.P;
      const gaps = t.stages.filter((s) => s.kind === 'gap');
      for (let k = 0; k < 14; k++) {
        if (gaps.length && r.chance(0.6)) {
          const g = r.pick(gaps);
          p = onTrack(t, r.range(g.s0 + 40, g.s1 - 60), r.pick([-1, 1]) * r.range(45, 260), 0, this.P);
        } else p = onTrack(t, r.range(0, t.finishS), r.pick([-1, 1]) * r.range(400, 640), 0, this.P);
        if (this.clear(p.x, p.z)) break;
      }
      this.boats.push({ x: p.x, z: p.z, r: r.range(0, 6.28), v: r.range(0.6, 2) });
    }
    for (const m of [this.cab, this.glow, this.boat]) {
      m.frustumCulled = false;
      m.layers.set(1);
      this.group.add(m);
    }
    this.boat.layers.set(0);
  }
  private clear(x: number, z: number) {
    const t = this.t;
    let b = 1e12,
      at = 0;
    for (let i = 0; i < t.n; i += 8) {
      const d = (t.x[i] - x) ** 2 + (t.z[i] - z) ** 2;
      if (d < b) {
        b = d;
        at = i;
      }
    }
    const d = Math.sqrt(b);
    return t.stages[t.stageOf[at]].kind === 'gap' ? d > 35 : d > 385;
  }
  update(dt: number) {
    const t = this.t,
      time = U.uTime.value;
    this.cabs.forEach((c, i) => {
      c.s += c.v * dt;
      if (c.s > t.finishS) c.s = 0;
      else if (c.s < 0) c.s = t.finishS;
      onTrack(t, c.s, c.d, 0, this.P);
      this.P.y = c.h + Math.sin(time * 0.5 + i) * 1.2;
      this.Q.setFromEuler(this.E.set(0, headingAt(t, c.s) + (c.v < 0 ? Math.PI : 0), 0));
      this.M.compose(this.P, this.Q, this.S);
      this.cab.setMatrixAt(i, this.M);
      this.glow.setMatrixAt(i, this.M);
    });
    this.boats.forEach((b, i) => {
      b.x += Math.sin(b.r) * b.v * dt;
      b.z += Math.cos(b.r) * b.v * dt;
      b.r += Math.sin(time * 0.05 + i) * 0.01 * dt;
      this.Q.setFromEuler(this.E.set(Math.sin(time * 0.8 + i) * 0.03, b.r, 0.08 + Math.sin(time * 0.6 + i * 2) * 0.05));
      this.boat.setMatrixAt(i, this.M.compose(this.P.set(b.x, Math.sin(time * 0.9 + i) * 0.12, b.z), this.Q, this.S));
    });
    this.cab.instanceMatrix.needsUpdate =
      this.glow.instanceMatrix.needsUpdate =
      this.boat.instanceMatrix.needsUpdate =
        true;
  }
}
