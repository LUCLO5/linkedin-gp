import * as THREE from 'three';
import { Rng } from '../core/rng';
import { U } from './shared';

interface Key {
  t: number;
  el: number;
  zen: string;
  hor: string;
  sun: string;
  sunI: number;
  amb: number;
  night: number;
}
/** One working life, one day: sunrise at school, noon mid-career, golden hour today. */
const KEYS: Key[] = [
  { t: 0, el: 14, zen: '#4d86c6', hor: '#f3dcc4', sun: '#ffd9ae', sunI: 4.2, amb: 1.05, night: 0.12 },
  { t: 0.2, el: 30, zen: '#2f7ccb', hor: '#d9e8ee', sun: '#ffefd8', sunI: 4.8, amb: 1.1, night: 0 },
  { t: 0.5, el: 47, zen: '#2272c8', hor: '#c9e3f0', sun: '#fff6e8', sunI: 5, amb: 1.12, night: 0 },
  { t: 0.76, el: 25, zen: '#3f7dbd', hor: '#eadfcc', sun: '#ffe2b4', sunI: 4.8, amb: 1.05, night: 0.06 },
  { t: 1, el: 9, zen: '#40629c', hor: '#ffbf88', sun: '#ffa65c', sunI: 4.4, amb: 0.9, night: 0.62 },
];

const DIRS = /* glsl */ `
vec3 faceDir(int f, vec2 p){
  if(f==0) return vec3(1., -p.y, -p.x); if(f==1) return vec3(-1., -p.y, p.x);
  if(f==2) return vec3(p.x, 1., p.y);   if(f==3) return vec3(p.x, -1., -p.y);
  if(f==4) return vec3(p.x, -p.y, 1.);  return vec3(-p.x, -p.y, -1.);
}`;

const SKY_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform sampler3D uNoise; uniform int uFace; uniform float uSteps;
uniform vec3 uSunDir, uSunCol, uHorizon, uZenith; uniform float uTime;
varying vec2 vUv;
${DIRS}
vec3 clearSky(vec3 d){
  float y = max(d.y, 0.), mu = max(dot(d, uSunDir), 0.);
  vec3 c = mix(uHorizon, uZenith, 1. - exp(-y * 3.6));
  float low = exp(-y * 5.);
  c += uSunCol * (pow(mu, 5.) * .22 * low + pow(mu, 32.) * .5 + pow(mu, 420.) * 4.);
  return c;
}
float density(vec3 p){
  vec3 w = vec3(uTime * 5., 0., uTime * 2.);
  float h = (p.y - 900.) / 900.;
  float env = smoothstep(0., .18, h) * smoothstep(1., .35, h);
  float big = texture(uNoise, (p + w) * .000115).r;
  float cov = smoothstep(.47, .74, big + .1 * (texture(uNoise, (p + w) * .00003).r - .5) * 3.);
  if(cov * env < .01) return 0.;
  float det = texture(uNoise, (p + w * 1.6) * .00052).r * .65 + texture(uNoise, (p + w * 2.) * .0017).r * .35;
  return clamp(cov * env - (1. - det) * .5, 0., 1.);
}
void main(){
  vec3 d = normalize(faceDir(uFace, vUv * 2. - 1.));
  vec3 col = clearSky(d);
  float mu = dot(d, uSunDir);
  float disk = smoothstep(.99965, .9998, mu);
  float T = 1.; vec3 L = vec3(0.);
  if(d.y > .025){
    float a = 900. / d.y, b = 1800. / d.y, len = min(b - a, 5200.), st = len / uSteps;
    float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5);
    vec3 amb = mix(uZenith, uHorizon, .55) * 1.05;
    float ph = mix(.55, 2.6, pow(max(mu, 0.), 7.));
    for(float i = 0.; i < uSteps; i++){
      vec3 p = d * (a + (i + j) * st);
      float n = density(p);
      if(n > .005){
        float s = 0.; for(float k = 1.; k <= 4.; k++) s += density(p + uSunDir * k * k * 38.) * k;
        float light = exp(-s * 1.05) * .85 + exp(-s * .22) * .22;
        float hh = (p.y - 900.) / 900.;
        vec3 c = uSunCol * light * ph * 1.35 + amb * (.45 + .6 * hh);
        float e = exp(-n * st * .0125);
        L += T * (1. - e) * c; T *= e;
        if(T < .02) break;
      }
    }
    float far = smoothstep(.02, .17, d.y);
    col = mix(col, col * T + L, far); T = mix(1., T, far);
  }
  col += disk * uSunCol * 38. * T * T;
  gl_FragColor = vec4(min(col, vec3(60.)), 1.);
}`;

function noiseTexture(): THREE.Data3DTexture {
  const N = 48,
    r = new Rng(77),
    D = new Uint8Array(N * N * N);
  const lattice = (c: number) => {
    const g = new Float32Array(c * c * c);
    for (let i = 0; i < g.length; i++) g[i] = r.next();
    return g;
  };
  const octs = [4, 8, 16].map((c) => ({ c, g: lattice(c) }));
  const wc = 6,
    pts = Array.from({ length: wc ** 3 }, () => [r.next(), r.next(), r.next()]);
  const sm = (t: number) => t * t * (3 - 2 * t);
  let k = 0;
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let v = 0,
          amp = 0.55;
        for (const { c, g } of octs) {
          const fx = (x / N) * c,
            fy = (y / N) * c,
            fz = (z / N) * c,
            ix = Math.floor(fx),
            iy = Math.floor(fy),
            iz = Math.floor(fz);
          const u = sm(fx - ix),
            w = sm(fy - iy),
            q = sm(fz - iz),
            at = (a: number, b: number, e: number) => g[(a % c) + (b % c) * c + (e % c) * c * c];
          const l = (a: number, b: number, t: number) => a + (b - a) * t;
          v +=
            amp *
            l(
              l(l(at(ix, iy, iz), at(ix + 1, iy, iz), u), l(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), u), w),
              l(
                l(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), u),
                l(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), u),
                w,
              ),
              q,
            );
          amp *= 0.5;
        }
        let best = 9;
        const px = (x / N) * wc,
          py = (y / N) * wc,
          pz = (z / N) * wc,
          cx = Math.floor(px),
          cy = Math.floor(py),
          cz = Math.floor(pz);
        for (let a = -1; a < 2; a++)
          for (let b = -1; b < 2; b++)
            for (let e = -1; e < 2; e++) {
              const p = pts[((cx + a + wc) % wc) + ((cy + b + wc) % wc) * wc + ((cz + e + wc) % wc) * wc * wc];
              const dx = cx + a + p[0] - px,
                dy = cy + b + p[1] - py,
                dz = cz + e + p[2] - pz;
              best = Math.min(best, dx * dx + dy * dy + dz * dz);
            }
        D[k++] = Math.max(0, Math.min(255, 255 * (v * 0.72 + (1 - Math.min(1, Math.sqrt(best))) * 0.42)));
      }
  const t = new THREE.Data3DTexture(D, N, N, N);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Raymarched clouds and sun baked into a cube map, one face per frame, so the sky moves for almost nothing. */
export class Sky {
  cube: THREE.WebGLCubeRenderTarget;
  dome: THREE.Mesh;
  sun = new THREE.DirectionalLight(0xffffff, 4);
  hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 0.5);
  env: THREE.Texture | null = null;
  finalHeading = 0;
  private quad: THREE.Mesh;
  private qs = new THREE.Scene();
  private qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private pm: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene = new THREE.Scene();
  private face = 0;
  private lastEnv = -1;
  tod = 0;

  constructor(
    private r: THREE.WebGLRenderer,
    size: number,
    steps: number,
  ) {
    this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uNoise: { value: noiseTexture() }, uFace: { value: 0 }, uSteps: { value: steps } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: SKY_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.qs.add(this.quad);
    const dm = new THREE.ShaderMaterial({
      uniforms: { uCube: { value: this.cube.texture } },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader:
        'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader:
        'uniform samplerCube uCube; varying vec3 vD; void main(){ gl_FragColor = vec4(textureCube(uCube, normalize(vD)).rgb, 1.); }',
    });
    this.dome = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), dm);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 50;
    this.envScene.add(this.dome.clone());
    this.pm = new THREE.PMREMGenerator(r);
    this.sun.castShadow = true;
  }

  private setTime(t: number) {
    this.tod = t;
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
    const a = KEYS[i],
      b = KEYS[i + 1],
      f = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1),
      L = THREE.MathUtils.lerp;
    const mix = (out: THREE.Color, p: string, q: string) => out.set(p).lerp(new THREE.Color(q), f);
    const el = (L(a.el, b.el, f) * Math.PI) / 180,
      az = L(this.finalHeading + 1.9, this.finalHeading + 0.38, t);
    U.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    mix(U.uSunCol.value, a.sun, b.sun);
    mix(U.uHorizon.value, a.hor, b.hor);
    mix(U.uZenith.value, a.zen, b.zen);
    U.uHorizon.value.multiplyScalar(1.02);
    U.uNight.value = L(a.night, b.night, f);
    this.sun.color.copy(U.uSunCol.value);
    this.sun.intensity = L(a.sunI, b.sunI, f);
    this.hemi.color.copy(U.uZenith.value).lerp(new THREE.Color('#fff6ea'), 0.72);
    this.hemi.groundColor.copy(U.uHorizon.value).multiplyScalar(0.45);
    this.hemi.intensity = 0.8 * L(a.amb, b.amb, f);
  }
  private bake(face: number) {
    const prev = this.r.getRenderTarget();
    this.mat.uniforms.uFace.value = face;
    this.r.setRenderTarget(this.cube, face);
    this.r.render(this.qs, this.qc);
    this.r.setRenderTarget(prev);
  }
  private refreshEnv(scene: THREE.Scene) {
    const rt = this.pm.fromScene(this.envScene, 0, 0.1, 10);
    scene.environment = rt.texture;
    this.env = rt.texture;
    this.envRT?.dispose();
    this.envRT = rt;
    this.lastEnv = this.tod;
  }
  /** Bakes everything at once; used when a scene is first shown. */
  warm(scene: THREE.Scene, tod: number) {
    this.setTime(tod);
    for (let f = 0; f < 6; f++) if (f !== 3) this.bake(f);
    this.refreshEnv(scene);
  }
  update(scene: THREE.Scene, tod: number, frame: number, every: number) {
    this.setTime(this.tod + (tod - this.tod) * 0.04);
    if (frame % every === 0) {
      this.face = (this.face + 1) % 6;
      if (this.face === 3) this.face = 4;
      this.bake(this.face);
    }
    if (Math.abs(this.tod - this.lastEnv) > 0.07 && this.face === 0) this.refreshEnv(scene);
  }
}
