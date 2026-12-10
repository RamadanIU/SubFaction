// Звук: синтез через WebAudio без файлов. Владелец: «Интерфейс».
// Пространственность — по положению относительно камеры; лимит одновременных голосов; разблокировка по жесту.
import { Music } from './music.js';

const MAX_VOICES = 22;
// минимальный интервал между одинаковыми звуками, мс
const MIN_GAP = { mg: 35, cannon: 55, heavy: 80, art: 90, missile: 70, flak: 45, laser: 40, torpedo: 120, bomb: 90, expS: 45, expM: 70, expL: 120 };

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.voices = 0;
    this.last = {};
    this.unlocked = false;
    this.music = null;
    this.camera = null;
  }

  unlock() {
    if (this.unlocked && this.ctx?.state === 'running') return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.build();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.unlocked = true;
      this.applySettings();
    } catch (err) { console.warn('[audio] unlock', err); }
  }

  build() {
    const c = this.ctx;
    this.master = c.createGain();
    // мягкий лимитер на выходе
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.knee.value = 12; this.comp.ratio.value = 6;
    this.comp.attack.value = 0.003; this.comp.release.value = 0.25;
    this.master.connect(this.comp).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.uiG = c.createGain(); this.uiG.connect(this.master);
    this.musicG = c.createGain(); this.musicG.connect(this.master);
    // общий белый шум
    const len = c.sampleRate * 1.5;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // коричневый шум для взрывов
    this.brown = c.createBuffer(1, len, c.sampleRate);
    const b = this.brown.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; lastOut = (lastOut + 0.02 * w) / 1.02; b[i] = lastOut * 3.5; }
    this.music = new Music(c, this.musicG);
  }

  applySettings() {
    if (!this.ctx) return;
    const s = this.settings, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.uiG.gain.setTargetAtTime(s.ui ?? 0.7, t, 0.05);
    this.musicG.gain.setTargetAtTime(s.music * 0.55, t, 0.3);
    if (s.musicOn && s.music > 0) this.music?.start(); else this.music?.stop();
  }
  setMusicMood(m) { this.music?.setMood(m); }

  // ---------------- примитивы ----------------
  voice(dur) {
    if (this.voices >= MAX_VOICES) return false;
    this.voices++;
    setTimeout(() => { this.voices--; }, dur * 1000 + 60);
    return true;
  }
  out(dest, vol, pan) {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = vol;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p).connect(dest); }
    else g.connect(dest);
    return g;
  }
  noiseSrc(buf = this.noise) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loopStart = 0; s.loopEnd = buf.duration;
    s.loop = true;
    return s;
  }
  env(g, t, a, peak, dec, sustain = 0.0001) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + a + dec);
  }
  // шумовой «удар» через фильтр
  burst(dest, { type = 'lowpass', f0 = 1000, f1 = null, q = 0.7, a = 0.002, dec = 0.2, peak = 1, buf, rate = 1, delay = 0 }) {
    const c = this.ctx, t = c.currentTime + delay;
    const src = this.noiseSrc(buf);
    src.playbackRate.value = rate;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.Q.value = q;
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
    const g = c.createGain();
    this.env(g, t, a, peak, dec);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5); src.stop(t + a + dec + 0.05);
  }
  tone(dest, { type = 'sine', f0 = 440, f1 = null, a = 0.005, dec = 0.15, peak = 0.5, delay = 0, detune = 0 }) {
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.detune.value = detune;
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
    const g = c.createGain();
    this.env(g, t, a, peak, dec);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + a + dec + 0.05);
  }

  // ---------------- игровые звуки ----------------
  // pos: {x,y} в мире; возвращает [громкость, панорама] либо null (слишком далеко)
  spatial(x, y) {
    const cam = this.camera;
    if (!cam || x == null) return [1, 0];
    const b = cam.bounds();
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const hw = (b.x1 - b.x0) / 2, hh = (b.y1 - b.y0) / 2;
    const dx = (x - cx) / Math.max(1, hw), dy = (y - cy) / Math.max(1, hh);
    const d = Math.hypot(dx, dy);
    let vol = d <= 1.05 ? 1 : Math.max(0, 1 - (d - 1.05) / 1.6);
    if (vol <= 0.02) return null;
    // при сильном отдалении звук тише
    vol *= Math.max(0.45, Math.min(1, 0.55 + cam.zoom * 0.45));
    return [vol, Math.max(-0.8, Math.min(0.8, dx * 0.6))];
  }

  sfxAt(name, x, y, gain = 1) {
    if (!this.ctx || this.ctx.state !== 'running' || this.settings.sfx <= 0 || this.settings.master <= 0) return;
    const now = performance.now();
    const gap = MIN_GAP[name] || 40;
    if (now - (this.last[name] || 0) < gap) return;
    const sp = this.spatial(x, y);
    if (!sp) return;
    const dur = name.startsWith('exp') ? 1.2 : 0.5;
    if (!this.voice(dur)) return;
    this.last[name] = now;
    const o = this.out(this.sfx, sp[0] * gain, sp[1]);
    const r = 0.92 + Math.random() * 0.16;
    switch (name) {
      case 'mg':
        this.burst(o, { type: 'bandpass', f0: 2600 * r, q: 1.1, dec: 0.05, peak: 0.5 });
        this.tone(o, { type: 'square', f0: 180 * r, f1: 80, dec: 0.03, peak: 0.12 });
        break;
      case 'cannon':
        this.burst(o, { type: 'lowpass', f0: 1600 * r, f1: 300, dec: 0.22, peak: 0.8 });
        this.tone(o, { type: 'sine', f0: 120 * r, f1: 45, dec: 0.2, peak: 0.6 });
        break;
      case 'heavy':
        this.burst(o, { type: 'lowpass', f0: 1100 * r, f1: 180, dec: 0.38, peak: 0.95, buf: this.brown });
        this.tone(o, { type: 'sine', f0: 85 * r, f1: 32, dec: 0.35, peak: 0.8 });
        break;
      case 'art':
        this.burst(o, { type: 'lowpass', f0: 700 * r, f1: 120, dec: 0.55, peak: 1, buf: this.brown });
        this.tone(o, { type: 'sine', f0: 70 * r, f1: 28, dec: 0.5, peak: 0.9 });
        break;
      case 'missile':
        this.burst(o, { type: 'bandpass', f0: 600 * r, f1: 3200, q: 2, a: 0.03, dec: 0.45, peak: 0.45 });
        this.burst(o, { type: 'lowpass', f0: 900, dec: 0.12, peak: 0.4 });
        break;
      case 'flak':
        this.burst(o, { type: 'bandpass', f0: 1400 * r, q: 0.9, dec: 0.07, peak: 0.55 });
        this.burst(o, { type: 'bandpass', f0: 1200 * r, q: 0.9, dec: 0.07, peak: 0.45, delay: 0.07 });
        break;
      case 'laser':
        this.tone(o, { type: 'sawtooth', f0: 2200 * r, f1: 260, dec: 0.16, peak: 0.18 });
        this.tone(o, { type: 'sine', f0: 1500 * r, f1: 400, dec: 0.12, peak: 0.2 });
        break;
      case 'torpedo':
        this.burst(o, { type: 'lowpass', f0: 500, f1: 200, a: 0.04, dec: 0.5, peak: 0.6 });
        this.tone(o, { type: 'sine', f0: 240 * r, f1: 90, a: 0.02, dec: 0.4, peak: 0.25 });
        break;
      case 'bomb':
        this.tone(o, { type: 'sine', f0: 1400 * r, f1: 500, a: 0.02, dec: 0.5, peak: 0.08 });
        break;
      case 'expS':
        this.burst(o, { type: 'lowpass', f0: 2200 * r, f1: 250, dec: 0.35, peak: 0.8 });
        this.tone(o, { type: 'sine', f0: 110 * r, f1: 40, dec: 0.25, peak: 0.5 });
        break;
      case 'expM':
        this.burst(o, { type: 'lowpass', f0: 1500 * r, f1: 140, dec: 0.7, peak: 1, buf: this.brown });
        this.burst(o, { type: 'highpass', f0: 2500, dec: 0.12, peak: 0.25 });
        this.tone(o, { type: 'sine', f0: 80 * r, f1: 28, dec: 0.6, peak: 0.8 });
        break;
      case 'expL':
        this.burst(o, { type: 'lowpass', f0: 1000 * r, f1: 80, a: 0.01, dec: 1.2, peak: 1.2, buf: this.brown });
        this.burst(o, { type: 'bandpass', f0: 900, q: 0.6, dec: 0.5, peak: 0.4, delay: 0.08 });
        this.tone(o, { type: 'sine', f0: 60 * r, f1: 22, dec: 1.0, peak: 1 });
        break;
      default: break;
    }
  }

  // ---------------- интерфейс ----------------
  ui(name) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last['ui:' + name] || 0) < 45) return;
    this.last['ui:' + name] = now;
    const o = this.out(this.uiG, 0.5, 0);
    switch (name) {
      case 'click': this.tone(o, { type: 'sine', f0: 1250, f1: 900, dec: 0.04, peak: 0.25 }); break;
      case 'select': this.tone(o, { type: 'triangle', f0: 660, dec: 0.05, peak: 0.22 }); this.tone(o, { type: 'triangle', f0: 990, dec: 0.06, peak: 0.18, delay: 0.04 }); break;
      case 'order': this.tone(o, { type: 'triangle', f0: 520, f1: 780, dec: 0.08, peak: 0.25 }); break;
      case 'attack': this.tone(o, { type: 'square', f0: 330, f1: 220, dec: 0.08, peak: 0.12 }); this.tone(o, { type: 'triangle', f0: 660, dec: 0.06, peak: 0.15, delay: 0.03 }); break;
      case 'build': this.tone(o, { type: 'triangle', f0: 440, dec: 0.06, peak: 0.2 }); this.tone(o, { type: 'triangle', f0: 660, dec: 0.08, peak: 0.2, delay: 0.06 }); break;
      case 'cancel': this.tone(o, { type: 'triangle', f0: 600, f1: 300, dec: 0.1, peak: 0.22 }); break;
      case 'error': this.tone(o, { type: 'square', f0: 200, dec: 0.08, peak: 0.12 }); this.tone(o, { type: 'square', f0: 160, dec: 0.12, peak: 0.12, delay: 0.1 }); break;
      case 'notify': [587, 740, 880].forEach((f, i) => this.tone(o, { type: 'sine', f0: f, dec: 0.18, peak: 0.18, delay: i * 0.07 })); break;
      case 'done': [523, 659, 784, 1047].forEach((f, i) => this.tone(o, { type: 'triangle', f0: f, dec: 0.22, peak: 0.2, delay: i * 0.06 })); break;
      case 'alert': [880, 660, 880, 660].forEach((f, i) => this.tone(o, { type: 'square', f0: f, dec: 0.09, peak: 0.08, delay: i * 0.12 })); break;
      case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(o, { type: 'triangle', f0: f, dec: 0.5, peak: 0.25, delay: i * 0.12 })); break;
      case 'lose': [440, 415, 392, 349].forEach((f, i) => this.tone(o, { type: 'sawtooth', f0: f, dec: 0.5, peak: 0.07, delay: i * 0.22 })); break;
      default: break;
    }
  }

  /** Ядерный взрыв: слышен на всей карте (громче вблизи). */
  nukeBoom(near = 1) {
    if (!this.ctx || this.ctx.state !== 'running' || this.settings.sfx <= 0 || this.settings.master <= 0) return;
    const o = this.out(this.sfx, 0.55 + 0.6 * near, 0);
    this.burst(o, { type: 'lowpass', f0: 900, f1: 40, a: 0.02, dec: 4.5, peak: 1.4, buf: this.brown });
    this.burst(o, { type: 'bandpass', f0: 500, q: 0.5, a: 0.05, dec: 2.2, peak: 0.6, delay: 0.15 });
    this.tone(o, { type: 'sine', f0: 48, f1: 18, a: 0.03, dec: 4, peak: 1.1 });
    this.tone(o, { type: 'sine', f0: 34, f1: 14, a: 0.3, dec: 5, peak: 0.7, delay: 0.4 });
  }
  /** Старт тяжёлой ракеты из шахты. */
  launchRoar(gain = 1) {
    if (!this.ctx || this.ctx.state !== 'running' || this.settings.sfx <= 0 || this.settings.master <= 0) return;
    const o = this.out(this.sfx, 0.6 * gain, 0);
    this.burst(o, { type: 'lowpass', f0: 300, f1: 1400, a: 0.4, dec: 2.6, peak: 0.9, buf: this.brown });
    this.burst(o, { type: 'bandpass', f0: 900, f1: 2400, q: 0.8, a: 0.6, dec: 2.2, peak: 0.35 });
  }

  // ---------------- подписка на игру ----------------
  attach(game, camera, localPlayer) {
    this.camera = camera;
    const offs = [];
    const team = game.players[localPlayer]?.team;
    const visible = (x, y) => team == null || game.cfg?.fog === false || game.isVisible(team, x, y);
    offs.push(game.on('fire', (e, wi) => {
      if (!e || !visible(e.x, e.y)) return;
      const w = e.def?.weapons?.[wi ?? 0];
      this.sfxAt(weaponSound(w, e), e.x, e.y, 0.7);
    }));
    offs.push(game.on('destroyed', (e) => {
      if (!e || !visible(e.x, e.y)) return;
      const r = e.def?.radius || 8;
      const big = e.def?.isBuilding || e.def?.category === 'experimental' || r >= 24;
      this.sfxAt(big ? 'expL' : r >= 13 ? 'expM' : 'expS', e.x, e.y, 1);
      if (big && camera) {
        const sp = this.spatial(e.x, e.y);
        if (sp && sp[0] > 0.9) camera.shake = Math.max(camera.shake, e.def?.isBuilding ? 6 : 4);
      }
    }));
    offs.push(game.on('nukeLaunched', (p, silo) => {
      const sp = this.spatial(silo?.x, silo?.y);
      this.launchRoar(sp ? Math.max(0.35, sp[0]) : 0.35);
    }));
    offs.push(game.on('nukeDetonated', (p) => {
      const sp = this.spatial(p.tx, p.ty);
      const near = sp ? sp[0] : 0;
      this.nukeBoom(near);
      if (camera) camera.shake = Math.max(camera.shake, 10 + 26 * near);
    }));
    offs.push(game.on('nukeIntercepted', (p) => { this.sfxAt('expL', p.x, p.y, 1); }));
    offs.push(game.on('constructed', (e) => { if (e?.owner === localPlayer) this.ui('done'); }));
    offs.push(game.on('produced', (e) => { if (e?.owner === localPlayer) this.ui('build'); }));
    offs.push(game.on('upgraded', (e) => { if (e?.owner === localPlayer) this.ui('done'); }));
    offs.push(game.on('notify', (pid, text, kind) => {
      if (pid != null && pid !== localPlayer) return;
      this.ui(kind === 'attack' ? 'alert' : kind === 'error' ? 'error' : kind === 'done' ? 'done' : 'notify');
    }));
    return () => { for (const f of offs) f(); this.camera = null; };
  }
}

export function weaponSound(w, e) {
  const p = w?.projectile;
  const dmg = w?.damage || 10;
  switch (p) {
    case 'bullet': return 'mg';
    case 'shell': return dmg >= 60 || (e?.def?.radius || 0) >= 16 ? 'heavy' : 'cannon';
    case 'artillery': return 'art';
    case 'missile': return 'missile';
    case 'flak': return 'flak';
    case 'laser': return 'laser';
    case 'torpedo': return 'torpedo';
    case 'bomb': return 'bomb';
    default: return 'cannon';
  }
}
