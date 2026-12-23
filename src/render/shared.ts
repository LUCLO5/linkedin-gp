import * as THREE from 'three';

/** Uniforms every world material shares: one write per frame updates all of them. */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) },
  uZenith: { value: new THREE.Color(0.1, 0.3, 0.7) },
  uFog: { value: 0.00052 },
  uNight: { value: 0 },
  uSpeed: { value: 0 },
};

const FOG_FN = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uHorizon; uniform float uFog, uTime, uNight;
varying vec3 vWP;
vec3 aerial(vec3 col){
  vec3 v = vWP - cameraPosition; float d = length(v); vec3 dir = v / max(d, .001);
  float h = exp(-max(vWP.y, 0.) / 260.);
  float a = 1. - exp(-pow(d * uFog * mix(.45, 1., h), 1.35));
  vec3 f = mix(uHorizon, uHorizon * .55 + uSunCol * .6, pow(max(dot(normalize(dir * vec3(1., .35, 1.)), uSunDir), 0.), 5.) * .75);
  return mix(col, f, a);
}`;

type Hook = (s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }) => void;

/** Adds aerial perspective (haze that glows toward the sun) and any extra shader edits to a built-in material. */
export function fx<T extends THREE.Material>(mat: T, key = '', hook?: Hook): T {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWP = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FOG_FN)
      .replace(
        '#include <opaque_fragment>',
        '#include <opaque_fragment>\ngl_FragColor.rgb = aerial(gl_FragColor.rgb);',
      );
    hook?.(s);
  };
  mat.customProgramCacheKey = () => 'fx' + key;
  return mat;
}
/** Same haze for hand-written shaders. */
export const AERIAL = FOG_FN;

export const HASH = /* glsl */ `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }`;

export const SIGN = { blue: '#0a4ea3', deep: '#062f66', white: '#ffffff', yellow: '#ffc72c', coral: '#ee4e34' };
/** One colour per line of work, used for barrier lights, the timeline and the career map. */
export const FIELD_COLOR: Record<string, string> = {
  finance: '#1fa67a',
  engineering: '#2f8cff',
  product: '#8a63ff',
  design: '#ff6f91',
  sales: '#ff9d2e',
  people: '#ffce3a',
  health: '#35c9c3',
  education: '#e8f1ff',
  operations: '#ff5e3a',
  general: '#9fc3e8',
};
export function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
      (x as THREE.MeshStandardMaterial).map?.dispose();
      x.dispose();
    }
    (c as THREE.InstancedMesh).dispose?.();
  });
}
