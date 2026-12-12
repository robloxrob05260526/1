import { zoneListControl, placeZone } from './shared.js';
import { describeRule } from '../../systems/RuleSystem.js';

// 規則模式：選取「指定物體」、建立規則區域，並開啟完整的規則編輯器。
export function ruleMode(game, tool) {
  const state = { scaleMul: 1.8, radius: 6 };
  return {
    id: 'rules',
    name: '規則',
    glyph: '⚙',
    color: 0x3ddc84,
    hints: ['左鍵 選取物體（供「指定物體」規則）', '右鍵 建立規則區域（變形）', 'L 開啟規則編輯器'],
    enter() {
      game.ui?.openRuleEditor();
    },
    primary(hit, ev) {
      tool.select(hit?.entity, ev.shift);
    },
    secondary(hit) {
      placeZone(game, hit, { type: 'grow', radius: state.radius, scaleMul: state.scaleMul });
    },
    controls: () => [
      { type: 'buttons', items: [{ label: '開啟規則編輯器 (L)', kind: 'primary', onClick: () => game.ui.openRuleEditor() }] },
      {
        type: 'list',
        label: '生效中的規則',
        empty: '尚未建立規則',
        items: () =>
          game.rules.rules.map((r) => ({
            label: r.name || describeRule(r),
            sub: `${r.enabled ? '啟用' : '停用'}・影響 ${game.rules.matchCounts.get(r.id) || 0} 個物體`,
            actions: [
              { label: r.enabled ? '停用' : '啟用', onClick: () => game.rules.toggle(r.id) },
              { label: '刪除', kind: 'danger', onClick: () => game.rules.remove(r.id) },
            ],
          })),
      },
      { type: 'section', label: '規則區域（變形區域）' },
      { type: 'info', get: () => '區域內的物體尺寸會改變；也可以作為規則條件「位於操控區域內」。' },
      { type: 'slider', label: '尺寸倍率', min: 0.4, max: 3, step: 0.1, unit: '×', get: () => state.scaleMul, set: (v) => (state.scaleMul = v) },
      { type: 'slider', label: '區域半徑', min: 2, max: 12, step: 0.5, unit: ' m', get: () => state.radius, set: (v) => (state.radius = v) },
      { type: 'buttons', items: [{ label: '在準星處建立（右鍵）', onClick: () => placeZone(game, tool.aim(), { type: 'grow', radius: state.radius, scaleMul: state.scaleMul }) }] },
      zoneListControl(game, ['grow']),
    ],
  };
}
