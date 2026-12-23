import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** HDR scene → bloom pyramid → camera motion blur, speed streaking, filmic tone map and grade in one pass. */
export class Post {
  private scene: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private s = new THREE.Scene();
  private c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private q: THREE.Mesh;
  private mDown: THREE.ShaderMaterial;
  private mUp: THREE.ShaderMaterial;
  private mFinal: THREE.ShaderMaterial;
  private prevVP = new THREE.Matrix4();
  private hasPrev = false;
  constructor(
    private r: THREE.WebGLRenderer,
    o: { samples: number; blur: boolean },
  ) {
    const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const depth = new THREE.DepthTexture(4, 4);
    depth.type = THREE.UnsignedIntType;
    this.scene = new THREE.WebGLRenderTarget(4, 4, { ...hdr, samples: o.samples, depthTexture: depth });
    for (let i = 0; i < 5; i++) {
      this.down.push(new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false }));
      this.up.push(new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false }));
    }
    const mk = (f: string, u: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: VERT,
        fragmentShader: f,
        depthTest: false,
        depthWrite: false,
      });
    this.mDown = mk(
      `uniform sampler2D t; uniform vec2 px; uniform float first; varying vec2 vUv;
      vec3 S(vec2 o){ vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(24.)); if(first > .5){ float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.25, 3.2, l); } return c; }
      void main(){ vec3 c = S(vec2(0.)) * 4. + S(vec2(-1.)) + S(vec2(1.)) + S(vec2(1., -1.)) + S(vec2(-1., 1.)); gl_FragColor = vec4(c / 8., 1.); }`,
      { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } },
    );
    this.mUp = mk(
      `uniform sampler2D t, b; uniform vec2 px; varying vec2 vUv;
      void main(){ vec3 c = vec3(0.); for(int i = -1; i <= 1; i++) for(int j = -1; j <= 1; j++){ float w = (2. - abs(float(i))) * (2. - abs(float(j))); c += texture2D(t, vUv + vec2(i, j) * px).rgb * w; } gl_FragColor = vec4(c / 16. * .9 + texture2D(b, vUv).rgb, 1.); }`,
      { t: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() } },
    );
    this.mFinal = mk(
      `uniform sampler2D t, bloom, tD; uniform mat4 iVP, pVP; uniform float amt, speed, time, fade, flash; uniform vec3 cam; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 c = vUv - vec2(.5, .47); vec3 col;
        ${
          o.blur
            ? `float d = texture2D(tD, vUv).r; vec4 w = iVP * vec4(vec3(vUv, d) * 2. - 1., 1.); w /= w.w; vec4 p = pVP * w; vec2 vel = (vUv - (p.xy / p.w * .5 + .5)) * amt;
        float dist = d >= 1. ? 9999. : length(w.xyz - cam); vel *= smoothstep(8.5, 16., dist); float L = length(vel); if(L > .035) vel *= .035 / L;
        float j = h(gl_FragCoord.xy + time) - .5; col = vec3(0.); for(int i = 0; i < 9; i++){ vec2 u = vUv - vel * ((float(i) + j) / 8. - .5); col += min(texture2D(t, u).rgb, vec3(16.)); } col /= 9.;`
            : 'col = texture2D(t, vUv).rgb;'
        }
        float ca = speed * .0045 * dot(c, c) * 4.; if(ca > .0002){ col.r = mix(col.r, texture2D(t, vUv - c * ca).r, .6); col.b = mix(col.b, texture2D(t, vUv + c * ca).b, .6); }
        col += texture2D(bloom, vUv).rgb * .15;
        float vig = 1. - dot(c, c) * (.3 + speed * .55); col *= vig;
        col = aces(col * .8); col = mix(col, col * col * (3. - 2. * col), .22);
        col = mix(vec3(dot(col, vec3(.299, .587, .114))), col, 1.1);
        col += (vec3(.012, .004, -.012)) * (col - .3);
        col = pow(max(col, 0.), vec3(1. / 2.2)); col = mix(col, vec3(1.), flash); col += (h(gl_FragCoord.xy + time) - .5) / 200.;
        gl_FragColor = vec4(col * fade, 1.);
      }`,
      {
        t: { value: null },
        bloom: { value: null },
        tD: { value: depth },
        iVP: { value: new THREE.Matrix4() },
        pVP: { value: new THREE.Matrix4() },
        amt: { value: 0.55 },
        speed: { value: 0 },
        time: { value: 0 },
        fade: { value: 1 },
        flash: { value: 0 },
        cam: { value: new THREE.Vector3() },
      },
    );
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mFinal);
    this.q.frustumCulled = false;
    this.s.add(this.q);
  }
  setSize(w: number, h: number) {
    this.scene.setSize(w, h);
    for (let i = 0; i < 5; i++) {
      const a = Math.max(2, w >> (i + 1)),
        b = Math.max(2, h >> (i + 1));
      this.down[i].setSize(a, b);
      this.up[i].setSize(a, b);
    }
    this.hasPrev = false;
  }
  /** Call on a camera cut so the jump is not smeared. */
  cut() {
    this.hasPrev = false;
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.q.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.s, this.c);
  }
  render(
    sc: THREE.Scene,
    cam: THREE.PerspectiveCamera,
    p: { speed: number; time: number; fade: number; flash: number; dt: number },
  ) {
    this.r.setRenderTarget(this.scene);
    this.r.render(sc, cam);
    let src = this.scene.texture,
      w = this.scene.width,
      h = this.scene.height;
    for (let i = 0; i < 5; i++) {
      this.mDown.uniforms.t.value = src;
      this.mDown.uniforms.px.value.set(1 / w, 1 / h);
      this.mDown.uniforms.first.value = i ? 0 : 1;
      this.pass(this.mDown, this.down[i]);
      src = this.down[i].texture;
      w = this.down[i].width;
      h = this.down[i].height;
    }
    for (let i = 3; i >= 0; i--) {
      this.mUp.uniforms.t.value = src;
      this.mUp.uniforms.b.value = this.down[i].texture;
      this.mUp.uniforms.px.value.set(1 / w, 1 / h);
      this.pass(this.mUp, this.up[i]);
      src = this.up[i].texture;
      w = this.up[i].width;
      h = this.up[i].height;
    }
    const u = this.mFinal.uniforms,
      vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (!this.hasPrev) {
      this.prevVP.copy(vp);
      this.hasPrev = true;
    }
    u.t.value = this.scene.texture;
    u.bloom.value = src;
    u.iVP.value.copy(vp).invert();
    u.pVP.value.copy(this.prevVP);
    u.cam.value.copy(cam.position);
    u.amt.value = Math.min(1.1, (0.6 * (1 / 60)) / Math.max(p.dt, 1 / 240));
    u.speed.value = p.speed;
    u.time.value = p.time % 10;
    u.fade.value = p.fade;
    u.flash.value = p.flash;
    this.pass(this.mFinal, null);
    this.prevVP.copy(vp);
  }
  dispose() {
    this.scene.dispose();
    for (const t of [...this.down, ...this.up]) t.dispose();
  }
}
