/** Everything you hear is synthesised here; there are no audio files. */
export class Sound {
  private c: AudioContext | null = null;
  private master!: GainNode;
  muted = false;
  private o1!: OscillatorNode;
  private o2!: OscillatorNode;
  private o3!: OscillatorNode;
  private eng!: GainNode;
  private lp!: BiquadFilterNode;
  private wind!: GainNode;
  private skid!: GainNode;
  private skidF!: BiquadFilterNode;
  private jet!: GainNode;
  unlock() {
    if (this.c) {
      void this.c.resume();
      return;
    }
    try {
      const c = (this.c = new AudioContext());
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      const comp = c.createDynamicsCompressor();
      this.master.connect(comp).connect(c.destination);
      this.eng = c.createGain();
      this.eng.gain.value = 0;
      this.lp = c.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.Q.value = 3;
      this.lp.connect(this.eng).connect(this.master);
      const osc = (t: OscillatorType, g: number) => {
        const o = c.createOscillator(),
          a = c.createGain();
        o.type = t;
        a.gain.value = g;
        o.connect(a).connect(this.lp);
        o.start();
        return o;
      };
      this.o1 = osc('sawtooth', 0.5);
      this.o2 = osc('square', 0.22);
      this.o3 = osc('triangle', 0.6);
      const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate),
        d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const noise = (type: BiquadFilterType, f: number, q: number) => {
        const s = c.createBufferSource(),
          b = c.createBiquadFilter(),
          g = c.createGain();
        s.buffer = buf;
        s.loop = true;
        b.type = type;
        b.frequency.value = f;
        b.Q.value = q;
        g.gain.value = 0;
        s.connect(b).connect(g).connect(this.master);
        s.start();
        return [g, b] as const;
      };
      [this.wind] = noise('lowpass', 700, 0.4);
      [this.skid, this.skidF] = noise('bandpass', 1300, 5);
      [this.jet] = noise('bandpass', 380, 0.7);
    } catch {
      this.c = null;
    }
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.c) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.c.currentTime, 0.03);
  }
  drive(on: boolean, rpm = 0, load = 0, v = 0, slip = 0, boost = false) {
    const c = this.c;
    if (!c) return;
    const t = c.currentTime,
      f = 42 + rpm * 118;
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o2.frequency.setTargetAtTime(f * 1.502, t, 0.03);
    this.o3.frequency.setTargetAtTime(f / 2, t, 0.03);
    this.lp.frequency.setTargetAtTime(320 + rpm * 1500 + load * 900, t, 0.05);
    this.eng.gain.setTargetAtTime(on ? 0.1 + load * 0.09 : 0, t, 0.06);
    this.wind.gain.setTargetAtTime(on ? (v / 100) ** 2 * 0.34 : 0, t, 0.1);
    this.skid.gain.setTargetAtTime(on ? Math.min(0.2, slip * 0.2) : 0, t, 0.05);
    this.skidF.frequency.setTargetAtTime(1000 + v * 8, t, 0.1);
    this.jet.gain.setTargetAtTime(on && boost ? 0.55 : 0, t, 0.07);
  }
  tone(freq: number, dur: number, type: OscillatorType = 'triangle', gain = 0.22, slide = 1, delay = 0) {
    const c = this.c;
    if (!c) return;
    const t = c.currentTime + delay,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  chord(fs: number[], gap = 0.07) {
    fs.forEach((f, i) => this.tone(f, 0.45, 'triangle', 0.18, 1, i * gap));
  }
  thud(p: number) {
    this.tone(90, 0.22, 'square', Math.min(0.4, 0.08 + p * 0.015), 0.4);
    this.tone(1400, 0.08, 'sawtooth', Math.min(0.15, p * 0.008), 0.3);
  }
}
