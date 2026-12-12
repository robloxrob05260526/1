import * as THREE from 'three';
import { ZONE_TYPES } from '../../world/Zones.js';

export const DIRS = {
  down: { label: '↓ 下', v: new THREE.Vector3(0, -1, 0) },
  up: { label: '↑ 上', v: new THREE.Vector3(0, 1, 0) },
  north: { label: '北', v: new THREE.Vector3(0, 0, -1) },
  south: { label: '南', v: new THREE.Vector3(0, 0, 1) },
  east: { label: '東', v: new THREE.Vector3(1, 0, 0) },
  west: { label: '西', v: new THREE.Vector3(-1, 0, 0) },
};

export function dirName(v) {
  if (v.lengthSq() < 0.01) return '無重力';
  const n = v.clone().normalize();
  let best = null;
  let bd = -2;
  for (const [, d] of Object.entries(DIRS)) {
    const dot = n.dot(d.v);
    if (dot > bd) {
      bd = dot;
      best = d.label;
    }
  }
  return bd > 0.98 ? best : `${best}（斜向）`;
}

/** 區域清單控制項（重力、時間、變形模式共用）。 */
export function zoneListControl(game, types) {
  return {
    type: 'list',
    label: '已建立的區域',
    empty: '尚未建立區域',
    items: () =>
      game.zones.zones
        .filter((z) => z.owner === 'player' && types.includes(z.type))
        .map((z) => ({
          label: z.name,
          sub:
            z.type === 'gravity'
              ? `重力 ${dirName(z.gravity)} ${z.gravity.length().toFixed(0)} m/s²・半徑 ${z.radius}`
              : z.type === 'time'
                ? `時間 ×${z.timeScale.toFixed(2)}・半徑 ${z.radius}`
                : z.type === 'grow'
                  ? `尺寸 ×${z.scaleMul.toFixed(1)}・半徑 ${z.radius}`
                  : `無重力・半徑 ${z.radius}`,
          color: '#' + ZONE_TYPES[z.type].color.toString(16).padStart(6, '0'),
          actions: [{ label: '刪除', kind: 'danger', onClick: () => game.zones.remove(z) }],
        })),
  };
}

/** 在瞄準點建立區域（中心略高於表面）。 */
export function placeZone(game, hit, opts) {
  if (!hit) {
    game.bus.emit('toast', { text: '請先瞄準地面或物體', kind: 'warn' });
    return null;
  }
  const center = hit.point.clone().addScaledVector(hit.normal, opts.radius * 0.5);
  const z = game.zones.create({ ...opts, center });
  if (z) {
    game.effects.ring(center, new THREE.Vector3(0, 1, 0), ZONE_TYPES[opts.type].color, opts.radius * 1.4, 0.7);
    game.bus.emit('sfx', 'zone');
    game.stats.manipulations++;
  }
  return z;
}
