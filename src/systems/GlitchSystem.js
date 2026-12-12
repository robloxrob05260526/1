import * as THREE from 'three';

// 現實故障（困難／混沌難度）：定期發生重力翻轉、時間停滯、地震與規則污染，
// 並有世界穩定度倒數計時，歸零即失敗。
export class GlitchSystem {
  constructor(game, difficulty) {
    this.game = game;
    this.diff = difficulty;
    this.timer = difficulty.glitchInterval || 0;
    this.remaining = difficulty.timeLimit || 0;
    this.active = null;
    this.warned = false;
  }

  get enabled() {
    return this.diff.glitchInterval > 0;
  }

  update(dt) {
    const g = this.game;
    if (this.diff.timeLimit > 0 && g.quest.state !== 'done' && g.quest.state !== 'activating') {
      this.remaining -= dt;
      if (this.remaining <= 0) {
        this.remaining = 0;
        g.onDefeat();
        return;
      }
    }
    if (this.active) {
      this.active.t -= dt;
      if (this.active.t <= 0) {
        this.active.end();
        this.active = null;
      }
    }
    if (!this.enabled || g.quest.state === 'done') return;
    this.timer -= dt;
    if (this.timer < 3 && !this.warned) {
      this.warned = true;
      g.bus.emit('toast', { text: '⚠ 偵測到現實不穩定，即將發生故障', kind: 'warn' });
      g.bus.emit('sfx', 'glitch');
    }
    if (this.timer <= 0) {
      this.timer = this.diff.glitchInterval;
      this.warned = false;
      if (!this.active) this.trigger();
    }
  }

  trigger() {
    const g = this.game;
    const events = ['gravity', 'time', 'quake', 'rule'];
    const type = events[Math.floor(Math.random() * events.length)];
    g.bus.emit('glitch', type);
    g.bus.emit('sfx', 'glitch');
    g.camRig.shake = 0.8;
    if (type === 'gravity') {
      const old = g.physics.globalGravity.clone();
      const dirs = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)];
      const d = dirs[Math.floor(Math.random() * dirs.length)].multiplyScalar(Math.max(8, old.length() * 0.6));
      g.physics.setGlobalGravity(d);
      g.bus.emit('toast', { text: '現實故障：重力翻轉！（6 秒）', kind: 'warn' });
      this.active = { t: 6, end: () => g.physics.setGlobalGravity(old) };
    } else if (type === 'time') {
      const old = g.time.globalScale;
      g.time.setGlobalScale(0.2);
      g.bus.emit('toast', { text: '現實故障：時間凝滯（6 秒）', kind: 'warn' });
      this.active = { t: 6, end: () => g.time.setGlobalScale(old) };
    } else if (type === 'quake') {
      const p = g.player.position;
      for (let i = 0; i < 4; i++) {
        const x = p.x + (Math.random() - 0.5) * 30;
        const z = p.z + (Math.random() - 0.5) * 30;
        const amt = (Math.random() - 0.5) * 6;
        g.terrain.modify(x, z, 5, (h, f) => h + amt * f);
      }
      g.bus.emit('sfx', 'terrain');
      g.bus.emit('toast', { text: '現實故障：地形震盪', kind: 'warn' });
    } else {
      const effects = [
        { type: 'float' },
        { type: 'bounce', value: 1.4 },
        { type: 'track', value: 5 },
      ];
      const effect = effects[Math.floor(Math.random() * effects.length)];
      const rule = { id: -1, enabled: true, name: '⚠ 故障規則', conds: [{ type: 'all' }], effect, temp: true };
      g.rules.rules.push(rule);
      g.bus.emit('rules:changed');
      g.bus.emit('toast', { text: '現實故障：未知規則注入（8 秒）', kind: 'warn' });
      this.active = {
        t: 8,
        end: () => {
          g.rules.rules = g.rules.rules.filter((r) => r !== rule);
          g.bus.emit('rules:changed');
        },
      };
    }
  }
}
