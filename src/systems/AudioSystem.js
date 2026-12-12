import { ASSETS } from '../core/Assets.js';

// 音效系統：使用 Kenney 的 CC0 音效（見 README 素材來源）。
// 每個遊戲事件對應一或多個取樣，並以播放速率變化做出不同音色。
// 取樣：[名稱, 播放速率, 音量, 延遲秒]
const MAP = {
  click: [['click', 1, 0.5]],
  hover: [['click', 1.7, 0.18]],
  select: [['select', 1, 0.6]],
  deselect: [['cancel', 1.2, 0.4]],
  confirm: [['confirm', 1, 0.7]],
  cancel: [['cancel', 1, 0.6]],
  grab: [['grab', 1.1, 0.55]],
  throw: [['throw', 1, 0.7]],
  gravity: [['mode', 0.55, 0.8]],
  terrain: [['break', 0.6, 0.6]],
  time: [['mode', 1.5, 0.6], ['rotate', 0.7, 0.4, 0.06]],
  rewind: [['rotate', 0.55, 0.5]],
  portal: [['pulse', 1.6, 0.5], ['confirm', 0.8, 0.5]],
  teleport: [['jump', 0.6, 0.7]],
  pulse: [['pulse', 1, 0.6]],
  absorb: [['select', 0.7, 0.35]],
  discharge: [['break', 0.75, 0.8], ['pulse', 0.6, 0.6]],
  zone: [['confirm', 0.9, 0.6], ['confirm', 1.35, 0.4, 0.08]],
  rule: [['confirm', 1.2, 0.6], ['select', 1.5, 0.4, 0.1]],
  jump: [['jump', 1, 0.6]],
  land: [['land', 1, 0.5]],
  impact: [['land', 0.8, 0.5]],
  shatter: [['break', 1, 0.8]],
  shard: [['shard', 1, 0.8], ['shard', 1.5, 0.5, 0.12]],
  unlock: [['shard', 0.8, 0.7], ['confirm', 1, 0.5, 0.15]],
  tower: [['shard', 0.6, 0.8], ['shard', 0.9, 0.6, 0.3], ['shard', 1.2, 0.6, 0.6], ['pulse', 0.5, 0.6, 0.2]],
  glitch: [['glitch', 1, 0.6]],
  error: [['error', 1, 0.6]],
  mode: [['mode', 1, 0.45]],
};

export class AudioSystem {
  constructor(bus, settings) {
    this.bus = bus;
    this.settings = settings;
    this.ctx = null;
    this.buffers = {};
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
    this.ambLP = c.createBiquadFilter();
    this.ambLP.type = 'lowpass';
    this.ambLP.frequency.value = 900;
    this.music.connect(this.ambLP).connect(this.master);
    this.sfx.connect(this.master);
    this.master.connect(c.destination);
    this.applyVolume();
    // 解碼所有取樣（ArrayBuffer 只能解碼一次，所以複製一份）
    for (const [name, buf] of Object.entries(ASSETS.sounds)) {
      c.decodeAudioData(buf.slice(0))
        .then((b) => {
          this.buffers[name] = b;
          if (name === 'ambience') this.startAmbience();
        })
        .catch((err) => console.warn('音效解碼失敗', name, err));
    }
  }

  applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = this.settings.get('masterVolume');
    this.sfx.gain.value = this.settings.get('sfxVolume');
    this.music.gain.value = this.settings.get('musicVolume') * 0.6;
  }

  startAmbience() {
    if (this.ambSrc || !this.buffers.ambience) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.buffers.ambience;
    s.loop = true;
    s.playbackRate.value = 0.85; // 放慢一點，讓氣氛更低沉
    s.connect(this.music);
    s.start();
    this.ambSrc = s;
  }

  setStabilized(on) {
    if (!this.ctx) return;
    this.ambLP.frequency.setTargetAtTime(on ? 6000 : 900, this.ctx.currentTime, 2);
    if (this.ambSrc) this.ambSrc.playbackRate.setTargetAtTime(on ? 1 : 0.85, this.ctx.currentTime, 2);
  }

  play(name) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this.lastPlay.get(name) || 0) < 45) return; // 節流，避免爆音
    this.lastPlay.set(name, now);
    const list = MAP[name];
    if (!list) return;
    for (const [sample, rate, vol, delay = 0] of list) {
      const b = this.buffers[sample];
      if (!b) continue;
      const s = this.ctx.createBufferSource();
      s.buffer = b;
      s.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
      const g = this.ctx.createGain();
      g.gain.value = vol;
      s.connect(g).connect(this.sfx);
      s.start(this.ctx.currentTime + delay);
    }
  }
}
