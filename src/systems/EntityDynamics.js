import * as THREE from 'three';
import { clamp } from '../core/config.js';

const g = new THREE.Vector3();
const SLEEPING = 2; // CANNON.Body.SLEEPING
const p = new THREE.Vector3();

// 每個物理子步驟，對每個動態物體套用：區域、時間流速、重力（全域／區域／規則）、
// 漂浮、追蹤、浮力。這就是「不同區域有不同物理規則、不同規則同時運作」的核心。
export function applyEntityDynamics(game, h) {
  const { objects, physics, zones, time, player } = game;
  for (const e of objects.entities) {
    if (!e.isDynamic || e.removed) continue;
    const b = e.body;
    p.set(b.position.x, b.position.y, b.position.z);

    // 變形區域
    const zs = zones.scaleAt(p);
    if (Math.abs(zs - e.zoneScale) > 1e-3) {
      e.zoneScale = zs;
      objects.applyPhysical(e);
    }
    e.inWater = physics.waterAt(p);

    // 時間流速
    const ts = time.entityTimeScale(e, p);
    const shouldTimeFreeze = ts < 0.03;
    if (shouldTimeFreeze !== e.timeFrozen) {
      e.timeFrozen = shouldTimeFreeze;
      objects.updateMotionType(e);
    }
    if (objects.isStopped(e)) continue;
    if (Math.abs(ts - e.appliedTs) > 1e-3) {
      const k = ts / Math.max(0.03, e.appliedTs);
      b.velocity.scale(k, b.velocity);
      b.angularVelocity.scale(k, b.angularVelocity);
      e.appliedTs = ts;
    }
    if (e.held) continue;

    const m = e.mods;
    physics.gravityAt(p, g);
    if (m.zeroG) g.set(0, 0, 0);
    g.multiplyScalar(m.gravMul);

    // 休眠中的物體：重力不變、沒有漂浮／追蹤／水中效果時就不需要計算
    if (!e.sleepG) e.sleepG = new THREE.Vector3();
    if (b.sleepState === SLEEPING) {
      if (!e.inWater && !m.float && !(m.track > 0) && g.distanceToSquared(e.sleepG) < 0.01) continue;
      b.wakeUp();
    }
    e.sleepG.copy(g);
    const ts2 = ts * ts;

    if (m.float) {
      // 漂浮：抵消重力並懸浮在地面上方約 3.5 公尺
      const target = game.terrain.heightAt(p.x, p.z) + 3.5;
      const acc = clamp((target - p.y) * 3, -8, 8) - b.velocity.y * 1.5;
      b.velocity.y += acc * h * ts2;
      b.angularVelocity.scale(1 - h * 0.5, b.angularVelocity);
    } else {
      b.velocity.x += g.x * h * ts2;
      b.velocity.y += g.y * h * ts2;
      b.velocity.z += g.z * h * ts2;
    }

    // 浮力與水阻力
    if (e.inWater) {
      const gl = g.length() || 20;
      const r = e.radius * 0.6;
      const frac = clamp((e.inWater.level - (p.y - r)) / (2 * r), 0, 1);
      const up = gl > 0.01 ? g.clone().multiplyScalar(-1 / gl) : new THREE.Vector3(0, 1, 0);
      const acc = (gl * frac) / Math.max(0.05, e.density);
      b.velocity.x += up.x * acc * h * ts2;
      b.velocity.y += up.y * acc * h * ts2;
      b.velocity.z += up.z * acc * h * ts2;
      b.velocity.scale(1 - clamp(h * 1.2, 0, 1), b.velocity);
    }

    // 追蹤玩家
    if (m.track > 0) {
      const pp = player.position;
      const d = new THREE.Vector3(pp.x - p.x, pp.y - p.y, pp.z - p.z);
      const dist = d.length();
      if (dist > 2.2) {
        d.normalize().multiplyScalar(m.track * ts);
        const k = clamp(h * 3, 0, 1);
        b.velocity.x += (d.x - b.velocity.x) * k;
        b.velocity.z += (d.z - b.velocity.z) * k;
        if (pp.y - p.y > 2 || m.float) b.velocity.y += (d.y - b.velocity.y) * k * 0.5;
      }
    }
  }
}
