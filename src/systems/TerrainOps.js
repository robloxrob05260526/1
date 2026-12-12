import * as THREE from 'three';
import { CONFIG } from '../core/config.js';

export const BRUSHES = {
  raise: { name: '抬升', desc: '按住持續抬高地形' },
  lower: { name: '降低', desc: '按住持續降低地形' },
  hill: { name: '山丘', desc: '一次堆出圓滑山丘' },
  pit: { name: '深坑', desc: '一次挖出深坑' },
  flatten: { name: '平台', desc: '把範圍整平到瞄準點的高度' },
  destroy: { name: '破壞', desc: '炸出坑洞並粉碎可破壞結構' },
  rebuild: { name: '重建', desc: '恢復原始地形與被破壞的結構' },
};

// 地形操控：所有筆刷都直接改寫物理高度場，並能破壞／重建結構。
export class TerrainOps {
  constructor(game) {
    this.game = game;
    this.brush = 'raise';
    this.radius = 5;
    this.strength = 6; // 公尺／秒 或 一次的高度
    this.flattenHeight = null;
    this.broken = [];
  }

  /**
   * 修改地形，並讓原本靜置在地表上的物體與玩家「跟著地面一起移動」，
   * 不會被瞬間抬高的地形擠飛或穿透。
   */
  modify(cx, cz, radius, fn) {
    const g = this.game;
    const t = g.terrain;
    const riders = [];
    const consider = (body, bottom) => {
      const p = body.position;
      if (Math.hypot(p.x - cx, p.z - cz) > radius + 1) return;
      const h0 = t.heightAt(p.x, p.z);
      if (bottom <= h0 + 0.35) riders.push({ body, h0, gap: Math.max(0, bottom - h0) });
    };
    for (const e of g.objects.entities) {
      if (!e.isDynamic || e.broken || g.objects.isStopped(e)) continue;
      e.body.updateAABB();
      consider(e.body, e.body.aabb.lowerBound.y);
    }
    consider(g.player.body, g.player.body.position.y - 0.55);
    this._carrying = true;
    const changed = t.modify(cx, cz, radius, fn);
    this._carrying = false;
    if (changed) {
      for (const r of riders) {
        const p = r.body.position;
        const dh = t.heightAt(p.x, p.z) - r.h0;
        if (Math.abs(dh) < 1e-4) continue;
        p.y += dh + (dh > 0 ? 0.01 : 0);
        if (dh > 0 && r.body.velocity.y < 0) r.body.velocity.y = 0;
        r.body.aabbNeedsUpdate = true;
      }
      this.liftBodies(cx, cz, radius, new Set(riders.map((r) => r.body)));
    }
    return changed;
  }

  /** 連續筆刷（抬升／降低），每幀呼叫。 */
  continuous(point, sign, dt) {
    const t = this.game.terrain;
    const amt = this.strength * dt * sign;
    const changed = this.modify(point.x, point.z, this.radius, (h, f) => h + amt * f);
    if (changed && Math.random() < 0.08) this.game.bus.emit('sfx', 'terrain');
    if (changed && Math.random() < 0.35) this.game.effects.burst(point, sign > 0 ? 0x8b93a8 : 0x7a3fd0, 3, 3, 0.6, 0.4);
    return changed;
  }

  /** 單次筆刷。 */
  apply(point, brush = this.brush) {
    const g = this.game;
    const t = g.terrain;
    const R = this.radius;
    let changed = false;
    switch (brush) {
      case 'raise':
      case 'lower':
        changed = this.modify(point.x, point.z, R, (h, f) => h + (brush === 'raise' ? 1 : -1) * this.strength * 0.4 * f);
        break;
      case 'hill':
        changed = this.modify(point.x, point.z, R * 1.3, (h, f) => h + this.strength * 1.2 * f);
        break;
      case 'pit':
        changed = this.modify(point.x, point.z, R, (h, f) => h - this.strength * 1.5 * f);
        break;
      case 'flatten': {
        const target = point.y;
        changed = this.modify(point.x, point.z, R, (h, f) => h + (target - h) * Math.min(1, f * 1.6));
        break;
      }
      case 'destroy': {
        changed = this.modify(point.x, point.z, R * 0.8, (h, f) => h - this.strength * f);
        let broke = 0;
        for (const e of g.objects.entities) {
          if (e.flags.breakable && !e.broken && e.mesh.position.distanceTo(point) < R + 2) {
            this.breakStructure(e);
            broke++;
          }
        }
        g.energy.blast(point, R + 1, 500, null);
        g.effects.burst(point, 0xff7a5a, 50, 9, 1, 0.7);
        g.camRig.shake = 0.6;
        g.bus.emit('sfx', 'shatter');
        changed = changed || broke > 0;
        break;
      }
      case 'rebuild': {
        changed = this.modify(point.x, point.z, R * 1.2, (h, f, orig) => h + (orig - h) * Math.min(1, f * 2));
        const n = this.rebuildNear(point, R + 4);
        g.effects.burst(point, 0x3ee8ff, 40, 5);
        changed = changed || n > 0;
        break;
      }
      default:
        break;
    }
    if (changed) {
      g.bus.emit('sfx', 'terrain');
      g.stats.manipulations++;
    }
    return changed;
  }

  /** 地形改變後，把陷入新地表下的物體與玩家推回地面上（避免穿透高度場）。 */
  liftBodies(cx, cz, radius, skip = null) {
    if (this._carrying) return;
    const g = this.game;
    const t = g.terrain;
    const fix = (body, r) => {
      if (skip?.has(body)) return;
      const p = body.position;
      if (Math.hypot(p.x - cx, p.z - cz) > radius + r) return;
      const h = t.heightAt(p.x, p.z);
      if (p.y - r < h) {
        p.y = h + r + 0.02;
        if (body.velocity.y < 0) body.velocity.y = 0;
        body.aabbNeedsUpdate = true;
      }
    };
    for (const e of g.objects.entities) if (e.isDynamic && !e.broken) fix(e.body, e.shapeType === 'sphere' ? e.radius : e.size[1] * e.effectiveScale);
    fix(g.player.body, 0.55);
  }

  /** 結構粉碎成碎塊（碎塊有數量上限與生命週期）。 */
  breakStructure(e) {
    const g = this.game;
    if (e.broken) return;
    e.broken = true;
    const pos = e.mesh.position.clone();
    const q = e.mesh.quaternion.clone();
    const size = e.size.map((s) => s * e.effectiveScale);
    this.broken.push({ entity: e, pos: pos.clone(), q: q.clone() });
    e.mesh.visible = false;
    e.body.collisionResponse = false;
    e.body.position.y -= 500; // 移出世界，保留以便重建
    e.body.aabbNeedsUpdate = true;
    const nx = Math.max(1, Math.round(size[0] / 0.7));
    const ny = Math.max(1, Math.round(size[1] / 0.7));
    const count = Math.min(nx * ny, 14);
    for (let k = 0; k < count; k++) {
      const local = new THREE.Vector3((Math.random() - 0.5) * size[0] * 2, (Math.random() - 0.5) * size[1] * 2, (Math.random() - 0.5) * size[2] * 2).applyQuaternion(q);
      const f = g.objects.create({
        kind: 'fragment',
        name: '碎塊',
        shape: 'box',
        size: [0.3 + Math.random() * 0.2, 0.3 + Math.random() * 0.2, 0.25],
        material: e.props.material,
        color: e.props.color,
        position: pos.clone().add(local),
        lifetime: 25,
        flags: { selectable: true },
      });
      if (f) f.body.velocity.set((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6);
    }
    g.effects.burst(pos, 0xcfd5e0, 40, 7);
    g.bus.emit('sfx', 'shatter');
  }

  rebuildNear(point, radius) {
    const g = this.game;
    let n = 0;
    for (const rec of [...this.broken]) {
      if (rec.pos.distanceTo(point) > radius) continue;
      const e = rec.entity;
      e.broken = false;
      e.mesh.visible = true;
      e.body.collisionResponse = true;
      e.body.position.set(rec.pos.x, rec.pos.y, rec.pos.z);
      e.body.quaternion.set(rec.q.x, rec.q.y, rec.q.z, rec.q.w);
      e.body.aabbNeedsUpdate = true;
      this.broken.splice(this.broken.indexOf(rec), 1);
      g.effects.burst(rec.pos, 0x3ee8ff, 40, 4);
      n++;
    }
    // 移除附近碎塊
    for (const f of g.objects.entities.filter((x) => x.kind === 'fragment' && x.mesh.position.distanceTo(point) < radius)) g.objects.remove(f);
    return n;
  }

  /** 建立可移動平台（限制數量）。 */
  createPlatform(point) {
    const g = this.game;
    const count = g.objects.entities.filter((e) => e.kind === 'platform' && e.spawned).length;
    if (count >= CONFIG.limits.platforms) {
      g.bus.emit('toast', { text: `自建平台最多 ${CONFIG.limits.platforms} 個`, kind: 'warn' });
      return null;
    }
    const e = g.objects.create({
      kind: 'platform',
      bodyType: 'kinematic',
      shape: 'box',
      size: [2, 0.3, 2],
      position: point.clone().add(new THREE.Vector3(0, 1.5, 0)),
      material: 'metal',
      color: 'blue',
      name: '自建平台',
      spawned: true,
      flags: { selectable: true, movable: true, anchored: false, ruleImmune: true },
    });
    if (e) {
      e.userData.baseEmissive = 0x0a2244;
      g.effects.burst(e.mesh.position, 0x3ee8ff, 30, 4);
      g.bus.emit('sfx', 'terrain');
      g.stats.manipulations++;
    }
    return e;
  }

  reset() {
    this.broken = [];
  }
}
