// 以 Web Audio 即時合成的音效與環境音，不需要外部音檔。
export class AudioSystem {
  constructor(bus, settings) {
    this.bus = bus;
    this.settings = settings;
    this.ctx = null;
    this.lastPlay = new Map();
    bus.on('sfx', (name) => this.play(name));
    bus.on('settings:changed', () => this.applyVolume());
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.sfx = c.createGain();
    this.music = c.createGain();
    this.sfx.connect(this.master);
    this.music.connect(this.master);
    this.master.connect(c.destination);
    this.applyVolume();
    this.startAmbience();
  }

  applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = this.settings.get('masterVolume');
    this.sfx.gain.value = this.settings.get('sfxVolume');
    this.music.gain.value = this.settings.get('musicVolume') * 0.5;
  }

  startAmbience() {
    const c = this.ctx;
    // 低頻嗡鳴＋緩慢濾波的噪音：崩壞中的世界
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.connect(this.music);
    this.ambLP = lp;
    for (const [f, d] of [
      [55, 0],
      [82.4, 4],
      [110.3, -6],
    ]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      const g = c.createGain();
      g.gain.value = 0.05;
      o.connect(g).connect(lp);
      o.start();
    }
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = c.createGain();
    lg.gain.value = 260;
    lfo.connect(lg).connect(lp.frequency);
    lfo.start();
    const noise = this.noiseBuffer(2);
    const ns = c.createBufferSource();
    ns.buffer = noise;
    ns.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.6;
    const ng = c.createGain();
    ng.gain.value = 0.025;
    ns.connect(bp).connect(ng).connect(this.music);
    ns.start();
  }

  setStabilized(on) {
    if (!this.ambLP) return;
    this.ambLP.frequency.setTargetAtTime(on ? 1400 : 420, this.ctx.currentTime, 2);
  }

  noiseBuffer(sec) {
    const c = this.ctx;
    const b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  tone(type, f0, f1, dur, vol = 0.3, delay = 0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(dur, freq, vol = 0.3, type = 'lowpass', delay = 0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuffer(dur + 0.1);
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t);
  }

  play(name) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this.lastPlay.get(name) || 0) < 45) return; // 節流，避免爆音
    this.lastPlay.set(name, now);
    switch (name) {
      case 'click': this.tone('triangle', 880, 660, 0.06, 0.12); break;
      case 'hover': this.tone('sine', 1320, 1200, 0.03, 0.04); break;
      case 'select': this.tone('sine', 660, 990, 0.12, 0.2); break;
      case 'deselect': this.tone('sine', 700, 400, 0.1, 0.12); break;
      case 'grab': this.tone('sawtooth', 200, 420, 0.18, 0.12); this.tone('sine', 400, 800, 0.2, 0.15); break;
      case 'throw': this.noise(0.25, 1800, 0.25, 'bandpass'); this.tone('square', 300, 80, 0.2, 0.08); break;
      case 'gravity': this.tone('sine', 120, 40, 0.8, 0.35); this.tone('triangle', 600, 150, 0.6, 0.12); break;
      case 'terrain': this.noise(0.35, 220, 0.35); break;
      case 'time': this.tone('sine', 900, 220, 0.5, 0.18); this.tone('sine', 450, 110, 0.6, 0.12, 0.05); break;
      case 'rewind': this.tone('sawtooth', 300, 900, 0.25, 0.06); break;
      case 'portal': this.tone('sine', 220, 880, 0.35, 0.2); this.noise(0.4, 2400, 0.12, 'bandpass'); break;
      case 'teleport': this.tone('sine', 1200, 300, 0.25, 0.2); break;
      case 'pulse': this.tone('square', 900, 120, 0.22, 0.12); this.noise(0.15, 3000, 0.1, 'highpass'); break;
      case 'absorb': this.tone('sine', 300, 600, 0.1, 0.06); break;
      case 'discharge': this.noise(0.7, 400, 0.5); this.tone('sawtooth', 160, 30, 0.6, 0.25); break;
      case 'zone': this.tone('sine', 330, 660, 0.4, 0.15); this.tone('sine', 495, 990, 0.4, 0.1, 0.06); break;
      case 'rule': this.tone('triangle', 523, 784, 0.25, 0.15); this.tone('triangle', 784, 1046, 0.25, 0.12, 0.1); break;
      case 'jump': this.tone('sine', 300, 500, 0.1, 0.05); break;
      case 'impact': this.noise(0.15, 500, 0.15); break;
      case 'shatter': this.noise(0.5, 3500, 0.3, 'highpass'); this.noise(0.4, 300, 0.3); break;
      case 'shard':
        [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.18, i * 0.09));
        break;
      case 'unlock':
        [392, 523, 659].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.6, 0.15, i * 0.12));
        break;
      case 'tower':
        [261, 329, 392, 523, 659, 784].forEach((f, i) => this.tone('sine', f, f, 2.5, 0.12, i * 0.25));
        this.noise(2.5, 600, 0.15, 'lowpass', 0.2);
        break;
      case 'glitch': this.tone('square', 80, 2000, 0.15, 0.1); this.noise(0.3, 6000, 0.15, 'highpass'); break;
      case 'error': this.tone('square', 180, 120, 0.18, 0.1); break;
      default: break;
    }
  }
}
