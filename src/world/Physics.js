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
    // 兩個都不是動態物體（運動學 × 靜態、運動學 × 運動學）時不必做碰撞測試：
    // cannon 預設仍會計算這些組合（例如祭壇柵欄 × 地形），是很大的浪費。
    const base = this.world.broadphase.needBroadphaseCollision.bind(this.world.broadphase);
    this.world.broadphase.needBroadphaseCollision = (a, b) => (a.type === CANNON.Body.DYNAMIC || b.type === CANNON.Body.DYNAMIC) && base(a, b);
    // 靜止的物體進入休眠：不再計算碰撞與積分，是手機上最大的效能來源。
    // 重力改變、被推動或被操控時會在 EntityDynamics／step() 中喚醒。
    this.world.allowSleep = true;
    this.world.solver.iterations = 8;
    // 只讓動態物體休眠；運動學／靜態物體由程式直接控制
    this.world.addEventListener('addBody', ({ body }) => {
      if (body.type === CANNON.Body.DYNAMIC && !body.userData?.player) {
        body.sleepSpeedLimit = 0.45; // 高度場上的方塊會輕微抖動，門檻太低會永遠睡不著
        body.sleepTimeLimit = 0.6;
      } else body.allowSleep = false;
    });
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
    const { fixedStep } = CONFIG.physics;
    const maxSubSteps = this.maxSubSteps || CONFIG.physics.maxSubSteps;
    this.accumulator = Math.min(this.accumulator + dt, fixedStep * maxSubSteps);
    let steps = 0;
    while (this.accumulator >= fixedStep && steps < maxSubSteps) {
      pre(fixedStep);
      this.wakeMoved();
      this.world.step(fixedStep);
      post(fixedStep);
      this.accumulator -= fixedStep;
      steps++;
      this.stepCount++;
    }
    return this.accumulator / fixedStep;
  }

  /** 休眠中的物體若被其他系統設定了速度或施力，立刻喚醒。 */
  wakeMoved() {
    for (const b of this.world.bodies) {
      if (b.sleepState !== CANNON.Body.SLEEPING) continue;
      if (b.velocity.lengthSquared() > 0.25 || b.angularVelocity.lengthSquared() > 0.25 || b.force.lengthSquared() > 1e-6) b.wakeUp();
    }
  }

  /** 喚醒附近的物體（例如支撐物被移除）。 */
  wakeNear(pos, r) {
    for (const b of this.world.bodies) if (b.sleepState === CANNON.Body.SLEEPING && b.position.distanceTo(pos) < r) b.wakeUp();
  }

  /** 喚醒所有動態物體（例如物體被移除，堆在上面的東西要掉下來）。 */
  wakeAll() {
    for (const b of this.world.bodies) if (b.sleepState === CANNON.Body.SLEEPING) b.wakeUp();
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
