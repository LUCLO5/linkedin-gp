import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { AERIAL, HASH, U } from './shared';

const VERT = /* glsl */ `
uniform mat4 textureMatrix; varying vec4 vRef; varying vec3 vWP;
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vWP = w.xyz; vRef = textureMatrix * vec4(position, 1.); gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = (mirror: boolean) => /* glsl */ `
uniform vec3 color; uniform sampler2D tDiffuse; uniform samplerCube uCube; varying vec4 vRef;
${AERIAL}
${HASH}
float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
vec2 wave(vec2 p, float d){
  vec2 g = vec2(0.); float a = .55; float f = .05;
  mat2 m = mat2(.8, .6, -.6, .8);
  for(int i = 0; i < 5; i++){
    float keep = 1. - smoothstep(.12, .6, f * d * .0032);
    vec2 q = p * f + uTime * vec2(.21, .13) * (1. + float(i) * .35);
    float e = .35, c = sn(q);
    g += a * keep * vec2(sn(q + vec2(e, 0.)) - c, sn(q + vec2(0., e)) - c) / e;
    p = m * p; f *= 2.35; a *= .86;
  }
  return g;
}
void main(){
  vec3 v = vWP - cameraPosition; float d = length(v); vec3 V = v / d;
  vec2 g = wave(vWP.xz, d);
  vec3 N = normalize(vec3(-g.x * .16, 1., -g.y * .16));
  float F = .02 + .98 * pow(1. - max(dot(-V, N), 0.), 5.);
  vec3 R = reflect(V, N); R.y = abs(R.y) + .015;
  vec3 sky = textureCube(uCube, R).rgb;
  sky = min(sky, vec3(5.));
  ${mirror ? 'vec4 t = vRef; t.xy += g * .026 * t.w; vec3 ref = texture2DProj(tDiffuse, t).rgb; ref = min(ref, vec3(6.));' : 'vec3 ref = sky;'}
  vec3 deep = mix(vec3(.006, .055, .085), vec3(.02, .17, .2), .35 + .3 * vn(vWP.xz * .004)) * (.35 + .65 * clamp(uSunDir.y * 2.5, 0., 1.));
  vec3 H = normalize(uSunDir - V);
  float sp = pow(max(dot(N, H), 0.), 520.);
  vec3 col = mix(deep, ref, clamp(F * 1.05 + .05, 0., 1.)) + uSunCol * sp * 14.;
  gl_FragColor = vec4(aerial(col), 1.);
}`;

/** Open sea. With `mirror` it renders a true planar reflection of the city; without, it reflects the baked sky. */
export function makeWater(cube: THREE.CubeTexture | THREE.Texture, mirror: boolean): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(24000, 24000);
  const uniforms = {
    ...U,
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: new THREE.Matrix4() },
    uCube: { value: cube },
  };
  let mesh: THREE.Mesh;
  if (mirror) {
    mesh = new Reflector(geo, {
      textureWidth: 640,
      textureHeight: 360,
      clipBias: 0.02,
      multisample: 0,
      shader: { name: 'sea', uniforms, vertexShader: VERT, fragmentShader: FRAG(true) } as never,
    });
    // Reflector clones its uniforms; point the shared ones back at the live objects.
    const m = mesh.material as THREE.ShaderMaterial;
    Object.assign(m.uniforms, U);
    m.uniforms.uCube = { value: cube };
  } else
    mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG(false) }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  return mesh;
}
