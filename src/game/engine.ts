import * as THREE from 'three';
import type { CareerProfile } from '../career/types';
import { fmtMonth } from '../career/types';
import { clamp } from '../core/dmath';
import { assistInput } from '../physics/assist';
import { botInput } from '../physics/bot';
import { GhostPose, InputLog, newPose, Trajectory } from '../physics/replay';
import { TICK, VehicleSim } from '../physics/vehicle';
import { Pace, paceCars } from '../records/medals';
import { CarVisual } from '../render/car';
import { buildCity } from '../render/city';
import { Life } from '../render/life';
import { Particles } from '../render/particles';
import { Post } from '../render/post';
import { disposeTree, U } from '../render/shared';
import { Sky } from '../render/sky';
import { buildTrack, onTrack, TrackVisual } from '../render/trackMesh';
import { makeWater } from '../render/water';
import { generateTrack } from '../track/generate';
import { kv } from '../records/store';
import type { Track } from '../track/types';
import { Sound } from './audio';
import { Action, Input } from './input';

export type Phase = 'idle' | 'attract' | 'intro' | 'countdown' | 'race' | 'finished';
export interface GhostEntry {
  name: string;
  color: string;
  /** Rivals are real cars; your own best and friends are holograms. */
  solid?: boolean;
  run: Trajectory;
}
export interface Hud {
  time: number;
  speed: number;
  gear: number;
  rpm: number;
  boost: number;
  boosting: boolean;
  charge: number;
  tier: number;
  drifting: boolean;
  progress: number;
  stage: number;
  position: number;
  field: number;
  next: { label: string; dist: number } | null;
  count: number;
  fps: number;
  turn: { dir: 1 | -1; dist: number; speed: number; tooFast: boolean } | null;
}
export type GameEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'stage'; index: number; time: number; delta: number | null }
  | { type: 'note'; kind: 'skill' | 'cert' | 'milestone' | 'boost'; title: string; sub?: string }
  | { type: 'action'; action: Action }
  | { type: 'finish'; result: RaceResult };
export interface RaceResult {
  time: number;
  splits: number[];
  inputs: Uint8Array;
  topSpeed: number;
  wallHits: number;
  driftTime: number;
  skills: number;
  certs: number;
  position: number;
  field: number;
}

export interface Quality {
  level: 0 | 1 | 2 | 3;
  ratio: number;
  /** Effects already given up on this device: 1 mirror water, 2 half-rate shadows, 3 smaller sky. */
  steps: number;
}
/**
 * Starts from what the screen deserves and lets `adapt` step down if the frame rate says otherwise.
 * Core counts are not a guide to graphics power: iPhones under-report theirs on purpose.
 */
export function pickQuality(): Quality {
  const phone = matchMedia('(pointer: coarse)').matches,
    memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const remembered = Math.max(0, Math.min(3, Number(kv.get('steps', 0)) || 0));
  if (phone && memory <= 3) return { level: 1, ratio: Math.min(devicePixelRatio, 1.5), steps: remembered };
  if (phone) return { level: 2, ratio: Math.min(devicePixelRatio, 2), steps: remembered };
  return { level: 3, ratio: Math.min(devicePixelRatio, 1.75), steps: remembered };
}

export class GameEngine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(62, 1, 0.3, 9000);
  input = new Input();
  sound = new Sound();
  phase: Phase = 'idle';
  track: Track | null = null;
  profile: CareerProfile | null = null;
  paces: Pace[] = [];
  hud: Hud = {
    time: 0,
    speed: 0,
    gear: 1,
    rpm: 0,
    boost: 0,
    boosting: false,
    charge: 0,
    tier: 0,
    drifting: false,
    progress: 0,
    stage: 0,
    position: 1,
    field: 1,
    next: null,
    count: 0,
    fps: 60,
    turn: null,
  };
  onFrame: (h: Hud) => void = () => {};
  onEvent: (e: GameEvent) => void = () => {};
  /** True while a full-screen sheet hides the canvas, so nothing is drawn for nobody. */
  covered = false;
  onLost: () => void = () => {};
  paused = false;
  showLine = true;
  assist = false;
  camMode = 0;
  private sky: Sky;
  private post: Post;
  private water!: THREE.Mesh;
  private world: THREE.Group | null = null;
  private vis: TrackVisual | null = null;
  private life: Life | null = null;
  private car: CarVisual;
  private ghosts: { e: GhostEntry; car: CarVisual; pose: GhostPose; tag: THREE.Sprite }[] = [];
  private particles = new Particles();
  private sim: VehicleSim | null = null;
  private log = new InputLog();
  private acc = 0;
  private pose = { x: 0, y: 0, z: 0, h: 0, px: 0, py: 0, pz: 0, ph: 0 };
  private clock = 0;
  private phaseT = 0;
  private frame = 0;
  private raf = 0;
  private last = 0;
  private fpsAvg = 60;
  private scale = 1;
  private shake = 0;
  private flash = 0;
  private fade = 1;
  private camP = new THREE.Vector3();
  private camL = new THREE.Vector3();
  private camH = 0;
  private fov = 62;
  private shot = -1;
  private gridCount = 4;
  private slow = 1;
  private compare: Trajectory | null = null;
  private noted = new Set<string>();
  private attractPose = newPose();
  private portrait = false;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private detail: THREE.InstancedMesh[] = [];

  constructor(
    public canvas: HTMLCanvasElement,
    public quality: Quality = pickQuality(),
  ) {
    const q = quality.level;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = true;
    this.cam.layers.enable(1);
    this.sky = new Sky(this.renderer, [320, 448, 640, 896][q], [18, 24, 32, 40][q]);
    this.post = new Post(this.renderer, { samples: q >= 1 ? 4 : 0, blur: q >= 1 });
    this.scene.add(this.sky.dome, this.sky.sun, this.sky.sun.target, this.sky.hemi, this.particles.points);
    const sh = this.sky.sun.shadow;
    sh.mapSize.setScalar(q >= 2 ? 2048 : 1024);
    sh.camera.near = 1;
    sh.camera.far = 900;
    sh.bias = -0.0006;
    sh.normalBias = 0.12;
    const R = q >= 2 ? 95 : 70;
    Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R });
    this.applySteps();
    this.car = new CarVisual('#e8381f');
    this.car.root.visible = false;
    this.scene.add(this.car.root);
    this.input.onAction = (a) => this.action(a);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement ?? canvas);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.stop();
      this.sound.drive(false);
      this.onLost();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.paused) this.setPaused(true);
    });
  }

  resize() {
    const p = this.canvas.parentElement!,
      w = Math.max(2, p.clientWidth),
      h = Math.max(2, p.clientHeight),
      r = this.quality.ratio * this.scale;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.round(w * r), Math.round(h * r), false);
    this.post.setSize(Math.round(w * r), Math.round(h * r));
    this.cam.aspect = w / h;
    this.portrait = w < h;
    this.particles.setHeight(h * r);
    this.cam.updateProjectionMatrix();
  }

  /** Generates the track, races the pace cars on it and builds the city. Yields between steps so the page stays responsive. */
  async load(profile: CareerProfile, progress: (label: string, f: number) => void): Promise<Track> {
    const breathe = () => new Promise((r) => setTimeout(r, 16));
    this.stopRun();
    this.setPhase('idle');
    progress('Surveying the route', 0.1);
    await breathe();
    const t = generateTrack(profile);
    progress('Sending out the pace cars', 0.3);
    await breathe();
    this.paces = paceCars(t);
    if (this.world) {
      this.scene.remove(this.world);
      disposeTree(this.world);
      this.world = null;
    }
    this.track = t;
    this.profile = profile;
    this.car.setPlate(profile.name.split(' ')[0]);
    const w = new THREE.Group();
    progress('Laying the road', 0.45);
    await breathe();
    this.vis = buildTrack(t, this.quality.level);
    w.add(this.vis.group);
    progress('Raising the city', 0.65);
    await breathe();
    const city = buildCity(t, this.quality.level);
    w.add(city.group);
    this.detail = city.detail;
    this.life = new Life(t, this.quality.level);
    w.add(this.life.group);
    this.world = w;
    this.scene.add(w);
    this.vis.line.visible = this.showLine;
    this.sky.finalHeading = t.heading[Math.round(t.finishS / t.ds)];
    const mid = onTrack(t, t.length / 2, 0, 0);
    this.water.position.set(mid.x, 0, mid.z);
    progress('Lighting the sky', 0.85);
    await breathe();
    this.sky.warm(this.scene, 0.02);
    this.post.cut();
    progress('Ready', 1);
    return t;
  }

  setPaint(hex: string) {
    this.car.setPaint(hex);
  }
  setPaused(p: boolean) {
    if (p && this.phase !== 'race' && this.phase !== 'countdown') return;
    this.paused = p;
    if (p) this.sound.drive(false);
    this.input.clear();
    this.onEvent({ type: 'action', action: 'pause' });
  }
  setLine(on: boolean) {
    this.showLine = on;
    if (this.vis) this.vis.line.visible = on;
  }
  private setPhase(p: Phase) {
    this.phase = p;
    this.phaseT = 0;
    this.shot = -1;
    this.input.enabled = p === 'race' || p === 'countdown' || p === 'intro';
    this.onEvent({ type: 'phase', phase: p });
  }
  private action(a: Action) {
    if (a === 'camera') this.camMode = (this.camMode + 1) % 3;
    else if (a === 'pause') return this.setPaused(!this.paused);
    else if (a === 'line') this.setLine(!this.showLine);
    else if (a === 'skip' && this.phase === 'intro') return this.skipIntro();
    this.onEvent({ type: 'action', action: a });
  }
  skipIntro() {
    if (this.phase === 'intro') {
      this.setPhase('countdown');
      this.snapCamera();
    }
  }

  private stopRun() {
    for (const g of this.ghosts) {
      this.scene.remove(g.car.root, g.tag);
      (g.tag.material as THREE.SpriteMaterial).map?.dispose();
      g.tag.material.dispose();
      g.car.dispose();
    }
    this.ghosts = [];
    this.sim = null;
    this.car.root.visible = false;
    this.sound.drive(false);
    this.paused = false;
    this.slow = 1;
  }

  attract() {
    if (!this.track) return;
    this.stopRun();
    this.car.root.visible = true;
    this.clock = 0;
    this.setLineVisible(false);
    this.setPhase('attract');
  }
  private setLineVisible(v: boolean) {
    if (this.vis) this.vis.line.visible = v;
  }

  start(opts: { ghosts: GhostEntry[]; compare: Trajectory | null; intro: boolean }) {
    const t = this.track!;
    this.stopRun();
    this.setLineVisible(this.showLine);
    this.sim = new VehicleSim(t);
    this.log = new InputLog();
    this.acc = 0;
    this.clock = 0;
    this.compare = opts.compare;
    this.noted.clear();
    this.savePose();
    this.savePose();
    this.car.root.visible = true;
    this.vis!.certs.forEach((c) => (c.visible = true));
    this.vis!.zones.forEach((z) => ((z.material as THREE.ShaderMaterial).uniforms.uHit.value = 0));
    for (const e of opts.ghosts) {
      const car = e.solid ? new CarVisual(e.color, { fades: true }) : new CarVisual('#fff', { hologram: e.color }),
        tag = nameTag(e.name, e.color);
      this.scene.add(car.root, tag);
      this.ghosts.push({ e, car, pose: newPose(), tag });
    }
    this.gridCount = 4;
    this.input.clear();
    this.sky.warm(this.scene, 0.02);
    this.setPhase(opts.intro ? 'intro' : 'countdown');
    if (!opts.intro) this.snapCamera();
  }

  private savePose() {
    const s = this.sim!,
      p = this.pose;
    p.px = p.x;
    p.py = p.y;
    p.pz = p.z;
    p.ph = p.h;
    p.x = s.px;
    p.y = s.py;
    p.z = s.pz;
    p.h = s.h;
  }

  run() {
    this.last = performance.now();
    const loop = (n: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (n - this.last) / 1000);
      this.last = n;
      this.tick(dt);
      this.adapt(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    cancelAnimationFrame(this.raf);
  }

  /** Trades resolution, then effects, for frame rate until the game holds a steady pace on this machine. */
  private slowFor = 0;
  private fastFor = 0;
  private adapt(dt: number) {
    if (dt <= 0 || document.hidden || this.covered || this.paused) return;
    this.fpsAvg += (1 / dt - this.fpsAvg) * 0.05;
    this.hud.fps = this.fpsAvg;
    if (this.phase === 'idle' || this.phaseT < 1) return;
    if (this.fpsAvg < 50) {
      this.slowFor += dt;
      this.fastFor = 0;
    } else if (this.fpsAvg > 57.5) {
      this.fastFor += dt;
      this.slowFor = 0;
    } else this.slowFor = this.fastFor = 0;
    if (this.slowFor > 0.9) {
      this.slowFor = 0;
      if (this.scale > 0.71) {
        this.scale -= 0.1;
        this.resize();
      } else if (this.quality.steps < 3) {
        this.quality.steps++;
        kv.set('steps', this.quality.steps);
        this.applySteps();
      } else if (this.scale > 0.5) {
        this.scale -= 0.1;
        this.resize();
      }
    } else if (this.fastFor > 8 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.1);
      this.fastFor = 0;
      this.resize();
    }
  }
  private applySteps() {
    const { steps, level } = this.quality,
      mirror = level >= 2 && steps < 1;
    if (!this.water || this.water.userData.mirror !== mirror) {
      const at = this.water?.position.clone();
      if (this.water) {
        this.scene.remove(this.water);
        this.water.geometry.dispose();
        (this.water.material as THREE.Material).dispose();
        (this.water as unknown as { dispose?: () => void }).dispose?.();
      }
      this.water = makeWater(this.sky.cube.texture, mirror);
      this.water.userData.mirror = mirror;
      if (at) this.water.position.copy(at);
      this.scene.add(this.water);
    }
    this.renderer.shadowMap.autoUpdate = steps < 2;
  }

  /** One frame of game time. Also the entry point tests use to step the game without a display loop. */
  tick(dt: number, draw = true, forced?: number) {
    if (!this.track) return;
    this.frame++;
    if (this.paused) dt = 0;
    U.uTime.value += dt;
    this.phaseT += dt;
    if (this.phase === 'attract') this.tickAttract(dt);
    else if (this.sim) {
      if (this.phase === 'countdown') {
        const c = 3 - Math.floor(this.phaseT / 0.85);
        if (c !== this.gridCount && c >= 0) {
          this.gridCount = c;
          this.sound.tone(c > 0 ? 440 : 880, c > 0 ? 0.25 : 0.6, 'square', 0.13);
        }
        this.hud.count = Math.max(0, c);
        if (c <= 0) this.setPhase('race');
      }
      if (this.phase === 'race' || this.phase === 'finished') this.simulate(dt, forced);
      this.place(dt);
      this.camera(dt);
      this.fillHud();
    }
    this.life?.update(dt);
    this.particles.update(dt);
    this.vis?.certs.forEach((c, i) => {
      c.rotation.y += dt * 1.9;
      if (this.sim?.certsHit.has(i)) c.visible = false;
    });
    this.flash *= Math.exp(-dt * 7);
    this.shake *= Math.exp(-dt * 6);
    if (draw && !this.covered) this.draw(dt);
    this.onFrame(this.hud);
  }

  private simulate(dt: number, forced?: number) {
    const s = this.sim!;
    if (this.phase === 'finished') this.slow = this.phaseT < 1.1 ? 0.3 : 1;
    this.acc += dt * this.slow;
    while (this.acc >= TICK) {
      this.acc -= TICK;
      this.savePose();
      let b: number;
      if (this.phase === 'finished') {
        b = botInput(s, 0.6);
        b = (b & 15) | (s.speed > 3 ? 32 : 0);
        if (s.speed <= 3) {
          this.acc = 0;
          break;
        }
      } else {
        b = forced ?? (this.assist ? assistInput(this.sim!, this.input.read()) : this.input.read());
        this.log.push(b);
      }
      s.step(b);
      this.clock = s.time;
      for (const e of s.events) this.react(e);
    }
  }

  private react(e: VehicleSim['events'][number]) {
    const s = this.sim!,
      t = this.track!,
      x = s.px,
      y = s.py,
      z = s.pz,
      R = () => Math.random() - 0.5;
    if (e.type === 'wall') {
      if (e.power > 3) {
        this.shake = Math.max(this.shake, Math.min(1, e.power / 22));
        this.sound.thud(e.power);
      }
      const nx = t.tz[s.i] * e.side,
        nz = -t.tx[s.i] * e.side;
      for (let k = 0; k < Math.min(26, 2 + e.power); k++)
        this.particles.emit(
          x + nx + R(),
          y + 0.5,
          z + nz + R(),
          s.vx * 0.5 - nx * 5 + R() * 9,
          Math.random() * 6,
          s.vz * 0.5 - nz * 5 + R() * 9,
          0.35 + Math.random() * 0.3,
          0.13,
          1,
          9,
          5,
          1.6,
        );
    } else if (e.type === 'land' && s.airTime > 0.2) {
      this.car.land(e.power);
      this.shake = Math.max(this.shake, Math.min(0.7, e.power / 26));
      this.sound.thud(e.power * 0.7);
      for (let k = 0; k < 18; k++)
        this.particles.emit(
          x + R() * 2,
          y + 0.1,
          z + R() * 2,
          s.vx * 0.4 + R() * 8,
          1 + Math.random() * 2,
          s.vz * 0.4 + R() * 8,
          0.9,
          1,
          0,
          0.8,
          0.8,
          0.8,
          0.35,
        );
    } else if (e.type === 'driftBoost') {
      this.sound.tone(260 * e.tier, 0.5, 'sawtooth', 0.14, 2.4);
      this.onEvent({ type: 'note', kind: 'boost', title: ['Good drift', 'Great drift', 'Perfect drift'][e.tier - 1] });
    } else if (e.type === 'skill') {
      (this.vis!.zones[e.index].material as THREE.ShaderMaterial).uniforms.uHit.value = 1;
      this.sound.chord([523, 784], 0.05);
      this.onEvent({ type: 'note', kind: 'skill', title: t.skills[e.index].label, sub: 'Skill boost' });
    } else if (e.type === 'cert') {
      const c = t.certs[e.index];
      this.sound.chord([659, 988, 1319], 0.06);
      this.flash = 0.16;
      for (let k = 0; k < 26; k++)
        this.particles.emit(
          x,
          y + 1.4,
          z,
          s.vx * 0.8 + R() * 12,
          Math.random() * 8,
          s.vz * 0.8 + R() * 12,
          0.7,
          0.16,
          1,
          9,
          6,
          1.2,
        );
      this.onEvent({ type: 'note', kind: 'cert', title: c.label, sub: 'Certification collected' });
    } else if (e.type === 'stage') {
      const mine = s.splits[e.index],
        other = this.compare?.splits[e.index];
      this.sound.chord([392, 523], 0.08);
      this.onEvent({ type: 'stage', index: e.index, time: mine, delta: other != null ? mine - other : null });
    } else if (e.type === 'finish') this.finish();
  }

  private finish() {
    const s = this.sim!,
      t = this.track!;
    this.flash = 0.5;
    this.sound.chord([523, 659, 784, 1047], 0.1);
    const p = onTrack(t, t.finishS + 16, 0, 9),
      cols = [
        [0.04, 0.3, 0.8],
        [1, 0.6, 0.03],
        [0.9, 0.1, 0.04],
        [1, 1, 1],
      ];
    for (let k = 0; k < 420; k++) {
      const c = cols[k % 4];
      this.particles.emit(
        p.x + (Math.random() - 0.5) * 26,
        p.y + Math.random() * 9,
        p.z + (Math.random() - 0.5) * 60,
        (Math.random() - 0.5) * 6,
        Math.random() * 6,
        (Math.random() - 0.5) * 6,
        3 + Math.random() * 3,
        0.26,
        3,
        c[0],
        c[1],
        c[2],
      );
    }
    const pos = 1 + this.ghosts.filter((g) => g.e.run.time < s.finishTime).length;
    const result: RaceResult = {
      time: s.finishTime,
      splits: [...s.splits],
      inputs: this.log.finish(),
      topSpeed: s.topSpeed,
      wallHits: s.wallHits,
      driftTime: s.driftTime,
      skills: s.skillsHit.size,
      certs: s.certsHit.size,
      position: pos,
      field: this.ghosts.length + 1,
    };
    this.setPhase('finished');
    this.onEvent({ type: 'finish', result });
  }

  private place(dt: number) {
    const s = this.sim!,
      p = this.pose,
      f = clamp(this.acc / TICK, 0, 1),
      t = this.track!;
    const x = p.px + (p.x - p.px) * f,
      y = p.py + (p.y - p.py) * f,
      z = p.pz + (p.z - p.pz) * f;
    let dh = p.h - p.ph;
    if (dh > Math.PI) dh -= 2 * Math.PI;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    const h = p.ph + dh * f,
      i = s.i,
      j = Math.min(t.n - 1, i + 1),
      grade = s.grounded
        ? clamp((t.y[j] - t.y[i]) / t.ds, -0.25, 0.25)
        : clamp(s.vy / Math.max(20, s.speed), -0.25, 0.2);
    this.car.root.position.set(x, y, z);
    this.orient(this.car.root, h, grade, t.bank[i], h - t.heading[i], dt);
    const brake = this.log.cur >= 0 && (this.log.cur & 32) !== 0;
    this.car.animate(dt, {
      v: s.vf,
      steer: s.steer,
      vl: s.vl,
      yaw: s.yawRate,
      brake: brake || this.phase === 'finished',
      boost: s.boosting && this.phase === 'race',
      air: !s.grounded,
    });
    for (const g of this.ghosts) {
      g.e.run.at(this.phase === 'race' || this.phase === 'finished' ? s.tick * TICK : 0, g.pose);
      const q = g.pose;
      g.car.root.position.set(q.x, q.y, q.z);
      g.car.root.rotation.set(0, q.h, 0, 'YXZ');
      g.car.animate(dt, { v: q.v, steer: 0, vl: 0, yaw: 0, brake: false, boost: false });
      g.car.setAlpha(
        clamp((g.car.root.position.distanceTo(this.car.root.position) - 2.2) / 4.5, g.e.solid ? 0.12 : 0, 1),
      );
      const d = this.cam.position.distanceTo(g.car.root.position);
      g.tag.position.set(q.x, q.y + 2.1 + d * 0.012, q.z);
      const k = clamp(d * 0.05, 0.9, 6);
      g.tag.scale.set(k * 2.6, k * 0.65, 1);
      (g.tag.material as THREE.SpriteMaterial).opacity = clamp((d - 9) / 8, 0, 1) * clamp((420 - d) / 160, 0, 1);
    }
    // Tyre smoke, drift sparks and boost embers.
    if (dt > 0 && s.speed > 8) {
      const fx = Math.sin(h),
        fz = Math.cos(h),
        slip = Math.abs(s.vl);
      if (s.grounded && (s.drifting || slip > 5.5))
        for (const q of [-0.8, 0.8]) {
          const wx = x - fx * 1.4 + fz * q,
            wz = z - fz * 1.4 - fx * q;
          if (Math.random() < 0.75)
            this.particles.emit(
              wx,
              y + 0.15,
              wz,
              s.vx * 0.22 + (Math.random() - 0.5) * 2,
              0.6 + Math.random(),
              s.vz * 0.22 + (Math.random() - 0.5) * 2,
              0.9 + Math.random() * 0.4,
              0.75,
              0,
              0.92,
              0.93,
              0.95,
              0.34,
            );
          if (s.drifting && s.tier > 0) {
            const c = [
              [0.6, 3, 9],
              [9, 4.5, 0.6],
              [9, 0.9, 4],
            ][s.tier - 1];
            for (let k = 0; k < 2; k++)
              this.particles.emit(
                wx,
                y + 0.1,
                wz,
                s.vx * 0.6 + (Math.random() - 0.5) * 7,
                1 + Math.random() * 3.5,
                s.vz * 0.6 + (Math.random() - 0.5) * 7,
                0.35,
                0.12,
                1,
                c[0],
                c[1],
                c[2],
              );
          }
        }
      if (s.boosting)
        this.particles.emit(
          x - fx * 2.6,
          y + 0.45,
          z - fz * 2.6,
          s.vx * 0.7 + (Math.random() - 0.5) * 3,
          Math.random() * 1.4,
          s.vz * 0.7 + (Math.random() - 0.5) * 3,
          0.28,
          0.1,
          1,
          2.2,
          0.9,
          0.3,
        );
    }
    const g = this.gear(s.speed);
    this.sound.drive(
      !this.paused && this.phase !== 'intro',
      g.rpm,
      s.boosting ? 1 : 0.5,
      s.speed,
      s.drifting ? Math.abs(s.vl) / 14 : Math.max(0, (Math.abs(s.vl) - 5) / 14),
      s.boosting && this.phase === 'race',
    );
  }
  private oq = new Map<THREE.Object3D, [number, number]>();
  private orient(o: THREE.Object3D, h: number, grade: number, bank: number, rel: number, dt: number) {
    const pit = -Math.atan(grade) * Math.cos(rel),
      rol = Math.atan(bank) * Math.cos(rel),
      c = this.oq.get(o) ?? [pit, rol],
      k = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
    c[0] += (pit - c[0]) * k;
    c[1] += (rol - c[1]) * k;
    this.oq.set(o, c);
    o.rotation.set(c[0], h, c[1], 'YXZ');
  }
  private gear(v: number) {
    const tops = [16, 29, 42, 55, 68, 82, 110];
    let g = 0;
    while (g < 6 && v > tops[g]) g++;
    const lo = g ? tops[g - 1] * 0.62 : 0;
    return { g: g + 1, rpm: clamp((v - lo) / (tops[g] - lo), 0.08, 1) };
  }

  private snapCamera() {
    const s = this.sim!;
    this.camH = s.h;
    this.chase(0, true);
    this.post.cut();
  }
  private setFov(f: number, dt: number) {
    this.fov += (f - this.fov) * (dt > 0 ? 1 - Math.exp(-dt * 5) : 1);
    let v = this.fov;
    if (this.portrait)
      v = clamp(
        (2 * Math.atan(Math.tan((this.fov * 0.5 * Math.PI) / 180) / Math.min(1, this.cam.aspect * 1.25)) * 180) /
          Math.PI,
        0,
        88,
      );
    this.cam.fov = v;
    this.cam.updateProjectionMatrix();
  }

  private chase(dt: number, snap = false) {
    const s = this.sim!,
      c = this.car.root.position,
      v = s.speed,
      dir = v > 6 ? Math.atan2(s.vx, s.vz) : s.h;
    let e = dir - s.h;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    const want = s.h + e * 0.55;
    let d = want - this.camH;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.camH += d * (snap ? 1 : 1 - Math.exp(-dt * 7.5));
    const fx = Math.sin(this.camH),
      fz = Math.cos(this.camH),
      boost = s.boosting ? 1 : 0;
    if (this.camMode === 2) {
      const hx = Math.sin(s.h),
        hz = Math.cos(s.h);
      this.cam.position.set(c.x + hx * 0.75, c.y + 0.98, c.z + hz * 0.75);
      this.camL.set(c.x + hx * 30, c.y + 0.7 + (s.grounded ? 30 * this.gradeAhead() : 0), c.z + hz * 30);
      this.setFov(72 + v * 0.12, dt);
    } else {
      const far = (this.camMode ? 8.6 : 5.9) + v * 0.011,
        up = (this.camMode ? 3.3 : 1.95) + (this.portrait ? 0.5 : 0);
      const tx = c.x - fx * far,
        tz = c.z - fz * far,
        ty = c.y + up;
      const k = snap ? 1 : 1 - Math.exp(-dt * 11);
      this.camP.x = tx;
      this.camP.z = tz;
      this.camP.y += (ty - this.camP.y) * k;
      this.cam.position.copy(this.camP);
      this.camL.set(c.x + fx * 9, c.y + 1.05 + this.gradeAhead() * 9, c.z + fz * 9);
      this.setFov(58 + v * 0.17 + boost * 8, snap ? 0 : dt);
    }
    const t = U.uTime.value,
      a = this.calm ? 0 : this.shake * 0.35 + (v / 100) ** 2 * 0.018 + boost * 0.012;
    this.cam.position.x += Math.sin(t * 61) * a;
    this.cam.position.y += Math.sin(t * 73 + 1) * a;
    this.cam.up.set(Math.sin(-s.yawRate * v * 0.0006) * Math.cos(this.camH), 1, 0).normalize();
    this.cam.lookAt(this.camL);
  }
  private gradeAhead() {
    const t = this.track!,
      i = this.sim!.i,
      j = Math.min(t.n - 1, i + 8);
    return clamp((t.y[j] - t.y[i]) / ((j - i || 1) * t.ds), -0.08, 0.14);
  }

  private camera(dt: number) {
    const t = this.track!,
      T = this.phaseT;
    if (this.phase === 'intro') {
      const n = Math.min(3, Math.floor(T / 2.4));
      if (n >= 3) return this.skipIntro();
      const f = (T % 2.4) / 2.4,
        ease = f;
      if (n !== this.shot) {
        this.shot = n;
        this.post.cut();
      }
      const feature = t.stages.find((s) => s.kind === 'gap'),
        ramp = t.ramps[0];
      this.cam.up.set(0, 1, 0);
      if (n === 0) {
        const s = t.finishS * 0.62 + ease * 60;
        onTrack(t, s, 150 - ease * 25, 135, this.cam.position);
        onTrack(t, s - 340, 0, 10, this.camL);
        this.setFov(54, 0);
      } else if (n === 1) {
        const s = feature ? (feature.s0 + feature.s1 - 40) / 2 : ramp ? ramp.lip : t.finishS * 0.35;
        onTrack(t, s - 170 + ease * 70, 62 - ease * 14, 16 + ease * 6, this.cam.position);
        onTrack(t, s, 0, 12, this.camL);
        this.setFov(58, 0);
      } else {
        const c = this.car.root.position,
          a = this.sim!.h + 2.5 - ease * 1.15;
        this.cam.position.set(c.x + Math.sin(a) * 5.6, c.y + 0.7 + ease * 0.9, c.z + Math.cos(a) * 5.6);
        this.camL.copy(c).y += 0.62;
        this.setFov(46, 0);
      }
      this.fade = Math.min(1, Math.min(f, 1 - f) * 9);
      this.cam.lookAt(this.camL);
      return;
    }
    this.fade = 1;
    if (this.phase === 'finished' && T > 0.35) {
      if (this.shot !== 1) {
        this.shot = 1;
        this.post.cut();
      }
      const c = this.car.root.position,
        a = this.camH + 2.2 + T * 0.16,
        r = this.portrait ? 8.5 : 7;
      this.cam.up.set(0, 1, 0);
      this.cam.position.set(c.x + Math.sin(a) * r, c.y + 1.15, c.z + Math.cos(a) * r);
      this.camL.copy(c).y += this.portrait ? 0.2 : 0.95;
      this.setFov(46, 0);
      this.cam.lookAt(this.camL);
      return;
    }
    this.chase(dt);
  }

  private tickAttract(dt: number) {
    const t = this.track!,
      run = this.paces[1].run,
      D = 9;
    this.clock += dt * 0.92;
    if (this.clock > run.time - 1) this.clock = 2;
    const p = run.at(this.clock + 3, this.attractPose),
      c = this.car.root;
    c.position.set(p.x, p.y, p.z);
    const i = clamp(Math.round(p.s / t.ds), 0, t.n - 2);
    this.orient(c, p.h, clamp((t.y[i + 1] - t.y[i]) / t.ds, -0.2, 0.2), t.bank[i], p.h - t.heading[i], dt);
    this.car.animate(dt, { v: p.v, steer: 0, vl: 0, yaw: 0, brake: false, boost: false });
    const n = Math.floor(this.phaseT / D) % 4,
      f = (this.phaseT % D) / D;
    if (n !== this.shot) {
      this.shot = n;
      this.post.cut();
    }
    this.fade = Math.min(1, Math.min(f * D, (1 - f) * D) * 2.5);
    this.cam.up.set(0, 1, 0);
    const s = p.s;
    if (n === 0) {
      onTrack(t, s - 15, 5.2 - f * 4, 3.1, this.cam.position);
      onTrack(t, s + 22, -1, 3.4, this.camL);
      this.setFov(56, 0);
    } else if (n === 1) {
      onTrack(t, s + 12, -6.2, 1.1, this.cam.position);
      this.camL.copy(c.position).y += 1.6;
      this.setFov(52, 0);
    } else if (n === 2) {
      onTrack(t, s - 70, 34, 46, this.cam.position);
      onTrack(t, s + 70, 0, 6, this.camL);
      this.setFov(50, 0);
    } else {
      onTrack(t, s - 9, -4, 1.4, this.cam.position);
      onTrack(t, s + 14, 2, 4.2, this.camL);
      this.setFov(64, 0);
    }
    this.cam.lookAt(this.camL);
    this.hud.progress = clamp((s - t.startS) / t.length, 0, 1);
  }

  private fillHud() {
    const s = this.sim!,
      t = this.track!,
      h = this.hud,
      g = this.gear(s.speed);
    h.time = s.time;
    h.speed = s.speed;
    h.gear = g.g;
    h.rpm = g.rpm;
    h.boost = s.tank;
    h.boosting = s.boosting;
    h.charge = clamp(s.charge / 1.3, 0, 1);
    h.tier = s.tier;
    h.drifting = !!s.drifting;
    h.progress = s.progress;
    h.stage = s.stage;
    h.position = 1 + this.ghosts.filter((q) => q.pose.s > s.s + 0.2).length;
    h.field = this.ghosts.length + 1;
    U.uSpeed.value = s.speed;
    let next: Hud['next'] = null;
    const cand: [number, string][] = [
      ...t.landmarks.map((l) => [l.s, l.label] as [number, string]),
      ...t.stages.slice(1).map((q) => [q.s0, q.kind === 'gap' ? 'Career break' : q.title] as [number, string]),
      [t.finishS, 'Today'],
    ];
    for (const [at, label] of cand) if (at > s.s && (!next || at - s.s < next.dist)) next = { label, dist: at - s.s };
    h.next = next;
    const turn = t.turns.find((u) => u.apex > s.s && u.radius < 118);
    h.turn = null;
    if (turn && turn.s0 - s.s < 190) {
      const k = clamp(Math.round(turn.apex / t.ds), 0, t.n - 1);
      let v = 99;
      for (let q = -8; q < 9; q++) v = Math.min(v, t.lineSpeed[clamp(k + q, 0, t.n - 1)]);
      const d = Math.max(0, turn.s0 - s.s);
      if (v < 66)
        h.turn = { dir: turn.angle > 0 ? 1 : -1, dist: d, speed: v, tooFast: s.speed ** 2 > v * v + 2 * 27 * d + 60 };
    }
    for (const l of t.landmarks)
      if (s.s > l.s - 50 && s.s < l.s && !this.noted.has(l.label)) {
        this.noted.add(l.label);
        this.onEvent({ type: 'note', kind: 'milestone', title: l.label, sub: fmtMonth(l.date) });
      }
  }

  /** A clean still of the current view, for the results poster. */
  capture(w = 1080, h = 560): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.cam.aspect = w / h;
    this.portrait = false;
    this.fade = 1;
    this.flash = 0;
    const o = this.car.root.position,
      a = this.camH + 2.45;
    this.cam.up.set(0, 1, 0);
    this.cam.position.set(o.x + Math.sin(a) * 7.2, o.y + 0.95, o.z + Math.cos(a) * 7.2);
    this.cam.fov = 40;
    this.cam.lookAt(o.x, o.y + 1.35, o.z);
    this.cam.updateProjectionMatrix();
    this.setLineVisible(false);
    this.draw(0);
    this.setLineVisible(this.showLine);
    c.getContext('2d')!.drawImage(this.canvas, 0, 0, w, h);
    this.resize();
    return c;
  }

  private draw(dt: number) {
    const f = this.phase === 'attract' || this.sim ? this.car.root.position : this.cam.position,
      sun = this.sky.sun;
    const tod =
      this.phase === 'attract' || this.phase === 'race' || this.phase === 'finished' ? this.hud.progress : 0.02;
    this.sky.update(this.scene, tod, this.frame, this.quality.steps > 2 ? 6 : this.quality.level > 2 ? 1 : 2);
    if (!this.renderer.shadowMap.autoUpdate) this.renderer.shadowMap.needsUpdate = this.frame % 2 === 0;
    // Snap the shadow frustum to texels so edges do not crawl.
    const fwd = this.cam.getWorldDirection(new THREE.Vector3()),
      R = this.quality.level >= 2 ? 95 : 70,
      q = (R * 2) / sun.shadow.mapSize.x;
    sun.target.position.set(
      Math.round((f.x + fwd.x * R * 0.62) / q) * q,
      f.y,
      Math.round((f.z + fwd.z * R * 0.62) / q) * q,
    );
    sun.position.copy(sun.target.position).addScaledVector(U.uSunDir.value, 420);
    const reach = this.quality.level >= 2 ? 900 : 520;
    for (const m of this.detail) {
      const b = m.boundingSphere!;
      m.visible = b.center.distanceTo(this.cam.position) - b.radius < reach;
    }
    this.cam.updateMatrixWorld();
    const s = this.sim,
      sp = s && this.phase === 'race' ? clamp((s.speed - 45) / 58, 0, 1) : 0;
    this.post.render(this.scene, this.cam, {
      speed: sp,
      time: U.uTime.value,
      fade: this.fade,
      flash: this.flash,
      dt: dt || 1 / 60,
    });
  }
}

function nameTag(text: string, color: string) {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const c = cv.getContext('2d')!;
  c.font = '800 34px Overpass, Arial, sans-serif';
  const w = Math.min(250, c.measureText(text).width + 36);
  c.fillStyle = 'rgba(8,20,40,.78)';
  c.beginPath();
  c.roundRect(128 - w / 2, 8, w, 48, 12);
  c.fill();
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 128, 34, 236);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.layers.set(1);
  s.renderOrder = 8;
  return s;
}
