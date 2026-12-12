// 設定與進度存檔（localStorage）。所有讀寫都有錯誤處理，避免隱私模式下崩潰。
const KEY = 'reality-error-settings-v1';
const PROGRESS_KEY = 'reality-error-progress-v1';

const DEFAULTS = {
  qv: 2,
  quality: 'auto', // auto | low | medium | high
  masterVolume: 0.7,
  sfxVolume: 0.8,
  musicVolume: 0.5,
  sensitivity: 1.0,
  invertY: false,
  fov: 70,
  showFps: false,
};

function safeRead(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}
function safeWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 無法寫入時忽略 */
  }
}

export class Settings {
  constructor(bus) {
    this.bus = bus;
    this.values = safeRead(KEY, DEFAULTS);
    // v2：畫質預設改為「自動」（舊版手機會被存成「低」或「高」）
    if (this.values.qv !== 2) {
      this.values.quality = 'auto';
      this.values.qv = 2;
      safeWrite(KEY, this.values);
    }
    this.progress = safeRead(PROGRESS_KEY, { unlocked: ['normal'], cleared: [], bestTimes: {}, presets: [] });
  }
  get(k) {
    return this.values[k];
  }
  set(k, v) {
    this.values[k] = v;
    safeWrite(KEY, this.values);
    this.bus.emit('settings:changed', { key: k, value: v });
  }
  reset() {
    this.values = { ...DEFAULTS };
    safeWrite(KEY, this.values);
    for (const k of Object.keys(DEFAULTS)) this.bus.emit('settings:changed', { key: k, value: DEFAULTS[k] });
  }
  saveProgress() {
    safeWrite(PROGRESS_KEY, this.progress);
  }
  isUnlocked(diff) {
    return this.progress.unlocked.includes(diff);
  }
  unlock(diff) {
    if (!this.progress.unlocked.includes(diff)) this.progress.unlocked.push(diff);
    this.saveProgress();
  }
}
