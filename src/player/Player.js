import * as THREE from 'three';
import { ASSETS } from '../core/Assets.js';
import * as CANNON from 'cannon-es';
import { CONFIG, clamp } from '../core/config.js';

const tmpG = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpA = new THREE.Vector3();

// 玩家角色控制器：支援任意重力方向（可沿牆壁或天花板行走）、
// 無重力飛行、水中游泳，以及受區域時間影響。
export class Player {
  constructor(scene, physics, bus) {
    this.physics = physics;
    this.bus = bus;
    const r = CONFIG.player.radius;
    this.body = new CANNON.Body({
      mass: 80,
      shape: new CANNON.Sphere(r),
      material: new CANNON.Material({ friction: 0.0, restitution: 0.0 }),
      fixedRotation: true,
      linearDamping: 0,
      collisionFilterGroup: 2,
      collisionFilterMask: -1,
    });
    this.body.userData = { player: true };
    this.body.allowSleep = false;
    physics.world.addBody(this.body);
    this.up = new THREE.Vector3(0, 1, 0);
    this.facing = new THREE.Vector3(0, 0, -1);
    this.grounded = false;
    this.groundBody = null;
    this.lastSafe = new THREE.Vector3(0, 2, 20);
    this.safeTimer = 0;
    this.inWater = false;
    this.zeroG = false;
    this.energy = CONFIG.player.maxEnergy * 0.6;
    this.regenMul = 1;
    this.portalCooldown = 0;
    this.lastTeleport = -10;
    this.walkPhase = 0;
    this.jumpBuffer = 0; // 跳躍輸入緩衝
    this.coyote = 0; // 離地後短暫仍可跳躍
    this.mesh = this.buildMesh();
    scene.add(this.mesh);
  }

  buildMesh() {
    const model = ASSETS.models['character-soldier'];
    if (model) return this.buildModel(model);
    return this.buildFallback();
  }

  /** 使用 Kenney 的 CC0 角色模型與其骨架動畫（idle／walk／sprint／jump／fall）。 */
  buildModel(model) {
    const root = new THREE.Group();
    const char = model.scene;
    // 同一個模型會在每次重建世界時重複使用，先還原變換再量測
    char.removeFromParent();
    char.scale.setScalar(1);
    char.position.set(0, 0, 0);
    char.rotation.set(0, 0, 0);
    char.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(char);
    const h = Math.max(0.01, box.max.y - box.min.y);
    const s = 1.75 / h;
    char.scale.setScalar(s);
    char.position.y = -CONFIG.player.radius - box.min.y * s;
    char.rotation.y = Math.PI; // 模型面向 +Z，遊戲以 -Z 為前方
    char.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
      }
    });
    root.add(char);
    // 背後的能量環：顯示目前能量
    const glow = new THREE.MeshStandardMaterial({ color: 0x062033, emissive: 0x3ee8ff, emissiveIntensity: 2.2 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 24), glow);
    ring.position.set(0, 0.35, 0.32);
    root.add(ring);
    this.ring = ring;
    this.legs = null;
    this.mixer = new THREE.AnimationMixer(char);
    this.actions = {};
    for (const clip of model.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    this.anim = null;
    this.playAnim('idle');
    return root;
  }

  playAnim(name) {
    if (!this.actions || this.anim === name || !this.actions[name]) return;
    const next = this.actions[name];
    const prev = this.anim && this.actions[this.anim];
    next.reset().setEffectiveWeight(1).fadeIn(0.18).play();
    if (prev) prev.fadeOut(0.18);
    this.anim = name;
  }

  buildFallback() {
    const g = new THREE.Group();
    const suit = new THREE.MeshStandardMaterial({ color: 0xdde3ee, roughness: 0.45, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2030, roughness: 0.6, metalness: 0.5 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x062033, emissive: 0x3ee8ff, emissiveIntensity: 2.2 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.55, 6, 14), suit);
    torso.position.y = 0.35;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), dark);
    head.position.y = 1.05;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.08), glow);
    visor.position.set(0, 1.07, -0.22);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.22), dark);
    pack.position.set(0, 0.45, 0.3);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 24), glow);
    ring.position.set(0, 0.48, 0.42);
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 8), dark);
    const legR = legL.clone();
    legL.position.set(-0.13, -0.3, 0);
    legR.position.set(0.13, -0.3, 0);
    for (const m of [torso, head, visor, pack, ring, legL, legR]) {
      m.castShadow = true;
      g.add(m);
    }
    this.legs = [legL, legR];
    this.ring = ring;
    const root = new THREE.Group();
    g.position.y = -0.1;
    root.add(g);
    return root;
  }

  get position() {
    return this.body.position;
  }

  setPosition(v) {
    this.body.position.set(v.x, v.y, v.z);
    this.body.velocity.setZero();
    this.lastTeleport = performance.now() / 1000;
  }

  respawn() {
    this.setPosition(tmpV.copy(this.lastSafe).addScaledVector(this.up, 1.5));
    this.bus.emit('toast', { text: '你跌出了現實邊界，已重新定位', kind: 'warn' });
    this.bus.emit('sfx', 'error');
  }

  /** 每個物理子步驟：施加重力並處理移動。 */
  fixedUpdate(dt, ctrl, cam) {
    const b = this.body;
    const pos = tmpA.set(b.position.x, b.position.y, b.position.z);
    const g = this.physics.gravityAt(pos, tmpG);
    const gl = g.length();
    this.zeroG = gl < 0.5;
    const ts = clamp(this.physics.zoneTimeAt(pos), 0.15, 3);
    if (!this.zeroG) this.up.lerp(tmpV.copy(g).multiplyScalar(-1 / gl), clamp(dt * 8, 0, 1)).normalize();

    const water = this.physics.waterAt(pos);
    this.inWater = !!water;

    // 地面判定：使用上一步的接觸點（任何方向的表面都適用，牆面、天花板、斜坡）
    let groundBody = null;
    if (!this.zeroG) {
      let best = 0.45;
      for (const c of this.physics.world.contacts) {
        let nx, ny, nz, other;
        if (c.bi === b) {
          nx = -c.ni.x; ny = -c.ni.y; nz = -c.ni.z; other = c.bj;
        } else if (c.bj === b) {
          nx = c.ni.x; ny = c.ni.y; nz = c.ni.z; other = c.bi;
        } else continue;
        if (other.collisionResponse === false) continue;
        const d = nx * this.up.x + ny * this.up.y + nz * this.up.z;
        if (d > best) {
          best = d;
          groundBody = other;
        }
      }
    }
    this.grounded = !!groundBody;
    this.groundBody = groundBody;
    this.coyote = this.grounded ? 0.15 : Math.max(0, this.coyote - dt);
    if (ctrl.jump) this.jumpBuffer = 0.25;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    const hit = groundBody ? { body: groundBody } : null;

    const v = new THREE.Vector3(b.velocity.x, b.velocity.y, b.velocity.z);
    const speed = (ctrl.sprint ? CONFIG.player.sprintSpeed : CONFIG.player.walkSpeed) * Math.sqrt(ts);

    if (this.zeroG) {
      // 無重力：朝鏡頭方向自由飛行
      const dir = new THREE.Vector3()
        .addScaledVector(cam.lookDir, ctrl.forward)
        .addScaledVector(cam.right, ctrl.strafe)
        .addScaledVector(cam.camUp, (ctrl.jumpHeld ? 1 : 0) - (ctrl.crouch ? 1 : 0));
      if (dir.lengthSq() > 1) dir.normalize();
      v.lerp(dir.multiplyScalar(speed * 0.8), clamp(dt * 3, 0, 1));
    } else {
      // 重力加速度
      v.addScaledVector(g, dt * ts * ts);
      const normalSpeed = v.dot(this.up);
      const tangent = v.clone().addScaledVector(this.up, -normalSpeed);
      const desired = new THREE.Vector3().addScaledVector(cam.forward, ctrl.forward).addScaledVector(cam.right, ctrl.strafe);
      if (desired.lengthSq() > 1) desired.normalize();
      desired.multiplyScalar(speed);
      const accel = this.grounded ? 14 : 3.5;
      tangent.lerp(desired, clamp(dt * accel, 0, 1));
      let ns = normalSpeed;
      if (this.coyote > 0 && this.jumpBuffer > 0) {
        this.jumpBuffer = 0;
        this.coyote = 0;
        ns = CONFIG.player.jumpSpeed * Math.sqrt(clamp(gl / CONFIG.physics.defaultGravity, 0.4, 1.6)) * ts;
        this.bus.emit('sfx', 'jump');
      }
      if (water) {
        // 浮力與阻力
        ns += gl * 1.05 * dt;
        if (ctrl.jumpHeld) ns += 18 * dt;
        ns *= 1 - clamp(dt * 2.5, 0, 1);
        tangent.multiplyScalar(1 - clamp(dt * 1.5, 0, 1));
      }
      ns = Math.max(ns, -55);
      v.copy(tangent).addScaledVector(this.up, ns);
      if (desired.lengthSq() > 0.1) this.facing.copy(desired).normalize();
    }
    b.velocity.set(v.x, v.y, v.z);

    // 記錄安全位置
    this.safeTimer -= dt;
    if (this.grounded && this.safeTimer <= 0 && !water) {
      const isTerrain = hit.body.userData?.terrain;
      const ent = hit.body.userData?.entity;
      if (isTerrain || (ent && ent.bodyType !== 'dynamic' && !ent.flags.temporaryFloor)) {
        this.lastSafe.copy(pos);
        this.safeTimer = 0.5;
      }
    }
    this.energy = Math.min(CONFIG.player.maxEnergy, this.energy + CONFIG.player.energyRegen * this.regenMul * dt);
    if (b.position.y < CONFIG.physics.playerKillY || Math.abs(b.position.x) > 150 || Math.abs(b.position.z) > 150 || b.position.y > 220) this.respawn();
  }

  updateVisual(dt, camForward) {
    const p = this.body.position;
    this.mesh.position.set(p.x, p.y, p.z);
    const fwd = this.facing.clone().addScaledVector(this.up, -this.facing.dot(this.up));
    if (fwd.lengthSq() < 0.01) fwd.copy(camForward);
    fwd.normalize();
    const m = new THREE.Matrix4();
    const right = new THREE.Vector3().crossVectors(this.up, fwd.clone().negate()).normalize();
    const backward = fwd.clone().negate();
    m.makeBasis(right, this.up, backward);
    const target = new THREE.Quaternion().setFromRotationMatrix(m);
    this.mesh.quaternion.slerp(target, clamp(dt * 12, 0, 1));
    const v = this.body.velocity;
    const sp = Math.hypot(v.x, v.y, v.z);
    this.walkPhase += dt * sp * 1.6;
    if (this.mixer) {
      const vu = v.x * this.up.x + v.y * this.up.y + v.z * this.up.z;
      const horiz = Math.sqrt(Math.max(0, sp * sp - vu * vu));
      let a = 'idle';
      if (!this.grounded && !this.zeroG) a = vu > 1 ? 'jump' : 'fall';
      else if (horiz > 8.5) a = 'sprint';
      else if (horiz > 0.8) a = 'walk';
      this.playAnim(a);
      if (this.actions[a]) this.actions[a].timeScale = a === 'walk' ? clamp(horiz / 5, 0.6, 1.6) : 1;
      this.mixer.update(dt);
    } else {
      const swing = this.grounded ? Math.sin(this.walkPhase) * clamp(sp / 8, 0, 0.6) : 0.3;
      this.legs[0].rotation.x = swing;
      this.legs[1].rotation.x = -swing;
    }
    this.ring.rotation.z += dt * (2 + this.energy / 20);
  }
}
