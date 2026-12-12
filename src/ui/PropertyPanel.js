import * as THREE from 'three';
import { COLORS } from '../core/config.js';
import { MATERIALS } from '../objects/Materials.js';
import { renderControls } from './Controls.js';

// 物體屬性編輯面板：修改重量、彈性、摩擦、材質、顏色、尺寸、旋轉與位置。
// 所有修改立即作用在剛體上（即時預覽），可確認或取消（完整還原）。
export function buildPropertySchema(game) {
  const tool = game.manip;
  const sel = () => tool.selection;
  const first = () => sel()[0];
  const dyn = () => sel().filter((e) => e.isDynamic);

  const ensureTx = () => {
    if (tool.tx.current?.key === 'props') return;
    const snap = sel().map((e) => ({
      e,
      props: { ...e.props },
      p: e.body.position.clone(),
      q: e.body.quaternion.clone(),
      frozen: e.frozen,
    }));
    tool.tx.begin('props', `${sel().length} 個物體的屬性`, () => {
      for (const s of snap) {
        if (s.e.removed) continue;
        Object.assign(s.e.props, s.props);
        game.objects.applyLook(s.e);
        game.objects.applyPhysical(s.e);
        s.e.body.position.copy(s.p);
        s.e.body.quaternion.copy(s.q);
        s.e.body.aabbNeedsUpdate = true;
        game.objects.setFrozen(s.e, s.frozen);
      }
      game.bus.emit('panel:refresh');
    });
  };
  const setAll = (key, v, onlyDynamic = false) => {
    ensureTx();
    for (const e of onlyDynamic ? dyn() : sel()) game.objects.setProp(e, key, v);
  };
  const euler = () => {
    const e = first();
    if (!e) return new THREE.Euler();
    return new THREE.Euler().setFromQuaternion(new THREE.Quaternion(e.body.quaternion.x, e.body.quaternion.y, e.body.quaternion.z, e.body.quaternion.w));
  };
  const setRot = (axis, deg) => {
    ensureTx();
    const eu = euler();
    eu[axis] = THREE.MathUtils.degToRad(deg);
    const q = new THREE.Quaternion().setFromEuler(eu);
    for (const e of sel()) {
      if (!e.flags.movable && e.kind !== 'prop') continue;
      e.body.quaternion.set(q.x, q.y, q.z, q.w);
      e.body.angularVelocity.set(0, 0, 0);
      e.body.aabbNeedsUpdate = true;
    }
  };
  const nudge = (axis, d) => {
    ensureTx();
    for (const e of sel()) {
      if (!e.flags.movable) continue;
      e.body.position[axis] += d;
      e.body.aabbNeedsUpdate = true;
      if (e.isDynamic) e.body.velocity.set(0, 0, 0);
    }
    game.bus.emit('sfx', 'click');
  };
  const anyDyn = () => dyn().length > 0;
  const editable = () => sel().some((e) => e.flags.movable || e.kind === 'prop');

  return [
    {
      type: 'info',
      get: () => {
        const e = first();
        if (!e) return '';
        if (sel().length > 1) return `已選取 ${sel().length} 個物體（修改會同時套用）`;
        const parts = [e.name];
        if (e.isDynamic) parts.push(`有效質量 ${Math.round(e.effectiveMass)} kg`);
        if (e.props.energy > 0.5) parts.push(`能量 ${Math.round(e.props.energy)}`);
        return parts.join('・');
      },
    },
    {
      type: 'info',
      get: () => {
        const e = first();
        if (!e) return '';
        const flags = [];
        if (!e.isDynamic) flags.push(e.flags.movable ? '可移動結構' : '固定結構');
        if (e.frozen) flags.push('已暫停');
        const m = e.mods;
        if (m.float) flags.push('規則：漂浮');
        if (m.gravMul !== 1) flags.push(`規則：重力 ×${m.gravMul.toFixed(1)}`);
        if (m.zeroG) flags.push('規則：無重力');
        if (m.massMul !== 1) flags.push(`規則：重量 ×${m.massMul.toFixed(1)}`);
        if (m.scaleMul !== 1) flags.push(`規則：尺寸 ×${m.scaleMul.toFixed(1)}`);
        if (m.bounce != null) flags.push('規則：反彈');
        if (m.track) flags.push('規則：追蹤玩家');
        if (m.tsMul !== 1) flags.push(`規則：時間 ×${m.tsMul.toFixed(2)}`);
        if (e.zoneScale !== 1) flags.push(`區域：尺寸 ×${e.zoneScale.toFixed(1)}`);
        const v = e.body.velocity;
        flags.push(`速度 ${Math.hypot(v.x, v.y, v.z).toFixed(1)} m/s`);
        return flags.join('・');
      },
    },
    { type: 'section', label: '物質', visible: anyDyn },
    { type: 'select', label: '材質', visible: anyDyn, options: Object.entries(MATERIALS).map(([k, v]) => ({ value: k, label: v.name })), get: () => first()?.props.material, set: (v) => setAll('material', v, true) },
    { type: 'swatches', label: '顏色', visible: anyDyn, options: Object.entries(COLORS).map(([k, v]) => ({ value: k, label: v.name, hex: v.hex })), get: () => first()?.props.color, set: (v) => setAll('color', v, true) },
    { type: 'slider', label: '重量', visible: anyDyn, min: 5, max: 5000, step: 5, unit: ' kg', get: () => first()?.props.mass ?? 0, set: (v) => setAll('mass', v, true) },
    { type: 'slider', label: '彈性', visible: anyDyn, min: 0, max: 1.6, step: 0.05, get: () => first()?.props.restitution ?? 0, set: (v) => setAll('restitution', v, true) },
    { type: 'slider', label: '摩擦', visible: anyDyn, min: 0, max: 1.5, step: 0.05, get: () => first()?.props.friction ?? 0, set: (v) => setAll('friction', v, true) },
    { type: 'section', label: '變換', visible: editable },
    { type: 'slider', label: '尺寸', visible: anyDyn, min: 0.3, max: 4, step: 0.05, unit: '×', get: () => first()?.props.scale ?? 1, set: (v) => setAll('scale', v, true) },
    { type: 'slider', label: '旋轉 X', visible: editable, min: -180, max: 180, step: 1, unit: '°', get: () => THREE.MathUtils.radToDeg(euler().x), set: (v) => setRot('x', v) },
    { type: 'slider', label: '旋轉 Y', visible: editable, min: -180, max: 180, step: 1, unit: '°', get: () => THREE.MathUtils.radToDeg(euler().y), set: (v) => setRot('y', v) },
    { type: 'slider', label: '旋轉 Z', visible: editable, min: -180, max: 180, step: 1, unit: '°', get: () => THREE.MathUtils.radToDeg(euler().z), set: (v) => setRot('z', v) },
    {
      type: 'buttons',
      grid: 3,
      visible: editable,
      items: [
        { label: '東 +1', onClick: () => nudge('x', 1) },
        { label: '上 +1', onClick: () => nudge('y', 1) },
        { label: '南 +1', onClick: () => nudge('z', 1) },
        { label: '西 −1', onClick: () => nudge('x', -1) },
        { label: '下 −1', onClick: () => nudge('y', -1) },
        { label: '北 −1', onClick: () => nudge('z', -1) },
      ],
    },
    { type: 'section', label: '時間', visible: anyDyn },
    {
      type: 'toggle',
      label: '暫停此物體（時間凍結）',
      visible: anyDyn,
      get: () => !!first()?.frozen,
      set: (v) => {
        ensureTx();
        for (const e of dyn()) {
          e.userData.puzzleHold = false;
          game.objects.setFrozen(e, v);
        }
      },
    },
  ];
}

export class PropertyPanel {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.body = root.querySelector('.panel-body');
    this.title = root.querySelector('.panel-title');
    this.ctl = null;
    game.bus.on('selection:changed', () => this.rebuild());
    game.bus.on('world:built', () => this.rebuild());
  }
  rebuild() {
    const sel = this.game.manip?.selection || [];
    this.root.classList.toggle('empty', !sel.length);
    if (!sel.length) {
      this.body.innerHTML = '<p class="muted">在世界中點選物體（Shift 可多選），即可在此編輯其屬性。</p>';
      this.ctl = null;
      this.title.textContent = '物體屬性';
      return;
    }
    this.title.textContent = sel.length > 1 ? `物體屬性（${sel.length}）` : '物體屬性';
    this.ctl = renderControls(this.body, buildPropertySchema(this.game), this.game.bus);
  }
  refresh() {
    this.ctl?.refresh();
  }
}
