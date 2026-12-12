import * as THREE from 'three';
import { CONFIG } from '../../core/config.js';
import { FIELD_TYPES } from '../../systems/EnergySystem.js';

// 能量操控：脈衝釋放、吸收、給予、轉移、能量球、能量場、連鎖反應。
export function energyMode(game, tool) {
  const en = game.energy;
  const state = { fieldType: 'attract', absorbing: false };
  const chest = () => {
    const p = game.player.position;
    return new THREE.Vector3(p.x, p.y, p.z).addScaledVector(game.player.up, 0.7);
  };
  const orb = (hit) => {
    const pos = hit ? hit.point.clone().addScaledVector(hit.normal, 1) : chest().addScaledVector(game.camRig.lookDir, 3);
    en.createOrb(pos);
  };
  const field = (hit) => {
    if (!hit) return;
    en.createField(hit.point.clone().addScaledVector(hit.normal, 2), state.fieldType);
  };
  const transfer = (hit) => {
    if (!hit || !(hit.entity || hit.receptor)) return game.bus.emit('toast', { text: '請瞄準要接收能量的物體或接收塔', kind: 'warn' });
    if (!tool.selection.length) return game.bus.emit('toast', { text: '先選取能量來源物體', kind: 'warn' });
    const n = en.transfer(tool.selection, hit);
    game.bus.emit('toast', { text: n > 0 ? `轉移了 ${Math.round(n)} 能量` : '選取的物體沒有能量', kind: n > 0 ? 'info' : 'warn' });
  };
  return {
    id: 'energy',
    name: '能量',
    glyph: '✦',
    color: 0xb26bff,
    hints: ['左鍵 發射能量脈衝（推動＋充能）', '按住右鍵 吸收能量', 'X 注入能量到目標', 'G 能量球・H 能量場', 'T 轉移選取物體的能量'],
    primary(hit) {
      if (hit) en.pulse(chest(), hit);
    },
    secondary(hit) {
      state.absorbing = true;
      if (!game.input.locked && hit) en.absorb(hit, 0.5);
    },
    release(ev) {
      if (ev.button === 2) state.absorbing = false;
    },
    hold(dt, hit, buttons) {
      if (state.absorbing && buttons.has(2) && hit && game.input.locked) en.absorb(hit, dt);
      if (!buttons.has(2)) state.absorbing = false;
    },
    key(code, hitFn) {
      if (code === 'KeyX') {
        const h = hitFn();
        if (h && (h.entity || h.receptor)) en.give(h);
      }
      if (code === 'KeyG') orb(hitFn());
      if (code === 'KeyH') field(hitFn());
      if (code === 'KeyT') transfer(hitFn());
    },
    controls: () => [
      { type: 'info', get: () => `你的能量：${Math.floor(game.player.energy)} / ${CONFIG.player.maxEnergy}・脈衝 ${CONFIG.energy.pulseCost}・能量球 ${CONFIG.energy.orbCost}・能量場 ${CONFIG.energy.fieldCost}` },
      {
        type: 'buttons',
        items: [
          {
            label: '注入準星目標 (X)',
            kind: 'primary',
            onClick: () => {
              const h = tool.aim();
              if (h && (h.entity || h.receptor)) en.give(h);
            },
          },
          { label: '轉移選取 → 準星 (T)', onClick: () => transfer(tool.aim()) },
        ],
      },
      { type: 'buttons', items: [{ label: '在準星處建立能量球 (G)', onClick: () => orb(tool.aim()) }] },
      { type: 'section', label: '能量場' },
      { type: 'select', label: '類型', options: Object.entries(FIELD_TYPES).map(([k, v]) => ({ value: k, label: v.name })), get: () => state.fieldType, set: (v) => (state.fieldType = v) },
      { type: 'buttons', items: [{ label: '在準星處建立能量場 (H)', kind: 'primary', onClick: () => field(tool.aim()) }] },
      {
        type: 'list',
        empty: '尚無能量場',
        items: () => en.fields.map((f) => ({ label: FIELD_TYPES[f.type].name, sub: `剩餘 ${Math.ceil(f.life)} 秒`, actions: [{ label: '移除', kind: 'danger', onClick: () => en.removeField(f) }] })),
      },
      { type: 'section', label: '連鎖反應' },
      { type: 'info', get: () => `水晶（或規則設定為「易爆」的物體）能量達 ${CONFIG.energy.volatileThreshold} 會放電，把能量傳給附近物體與接收塔。本局最大連鎖：${game.stats.chainMax || 0}` },
      {
        type: 'list',
        label: '能量接收塔',
        empty: '附近沒有接收塔',
        items: () => en.receptors.map((r) => ({ label: r.name, sub: r.charged ? '已充能' : `${Math.floor(r.energy)} / ${r.capacity}` })),
      },
    ],
  };
}
