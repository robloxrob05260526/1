import * as THREE from 'three';
import { COLORS } from '../../core/config.js';
import { MATERIALS } from '../../objects/Materials.js';

const SPAWN_SHAPES = {
  box: { label: '方塊', size: [0.6, 0.6, 0.6] },
  sphere: { label: '球體', size: [0.6] },
  cylinder: { label: '圓柱', size: [0.5, 0.7] },
  plank: { label: '長板', shape: 'box', size: [2, 0.15, 0.6] },
};

// 物體操控：選取（Shift 多選）、抓取移動、旋轉、推拉、吸附、投擲、生成。
export function objectMode(game, tool) {
  const state = { shape: 'box', material: 'wood', color: 'blue' };
  const spawn = () => {
    const hit = tool.aim();
    const def = SPAWN_SHAPES[state.shape];
    const pos = hit ? hit.point.clone().addScaledVector(hit.normal, 1.2) : game.camera.position.clone().add(game.camRig.lookDir.clone().multiplyScalar(5));
    const e = game.objects.create({
      kind: 'prop',
      name: `${COLORS[state.color].name}${MATERIALS[state.material].name}${def.label}`,
      shape: def.shape || state.shape,
      size: def.size,
      material: state.material,
      color: state.color,
      position: pos,
      spawned: true,
      energy: state.material === 'crystal' ? 30 : 0,
    });
    if (e) {
      game.effects.burst(pos, 0x3ee8ff, 25, 4);
      game.bus.emit('sfx', 'select');
      tool.select(e, false);
      game.stats.manipulations++;
    }
  };
  const impulse = (sign) => {
    const pp = game.player.position;
    let n = 0;
    for (const e of tool.selection) {
      if (!e.isDynamic || game.objects.isStopped(e)) continue;
      const d = new THREE.Vector3(e.body.position.x - pp.x, e.body.position.y - pp.y, e.body.position.z - pp.z).normalize();
      const J = 1200 * sign;
      e.body.applyImpulse({ x: d.x * J, y: d.y * J + Math.abs(J) * 0.25, z: d.z * J });
      n++;
    }
    if (n) {
      game.bus.emit('sfx', 'throw');
      game.stats.manipulations++;
    }
  };
  return {
    id: 'object',
    name: '物體',
    glyph: '◆',
    color: 0x3ee8ff,
    hints: ['左鍵 選取（Shift 多選）', 'E 抓取／放開', '滾輪 推遠拉近', 'Z/X 旋轉', 'V 拉近・B 推開', 'G 吸附到表面', 'Q 投擲'],
    primary(hit, ev) {
      tool.select(hit?.entity, ev.shift);
    },
    secondary() {
      if (tool.held.length) tool.release();
      else tool.clearSelection();
    },
    key(code, hitFn) {
      if (code === 'KeyG') tool.snapTo(hitFn());
    },
    controls: () => [
      { type: 'info', get: () => `已選取 ${tool.selection.length} 個物體${tool.held.length ? `・抓取中（距離 ${tool.holdDist.toFixed(1)} m）` : ''}` },
      {
        type: 'buttons',
        items: [
          { label: () => (tool.held.length ? '放開 (E)' : '抓取 (E)'), kind: 'primary', onClick: () => (tool.held.length ? tool.release() : tool.grab()) },
          { label: '投擲 (Q)', onClick: () => tool.throwHeld(), disabled: () => !tool.held.length },
          { label: '吸附到準星 (G)', onClick: () => tool.snapTo(tool.aim()) },
        ],
      },
      {
        type: 'buttons',
        items: [
          { label: '拉近', onClick: () => impulse(-1) },
          { label: '推開', onClick: () => impulse(1) },
          { label: '清除選取', onClick: () => tool.clearSelection() },
        ],
      },
      { type: 'section', label: '生成物體' },
      { type: 'select', label: '形狀', options: Object.entries(SPAWN_SHAPES).map(([k, v]) => ({ value: k, label: v.label })), get: () => state.shape, set: (v) => (state.shape = v) },
      { type: 'select', label: '材質', options: Object.entries(MATERIALS).map(([k, v]) => ({ value: k, label: v.name })), get: () => state.material, set: (v) => (state.material = v) },
      { type: 'swatches', label: '顏色', options: Object.entries(COLORS).map(([k, v]) => ({ value: k, label: v.name, hex: v.hex })), get: () => state.color, set: (v) => (state.color = v) },
      {
        type: 'buttons',
        items: [
          { label: '在準星處生成', kind: 'primary', onClick: spawn },
          {
            label: '刪除選取的生成物',
            kind: 'danger',
            onClick: () => {
              const list = tool.selection.filter((e) => e.spawned);
              if (!list.length) return game.bus.emit('toast', { text: '只能刪除自行生成的物體', kind: 'warn' });
              tool.clearSelection();
              list.forEach((e) => game.objects.remove(e));
            },
          },
        ],
      },
    ],
  };
}
