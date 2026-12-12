import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONFIG, COLORS, clamp } from '../core/config.js';
import { MATERIALS } from './Materials.js';
import { texRepeat } from '../core/Assets.js';

// 每種物質對應的外部貼圖（見 Assets.js 與 README 素材來源）
const MAT_TEX = {
  stone: ['rock', 'rockN'],
  metal: ['tiles', 'tilesN'],
  wood: ['wood', null],
  rubber: [null, 'groundN'],
  ice: ['ice', 'iceN'],
  crystal: [null, 'iceN'],
};

let idCounter = 0;
const geoCache = new Map();

function baseGeometry(shape, size) {
  const key = `${shape}:${size.join(',')}`;
  if (geoCache.has(key)) return geoCache.get(key);
  let g;
  if (shape === 'box') g = new THREE.BoxGeometry(size[0] * 2, size[1] * 2, size[2] * 2);
  else if (shape === 'sphere') g = new THREE.SphereGeometry(size[0], 28, 18);
  else g = new THREE.CylinderGeometry(size[0], size[0], size[1] * 2, 24);
  geoCache.set(key, g);
  return g;
}

function makeShape(shape, size, s) {
  if (shape === 'box') return new CANNON.Box(new CANNON.Vec3(size[0] * s, size[1] * s, size[2] * s));
  if (shape === 'sphere') return new CANNON.Sphere(size[0] * s);
  return new CANNON.Cylinder(size[0] * s, size[0] * s, size[1] * 2 * s, 12);
}

function volume(shape, size, s = 1) {
  if (shape === 'box') return 8 * size[0] * size[1] * size[2] * s ** 3;
  if (shape === 'sphere') return (4 / 3) * Math.PI * (size[0] * s) ** 3;
  return Math.PI * (size[0] * s) ** 2 * size[1] * 2 * s;
}

export function emptyMods() {
  return {
    gravMul: 1,
    zeroG: false,
    float: false,
    bounce: null,
    scaleMul: 1,
    massMul: 1,
    tsMul: 1,
    track: 0,
    ice: false,
    charge: 0,
    volatile: false,
    teleport: null,
    freeze: false,
  };
}

// 受管理的世界物體：同時擁有 three.js 網格與 cannon 剛體。
// 所有操控（重量、彈性、材質、尺寸、時間、能量）都直接改變剛體參數。
export class Entity {
  constructor(opts) {
    this.id = ++idCounter;
    this.kind = opts.kind || 'prop';
    this.name = opts.name || '物體';
    this.shapeType = opts.shape || 'box';
    this.size = opts.size || [0.6, 0.6, 0.6];
    this.tags = new Set(opts.tags || []);
    this.flags = {
      selectable: true,
      movable: true,
      anchored: false,
      breakable: false,
      ruleImmune: false,
      ...(opts.flags || {}),
    };
    this.bodyType = opts.bodyType || 'dynamic'; // dynamic | kinematic | static
    const mat = MATERIALS[opts.material || 'stone'];
    this.props = {
      material: opts.material || 'stone',
      color: opts.color || 'white',
      mass: opts.mass ?? Math.round(volume(this.shapeType, this.size) * mat.density * 100),
      restitution: opts.restitution ?? mat.restitution,
      friction: opts.friction ?? mat.friction,
      scale: opts.scale ?? 1,
      energy: opts.energy ?? 0,
    };
    this.mods = emptyMods();
    this.zoneScale = 1;
    this.frozen = false; // 玩家暫停
    this.timeFrozen = false; // 時間流速趨近 0
    this.rewinding = false;
    this.held = false;
    this.appliedTs = 1;
    this.appliedScale = -1;
    this.savedVel = null;
    this.home = opts.position.clone();
    this.homeQuat = opts.quaternion ? opts.quaternion.clone() : new THREE.Quaternion();
    this.spawned = !!opts.spawned;
    this.lifetime = opts.lifetime ?? Infinity;
    this.inWater = null;
    this.zoneIds = [];
    this.lastTeleport = 0;
    this.selected = false;
    this.userData = opts.userData || {};
  }

  get isDynamic() {
    return this.bodyType === 'dynamic';
  }
  get effectiveScale() {
    return this.props.scale * this.mods.scaleMul * this.zoneScale;
  }
  get effectiveMass() {
    return Math.max(1, this.props.mass * this.mods.massMul);
  }
  get density() {
    return this.effectiveMass / 100 / volume(this.shapeType, this.size, this.effectiveScale);
  }
  get radius() {
    const s = this.effectiveScale;
    if (this.shapeType === 'box') return Math.hypot(...this.size) * s;
    if (this.shapeType === 'sphere') return this.size[0] * s;
    return Math.hypot(this.size[0], this.size[1]) * s;
  }
  get position() {
    return this.body.position;
  }
}

export class ObjectManager {
  constructor(scene, physics, bus) {
    this.scene = scene;
    this.physics = physics;
    this.bus = bus;
    this.entities = [];
    this.byBody = new Map();
    this.byMesh = new Map();
    this.time = 0;
  }

  create(opts) {
    if (this.entities.length >= CONFIG.limits.entities) {
      if (opts.kind === 'fragment') return null;
      this.bus.emit('toast', { text: '世界中的物體已達上限，無法再建立', kind: 'warn' });
      return null;
    }
    if (opts.spawned && this.entities.filter((e) => e.spawned && e.kind === (opts.kind || 'prop')).length >= (opts.kind === 'orb' ? CONFIG.limits.orbs : CONFIG.limits.spawnedProps)) {
      this.bus.emit('toast', { text: '自行生成的物體已達上限，請先移除部分物體', kind: 'warn' });
      return null;
    }
    if (opts.kind === 'fragment') {
      const frags = this.entities.filter((e) => e.kind === 'fragment');
      if (frags.length >= CONFIG.limits.fragments) this.remove(frags[0]);
    }
    const e = new Entity(opts);
    const matDef = MATERIALS[e.props.material];
    // ---- 網格 ----
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: matDef.roughness,
      metalness: matDef.metalness,
      emissive: new THREE.Color(0x000000),
      transparent: e.props.material === 'ice' || e.props.material === 'crystal' || !!opts.transparent,
      opacity: opts.opacity ?? (e.props.material === 'ice' ? 0.8 : e.props.material === 'crystal' ? 0.88 : 1),
    });
    const mesh = opts.mesh || new THREE.Mesh(baseGeometry(e.shapeType, e.size), material);
    if (!opts.mesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    mesh.userData.entity = e;
    mesh.traverse((c) => (c.userData.entity = e));
    e.mesh = mesh;
    e.material = opts.mesh ? null : material;
    this.scene.add(mesh);

    // ---- 剛體 ----
    const body = new CANNON.Body({
      mass: e.isDynamic ? e.effectiveMass : 0,
      type: e.bodyType === 'kinematic' ? CANNON.Body.KINEMATIC : e.bodyType === 'static' ? CANNON.Body.STATIC : CANNON.Body.DYNAMIC,
      material: new CANNON.Material({ friction: e.props.friction, restitution: e.props.restitution }),
      linearDamping: 0.05,
      angularDamping: 0.15,
      collisionFilterGroup: 1,
      collisionFilterMask: -1,
    });
    body.position.set(opts.position.x, opts.position.y, opts.position.z);
    if (opts.quaternion) body.quaternion.set(opts.quaternion.x, opts.quaternion.y, opts.quaternion.z, opts.quaternion.w);
    body.userData = { entity: e };
    e.body = body;
    this.rebuildShape(e);
    this.physics.world.addBody(body);
    this.entities.push(e);
    this.byBody.set(body, e);
    this.applyLook(e);
    this.sync(e);
    body.addEventListener('collide', (ev) => this.bus.emit('entity:collide', { entity: e, event: ev }));
    this.bus.emit('entity:created', e);
    return e;
  }

  rebuildShape(e) {
    const s = clamp(e.effectiveScale, 0.15, 8);
    if (Math.abs(s - e.appliedScale) < 1e-3) return;
    const b = e.body;
    while (b.shapes.length) b.removeShape(b.shapes[0]);
    b.addShape(makeShape(e.shapeType, e.size, s));
    e.appliedScale = s;
    e.mesh.scale.setScalar(s);
    if (e.isDynamic) {
      b.mass = e.effectiveMass;
      b.updateMassProperties();
    }
    b.aabbNeedsUpdate = true;
    b.updateBoundingRadius();
    b.wakeUp();
  }

  /** 把基礎屬性＋規則修正套用到剛體上（真實物理效果）。 */
  applyPhysical(e) {
    const b = e.body;
    const restitution = e.mods.bounce != null ? e.mods.bounce : e.props.restitution;
    const friction = e.mods.ice ? 0 : e.props.friction;
    if (b.material.restitution !== restitution || b.material.friction !== friction) b.wakeUp();
    b.material.restitution = restitution;
    b.material.friction = friction;
    this.rebuildShape(e);
    if (e.isDynamic && Math.abs(b.mass - e.effectiveMass) > 0.01) {
      b.mass = e.effectiveMass;
      b.updateMassProperties();
      b.wakeUp();
    }
  }

  applyTextures(e) {
    const key = e.props.material;
    if (e.texKey === key) return;
    e.texKey = key;
    let [mapKey, nKey] = MAT_TEX[key] || [null, null];
    if (key === 'wood' && e.shapeType === 'box' && Math.max(...e.size) < 1.2) mapKey = 'crate';
    const dim = Math.max(...e.size) * 2;
    const rep = mapKey === 'crate' ? 1 : Math.max(1, Math.round(dim / 2.5));
    e.material.map?.dispose();
    e.material.normalMap?.dispose();
    e.material.map = mapKey ? texRepeat(mapKey, rep) : null;
    e.material.normalMap = nKey ? texRepeat(nKey, rep) : null;
    e.material.needsUpdate = true;
  }

  applyLook(e) {
    if (!e.material) return;
    const matDef = MATERIALS[e.props.material];
    if (!e.userData.noTexture) this.applyTextures(e);
    const c = new THREE.Color(COLORS[e.props.color]?.hex ?? 0xffffff);
    c.lerp(new THREE.Color(matDef.tint), 0.35);
    e.material.color.copy(c);
    e.material.roughness = matDef.roughness;
    e.material.metalness = matDef.metalness;
    const tr = e.props.material === 'ice' || e.props.material === 'crystal';
    e.material.transparent = tr || e.material.opacity < 1;
    if (tr) e.material.opacity = e.props.material === 'ice' ? 0.8 : 0.88;
    else if (!e.userData.keepOpacity) e.material.opacity = 1;
    e.material.needsUpdate = true;
  }

  setProp(e, key, value) {
    e.props[key] = value;
    if (key === 'material') {
      const m = MATERIALS[value];
      e.props.friction = m.friction;
      e.props.restitution = m.restitution;
      e.props.mass = Math.round(volume(e.shapeType, e.size, e.props.scale) * m.density * 100);
    }
    if (key === 'material' || key === 'color') this.applyLook(e);
    this.applyPhysical(e);
    this.bus.emit('entity:changed', e);
  }

  setFrozen(e, frozen) {
    if (!e.isDynamic || e.frozen === frozen) return;
    e.frozen = frozen;
    this.updateMotionType(e);
  }

  /** 依凍結／倒流／抓取狀態切換剛體類型。 */
  updateMotionType(e) {
    if (!e.isDynamic) return;
    const b = e.body;
    const stop = e.frozen || e.timeFrozen || e.rewinding || e.mods.freeze;
    if (stop && b.type !== CANNON.Body.KINEMATIC) {
      e.savedVel = { v: b.velocity.clone(), w: b.angularVelocity.clone() };
      b.type = CANNON.Body.KINEMATIC;
      b.velocity.setZero();
      b.angularVelocity.setZero();
      b.updateSolveMassProperties?.();
    } else if (!stop && b.type !== CANNON.Body.DYNAMIC) {
      b.type = CANNON.Body.DYNAMIC;
      b.mass = e.effectiveMass;
      b.updateMassProperties();
      if (e.savedVel) {
        b.velocity.copy(e.savedVel.v);
        b.angularVelocity.copy(e.savedVel.w);
      }
      e.savedVel = null;
      b.wakeUp();
    }
  }

  isStopped(e) {
    return e.frozen || e.timeFrozen || e.rewinding || e.mods.freeze;
  }

  teleport(e, pos, keepVelocity = false) {
    e.body.position.set(pos.x, pos.y, pos.z);
    if (!keepVelocity) {
      e.body.velocity.setZero();
      e.body.angularVelocity.setZero();
    }
    e.body.aabbNeedsUpdate = true;
    e.lastTeleport = this.time;
    this.sync(e);
  }

  remove(e) {
    const i = this.entities.indexOf(e);
    if (i < 0) return;
    this.entities.splice(i, 1);
    this.physics.world.removeBody(e.body);
    this.physics.wakeNear?.(e.body.position, 6);
    this.scene.remove(e.mesh);
    if (e.material) e.material.dispose();
    this.byBody.delete(e.body);
    e.removed = true;
    this.bus.emit('entity:removed', e);
  }

  sync(e) {
    e.mesh.position.set(e.body.position.x, e.body.position.y, e.body.position.z);
    e.mesh.quaternion.set(e.body.quaternion.x, e.body.quaternion.y, e.body.quaternion.z, e.body.quaternion.w);
  }

  updateVisuals(dt) {
    this.time += dt;
    for (const e of this.entities) {
      this.sync(e);
      if (e.material) {
        // 能量越高越亮；被凍結的物體呈現冷色光暈
        const glow = clamp(e.props.energy / 100, 0, 1.5);
        if (this.isStopped(e) && !e.rewinding) e.material.emissive.setRGB(0.25, 0.45, 0.8);
        else if (e.rewinding) e.material.emissive.setRGB(0.6, 0.3, 0.9);
        else if (glow > 0.01) e.material.emissive.setRGB(0.7 * glow, 0.4 * glow, 1.0 * glow);
        else if (e.userData.baseEmissive) e.material.emissive.setHex(e.userData.baseEmissive);
        else e.material.emissive.setRGB(0, 0, 0);
        if (e.selected) e.material.emissive.lerp(new THREE.Color(0x40e0ff), 0.45 + 0.15 * Math.sin(this.time * 6));
      }
    }
  }

  /** 生命週期與掉出世界處理，避免物體無限累積。 */
  cleanup(onLost) {
    for (const e of [...this.entities]) {
      if (e.lifetime !== Infinity) {
        e.lifetime -= CONFIG.physics.fixedStep * 30;
        if (e.lifetime <= 0) {
          this.remove(e);
          continue;
        }
      }
      const p = e.body.position;
      if (p.y < CONFIG.physics.killY || Math.abs(p.x) > 150 || Math.abs(p.z) > 150 || p.y > 220 || !Number.isFinite(p.x)) onLost(e);
    }
  }

  find(pred) {
    return this.entities.filter(pred);
  }
}

export { volume };
