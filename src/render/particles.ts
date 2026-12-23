import * as THREE from 'three';
import { U } from './shared';

const N = 900;
/** One pooled point system for tyre smoke, sparks, boost embers and finish confetti. */
export class Particles {
  points: THREE.Points;
  private i = 0;
  private g = new THREE.BufferGeometry();
  private p = new Float32Array(N * 3);
  private v = new Float32Array(N * 3);
  private c = new Float32Array(N * 4);
  private a = new Float32Array(N * 3); // life, max, kind
  private s = new Float32Array(N * 2);
  constructor() {
    const at = (n: string, d: Float32Array, k: number) => {
      const b = new THREE.BufferAttribute(d, k);
      b.setUsage(THREE.DynamicDrawUsage);
      this.g.setAttribute(n, b);
    };
    at('position', this.p, 3);
    at('aC', this.c, 4);
    at('aS', this.s, 2);
    this.points = new THREE.Points(
      this.g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...U, uH: { value: 800 } },
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader:
          'attribute vec4 aC; attribute vec2 aS; uniform float uH; varying vec4 vC; varying float vK; void main(){ vec4 p = viewMatrix * vec4(position, 1.); vC = aC; vK = aS.y; gl_Position = projectionMatrix * p; gl_PointSize = aC.a <= 0. ? 0. : clamp(aS.x * uH / -p.z, 1., 260.); }',
        fragmentShader:
          'uniform vec3 uSunCol; varying vec4 vC; varying float vK; void main(){ vec2 q = gl_PointCoord - .5; float d = length(q) * 2.; if(d > 1. && vK < 2.5) discard; if(vK < .5){ float a = pow(1. - d, 1.4) * vC.a; gl_FragColor = vec4(vC.rgb * (.5 + .22 * uSunCol) * a, a); } else if(vK < 2.5){ float a = pow(1. - d, 2.) * vC.a; gl_FragColor = vec4(vC.rgb * a, 0.); } else { if(abs(q.y) > .28) discard; gl_FragColor = vec4(vC.rgb * vC.a, vC.a); } }',
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.points.layers.set(1);
  }
  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    kind: 0 | 1 | 3,
    r: number,
    g: number,
    b: number,
    a = 1,
  ) {
    const i = this.i;
    this.i = (i + 1) % N;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.c.set([r, g, b, a], i * 4);
    this.a.set([life, life, a], i * 3);
    this.s.set([size, kind], i * 2);
  }
  setHeight(h: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uH.value = h;
  }
  update(dt: number) {
    for (let i = 0; i < N; i++) {
      const L = this.a[i * 3];
      if (L <= 0) {
        this.c[i * 4 + 3] = 0;
        continue;
      }
      const k = this.s[i * 2 + 1],
        f = (this.a[i * 3] = L - dt) / this.a[i * 3 + 1],
        j = i * 3;
      if (k === 0) {
        this.s[i * 2] += dt * 2.6;
        this.v[j] *= 1 - 2 * dt;
        this.v[j + 2] *= 1 - 2 * dt;
      } else if (k === 1) this.v[j + 1] -= 20 * dt;
      else {
        this.v[j + 1] += (-2.4 - this.v[j + 1]) * dt * 1.6;
        this.v[j] += Math.sin(L * 9 + i) * dt * 6;
      }
      this.p[j] += this.v[j] * dt;
      this.p[j + 1] += this.v[j + 1] * dt;
      this.p[j + 2] += this.v[j + 2] * dt;
      this.c[i * 4 + 3] = Math.max(0, f) * this.a[j + 2];
    }
    for (const n of ['position', 'aC', 'aS']) this.g.attributes[n].needsUpdate = true;
  }
}
