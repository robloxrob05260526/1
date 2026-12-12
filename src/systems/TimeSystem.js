import { CONFIG, clamp } from '../core/config.js';

// 時間操控：全域時間流速（玩家不受影響，形成子彈時間）、
// 局部時間（由區域提供）、暫停指定物體，以及有限長度的狀態紀錄與倒流。
export class TimeSystem {
  constructor(game) {
    this.game = game;
    this.globalScale = 1;
    this.frames = []; // 環形緩衝：{ t, states: Map<entity, [px,py,pz,qx,qy,qz,qw,vx,vy,vz]> }
    this.maxFrames = Math.round(CONFIG.limits.rewindSeconds / CONFIG.limits.recordInterval);
    this.recordTimer = 0;
    this.rewinding = false;
    this.rewindTargets = [];
    this.rewindCursor = 0;
    this.rewindAcc = 0;
    this.bookmarks = new Map(); // entity -> 狀態
  }

  setGlobalScale(v) {
    this.globalScale = clamp(v, 0.1, 3);
    this.game.bus.emit('time:changed', this.globalScale);
  }

  /** 物體目前的時間流速：全域 × 區域 × 規則。 */
  entityTimeScale(e, pos) {
    return this.globalScale * this.game.physics.zoneTimeAt(pos) * e.mods.tsMul;
  }

  record(dt) {
    if (this.rewinding) return;
    this.recordTimer += dt;
    if (this.recordTimer < CONFIG.limits.recordInterval) return;
    this.recordTimer = 0;
    const states = new Map();
    for (const e of this.game.objects.entities) {
      if (!e.isDynamic || e.kind === 'fragment') continue;
      const b = e.body;
      states.set(e, [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w, b.velocity.x, b.velocity.y, b.velocity.z]);
    }
    this.frames.push(states);
    if (this.frames.length > this.maxFrames) this.frames.shift();
  }

  get recordedSeconds() {
    return this.frames.length * CONFIG.limits.recordInterval;
  }

  startRewind(targets) {
    if (this.rewinding) return;
    if (this.frames.length < 2) {
      this.game.bus.emit('toast', { text: '尚無足夠的時間紀錄可倒流', kind: 'warn' });
      return;
    }
    const list = (targets.length ? targets : this.game.objects.entities).filter((e) => e.isDynamic && !e.removed);
    if (!list.length) return;
    this.rewinding = true;
    this.rewindTargets = list;
    this.rewindCursor = this.frames.length - 1;
    this.rewindAcc = 0;
    for (const e of list) {
      e.rewinding = true;
      this.game.objects.updateMotionType(e);
    }
    this.game.bus.emit('sfx', 'time');
    this.game.stats.manipulations++;
  }

  stopRewind() {
    if (!this.rewinding) return;
    this.rewinding = false;
    const frame = this.frames[this.rewindCursor];
    for (const e of this.rewindTargets) {
      if (e.removed) continue;
      e.rewinding = false;
      const s = frame?.get(e);
      e.savedVel = null;
      this.game.objects.updateMotionType(e);
      if (s && !this.game.objects.isStopped(e)) e.body.velocity.set(s[7], s[8], s[9]);
    }
    // 倒流後，被倒流的未來紀錄作廢
    this.frames.length = this.rewindCursor + 1;
    this.rewindTargets = [];
  }

  update(dt) {
    if (!this.rewinding) return;
    const p = this.game.player;
    const cost = 6 * dt;
    if (p.energy < cost) {
      this.game.bus.emit('toast', { text: '能量不足，倒流中止', kind: 'warn' });
      this.stopRewind();
      return;
    }
    p.energy -= cost;
    // 以 2 倍速倒放
    this.rewindAcc += dt * 2;
    while (this.rewindAcc >= CONFIG.limits.recordInterval && this.rewindCursor > 0) {
      this.rewindAcc -= CONFIG.limits.recordInterval;
      this.rewindCursor--;
    }
    const frame = this.frames[this.rewindCursor];
    for (const e of this.rewindTargets) {
      if (e.removed) continue;
      const s = frame.get(e);
      if (!s) continue;
      e.body.position.set(s[0], s[1], s[2]);
      e.body.quaternion.set(s[3], s[4], s[5], s[6]);
      e.body.aabbNeedsUpdate = true;
      if (Math.random() < 0.3) this.game.effects.burst(e.mesh.position, 0xb26bff, 2, 1, 0.4, 0.3);
    }
    if (Math.random() < 0.15) this.game.bus.emit('sfx', 'rewind');
    if (this.rewindCursor <= 0) this.stopRewind();
  }

  bookmark(entities) {
    let n = 0;
    for (const e of entities) {
      if (!e.isDynamic && !(e.bodyType === 'kinematic' && e.flags.movable)) continue;
      const b = e.body;
      this.bookmarks.set(e, { p: b.position.clone(), q: b.quaternion.clone(), v: b.velocity.clone(), w: b.angularVelocity.clone(), props: { ...e.props } });
      n++;
    }
    return n;
  }

  restoreBookmark(entities) {
    let n = 0;
    for (const e of entities) {
      const s = this.bookmarks.get(e);
      if (!s || e.removed) continue;
      e.body.position.copy(s.p);
      e.body.quaternion.copy(s.q);
      e.body.velocity.copy(s.v);
      e.body.angularVelocity.copy(s.w);
      for (const k of Object.keys(s.props)) if (k !== 'energy') e.props[k] = s.props[k];
      this.game.objects.applyLook(e);
      this.game.objects.applyPhysical(e);
      this.game.effects.burst(e.mesh.position, 0xb26bff, 25, 4);
      n++;
    }
    return n;
  }

  reset() {
    this.frames = [];
    this.bookmarks.clear();
    this.rewinding = false;
    this.rewindTargets = [];
    this.globalScale = 1;
  }
}
