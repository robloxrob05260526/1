import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONFIG, clamp } from '../core/config.js';

const FIELD_TYPES = {
  attract: { name: '吸引場', color: 0xb26bff },
  repel: { name: '排斥場', color: 0xff5d7a },
  lift: { name: '升力場', color: 0x3ddc84 },
};
export { FIELD_TYPES };

// 能量操控：能量是可以在玩家、物體、能量接收器之間流動的真實資源。
// 帶能量且具揮發性（水晶或規則指定）的物體達到門檻會放電，
// 放電會推開周圍物體並把能量傳給鄰近物體，形成連鎖反應。
export class EnergySystem {
  constructor(game) {
    this.game = game;
    this.receptors = [];
    this.fields = [];
    this.queue = [];
    this.time = 0;
    this.chainCount = 0;
    this.maxChain = 0;
    game.on('entity:collide', ({ entity, event }) => this.onCollide(entity, event));
  }

  isVolatile(e) {
    return e.props.material === 'crystal' || e.mods.volatile;
  }

  addReceptor(r) {
    r.energy = r.energy || 0;
    r.capacity = r.capacity || CONFIG.energy.receptorCapacity;
    r.charged = false;
    this.receptors.push(r);
    return r;
  }

  chargeReceptor(r, amount) {
    if (r.charged) return 0;
    const add = Math.min(amount, r.capacity - r.energy);
    r.energy += add;
    if (r.energy >= r.capacity - 0.01) {
      r.charged = true;
      this.game.bus.emit('sfx', 'unlock');
      this.game.bus.emit('toast', { text: `${r.name} 已充能完成`, kind: 'good' });
      this.game.effects.burst(r.pos, 0x3ee8ff, 60, 8);
      r.onCharged?.();
    }
    this.game.bus.emit('receptor:changed', r);
    return add;
  }

  /** 對目標（物體或接收器）注入能量，回傳實際注入量。 */
  giveTo(target, amount) {
    if (!target) return 0;
    if (target.receptor) return this.chargeReceptor(target.receptor, amount);
    if (target.entity) {
      const e = target.entity;
      e.props.energy = clamp(e.props.energy + amount, 0, 200);
      if (this.isVolatile(e) && e.props.energy >= CONFIG.energy.volatileThreshold) this.queueDischarge(e, 0.35);
      return amount;
    }
    return 0;
  }

  /** 能量球：發射脈衝（推動＋充能）。 */
  pulse(origin, hit) {
    const p = this.game.player;
    if (p.energy < CONFIG.energy.pulseCost) return this.noEnergy();
    p.energy -= CONFIG.energy.pulseCost;
    const point = hit.point;
    this.game.effects.beam(origin, point, 0xb26bff, 0.25, 1.4);
    this.game.effects.burst(point, 0xb26bff, 30, 6);
    this.game.effects.ring(point, hit.normal || new THREE.Vector3(0, 1, 0), 0xb26bff, 4, 0.5);
    this.game.bus.emit('sfx', 'pulse');
    this.blast(point, 4, 500, null);
    if (hit.entity) this.giveTo({ entity: hit.entity }, 18);
    if (hit.receptor) this.chargeReceptor(hit.receptor, 12);
    this.game.stats.manipulations++;
    return true;
  }

  noEnergy() {
    this.game.bus.emit('toast', { text: '能量不足', kind: 'warn' });
    this.game.bus.emit('sfx', 'error');
    return false;
  }

  /** 從目標吸收能量（持續）。 */
  absorb(hit, dt) {
    const p = this.game.player;
    const room = CONFIG.player.maxEnergy - p.energy;
    if (room <= 0) return 0;
    let take = 0;
    if (hit.entity) {
      const e = hit.entity;
      take = Math.min(e.props.energy, CONFIG.energy.absorbRate * dt, room);
      e.props.energy -= take;
    } else if (hit.receptor && !hit.receptor.charged) {
      take = Math.min(hit.receptor.energy, CONFIG.energy.absorbRate * dt, room);
      hit.receptor.energy -= take;
      this.game.bus.emit('receptor:changed', hit.receptor);
    }
    if (take > 0) {
      p.energy += take;
      const pp = new THREE.Vector3(p.position.x, p.position.y + 0.6, p.position.z);
      this.game.effects.stream(hit.point, pp, 0xb26bff, 2);
      this.game.bus.emit('sfx', 'absorb');
    }
    return take;
  }

  /** 由玩家給予能量。 */
  give(hit) {
    const p = this.game.player;
    const amt = Math.min(CONFIG.energy.giveAmount, p.energy);
    if (amt < 1) return this.noEnergy();
    const used = this.giveTo(hit, amt);
    if (used <= 0) {
      this.game.bus.emit('toast', { text: '這個目標無法再接收能量', kind: 'warn' });
      return false;
    }
    p.energy -= used;
    const pp = new THREE.Vector3(p.position.x, p.position.y + 0.6, p.position.z);
    this.game.effects.beam(pp, hit.point, 0x3ee8ff, 0.3, 0.8);
    this.game.bus.emit('sfx', 'absorb');
    this.game.stats.manipulations++;
    return true;
  }

  /** 把選取物體的能量全部轉移到目標。 */
  transfer(sources, hit) {
    let total = 0;
    for (const e of sources) {
      if (hit.entity === e) continue;
      const amt = e.props.energy;
      if (amt <= 0) continue;
      const used = this.giveTo(hit, amt);
      e.props.energy -= used;
      total += used;
      this.game.effects.beam(e.mesh.position, hit.point, 0xffc93d, 0.5, 0.8);
    }
    if (total > 0) {
      this.game.bus.emit('sfx', 'absorb');
      this.game.stats.manipulations++;
    }
    return total;
  }

  createOrb(pos) {
    const p = this.game.player;
    if (p.energy < CONFIG.energy.orbCost) return this.noEnergy();
    const e = this.game.objects.create({
      kind: 'orb',
      name: '能量球',
      shape: 'sphere',
      size: [0.45],
      material: 'crystal',
      color: 'purple',
      position: pos,
      energy: 40,
      spawned: true,
      mass: 30,
      tags: ['orb'],
    });
    if (!e) return false;
    p.energy -= CONFIG.energy.orbCost;
    this.game.effects.burst(pos, 0xb26bff, 30, 4);
    this.game.bus.emit('sfx', 'zone');
    this.game.stats.manipulations++;
    return e;
  }

  createField(pos, type, radius = 7) {
    const p = this.game.player;
    if (this.fields.length >= CONFIG.limits.fields) {
      this.removeField(this.fields[0]);
    }
    if (p.energy < CONFIG.energy.fieldCost) return this.noEnergy();
    p.energy -= CONFIG.energy.fieldCost;
    const def = FIELD_TYPES[type];
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 32, 16),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshBasicMaterial({ color: def.color }));
    mesh.add(core);
    mesh.position.copy(pos);
    this.game.scene.add(mesh);
    const f = { type, pos: pos.clone(), radius, life: 25, mesh, core };
    this.fields.push(f);
    this.game.bus.emit('sfx', 'zone');
    this.game.bus.emit('fields:changed');
    this.game.stats.manipulations++;
    return f;
  }

  removeField(f) {
    this.fields = this.fields.filter((x) => x !== f);
    this.game.scene.remove(f.mesh);
    f.mesh.geometry.dispose();
    this.game.bus.emit('fields:changed');
  }

  /** 爆發：對範圍內動態物體施加衝量。 */
  blast(point, radius, strength, exclude) {
    for (const e of this.game.objects.entities) {
      if (e === exclude || !e.isDynamic || this.game.objects.isStopped(e)) continue;
      const d = new THREE.Vector3(e.body.position.x - point.x, e.body.position.y - point.y, e.body.position.z - point.z);
      const dist = d.length();
      if (dist > radius) continue;
      const k = (1 - dist / radius) * strength;
      d.normalize();
      if (dist < 0.01) d.set(0, 1, 0);
      e.body.applyImpulse(new CANNON.Vec3(d.x * k, d.y * k + k * 0.3, d.z * k));
    }
    const pl = this.game.player;
    const d = new THREE.Vector3(pl.position.x - point.x, pl.position.y - point.y, pl.position.z - point.z);
    const dist = d.length();
    if (dist < radius * 0.8) {
      const k = (1 - dist / radius) * strength * 0.012;
      d.normalize();
      pl.body.velocity.x += d.x * k;
      pl.body.velocity.y += d.y * k;
      pl.body.velocity.z += d.z * k;
    }
  }

  queueDischarge(e, delay) {
    if (this.queue.some((q) => q.entity === e)) return;
    if (this.time - (e.lastDischarge || -9) < 1.2) return;
    this.queue.push({ entity: e, at: this.time + delay });
  }

  discharge(e) {
    if (e.removed) return;
    const energy = e.props.energy;
    if (energy < 5) return;
    e.lastDischarge = this.time;
    e.props.energy = 0;
    const pos = new THREE.Vector3(e.body.position.x, e.body.position.y, e.body.position.z);
    const R = 6.5;
    this.game.effects.burst(pos, 0xd59bff, 70, 10, 1.1, 0.8);
    this.game.effects.ring(pos, new THREE.Vector3(0, 1, 0), 0xd59bff, R * 1.6, 0.7);
    this.game.bus.emit('sfx', 'discharge');
    this.game.camRig.shake = Math.min(1.2, this.game.camRig.shake + 0.6);
    this.blast(pos, R, 600 + energy * 8, e);
    // 傳遞能量給鄰近的物體與接收器
    const recipients = this.game.objects.entities.filter((o) => o !== e && o.isDynamic && o.kind !== 'fragment' && o.mesh.position.distanceTo(pos) < R);
    const recs = this.receptors.filter((r) => r.pos.distanceTo(pos) < R + 1.5);
    const pool = energy * 0.9;
    // 分配權重：接收塔 3、揮發性物體 2（容易形成連鎖）、其他物體 1
    const weight = (o) => (this.isVolatile(o) ? 2 : 1);
    const total = recipients.reduce((a, o) => a + weight(o), 0) + recs.length * 3;
    if (total > 0) {
      const unit = pool / total;
      for (const o of recipients) {
        o.props.energy = clamp(o.props.energy + unit * weight(o), 0, 200);
        this.game.effects.beam(pos, o.mesh.position, 0xd59bff, 0.3, 0.6);
        if (this.isVolatile(o) && o.props.energy >= CONFIG.energy.volatileThreshold) this.queueDischarge(o, 0.18 + Math.random() * 0.12);
      }
      for (const r of recs) {
        this.chargeReceptor(r, unit * 3);
        this.game.effects.beam(pos, r.pos, 0x3ee8ff, 0.4, 1.2);
      }
    }
    // 強力放電可以破壞可破壞結構
    if (energy >= 60) {
      for (const s of this.game.objects.entities) {
        if (s.flags.breakable && !s.broken && s.mesh.position.distanceTo(pos) < 5) this.game.terrainOps.breakStructure(s);
      }
    }
    this.chainCount++;
    this.maxChain = Math.max(this.maxChain, this.chainCount);
    this.game.stats.chainMax = Math.max(this.game.stats.chainMax || 0, this.chainCount);
    if (this.chainCount >= 3) this.game.bus.emit('toast', { text: `能量連鎖反應 ×${this.chainCount}`, kind: 'good' });
  }

  onCollide(e, ev) {
    if (!this.isVolatile(e) || e.props.energy < CONFIG.energy.volatileThreshold) return;
    const iv = Math.abs(ev.contact?.getImpactVelocityAlongNormal?.() || 0);
    if (iv > 7) this.queueDischarge(e, 0.05);
  }

  fixedUpdate(dt) {
    this.time += dt;
    // 放電佇列（連鎖反應）
    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= this.time);
      this.queue = this.queue.filter((q) => q.at > this.time);
      for (const q of due.slice(0, 6)) this.discharge(q.entity);
      this.queue.push(...due.slice(6));
    } else if (this.chainCount > 0 && this.time - (this._lastChainT || 0) > 1) {
      this.chainCount = 0;
    }
    if (this.queue.length) this._lastChainT = this.time;
    // 能量場
    for (const f of this.fields) {
      for (const e of this.game.objects.entities) {
        if (!e.isDynamic || this.game.objects.isStopped(e) || e.held) continue;
        this.applyField(f, e.body, dt, 1);
      }
      this.applyField(f, this.game.player.body, dt, 0.35);
    }
    // 規則：持續充能
    for (const e of this.game.objects.entities) {
      if (e.mods.charge > 0) {
        e.props.energy = clamp(e.props.energy + e.mods.charge * dt, 0, 200);
        if (this.isVolatile(e) && e.props.energy >= CONFIG.energy.volatileThreshold) this.queueDischarge(e, 0.5);
      }
    }
  }

  applyField(f, body, dt, mul) {
    const d = new THREE.Vector3(f.pos.x - body.position.x, f.pos.y - body.position.y, f.pos.z - body.position.z);
    const dist = d.length();
    if (dist > f.radius || dist < 0.3) return;
    const k = (1 - dist / f.radius) * 30 * mul * dt;
    d.normalize();
    if (f.type === 'attract') {
      body.velocity.vadd(new CANNON.Vec3(d.x * k, d.y * k, d.z * k), body.velocity);
      // 越靠近中心阻尼越大，讓吸引場能「捕捉」物體而不是來回擺盪
      body.velocity.scale(1 - Math.min(0.5, (1 - dist / f.radius) * 2.5 * dt), body.velocity);
    }
    else if (f.type === 'repel') body.velocity.vsub(new CANNON.Vec3(d.x * k, d.y * k, d.z * k), body.velocity);
    else {
      const up = this.game.player.up;
      body.velocity.x += up.x * k * 1.4;
      body.velocity.y += up.y * k * 1.4;
      body.velocity.z += up.z * k * 1.4;
    }
  }

  update(dt) {
    for (const f of [...this.fields]) {
      f.life -= dt;
      f.core.rotation.y += dt * 2;
      f.mesh.material.opacity = 0.08 + 0.05 * Math.sin(this.time * 4);
      if (f.life <= 0) this.removeField(f);
    }
    for (const r of this.receptors) r.update?.(dt);
  }

  reset() {
    for (const f of [...this.fields]) this.removeField(f);
    this.receptors = [];
    this.queue = [];
    this.chainCount = 0;
  }
}
