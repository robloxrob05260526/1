import * as THREE from 'three';

// 任務系統：追蹤 5 個現實碎片、能源塔修復與通關狀態。
export class QuestSystem {
  constructor(game) {
    this.game = game;
    this.shards = []; // { id, name, area, hint, entity, collected, inserted, ability }
    this.towerPos = new THREE.Vector3(0, 0, 0);
    this.towerRadius = 7;
    this.state = 'collect'; // collect | return | activating | done
    this.activateTimer = 0;
  }

  registerShard(s) {
    s.collected = false;
    this.shards.push(s);
  }

  get collectedCount() {
    return this.shards.filter((s) => s.collected).length;
  }

  get nextShard() {
    const p = this.game.player.position;
    let best = null;
    let bd = Infinity;
    for (const s of this.shards) {
      if (s.collected) continue;
      const d = s.entity.mesh.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z));
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /** 目前目標：給 HUD 使用。 */
  objective() {
    const c = this.collectedCount;
    const total = this.shards.length;
    if (this.state === 'done') return { title: '能源塔已修復', detail: '現實已恢復穩定。', target: null };
    if (this.state === 'activating') return { title: '能源塔啟動中…', detail: '保持在能源塔範圍內', target: this.towerPos };
    if (c >= total) {
      const inRange = this.playerInTower();
      return {
        title: '返回能源塔進行修復',
        detail: inRange ? '按 F 將 5 個碎片嵌入能源塔' : '帶著 5 個現實碎片回到世界中央的能源塔',
        target: this.towerPos,
      };
    }
    const n = this.nextShard;
    return {
      title: `收集現實碎片（${c}/${total}）`,
      detail: n ? `最近目標：${n.name}｜${n.area}` : '',
      hint: n?.hint,
      target: n ? n.entity.mesh.position : null,
    };
  }

  playerInTower() {
    const p = this.game.player.position;
    return Math.hypot(p.x - this.towerPos.x, p.z - this.towerPos.z) < this.towerRadius && p.y < 12;
  }

  collect(s) {
    if (s.collected) return;
    s.collected = true;
    const e = s.entity;
    this.game.effects.burst(e.mesh.position, 0xffe58a, 90, 9, 1.3, 0.8);
    this.game.effects.ring(e.mesh.position, new THREE.Vector3(0, 1, 0), 0xffe58a, 6, 0.8);
    this.game.objects.remove(e);
    this.game.bus.emit('sfx', 'shard');
    this.game.bus.emit('shard:collected', s);
    this.game.bus.emit('toast', { text: `取得現實碎片「${s.name}」（${this.collectedCount}/${this.shards.length}）`, kind: 'shard' });
    if (this.collectedCount >= this.shards.length) {
      this.state = 'return';
      this.game.bus.emit('toast', { text: '所有碎片到手！返回中央能源塔', kind: 'good' });
    }
  }

  tryActivate() {
    if (this.state !== 'return' || !this.playerInTower()) return false;
    this.state = 'activating';
    this.activateTimer = 0;
    this.game.bus.emit('sfx', 'tower');
    this.game.level.startTowerActivation();
    return true;
  }

  update(dt) {
    const p = this.game.player.position;
    const pv = new THREE.Vector3(p.x, p.y, p.z);
    for (const s of this.shards) {
      if (s.collected || s.entity.removed) continue;
      const e = s.entity;
      // 碎片懸浮旋轉於錨點
      const a = e.userData.anchor;
      const t = this.game.elapsed;
      e.body.position.set(a.x, a.y + Math.sin(t * 2 + s.id) * 0.25, a.z);
      e.body.quaternion.setFromEuler(0, t * 1.5, 0.3);
      if (e.mesh.position.distanceTo(pv) < 2.4) this.collect(s);
    }
    if (this.state === 'activating') {
      this.activateTimer += dt;
      if (this.activateTimer > 5) {
        this.state = 'done';
        this.game.onVictory();
      }
    }
  }
}
