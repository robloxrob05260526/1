import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONFIG } from '../core/config.js';

// 世界物理：包裝 cannon-es，並自己計算「每個物體各自的重力與時間流速」。
// 全域重力設為 0，重力由這裡依照全域設定、重力區域與規則逐一施加，
// 因此不同區域可以同時擁有不同的重力方向與強度。
export class Physics {
  constructor(bus) {
    this.bus = bus;
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, 0) });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = false;
    this.world.solver.iterations = 10;
    this.world.defaultContactMaterial.friction = 0.4;
    this.world.defaultContactMaterial.restitution = 0.1;
    this.terrainMaterial = new CANNON.Material({ friction: 0.8, restitution: 0.5 });
    this.structureMaterial = new CANNON.Material({ friction: 0.8, restitution: 0.5 });

    this.globalGravity = new THREE.Vector3(0, -CONFIG.physics.defaultGravity, 0);
    this.globalTimeScale = 1;
    this.zones = null; // ZoneManager 設定
    this.waters = []; // { center, halfX, halfZ, level, radius }
    this.accumulator = 0;
    this.stepCount = 0;
  }

  setGlobalGravity(vec) {
    const len = vec.length();
    if (len > CONFIG.physics.maxGravity) vec.multiplyScalar(CONFIG.physics.maxGravity / len);
    this.globalGravity.copy(vec);
    this.bus.emit('gravity:changed', this.globalGravity.clone());
  }

  /** 計算某位置的重力（全域 → 區域覆寫）。 */
  gravityAt(pos, out = new THREE.Vector3()) {
    out.copy(this.globalGravity);
    if (this.zones) this.zones.applyGravity(pos, out);
    return out;
  }

  /** 計算某位置的時間流速（區域）。全域時間另外處理（玩家不受全域時間影響）。 */
  zoneTimeAt(pos) {
    return this.zones ? this.zones.timeAt(pos) : 1;
  }

  waterAt(pos) {
    for (const w of this.waters) {
      const dx = pos.x - w.center.x;
      const dz = pos.z - w.center.z;
      if (dx * dx + dz * dz < w.radius * w.radius && pos.y < w.level + 0.2 && pos.y > w.level - 12) return w;
    }
    return null;
  }

  /** 固定步長推進，pre/post 回呼在每個子步驟呼叫。 */
  step(dt, pre, post) {
    const { fixedStep, maxSubSteps } = CONFIG.physics;
    this.accumulator = Math.min(this.accumulator + dt, fixedStep * maxSubSteps);
    let steps = 0;
    while (this.accumulator >= fixedStep && steps < maxSubSteps) {
      pre(fixedStep);
      this.world.step(fixedStep);
      post(fixedStep);
      this.accumulator -= fixedStep;
      steps++;
      this.stepCount++;
    }
    return this.accumulator / fixedStep;
  }

  /** 以 cannon 射線偵測（玩家位於碰撞群組 2，射線只檢測群組 1）。 */
  ray(from, dir, length) {
    const start = new CANNON.Vec3(from.x, from.y, from.z);
    const end = new CANNON.Vec3(from.x + dir.x * length, from.y + dir.y * length, from.z + dir.z * length);
    const result = new CANNON.RaycastResult();
    this.world.raycastClosest(start, end, { skipBackfaces: true, collisionFilterMask: 1 }, result);
    return result.hasHit ? result : null;
  }
}
