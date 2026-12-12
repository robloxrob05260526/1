import { clamp } from '../../core/config.js';
import { BRUSHES } from '../../systems/TerrainOps.js';

// 地形操控：抬升、降低、山丘、深坑、平台、破壞、重建，以及建立可移動平台。
export function terrainMode(game, tool) {
  const ops = game.terrainOps;
  const continuous = (b) => b === 'raise' || b === 'lower';
  return {
    id: 'terrain',
    name: '地形',
    glyph: '⛰',
    color: 0xffb35a,
    hints: ['左鍵 套用筆刷（抬升／降低可按住）', '右鍵 按住降低地形', '滾輪 調整筆刷半徑', 'P 在準星處建立平台'],
    brushRadius: () => ops.radius,
    wheel(w) {
      ops.radius = clamp(ops.radius - w * 0.5, 2, 12);
      game.bus.emit('panel:refresh');
    },
    primary(hit) {
      if (!hit) return;
      if (!continuous(ops.brush)) ops.apply(hit.point);
      else game.stats.manipulations++;
    },
    secondary(hit) {
      if (!hit) return;
      // 游標模式下右鍵為單擊：做一次降低
      if (!game.input.locked) ops.apply(hit.point, 'lower');
    },
    hold(dt, hit, buttons) {
      if (!hit || !game.input.enabled) return;
      if (buttons.has(0) && continuous(ops.brush)) ops.continuous(hit.point, ops.brush === 'raise' ? 1 : -1, dt);
      else if (buttons.has(2) && game.input.locked) ops.continuous(hit.point, -1, dt);
    },
    key(code, hitFn) {
      if (code === 'KeyP') {
        const h = hitFn();
        if (h) ops.createPlatform(h.point);
      }
    },
    controls: () => [
      { type: 'section', label: '筆刷' },
      { type: 'buttons', grid: 4, items: Object.entries(BRUSHES).map(([k, b]) => ({ label: b.name, title: b.desc, active: () => ops.brush === k, onClick: () => (ops.brush = k) })) },
      { type: 'info', get: () => BRUSHES[ops.brush].desc },
      { type: 'slider', label: '筆刷半徑', min: 2, max: 12, step: 0.5, unit: ' m', get: () => ops.radius, set: (v) => (ops.radius = v) },
      { type: 'slider', label: '強度', min: 1, max: 15, step: 0.5, get: () => ops.strength, set: (v) => (ops.strength = v) },
      { type: 'section', label: '地形結構' },
      { type: 'info', get: () => '浮空平台可以在「物體」模式選取後抓取移動、在屬性面板旋轉。' },
      {
        type: 'buttons',
        items: [
          {
            label: '在準星處建立平台 (P)',
            kind: 'primary',
            onClick: () => {
              const h = tool.aim();
              if (h) ops.createPlatform(h.point);
            },
          },
          {
            label: '還原全部地形',
            kind: 'danger',
            onClick: () => {
              game.terrain.restoreAll();
              game.bus.emit('sfx', 'terrain');
            },
          },
        ],
      },
    ],
  };
}
