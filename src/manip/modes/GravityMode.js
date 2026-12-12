import * as THREE from 'three';
import { CONFIG } from '../../core/config.js';
import { DIRS, dirName, zoneListControl, placeZone } from './shared.js';

// 重力操控：全域重力方向與強度、局部重力區域、無重力區域。
export function gravityMode(game, tool) {
  const state = { zoneType: 'gravity', zoneDir: 'up', zoneStrength: 20, zoneRadius: 7, history: [] };
  const g = () => game.physics.globalGravity;
  const strength = () => g().length();

  const pushHistory = () => {
    state.history.push(g().clone());
    if (state.history.length > 8) state.history.shift();
  };
  const setGlobal = (v, viaTx = true) => {
    if (viaTx) {
      const old = g().clone();
      tool.tx.begin('gravity', '全域重力', () => game.physics.setGlobalGravity(old));
    }
    game.physics.setGlobalGravity(v);
    game.bus.emit('sfx', 'gravity');
  };
  const setDir = (key) => {
    const s = Math.max(strength(), 5);
    setGlobal(DIRS[key].v.clone().multiplyScalar(s));
  };

  return {
    id: 'gravity',
    name: '重力',
    glyph: '⇣',
    color: 0x6fb4ff,
    hints: ['左鍵 讓重力指向瞄準的表面', '右鍵 在瞄準處建立重力區域', 'U 重置全域重力', '面板可調方向與強度'],
    primary(hit) {
      if (!hit) return;
      pushHistory();
      const s = Math.max(strength(), CONFIG.physics.defaultGravity * 0.5);
      game.physics.setGlobalGravity(hit.normal.clone().negate().multiplyScalar(s));
      game.effects.ring(hit.point, hit.normal, 0x6fb4ff, 5, 0.7);
      game.bus.emit('sfx', 'gravity');
      game.bus.emit('toast', { text: `全域重力轉向：${dirName(g())}`, kind: 'info' });
      game.stats.manipulations++;
    },
    secondary(hit) {
      const dir = DIRS[state.zoneDir].v.clone().multiplyScalar(state.zoneStrength);
      placeZone(game, hit, { type: state.zoneType, radius: state.zoneRadius, gravity: dir });
    },
    key(code) {
      if (code === 'KeyU') {
        pushHistory();
        game.physics.setGlobalGravity(new THREE.Vector3(0, -CONFIG.physics.defaultGravity, 0));
        game.bus.emit('sfx', 'gravity');
      }
    },
    controls: () => [
      { type: 'section', label: '全域重力' },
      { type: 'info', get: () => `目前：${dirName(g())}・${strength().toFixed(1)} m/s²` },
      { type: 'buttons', grid: 3, items: Object.keys(DIRS).map((k) => ({ label: DIRS[k].label, onClick: () => setDir(k), active: () => strength() > 0.1 && g().clone().normalize().dot(DIRS[k].v) > 0.98 })) },
      {
        type: 'slider',
        label: '重力強度',
        min: 0,
        max: CONFIG.physics.maxGravity,
        step: 0.5,
        unit: ' m/s²',
        get: () => strength(),
        set: (v) => {
          const dir = strength() > 0.01 ? g().clone().normalize() : new THREE.Vector3(0, -1, 0);
          setGlobal(dir.multiplyScalar(v));
        },
      },
      {
        type: 'buttons',
        items: [
          {
            label: '重置重力 (U)',
            onClick: () => {
              pushHistory();
              setGlobal(new THREE.Vector3(0, -CONFIG.physics.defaultGravity, 0), false);
            },
          },
          {
            label: '復原上一次',
            disabled: () => !state.history.length,
            onClick: () => setGlobal(state.history.pop(), false),
          },
        ],
      },
      { type: 'section', label: '局部重力區域' },
      {
        type: 'select',
        label: '區域類型',
        options: [
          { value: 'gravity', label: '自訂重力' },
          { value: 'zerog', label: '無重力' },
        ],
        get: () => state.zoneType,
        set: (v) => (state.zoneType = v),
      },
      { type: 'select', label: '區域重力方向', options: Object.entries(DIRS).map(([k, d]) => ({ value: k, label: d.label })), get: () => state.zoneDir, set: (v) => (state.zoneDir = v), visible: () => state.zoneType === 'gravity' },
      { type: 'slider', label: '區域重力強度', min: 1, max: CONFIG.physics.maxGravity, step: 1, unit: ' m/s²', get: () => state.zoneStrength, set: (v) => (state.zoneStrength = v), visible: () => state.zoneType === 'gravity' },
      { type: 'slider', label: '區域半徑', min: 2, max: 14, step: 0.5, unit: ' m', get: () => state.zoneRadius, set: (v) => (state.zoneRadius = v) },
      { type: 'buttons', items: [{ label: '在準星處建立（右鍵）', kind: 'primary', onClick: () => placeZone(game, tool.aim(), { type: state.zoneType, radius: state.zoneRadius, gravity: DIRS[state.zoneDir].v.clone().multiplyScalar(state.zoneStrength) }) }] },
      zoneListControl(game, ['gravity', 'zerog']),
    ],
  };
}
