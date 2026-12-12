import * as THREE from 'three';
import { CONFIG, clamp } from '../core/config.js';
import { TransactionManager } from './Transaction.js';
import { objectMode } from './modes/ObjectMode.js';
import { gravityMode } from './modes/GravityMode.js';
import { terrainMode } from './modes/TerrainMode.js';
import { timeMode } from './modes/TimeMode.js';
import { spaceMode } from './modes/SpaceMode.js';
import { energyMode } from './modes/EnergyMode.js';
import { ruleMode } from './modes/RuleMode.js';

const raycaster = new THREE.Raycaster();

// 統一的世界操控工具：選取目標 → 選擇模式／屬性 → 調整數值 → 即時預覽 → 確認或取消。
// 每種模式是獨立模組，只需定義按鍵行為與面板控制項，UI 依此自動產生介面。
export class ManipTool {
  constructor(game) {
    this.game = game;
    this.tx = new TransactionManager(game.bus);
    this.selection = [];
    this.held = [];
    this.holdDist = 6;
    this.hover = null;
    this.buttons = new Set();
    this.modes = [objectMode, gravityMode, terrainMode, timeMode, spaceMode, energyMode, ruleMode].map((f) => f(game, this));
    this.mode = this.modes[0];
    this.brushRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0x3ee8ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthTest: false })
    );
    this.brushRing.renderOrder = 20;
    this.brushRing.visible = false;
    game.scene.add(this.brushRing);
    this.aimDot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshBasicMaterial({ color: 0x3ee8ff, depthTest: false }));
    this.aimDot.renderOrder = 21;
    this.aimDot.visible = false;
    game.scene.add(this.aimDot);

    game.on('input:down', (e) => this.onDown(e));
    game.on('input:up', (e) => this.onUp(e));
    game.on('input:key', (code) => this.onKey(code));
  }

  setMode(id) {
    const m = this.modes.find((x) => x.id === id);
    if (!m || m === this.mode) return;
    this.mode.exit?.();
    this.mode = m;
    m.enter?.();
    this.game.bus.emit('mode:changed', m);
    this.game.bus.emit('sfx', 'click');
  }

  // ---------- 瞄準 ----------
  aimRay() {
    const cam = this.game.camera;
    const input = this.game.input;
    if (input.locked || !this.game.ui?.cursorMode) {
      raycaster.set(cam.position, new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion));
    } else {
      const ndc = new THREE.Vector2((input.mouseX / window.innerWidth) * 2 - 1, -(input.mouseY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, cam);
    }
    raycaster.far = 160;
    return raycaster.ray;
  }

  /** 射線檢測。options.skipGlass：忽略相位玻璃（傳送門用）。 */
  aim(options = {}) {
    const ray = this.aimRay();
    const g = this.game;
    const targets = [g.terrain.mesh];
    for (const e of g.objects.entities) {
      if (!e.mesh.visible || e.held) continue;
      if (options.skipGlass && e.tags.has('phaseglass')) continue;
      targets.push(e.mesh);
    }
    for (const r of g.energy.receptors) if (r.ringMesh) targets.push(r.ringMesh);
    const hits = raycaster.intersectObjects(targets, true);
    const h = hits.find((x) => x.distance > 0.5);
    if (!h) return null;
    const normal = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : new THREE.Vector3(0, 1, 0);
    if (normal.dot(ray.direction) > 0) normal.negate();
    const entity = h.object.userData.entity || null;
    return {
      point: h.point.clone(),
      normal,
      distance: h.distance,
      entity,
      receptor: h.object.userData.receptor || null,
      terrain: !!h.object.userData.terrain,
      origin: ray.origin.clone(),
      direction: ray.direction.clone(),
    };
  }

  // ---------- 選取 ----------
  select(e, additive) {
    if (!e || !e.flags.selectable) {
      if (!additive) this.clearSelection();
      return;
    }
    if (additive) {
      if (this.selection.includes(e)) {
        e.selected = false;
        this.selection = this.selection.filter((x) => x !== e);
      } else if (this.selection.length >= CONFIG.limits.multiSelect) {
        this.game.bus.emit('toast', { text: `最多同時選取 ${CONFIG.limits.multiSelect} 個物體`, kind: 'warn' });
        return;
      } else {
        this.selection.push(e);
        e.selected = true;
      }
    } else {
      this.clearSelection(true);
      this.selection = [e];
      e.selected = true;
    }
    this.game.bus.emit('sfx', 'select');
    this.game.bus.emit('selection:changed', this.selection);
  }

  clearSelection(silent = false) {
    if (this.tx.current?.key === 'props') this.tx.commit();
    this.release();
    for (const e of this.selection) e.selected = false;
    this.selection = [];
    if (!silent) this.game.bus.emit('selection:changed', this.selection);
  }

  pruneSelection() {
    const before = this.selection.length;
    this.selection = this.selection.filter((e) => !e.removed && !e.broken);
    this.held = this.held.filter((h) => !h.entity.removed);
    if (before !== this.selection.length) this.game.bus.emit('selection:changed', this.selection);
  }

  // ---------- 抓取／投擲 ----------
  grab() {
    const movable = this.selection.filter((e) => e.flags.movable && (e.isDynamic || e.bodyType === 'kinematic'));
    if (!movable.length) {
      this.game.bus.emit('toast', { text: '沒有可移動的選取物體（先在物體模式點選物體）', kind: 'warn' });
      return;
    }
    const center = new THREE.Vector3();
    for (const e of movable) center.add(e.mesh.position);
    center.divideScalar(movable.length);
    const cam = this.game.camera.position;
    this.holdDist = clamp(center.distanceTo(cam), 3, 40);
    const inv = this.game.camera.quaternion.clone().invert();
    this.held = movable.map((e) => {
      if (e.frozen) this.game.objects.setFrozen(e, false);
      e.held = true;
      return { entity: e, offset: e.mesh.position.clone().sub(center).applyQuaternion(inv), rot: e.mesh.quaternion.clone().premultiply(inv) };
    });
    this.game.bus.emit('sfx', 'grab');
    this.game.stats.manipulations++;
  }

  release() {
    for (const h of this.held) {
      h.entity.held = false;
      if (h.entity.bodyType === 'kinematic') h.entity.body.velocity.set(0, 0, 0), h.entity.body.angularVelocity.set(0, 0, 0);
    }
    this.held = [];
  }

  throwHeld() {
    if (!this.held.length) return;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.game.camera.quaternion);
    for (const h of this.held) {
      const e = h.entity;
      if (!e.isDynamic) continue;
      const speed = clamp(38 / Math.sqrt(e.effectiveMass / 100), 3, 45);
      e.body.velocity.set(dir.x * speed, dir.y * speed + 2, dir.z * speed);
      this.game.effects.burst(e.mesh.position, 0x3ee8ff, 12, 4);
    }
    this.release();
    this.game.bus.emit('sfx', 'throw');
    this.game.stats.manipulations++;
  }

  rotateHeld(axis, angle) {
    const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    for (const h of this.held) h.rot.premultiply(q);
  }

  updateHeld(dt) {
    if (!this.held.length) return;
    const cam = this.game.camera;
    const center = cam.position.clone().add(new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).multiplyScalar(this.holdDist));
    for (const h of this.held) {
      const e = h.entity;
      const target = center.clone().add(h.offset.clone().applyQuaternion(cam.quaternion));
      const b = e.body;
      const diff = new THREE.Vector3(target.x - b.position.x, target.y - b.position.y, target.z - b.position.z);
      // 越重的物體移動越慢（質量真的影響操控）
      const maxSpeed = e.isDynamic ? clamp(3000 / e.effectiveMass, 3, 30) : 14;
      const v = diff.multiplyScalar(10);
      if (v.length() > maxSpeed) v.setLength(maxSpeed);
      b.velocity.set(v.x, v.y, v.z);
      // 旋轉：朝目標方向
      const targetQ = h.rot.clone().premultiply(cam.quaternion);
      const cur = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      const dq = targetQ.multiply(cur.clone().invert());
      if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const angle = 2 * Math.acos(clamp(dq.w, -1, 1));
      const s = Math.sqrt(1 - dq.w * dq.w);
      if (s > 1e-4 && angle > 1e-3) {
        const w = clamp(angle * 8, 0, 10);
        b.angularVelocity.set((dq.x / s) * w, (dq.y / s) * w, (dq.z / s) * w);
      } else b.angularVelocity.set(0, 0, 0);
      if (diff.length() > 25) {
        // 被卡住太遠就自動放開
        this.release();
        break;
      }
    }
  }

  /** 推／拉選取物體（施力，質量越大加速度越小）。 */
  pushPull(sign, dt) {
    const pp = this.game.player.position;
    for (const e of this.selection) {
      if (!e.isDynamic || e.held || this.game.objects.isStopped(e)) continue;
      const d = new THREE.Vector3(e.body.position.x - pp.x, e.body.position.y - pp.y, e.body.position.z - pp.z);
      const dist = d.length();
      if (sign < 0 && dist < 2.5) continue;
      d.normalize();
      const force = 9000 * sign;
      e.body.applyForce({ x: d.x * force, y: d.y * force + (sign < 0 ? 1500 : 0), z: d.z * force });
      if (Math.random() < 0.2) this.game.effects.stream(new THREE.Vector3(pp.x, pp.y + 0.8, pp.z), e.mesh.position, sign > 0 ? 0xff9d3d : 0x3ee8ff, 1);
    }
  }

  /** 吸附：把選取物體貼到瞄準的表面上。 */
  snapTo(hit) {
    if (!hit || !this.selection.length) return;
    const list = this.selection.filter((e) => e.flags.movable && e !== hit.entity);
    list.forEach((e, i) => {
      const off = new THREE.Vector3((i % 3) - 1, 0, Math.floor(i / 3)).multiplyScalar(e.radius * 1.4);
      const p = hit.point.clone().addScaledVector(hit.normal, e.radius * 0.9).add(off);
      if (e.isDynamic) this.game.objects.teleport(e, p);
      else {
        e.body.position.set(p.x, p.y, p.z);
        e.body.aabbNeedsUpdate = true;
      }
      this.game.effects.stream(e.mesh.position, p, 0x3ee8ff, 6);
    });
    this.release();
    this.game.bus.emit('sfx', 'grab');
    this.game.stats.manipulations++;
  }

  // ---------- 輸入派送 ----------
  onDown(ev) {
    if (!this.game.isPlaying()) return;
    this.buttons.add(ev.button);
    const hit = this.aim(this.mode.aimOptions || {});
    try {
      if (ev.button === 0) this.mode.primary?.(hit, ev);
      else if (ev.button === 2) this.mode.secondary?.(hit, ev);
    } catch (err) {
      console.error(err);
      this.game.bus.emit('toast', { text: '操作失敗：' + err.message, kind: 'warn' });
    }
  }

  onUp(ev) {
    this.buttons.delete(ev.button);
    this.mode.release?.(ev);
  }

  onKey(code) {
    if (!this.game.isPlaying()) return;
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6 }[code];
    if (n !== undefined) {
      this.setMode(this.modes[n].id);
      return;
    }
    const hitFn = () => this.aim(this.mode.aimOptions || {});
    try {
      // 通用快捷鍵
      if (code === 'KeyE') {
        if (this.held.length) this.release();
        else this.grab();
        return;
      }
      if (code === 'KeyQ') return this.throwHeld();
      this.mode.key?.(code, hitFn);
    } catch (err) {
      console.error(err);
    }
  }

  update(dt) {
    this.pruneSelection();
    const input = this.game.input;
    // 滾輪：抓取中＝推拉距離；地形模式＝筆刷半徑；其他＝鏡頭距離
    const w = input.consumeWheel();
    if (w) {
      if (this.held.length) this.holdDist = clamp(this.holdDist - w * 1.2, 2, 40);
      else if (this.mode.wheel) this.mode.wheel(w);
      else this.game.camRig.zoom(w * 0.8);
    }
    if (this.held.length) {
      if (input.down('KeyZ')) this.rotateHeld(this.game.camRig.up, dt * 2);
      if (input.down('KeyX') && this.mode.id === 'object') this.rotateHeld(this.game.camRig.right, dt * 2);
    }
    if (this.mode.id === 'object') {
      if (input.down('KeyV')) this.pushPull(-1, dt);
      if (input.down('KeyB')) this.pushPull(1, dt);
    }
    this.hover = this.aim(this.mode.aimOptions || {});
    this.mode.hold?.(dt, this.hover, this.buttons);
    this.mode.update?.(dt, this.hover);
    // 筆刷／準星指示
    const ring = this.mode.brushRadius?.();
    if (ring && this.hover) {
      this.brushRing.visible = true;
      this.brushRing.position.copy(this.hover.point).addScaledVector(this.hover.normal, 0.15);
      this.brushRing.lookAt(this.brushRing.position.clone().add(this.hover.normal));
      this.brushRing.scale.setScalar(ring);
      this.brushRing.material.color.set(this.mode.color);
    } else this.brushRing.visible = false;
    if (this.hover && this.game.isPlaying()) {
      this.aimDot.visible = true;
      this.aimDot.position.copy(this.hover.point);
      this.aimDot.material.color.set(this.mode.color);
    } else this.aimDot.visible = false;
  }

  fixedUpdate(dt) {
    this.updateHeld(dt);
  }

  reset() {
    this.tx.current = null;
    this.selection = [];
    this.held = [];
    this.setMode('object');
    for (const m of this.modes) m.reset?.();
  }
}
