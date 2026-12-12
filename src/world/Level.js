import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { clamp, lerp } from '../core/config.js';
import { ASSETS, cloneModel } from '../core/Assets.js';

const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const AREAS = {
  cliff: { name: '重力懸崖', center: new THREE.Vector3(0, 0, -78) },
  vault: { name: '能量金庫', center: new THREE.Vector3(76, 0, 0) },
  bridge: { name: '斷裂之橋', center: new THREE.Vector3(0, 0, 70) },
  chamber: { name: '封閉密室', center: new THREE.Vector3(-76, 0, 0) },
  altar: { name: '天秤祭壇', center: new THREE.Vector3(42, 0, 62) },
};

const ISLAND = new THREE.Vector3(0, 0, 85);
const LAKE = new THREE.Vector3(62, 0, 40);

/** 地形高度函式：中央平原、外圍環山、斷崖深淵、湖泊。 */
export function heightFn(x, z) {
  const r = Math.hypot(x, z);
  let h = Math.sin(x * 0.05) * 1.2 + Math.cos(z * 0.045) * 1.2 + Math.sin((x + z) * 0.11) * 0.5 + Math.sin(x * 0.17 - z * 0.13) * 0.35;
  h *= smooth(16, 34, r);
  h += smooth(92, 118, r) * 26;
  // 橋頭整平，讓橋面與地面同高
  const db = Math.hypot(x, z - 50);
  h = lerp(h, 0.1, 1 - smooth(6, 10, db));
  // 斷橋區：環形深淵包圍浮島
  const di = Math.hypot(x - ISLAND.x, z - ISLAND.z);
  if (di < 12) h = lerp(h, 0.3, smooth(12, 9, di));
  const w = smooth(11, 13, di) * (1 - smooth(25, 27.5, di));
  h = lerp(h, -36, w);
  // 湖泊
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  h = lerp(h, -7, 1 - smooth(8, 15, dl));
  // 各區域地面整平
  for (const k of ['cliff', 'vault', 'chamber', 'altar']) {
    const c = AREAS[k].center;
    const d = Math.hypot(x - c.x, z - c.z);
    h = lerp(h, 0, 1 - smooth(10, 18, d));
  }
  return h;
}

function makeLabel(text, color = '#8fe9ff', scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(8 * scale, 2 * scale, 1);
  sprite.renderOrder = 10;
  sprite.setText = (t, c = color) => {
    ctx.clearRect(0, 0, 512, 128);
    ctx.font = '600 44px "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = c;
    ctx.shadowBlur = 18;
    ctx.fillStyle = c;
    ctx.fillText(t, 256, 64);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.85;
    ctx.fillText(t, 256, 64);
    ctx.globalAlpha = 1;
    tex.needsUpdate = true;
  };
  sprite.setText(text);
  return sprite;
}

// 關卡：建立世界、五個碎片試煉、能源塔與自由實驗用的物體。
export class Level {
  constructor(game) {
    this.game = game;
    this.labels = [];
    this.bridge = [];
    this.bridgeCollapsing = false;
    this.cage = [];
    this.cageOpen = false;
    this.gateOpen = false;
    this.plateMass = 0;
    this.towerActivating = false;
    this.time = 0;
  }

  ground(x, z) {
    return this.game.terrain.heightAt(x, z);
  }

  structure(opts) {
    return this.game.objects.create({
      kind: 'structure',
      bodyType: 'static',
      material: 'stone',
      color: 'white',
      ...opts,
      flags: { selectable: false, movable: false, anchored: true, ruleImmune: true, ...(opts.flags || {}) },
    });
  }

  prop(opts) {
    return this.game.objects.create({ kind: 'prop', ...opts });
  }

  label(text, pos, color, scale) {
    const s = makeLabel(text, color, scale);
    s.position.copy(pos);
    this.game.scene.add(s);
    this.labels.push(s);
    return s;
  }

  build() {
    this.buildWater();
    this.buildTower();
    this.buildCliff();
    this.buildVault();
    this.buildBridge();
    this.buildChamber();
    this.buildAltar();
    this.buildSandbox();
    this.buildDebris();
    this.buildDecor();
  }

  /** 放置一個 Kenney 模型（CC0），縮放到指定高度，並加上簡單的靜態碰撞體。 */
  placeModel(name, x, z, height, rotY = 0, collider = 0.5, yOff = 0) {
    const m = cloneModel(name);
    if (!m) return null;
    const box = new THREE.Box3().setFromObject(m);
    const s = height / Math.max(0.01, box.max.y - box.min.y);
    m.scale.setScalar(s);
    const y = this.ground(x, z) + yOff;
    m.position.set(x, y - box.min.y * s, z);
    m.rotation.y = rotY;
    this.game.scene.add(m);
    if (collider > 0) {
      const w = ((box.max.x - box.min.x) * s) / 2;
      const d = ((box.max.z - box.min.z) * s) / 2;
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });
      body.addShape(new CANNON.Box(new CANNON.Vec3(Math.max(0.2, w * collider), height / 2, Math.max(0.2, d * collider))));
      body.position.set(x, y + height / 2, z);
      body.quaternion.setFromEuler(0, rotY, 0);
      this.game.physics.world.addBody(body);
    }
    return m;
  }

  buildDecor() {
    if (!Object.keys(ASSETS.models).length) return;
    // 中央廣場外圈的遺跡石柱（避開通往各試煉區的道路）
    const roads = [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.atan2(62, 42)];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      const nearRoad = roads.some((r) => Math.abs(Math.atan2(Math.sin(a - r), Math.cos(a - r))) < 0.22);
      if (nearRoad) continue;
      const r = 27 + (i % 3) * 1.5;
      this.placeModel(i % 3 === 1 ? 'column-damaged' : 'column', Math.cos(a) * r, Math.sin(a) * r, i % 3 === 1 ? 4.2 : 6.5, a, 0.7);
    }
    // 各試煉入口的雕像與旗幟
    for (const k of ['cliff', 'vault', 'bridge', 'chamber']) {
      const c = AREAS[k].center;
      const dir = new THREE.Vector3(c.x, 0, c.z).normalize();
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const base = dir.clone().multiplyScalar(k === 'bridge' ? 34 : 44);
      const rot = Math.atan2(-dir.x, -dir.z);
      for (const sgn of [-1, 1]) {
        const p = base.clone().addScaledVector(side, sgn * 5.5);
        this.placeModel('statue', p.x, p.z, 4.5, rot, 0.6);
        const b = base.clone().addScaledVector(side, sgn * 8).addScaledVector(dir, 1.5);
        this.placeModel('banner', b.x, b.z, 5, rot, 0.3);
      }
    }
    // 湖邊與外圍的樹
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const x = LAKE.x + Math.cos(a) * 17;
      const z = LAKE.z + Math.sin(a) * 17;
      if (Math.hypot(x - 42, z - 62) < 12) continue;
      this.placeModel('tree', x, z, 5 + (i % 3), a, 0.25);
    }
    for (const [x, z] of [[-40, 30], [-52, -36], [36, -44], [-30, 58], [58, -30], [-60, 12]]) this.placeModel('tree', x, z, 6, x * 0.1, 0.25);
    // 祭壇旁的獎盃與天秤遺跡
    this.placeModel('trophy', AREAS.altar.center.x - 6, AREAS.altar.center.z + 6, 1.6, 0.6, 0.6);
    // 密室前的城牆與拱門
    const ch = AREAS.chamber.center;
    this.placeModel('wall-gate', ch.x + 16, ch.z - 9, 4.5, Math.PI / 2, 0.9);
    this.placeModel('wall', ch.x + 16, ch.z + 9, 4.5, Math.PI / 2, 0.9);
  }

  // ---------- 水 ----------
  buildWater() {
    const level = -1.2;
    const radius = 14.5;
    const mat = new THREE.MeshStandardMaterial({ color: 0x1d6fa8, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.72, emissive: 0x0a2a44 });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(LAKE.x, level, LAKE.z);
    mesh.receiveShadow = true;
    this.game.scene.add(mesh);
    this.waterMesh = mesh;
    this.game.physics.waters.push({ center: LAKE.clone(), radius, level });
    this.label('沉默之湖', new THREE.Vector3(LAKE.x, 4, LAKE.z), '#7fc8ff', 0.8);
  }

  // ---------- 能源塔 ----------
  buildTower() {
    const g = this.game;
    const base = this.structure({ shape: 'cylinder', size: [4.5, 1], position: new THREE.Vector3(0, 0.6, 0), material: 'metal', color: 'white', name: '能源塔基座' });
    base.userData.baseEmissive = 0x0c1830;
    const col = this.structure({ shape: 'cylinder', size: [1.6, 9], position: new THREE.Vector3(0, 10.5, 0), material: 'metal', color: 'white', name: '能源塔' });
    col.userData.baseEmissive = 0x1a0a33;
    const top = this.structure({ shape: 'cylinder', size: [3, 0.4], position: new THREE.Vector3(0, 19.6, 0), material: 'metal', color: 'white', name: '能源塔頂' });
    top.userData.baseEmissive = 0x0c1830;
    // 能量導管：沿著塔身的發光環
    this.towerRings = [];
    for (let i = 0; i < 6; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.07, 8, 40), new THREE.MeshBasicMaterial({ color: 0x7a3fd0 }));
      r.rotation.x = Math.PI / 2;
      r.position.y = 3.5 + i * 2.8;
      g.scene.add(r);
      this.towerRings.push(r);
    }
    // 活化圈
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.2, 6.8, 64), new THREE.MeshBasicMaterial({ color: 0x3ee8ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.15;
    g.scene.add(ring);
    this.towerRing = ring;
    // 能量核心（破損狀態）
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), new THREE.MeshStandardMaterial({ color: 0x220a33, emissive: 0x7a3fd0, emissiveIntensity: 0.6, flatShading: true }));
    core.position.set(0, 23, 0);
    g.scene.add(core);
    this.towerCore = core;
    // 5 個插槽
    this.sockets = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshStandardMaterial({ color: 0x333844, emissive: 0x000000, metalness: 0.6, roughness: 0.3 }));
      m.position.set(Math.cos(a) * 2.6, 20.4, Math.sin(a) * 2.6);
      g.scene.add(m);
      this.sockets.push(m);
    }
    // 環繞的破碎塔片
    this.towerPieces = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.5 + Math.random() * 0.6), new THREE.MeshStandardMaterial({ color: 0x8b93a8, metalness: 0.7, roughness: 0.3, flatShading: true }));
      m.userData = { a: Math.random() * Math.PI * 2, r: 4 + Math.random() * 4, y: 8 + Math.random() * 16, s: 0.2 + Math.random() * 0.4 };
      g.scene.add(m);
      this.towerPieces.push(m);
    }
    // 天空光束（修復後點亮）
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.6, 400, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.y = 220;
    g.scene.add(beam);
    this.towerBeam = beam;
    this.label('能源塔', new THREE.Vector3(0, 27, 0), '#9ff3ff', 1.2);
    g.on('shard:collected', () => this.updateSockets());
  }

  updateSockets() {
    const n = this.game.quest.collectedCount;
    this.sockets.forEach((m, i) => {
      const on = i < n;
      m.material.emissive.setHex(on ? 0xffd35a : 0x000000);
      m.material.emissiveIntensity = on ? 2 : 0;
    });
  }

  startTowerActivation() {
    this.towerActivating = true;
    this.activationT = 0;
  }

  // ---------- 碎片 ----------
  makeShard(id, name, area, hint, pos, color) {
    const group = new THREE.Group();
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8, metalness: 0.3, roughness: 0.15 }));
    gem.scale.y = 1.5;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.04, 8, 40), new THREE.MeshBasicMaterial({ color }));
    halo.rotation.x = Math.PI / 2;
    group.add(gem, halo);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
    pillar.position.y = 30;
    group.add(pillar);
    const e = this.game.objects.create({
      kind: 'shard',
      name: `現實碎片「${name}」`,
      shape: 'sphere',
      size: [0.6],
      bodyType: 'kinematic',
      position: pos,
      mesh: group,
      flags: { selectable: true, movable: false, anchored: false, ruleImmune: true },
      userData: { anchor: pos.clone() },
    });
    e.body.collisionResponse = false;
    this.game.quest.registerShard({ id, name, area, hint, entity: e, color });
    return e;
  }

  // ---------- 1. 重力懸崖 ----------
  buildCliff() {
    const c = AREAS.cliff.center;
    this.structure({ shape: 'box', size: [7, 12, 7], position: new THREE.Vector3(c.x, 11.5, c.z), material: 'stone', color: 'white', name: '重力懸崖' });
    // 懸崖上的碎片
    this.makeShard(1, '重力之心', '北方・重力懸崖', '24 公尺高的垂直懸崖。試著用重力操控對牆面點擊，讓重力指向牆壁，沿牆走上去；也可以抬升地形或建立升力場。', new THREE.Vector3(c.x, 25.5, c.z), 0x6fb4ff);
    this.label('重力懸崖', new THREE.Vector3(c.x, 30, c.z + 2), '#6fb4ff');
  }

  // ---------- 2. 能量金庫 ----------
  buildVault() {
    const g = this.game;
    const c = AREAS.vault.center;
    const wallOpts = { material: 'metal', color: 'white', name: '金庫牆' };
    // 牆面（西側留門）
    this.structure({ ...wallOpts, shape: 'box', size: [6, 3.5, 0.4], position: new THREE.Vector3(c.x, 3.5, c.z - 6) });
    this.structure({ ...wallOpts, shape: 'box', size: [6, 3.5, 0.4], position: new THREE.Vector3(c.x, 3.5, c.z + 6) });
    this.structure({ ...wallOpts, shape: 'box', size: [0.4, 3.5, 6], position: new THREE.Vector3(c.x + 6, 3.5, c.z) });
    this.structure({ ...wallOpts, shape: 'box', size: [0.4, 3.5, 2.2], position: new THREE.Vector3(c.x - 6, 3.5, c.z - 3.8) });
    this.structure({ ...wallOpts, shape: 'box', size: [0.4, 3.5, 2.2], position: new THREE.Vector3(c.x - 6, 3.5, c.z + 3.8) });
    this.structure({ ...wallOpts, shape: 'box', size: [6.4, 0.4, 6.4], position: new THREE.Vector3(c.x, 7.2, c.z), name: '金庫頂' });
    // 能量閘門
    this.gate = this.game.objects.create({
      kind: 'structure',
      bodyType: 'kinematic',
      shape: 'box',
      size: [0.35, 3.4, 1.65],
      position: new THREE.Vector3(c.x - 6, 3.4, c.z),
      material: 'metal',
      color: 'purple',
      name: '能量閘門（需要兩座接收塔充能）',
      flags: { selectable: true, movable: false, anchored: true, ruleImmune: true },
    });
    this.gate.userData.baseEmissive = 0x40206a;
    // 兩座能量接收塔
    this.pylons = [];
    for (const dz of [-9, 9]) {
      const pos = new THREE.Vector3(c.x - 12, 0, c.z + dz);
      pos.y = this.ground(pos.x, pos.z);
      const col = this.structure({ shape: 'cylinder', size: [0.7, 2.5], position: pos.clone().setY(pos.y + 2.5), material: 'metal', color: 'white', name: '能量接收塔' });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.12, 10, 40), new THREE.MeshStandardMaterial({ color: 0x222233, emissive: 0x3ee8ff, emissiveIntensity: 0.1 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.copy(pos).setY(pos.y + 5.4);
      g.scene.add(ring);
      const label = this.label('0 / 100', pos.clone().setY(pos.y + 7.2), '#3ee8ff', 0.6);
      const receptor = g.energy.addReceptor({
        name: `接收塔 ${dz < 0 ? 'A' : 'B'}`,
        pos: pos.clone().setY(pos.y + 4),
        update: (dt) => {
          const f = receptor.energy / receptor.capacity;
          ring.material.emissiveIntensity = 0.15 + f * 2.5;
          ring.rotation.z += dt * (0.5 + f * 4);
          const txt = receptor.charged ? '已充能' : `${Math.floor(receptor.energy)} / ${receptor.capacity}`;
          if (label.lastText !== txt) {
            label.setText(txt, receptor.charged ? '#7dff7a' : '#3ee8ff');
            label.lastText = txt;
          }
        },
        onCharged: () => this.checkGate(),
      });
      col.mesh.userData.receptor = receptor;
      receptor.ringMesh = ring;
      ring.userData.receptor = receptor;
      this.pylons.push(receptor);
    }
    // 能量水晶（帶能量、可連鎖放電）
    // 水晶圍繞兩座接收塔分布，彼此距離在放電半徑內，可以形成連鎖
    const crystalSpots = [
      [-15, -7], [-15, -11.5], [-9.5, -12], [-18, -4],
      [-15, 7], [-15, 11.5], [-9.5, 12], [-18, 4],
      [-20, 0],
    ];
    for (const [dx, dz] of crystalSpots) {
      const p = new THREE.Vector3(c.x + dx, 0, c.z + dz);
      p.y = this.ground(p.x, p.z) + 1;
      this.prop({ name: '能量水晶', shape: 'box', size: [0.4, 0.8, 0.4], material: 'crystal', color: 'purple', position: p, energy: 40, tags: ['crystal'] });
    }
    this.makeShard(2, '能量之心', '東方・能量金庫', '閘門需要兩座接收塔都充滿 100 能量。對能量水晶發射脈衝引發連鎖放電，或把能量直接注入接收塔（能量模式 X 鍵）。', new THREE.Vector3(c.x + 2, 1.6, c.z), 0xd59bff);
    this.label('能量金庫', new THREE.Vector3(c.x, 11, c.z), '#d59bff');
  }

  checkGate() {
    if (this.gateOpen || !this.pylons.every((p) => p.charged)) return;
    this.gateOpen = true;
    this.gateT = 0;
    this.game.bus.emit('toast', { text: '能量閘門開啟！', kind: 'good' });
    this.game.bus.emit('sfx', 'unlock');
  }

  // ---------- 3. 斷裂之橋 ----------
  buildBridge() {
    const zStart = 57;
    const zEnd = 75;
    const n = 9;
    const seg = (zEnd - zStart) / n;
    for (let i = 0; i < n; i++) {
      const z = zStart + seg * (i + 0.5);
      const plank = this.prop({
        name: '不穩定的木板',
        shape: 'box',
        size: [1.6, 0.2, seg / 2 - 0.05],
        material: 'wood',
        color: 'yellow',
        position: new THREE.Vector3(0, -0.1, z),
        mass: 60,
        tags: ['plank'],
      });
      plank.frozen = true;
      plank.userData.puzzleHold = true;
      plank.userData.index = i;
      this.game.objects.updateMotionType(plank);
      this.bridge.push(plank);
    }
    // 橋柱
    for (const z of [zStart - 0.5, zEnd + 0.5]) {
      for (const x of [-1.9, 1.9]) this.structure({ shape: 'cylinder', size: [0.25, 1.2], position: new THREE.Vector3(x, 0.8, z), material: 'wood', color: 'yellow', name: '橋柱' });
    }
    const pedestal = this.structure({ shape: 'cylinder', size: [1.2, 0.5], position: new THREE.Vector3(ISLAND.x, 0.6, ISLAND.z + 3), material: 'stone', color: 'white', name: '石台' });
    pedestal.userData.baseEmissive = 0;
    this.makeShard(3, '時間之心', '南方・斷裂之橋', '木板一被踩上就會從遠端開始崩塌。先用時間操控「暫停」木板讓它們固定，或讓它們掉落後用倒流（按住 R）拉回來再暫停。', new THREE.Vector3(ISLAND.x, 2.0, ISLAND.z + 3), 0xffd35a);
    this.label('斷裂之橋', new THREE.Vector3(0, 6, 54), '#ffd35a');
  }

  // ---------- 4. 封閉密室 ----------
  buildChamber() {
    const c = AREAS.chamber.center;
    const w = { material: 'stone', color: 'white', name: '相位錨定牆' };
    this.structure({ ...w, shape: 'box', size: [4.5, 3, 0.4], position: new THREE.Vector3(c.x, 3, c.z - 4.5) });
    this.structure({ ...w, shape: 'box', size: [4.5, 3, 0.4], position: new THREE.Vector3(c.x, 3, c.z + 4.5) });
    this.structure({ ...w, shape: 'box', size: [0.4, 3, 4.5], position: new THREE.Vector3(c.x - 4.5, 3, c.z) });
    this.structure({ ...w, shape: 'box', size: [4.9, 0.4, 4.9], position: new THREE.Vector3(c.x, 6.2, c.z), name: '密室頂' });
    // 相位玻璃（傳送門可以投射穿過）
    const glass = this.structure({
      shape: 'box',
      size: [0.3, 3, 4.5],
      position: new THREE.Vector3(c.x + 4.5, 3, c.z),
      material: 'ice',
      color: 'blue',
      name: '相位玻璃（傳送門可穿透投射）',
      opacity: 0.35,
      transparent: true,
      tags: ['phaseglass'],
    });
    glass.userData.keepOpacity = true;
    glass.material.opacity = 0.3;
    glass.mesh.castShadow = false;
    this.makeShard(4, '空間之心', '西方・封閉密室', '密室沒有入口。透過相位玻璃把一扇傳送門放在密室地板上，另一扇放在外面；或用「移動空間區域」把碎片搬出來。', new THREE.Vector3(c.x - 1, 1.6, c.z), 0x7dff7a);
    this.label('封閉密室', new THREE.Vector3(c.x, 10, c.z), '#7dff7a');
  }

  // ---------- 5. 天秤祭壇 ----------
  buildAltar() {
    const g = this.game;
    const c = AREAS.altar.center;
    const platePos = new THREE.Vector3(c.x - 5, this.ground(c.x - 5, c.z) + 0.15, c.z);
    this.plate = this.structure({ shape: 'box', size: [1.8, 0.15, 1.8], position: platePos, material: 'metal', color: 'yellow', name: '壓力板（需要 1200 kg）' });
    this.plate.userData.baseEmissive = 0x332200;
    this.plateLabel = this.label('0 / 1200 kg', platePos.clone().setY(platePos.y + 3.5), '#ffd35a', 0.7);
    this.plateRequired = 1200;
    // 籠子
    const cagePos = new THREE.Vector3(c.x + 5, this.ground(c.x + 5, c.z), c.z + 3);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const bar = this.game.objects.create({
        kind: 'structure',
        bodyType: 'kinematic',
        shape: 'cylinder',
        size: [0.1, 1.8],
        position: new THREE.Vector3(cagePos.x + Math.cos(a) * 1.5, cagePos.y + 1.8, cagePos.z + Math.sin(a) * 1.5),
        material: 'metal',
        color: 'yellow',
        name: '祭壇封印柵欄',
        flags: { selectable: false, movable: false, anchored: true, ruleImmune: true },
      });
      this.cage.push(bar);
    }
    const cap = this.game.objects.create({
      kind: 'structure',
      bodyType: 'kinematic',
      shape: 'cylinder',
      size: [1.7, 0.12],
      position: new THREE.Vector3(cagePos.x, cagePos.y + 3.7, cagePos.z),
      material: 'metal',
      color: 'yellow',
      name: '祭壇封印頂',
      flags: { selectable: false, movable: false, anchored: true, ruleImmune: true },
    });
    this.cage.push(cap);
    this.makeShard(5, '規則之心', '東南・天秤祭壇', '壓力板需要 1200 kg。四個木箱不夠重：改變物體重量、建立「木材重量 ×5」之類的規則，或從湖底撈出沉重的石球。', cagePos.clone().setY(cagePos.y + 1.6), 0xff7a9c);
    // 木箱
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Vector3(c.x - 10 + (i % 2) * 2, 0, c.z - 6 + Math.floor(i / 2) * 2);
      p.y = this.ground(p.x, p.z) + 1;
      this.prop({ name: '木箱', shape: 'box', size: [0.6, 0.6, 0.6], material: 'wood', color: 'yellow', position: p, tags: ['crate'] });
    }
    // 湖底的石球
    const ball = new THREE.Vector3(LAKE.x - 3, this.ground(LAKE.x - 3, LAKE.z) + 1.2, LAKE.z + 2);
    this.prop({ name: '沉重石球', shape: 'sphere', size: [0.9], material: 'stone', color: 'white', position: ball });
    this.label('天秤祭壇', new THREE.Vector3(c.x, 8, c.z), '#ff7a9c');
  }

  plateLoad() {
    const p = this.plate.body.position;
    let m = 0;
    for (const e of this.game.objects.entities) {
      if (!e.isDynamic) continue;
      const b = e.body.position;
      if (Math.abs(b.x - p.x) < 2.2 && Math.abs(b.z - p.z) < 2.2 && b.y > p.y - 0.2 && b.y < p.y + 5) m += e.effectiveMass;
    }
    return m;
  }

  // ---------- 自由實驗區 ----------
  buildSandbox() {
    const items = [
      ['藍色方塊', 'box', [0.5, 0.5, 0.5], 'wood', 'blue', [-12, 10]],
      ['藍色方塊', 'box', [0.5, 0.5, 0.5], 'wood', 'blue', [-14, 12]],
      ['藍色球體', 'sphere', [0.6], 'rubber', 'blue', [-10, 14]],
      ['紅色彈力球', 'sphere', [0.55], 'rubber', 'red', [12, 10]],
      ['紅色彈力球', 'sphere', [0.55], 'rubber', 'red', [14, 13]],
      ['綠色金屬桶', 'cylinder', [0.5, 0.7], 'metal', 'green', [10, -12]],
      ['綠色金屬桶', 'cylinder', [0.5, 0.7], 'metal', 'green', [12, -10]],
      ['白色石塊', 'box', [0.8, 0.5, 0.8], 'stone', 'white', [-12, -10]],
      ['冰塊', 'box', [0.6, 0.6, 0.6], 'ice', 'blue', [-15, -13]],
      ['紫色水晶', 'box', [0.35, 0.7, 0.35], 'crystal', 'purple', [16, 0]],
      ['紫色水晶', 'box', [0.35, 0.7, 0.35], 'crystal', 'purple', [17, 2]],
      ['紫色水晶', 'box', [0.35, 0.7, 0.35], 'crystal', 'purple', [17, -2]],
    ];
    for (const [name, shape, size, mat, color, [x, z]] of items) {
      const p = new THREE.Vector3(x, this.ground(x, z) + 1.5, z);
      this.prop({ name, shape, size, material: mat, color, position: p, energy: mat === 'crystal' ? 30 : 0 });
    }
    // 可移動的浮空平台（可操控的地形結構）
    const platforms = [
      [-8, 3, -20],
      [8, 5, -24],
      [0, 2, 40],
    ];
    platforms.forEach(([x, y, z], i) => {
      const e = this.game.objects.create({
        kind: 'platform',
        bodyType: 'kinematic',
        shape: 'box',
        size: [2, 0.3, 2],
        position: new THREE.Vector3(x, this.ground(x, z) + y, z),
        material: 'metal',
        color: 'blue',
        name: `浮空平台 ${i + 1}`,
        flags: { selectable: true, movable: true, anchored: false, ruleImmune: true },
      });
      e.userData.baseEmissive = 0x0a2244;
    });
    // 可破壞的遺跡牆
    for (const [x, z, ry] of [
      [-22, -28, 0.4],
      [-26, -22, 1.2],
      [24, 26, -0.5],
      [28, -30, 0.9],
    ]) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      this.structure({
        shape: 'box',
        size: [3, 2, 0.4],
        position: new THREE.Vector3(x, this.ground(x, z) + 1.9, z),
        quaternion: q,
        material: 'stone',
        color: 'white',
        name: '遺跡牆（可破壞）',
        flags: { breakable: true, selectable: true },
      });
    }
  }

  buildDebris() {
    // 漂浮在空中的崩壞碎石（純裝飾，使用 InstancedMesh 降低繪製成本）
    const count = 120;
    const geo = new THREE.IcosahedronGeometry(1, ASSETS.textures.rock ? 1 : 0);
    const rock = ASSETS.textures.rock;
    const mat = new THREE.MeshStandardMaterial({ color: rock ? 0x8a8fa0 : 0x5a6378, roughness: 0.9, flatShading: !rock, map: rock || null, normalMap: ASSETS.textures.rockN || null });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    this.debris = [];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 40 + Math.random() * 110;
      const d = { x: Math.cos(a) * r, z: Math.sin(a) * r, y: 35 + Math.random() * 60, s: 0.5 + Math.random() * 3, rot: Math.random() * 6, sp: (Math.random() - 0.5) * 0.4 };
      this.debris.push(d);
      m.compose(new THREE.Vector3(d.x, d.y, d.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(d.rot, d.rot * 0.7, 0)), new THREE.Vector3(d.s, d.s * 0.7, d.s));
      inst.setMatrixAt(i, m);
    }
    this.game.scene.add(inst);
    this.debrisMesh = inst;
  }

  // ---------- 每幀更新 ----------
  update(dt) {
    const g = this.game;
    this.time += dt;
    // 能源塔動畫
    this.towerCore.rotation.y += dt * 0.6;
    this.towerCore.rotation.x += dt * 0.25;
    const assembled = this.towerActivating ? clamp(this.activationT / 4, 0, 1) : 0;
    this.towerPieces.forEach((m, i) => {
      const d = m.userData;
      d.a += dt * d.s;
      const r = lerp(d.r, 1.8, assembled);
      const y = lerp(d.y, 12 + (i / this.towerPieces.length) * 8, assembled);
      m.position.set(Math.cos(d.a) * r, y + Math.sin(this.time + i) * 0.4 * (1 - assembled), Math.sin(d.a) * r);
      m.rotation.x += dt * 0.5;
    });
    const lit = g.quest.collectedCount;
    this.towerRings.forEach((r, i) => {
      const on = this.towerActivating || i < Math.round((lit / 5) * 6);
      r.material.color.setHex(on ? 0x9ff3ff : 0x5a2fa0);
      r.position.y = 3.5 + i * 2.8 + Math.sin(this.time * 2 + i) * 0.15;
    });
    this.towerRing.material.opacity = g.quest.state === 'return' ? 0.5 + 0.4 * Math.sin(this.time * 5) : 0.35;
    if (this.towerActivating) {
      this.activationT += dt;
      const t = clamp(this.activationT / 4, 0, 1);
      this.towerCore.material.emissive.setHex(0x9ff3ff);
      this.towerCore.material.emissiveIntensity = 0.6 + t * 4;
      this.towerBeam.material.opacity = t * 0.55;
      this.sockets.forEach((s) => (s.material.emissiveIntensity = 2 + t * 3));
      if (Math.random() < 0.3) g.effects.burst(new THREE.Vector3(0, 23, 0), 0x9ff3ff, 12, 10, 1.2, 0.7);
    }

    // 斷橋：踩上任一塊仍被「支撐」的木板，就從遠端開始崩塌
    const ground = g.player.groundBody;
    const stepped = this.bridge.find((p) => p.body === ground);
    if (stepped && !this.bridgeCollapsing && this.bridge.some((p) => p.userData.puzzleHold)) {
      this.bridgeCollapsing = true;
      this.collapseT = 0;
      g.bus.emit('toast', { text: '橋開始崩塌了！', kind: 'warn' });
      g.camRig.shake = 0.5;
    }
    if (this.bridgeCollapsing) {
      this.collapseT += dt;
      const order = [...this.bridge].reverse();
      order.forEach((p, k) => {
        if (p.userData.puzzleHold && this.collapseT > 0.25 + k * 0.14) {
          p.userData.puzzleHold = false;
          g.objects.setFrozen(p, false);
          p.body.angularVelocity.set((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2);
        }
      });
      if (!this.bridge.some((p) => p.userData.puzzleHold)) this.bridgeCollapsing = false;
    }

    // 金庫閘門開啟
    if (this.gateOpen && this.gateT < 2.2) {
      this.gateT += dt;
      this.gate.body.velocity.set(0, this.gateT < 2.2 ? 3.2 : 0, 0);
      if (this.gateT >= 2.2) this.gate.body.velocity.set(0, 0, 0);
    }

    // 壓力板
    if (!this.cageOpen) {
      this.plateMass = this.plateLoad();
      const txt = `${Math.round(this.plateMass)} / ${this.plateRequired} kg`;
      if (this.plateLabel.lastText !== txt) {
        this.plateLabel.setText(txt, this.plateMass >= this.plateRequired ? '#7dff7a' : '#ffd35a');
        this.plateLabel.lastText = txt;
      }
      if (this.plateMass >= this.plateRequired) {
        this.cageOpen = true;
        this.cageT = 0;
        this.plateLabel.setText('封印解除', '#7dff7a');
        g.bus.emit('toast', { text: '天秤平衡，祭壇封印解除！', kind: 'good' });
        g.bus.emit('sfx', 'unlock');
      }
    } else if (this.cageT < 2.5) {
      this.cageT += dt;
      for (const b of this.cage) b.body.velocity.set(0, this.cageT < 2.5 ? -2 : 0, 0);
      if (this.cageT >= 2.5) for (const b of [...this.cage]) g.objects.remove(b);
    }

    // 漂浮碎石緩慢旋轉
    if (this.debrisMesh && g.renderQuality > 0) {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      for (let i = 0; i < this.debris.length; i++) {
        const d = this.debris[i];
        d.rot += d.sp * dt;
        e.set(d.rot, d.rot * 0.7, 0);
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(d.x, d.y + Math.sin(this.time * 0.3 + i) * 0.6, d.z), q, new THREE.Vector3(d.s, d.s * 0.7, d.s));
        this.debrisMesh.setMatrixAt(i, m);
      }
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
