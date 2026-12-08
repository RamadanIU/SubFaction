// Генеративный фоновый эмбиент: медленные аккорды-пэды, низкий гул и редкие «капли» пентатоники.
// Дёшево по CPU: несколько осцилляторов одновременно, планировщик раз в 250 мс.

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
// аккорды (MIDI) в ре-миноре: Dm9, Bbmaj7, Fadd9, Cadd9, Gm7
const CHORDS = [
  [50, 57, 62, 65, 69], [46, 53, 58, 62, 69], [41, 53, 57, 60, 67], [48, 55, 60, 62, 67], [43, 50, 58, 62, 65],
];
const PENTA = [62, 65, 67, 69, 72, 74, 77, 79];

export class Music {
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = 0;
    // простая реверберация из импульса шума
    this.rev = ctx.createConvolver();
    this.rev.buffer = this.impulse(2.8);
    this.dry = ctx.createGain(); this.dry.gain.value = 0.6;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.55;
    this.bus = ctx.createGain();
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 1400;
    this.bus.connect(this.lp);
    this.lp.connect(this.dry).connect(this.out);
    this.lp.connect(this.rev).connect(this.wet).connect(this.out);
    this.out.connect(dest);
    this.running = false;
    this.timer = 0;
    this.next = 0; this.nextPluck = 0;
    this.ci = 0;
    this.mood = 'menu';
  }

  impulse(sec) {
    const c = this.ctx, len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return b;
  }

  setMood(m) { this.mood = m; if (this.ctx) this.lp.frequency.setTargetAtTime(m === 'battle' ? 1900 : 1300, this.ctx.currentTime, 2); }

  start() {
    if (this.running) return;
    this.running = true;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(1, t, 1.5);
    this.next = Math.max(this.next, t + 0.1);
    this.nextPluck = t + 3;
    this.timer = setInterval(() => this.tick(), 250);
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.timer);
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.6);
  }

  tick() {
    const c = this.ctx;
    if (c.state !== 'running') return;
    const t = c.currentTime;
    if (t + 0.5 >= this.next) {
      const len = 9 + Math.random() * 4;
      this.pad(CHORDS[this.ci], this.next, len);
      this.ci = (this.ci + (Math.random() < 0.7 ? 1 : 2)) % CHORDS.length;
      this.next += len * 0.82;
    }
    if (t >= this.nextPluck) {
      const n = PENTA[Math.floor(Math.random() * PENTA.length)];
      this.pluck(NOTE(n + (Math.random() < 0.3 ? 12 : 0)), t + 0.05);
      if (Math.random() < 0.4) this.pluck(NOTE(PENTA[Math.floor(Math.random() * PENTA.length)]), t + 0.35);
      this.nextPluck = t + (this.mood === 'battle' ? 2.5 : 3.5) + Math.random() * 5;
    }
  }

  pad(chord, t0, len) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.06, t0 + len * 0.35);
    g.gain.setValueAtTime(0.06, t0 + len * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(300, t0);
    f.frequency.linearRampToValueAtTime(900 + Math.random() * 500, t0 + len * 0.5);
    f.frequency.linearRampToValueAtTime(320, t0 + len);
    g.connect(f).connect(this.bus);
    // бас
    const bass = c.createOscillator(); bass.type = 'sine'; bass.frequency.value = NOTE(chord[0] - 12);
    const bg = c.createGain(); bg.gain.value = 1.6; bass.connect(bg).connect(g);
    bass.start(t0); bass.stop(t0 + len + 0.1);
    for (let i = 1; i < chord.length; i++) {
      for (const det of [-7, 7]) {
        const o = c.createOscillator(); o.type = 'sawtooth';
        o.frequency.value = NOTE(chord[i]); o.detune.value = det + (Math.random() - 0.5) * 4;
        const og = c.createGain(); og.gain.value = 0.22;
        o.connect(og).connect(g);
        o.start(t0); o.stop(t0 + len + 0.1);
      }
    }
  }

  pluck(freq, t) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g).connect(this.bus);
    o.start(t); o.stop(t + 2.3);
  }
}
