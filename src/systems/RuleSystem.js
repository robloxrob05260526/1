import * as THREE from 'three';
import { CONFIG, COLORS } from '../core/config.js';
import { MATERIALS } from '../objects/Materials.js';
import { emptyMods } from '../objects/ObjectManager.js';
import { ZONE_TYPES } from '../world/Zones.js';

const colorOpts = Object.entries(COLORS).map(([k, v]) => ({ value: k, label: v.name }));
const matOpts = Object.entries(MATERIALS).map(([k, v]) => ({ value: k, label: v.name }));

// 條件定義：每個條件都是對物體的真實判斷。
export const CONDITIONS = {
  all: { label: '所有物體', test: () => true },
  color: { label: '顏色為', options: colorOpts, test: (e, v) => e.props.color === v },
  material: { label: '材質為', options: matOpts, test: (e, v) => e.props.material === v },
  shape: {
    label: '形狀為',
    options: [
      { value: 'box', label: '方塊' },
      { value: 'sphere', label: '球體' },
      { value: 'cylinder', label: '圓柱' },
    ],
    test: (e, v) => e.shapeType === v,
  },
  inZone: {
    label: '位於操控區域內',
    options: [{ value: 'any', label: '任何區域' }, ...Object.entries(ZONE_TYPES).map(([k, v]) => ({ value: k, label: v.name }))],
    test: (e, v, ctx) => ctx.zonesOf(e).some((z) => v === 'any' || z.type === v),
  },
  inWater: { label: '接觸水面', test: (e) => !!e.inWater },
  heavier: { label: '質量大於 (kg)', number: { min: 10, max: 5000, step: 10, def: 300 }, test: (e, v) => e.props.mass > v },
  lighter: { label: '質量小於 (kg)', number: { min: 10, max: 5000, step: 10, def: 300 }, test: (e, v) => e.props.mass < v },
  charged: { label: '能量至少', number: { min: 1, max: 150, step: 1, def: 10 }, test: (e, v) => e.props.energy >= v },
  near: { label: '距離玩家小於 (m)', number: { min: 2, max: 60, step: 1, def: 12 }, test: (e, v, ctx) => e.mesh.position.distanceTo(ctx.playerPos) < v },
  selected: { label: '指定物體（建立時的選取）', test: (e, v) => Array.isArray(v) && v.includes(e.id) },
};

// 效果定義：每個效果都轉成物理修正（mods），由物理系統每一步套用。
export const EFFECTS = {
  float: { label: '漂浮', apply: (m) => (m.float = true) },
  antigrav: { label: '重力反轉', apply: (m) => (m.gravMul *= -1) },
  zerog: { label: '無重力', apply: (m) => (m.zeroG = true) },
  gravMul: { label: '重力倍率', number: { min: 0, max: 4, step: 0.1, def: 2 }, apply: (m, v) => (m.gravMul *= v) },
  bounce: { label: '碰撞反彈', number: { min: 0.3, max: 1.6, step: 0.05, def: 1.1 }, apply: (m, v) => (m.bounce = Math.max(m.bounce ?? 0, v)) },
  scale: { label: '尺寸倍率', number: { min: 0.4, max: 3, step: 0.1, def: 2 }, apply: (m, v) => (m.scaleMul *= v) },
  mass: { label: '重量倍率', number: { min: 0.1, max: 10, step: 0.1, def: 5 }, apply: (m, v) => (m.massMul *= v) },
  time: { label: '時間倍率', number: { min: 0.1, max: 3, step: 0.1, def: 0.3 }, apply: (m, v) => (m.tsMul *= v) },
  freeze: { label: '時間凍結', apply: (m) => (m.freeze = true) },
  track: { label: '追蹤玩家', number: { min: 2, max: 14, step: 1, def: 6 }, apply: (m, v) => (m.track = Math.max(m.track, v)) },
  teleport: {
    label: '瞬間傳送',
    options: [
      { value: 'tower', label: '到能源塔' },
      { value: 'player', label: '到玩家身邊' },
      { value: 'random', label: '到隨機位置' },
      { value: 'up', label: '到 30 公尺高空' },
    ],
    apply: (m, v) => (m.teleport = v),
  },
  charge: { label: '持續充能（每秒）', number: { min: 2, max: 40, step: 1, def: 10 }, apply: (m, v) => (m.charge += v) },
  volatile: { label: '易爆（能連鎖放電）', apply: (m) => (m.volatile = true) },
  ice: { label: '無摩擦', apply: (m) => (m.ice = true) },
};

export const RULE_TEMPLATES = [
  { name: '藍色物體漂浮', conds: [{ type: 'color', value: 'blue' }], effect: { type: 'float' } },
  { name: '所有碰撞都反彈', conds: [{ type: 'all' }], effect: { type: 'bounce', value: 1.1 } },
  { name: '進入區域的物體變大', conds: [{ type: 'inZone', value: 'any' }], effect: { type: 'scale', value: 2 } },
  { name: '接觸水面即傳送', conds: [{ type: 'inWater' }], effect: { type: 'teleport', value: 'tower' } },
  { name: '指定物體追蹤玩家', conds: [{ type: 'selected' }], effect: { type: 'track', value: 6 } },
];

let ruleCounter = 0;

export function describeRule(rule) {
  const c = rule.conds
    .map((cd) => {
      const def = CONDITIONS[cd.type];
      if (!def) return '?';
      if (def.options) return `${def.label}「${def.options.find((o) => o.value === cd.value)?.label ?? cd.value}」`;
      if (def.number) return `${def.label} ${cd.value}`;
      if (cd.type === 'selected') return `指定的 ${cd.value?.length ?? 0} 個物體`;
      return def.label;
    })
    .join(' 且 ');
  const ed = EFFECTS[rule.effect.type];
  let e = ed?.label ?? '?';
  if (ed?.options) e += `「${ed.options.find((o) => o.value === rule.effect.value)?.label}」`;
  else if (ed?.number) e += ` ×${rule.effect.value}`;
  return `當 ${c} → ${e}`;
}

// 自訂規則系統：玩家用「條件 → 效果」組合世界規則；多條規則同時生效並互相疊加。
export class RuleSystem {
  constructor(game) {
    this.game = game;
    this.rules = [];
    this.timer = 0;
    this.matchCounts = new Map();
  }

  validate(rule) {
    if (!rule.conds?.length) return '至少需要一個條件';
    for (const c of rule.conds) {
      if (!CONDITIONS[c.type]) return '未知的條件';
      if (c.type === 'selected' && (!Array.isArray(c.value) || !c.value.length)) return '「指定物體」條件需要先在世界中選取物體';
    }
    if (!EFFECTS[rule.effect?.type]) return '未知的效果';
    return null;
  }

  add(rule) {
    if (this.rules.length >= CONFIG.limits.rules) {
      this.game.bus.emit('toast', { text: `規則數量已達上限（${CONFIG.limits.rules}）`, kind: 'warn' });
      return null;
    }
    const r = { id: ++ruleCounter, enabled: true, ...JSON.parse(JSON.stringify(rule)) };
    if (r.conds.some((c) => c.type === 'selected') && !r.conds.find((c) => c.type === 'selected').value?.length) {
      const sel = this.game.manip.selection.map((e) => e.id);
      r.conds.find((c) => c.type === 'selected').value = sel;
    }
    const err = this.validate(r);
    if (err) {
      this.game.bus.emit('toast', { text: err, kind: 'warn' });
      return null;
    }
    r.name = r.name || describeRule(r);
    this.rules.push(r);
    this.game.stats.rulesCreated++;
    this.game.bus.emit('rules:changed');
    this.game.bus.emit('sfx', 'rule');
    this.evaluate();
    return r;
  }

  remove(id) {
    this.rules = this.rules.filter((r) => r.id !== id);
    this.game.bus.emit('rules:changed');
    this.evaluate();
  }

  toggle(id, on) {
    const r = this.rules.find((x) => x.id === id);
    if (r) r.enabled = on ?? !r.enabled;
    this.game.bus.emit('rules:changed');
    this.evaluate();
  }

  clear() {
    this.rules = [];
    this.game.bus.emit('rules:changed');
    this.evaluate();
  }

  // ---- 規則組合存檔 ----
  get presets() {
    return this.game.settings.progress.presets;
  }
  savePreset(name) {
    if (!this.rules.length) {
      this.game.bus.emit('toast', { text: '目前沒有規則可儲存', kind: 'warn' });
      return false;
    }
    const list = this.presets;
    const existing = list.findIndex((p) => p.name === name);
    const data = { name, rules: this.rules.filter((r) => !r.conds.some((c) => c.type === 'selected')).map(({ conds, effect, name: n, enabled }) => ({ conds, effect, name: n, enabled })) };
    if (existing >= 0) list[existing] = data;
    else {
      if (list.length >= CONFIG.limits.presets) list.shift();
      list.push(data);
    }
    this.game.settings.saveProgress();
    this.game.bus.emit('presets:changed');
    if (this.rules.some((r) => r.conds.some((c) => c.type === 'selected'))) {
      this.game.bus.emit('toast', { text: '含「指定物體」的規則與當前物體綁定，未寫入組合', kind: 'warn' });
    }
    return true;
  }
  loadPreset(name, replace = true) {
    const p = this.presets.find((x) => x.name === name);
    if (!p) return false;
    if (replace) this.rules = [];
    for (const r of p.rules) {
      if (this.rules.length >= CONFIG.limits.rules) break;
      this.rules.push({ id: ++ruleCounter, ...JSON.parse(JSON.stringify(r)) });
    }
    this.game.bus.emit('rules:changed');
    this.game.bus.emit('sfx', 'rule');
    this.evaluate();
    return true;
  }
  deletePreset(name) {
    const list = this.presets;
    const i = list.findIndex((p) => p.name === name);
    if (i >= 0) list.splice(i, 1);
    this.game.settings.saveProgress();
    this.game.bus.emit('presets:changed');
  }

  /** 計算所有物體的規則修正。 */
  evaluate() {
    const g = this.game;
    const ctx = {
      playerPos: new THREE.Vector3(g.player.position.x, g.player.position.y, g.player.position.z),
      zonesOf: (e) => g.zones.zonesAt(e.mesh.position),
    };
    const active = this.rules.filter((r) => r.enabled);
    this.matchCounts.clear();
    for (const e of g.objects.entities) {
      const prevFreeze = e.mods.freeze;
      const mods = emptyMods();
      if (!e.flags.ruleImmune && e.isDynamic) {
        for (const r of active) {
          let ok = true;
          for (const c of r.conds) {
            if (!CONDITIONS[c.type].test(e, c.value, ctx)) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          EFFECTS[r.effect.type].apply(mods, r.effect.value);
          this.matchCounts.set(r.id, (this.matchCounts.get(r.id) || 0) + 1);
        }
      }
      e.mods = mods;
      g.objects.applyPhysical(e);
      if (prevFreeze !== mods.freeze) g.objects.updateMotionType(e);
      if (mods.teleport && g.elapsed - e.lastTeleport > 1.5) this.teleport(e, mods.teleport);
    }
  }

  teleport(e, where) {
    const g = this.game;
    let p;
    if (where === 'tower') p = new THREE.Vector3((Math.random() - 0.5) * 10, 8, 12 + Math.random() * 4);
    else if (where === 'player') {
      const pp = g.player.position;
      p = new THREE.Vector3(pp.x, pp.y, pp.z).addScaledVector(g.camRig.forward, 3).addScaledVector(g.player.up, 2.5);
    } else if (where === 'up') p = new THREE.Vector3(e.body.position.x, e.body.position.y + 30, e.body.position.z);
    else {
      const a = Math.random() * Math.PI * 2;
      const r = 10 + Math.random() * 60;
      p = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      p.y = g.terrain.heightAt(p.x, p.z) + 4;
    }
    g.effects.burst(e.mesh.position, 0x3ee8ff, 20, 4);
    g.objects.teleport(e, p, false);
    e.lastTeleport = g.elapsed;
    g.effects.burst(p, 0x3ee8ff, 20, 4);
    g.bus.emit('sfx', 'teleport');
  }

  update(dt) {
    this.timer += dt;
    if (this.timer >= 0.1) {
      this.timer = 0;
      this.evaluate();
    }
  }
}
