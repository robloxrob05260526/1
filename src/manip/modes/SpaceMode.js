// 空間操控：成對傳送門、移動與旋轉空間區域。
export function spaceMode(game, tool) {
  const sp = game.space;
  const state = { regionRadius: 4 };
  const place = (which, hit) => {
    if (!hit) return;
    if (hit.entity && hit.entity.isDynamic) {
      game.bus.emit('toast', { text: '傳送門只能放在地形或固定結構上', kind: 'warn' });
      game.bus.emit('sfx', 'error');
      return;
    }
    sp.placePortal(which, hit.point, hit.normal);
  };
  const pickRegion = () => {
    const h = tool.aim({ skipGlass: true });
    if (!h) return;
    const r = sp.selectRegion(h.point, state.regionRadius);
    game.bus.emit('toast', { text: `已選取空間區域：${r.targets.length} 個物體、${r.zones.length} 個區域`, kind: 'info' });
    game.bus.emit('panel:refresh');
  };
  const regionCtl = (label, get, set, min, max, step = 0.5, unit = ' m') => ({
    type: 'slider',
    label,
    min,
    max,
    step,
    unit,
    visible: () => !!sp.region,
    get: () => (sp.region ? get(sp.region) : 0),
    set: (v) => {
      if (!sp.region) return;
      set(sp.region, v);
      sp.updateRegionPreview();
    },
  });
  return {
    id: 'space',
    name: '空間',
    glyph: '◎',
    color: 0xff9d3d,
    aimOptions: { skipGlass: true },
    hints: ['左鍵 放置傳送門 A', '右鍵 放置傳送門 B', 'N 新增一組傳送門', 'T 選取空間區域', '相位玻璃可被傳送門穿透投射'],
    primary: (hit) => place('a', hit),
    secondary: (hit) => place('b', hit),
    key(code) {
      if (code === 'KeyN') sp.newPair();
      if (code === 'KeyT') pickRegion();
    },
    brushRadius: () => (sp.region ? null : state.regionRadius),
    controls: () => [
      { type: 'section', label: '傳送門' },
      {
        type: 'list',
        empty: '尚未建立傳送門',
        items: () =>
          sp.pairs.map((p, i) => ({
            label: `傳送門組 ${i + 1}${p === sp.activePair ? '（使用中）' : ''}`,
            sub: `${p.a ? 'A 已放置' : 'A 未放置'}・${p.b ? 'B 已放置' : 'B 未放置'}${p.a && p.b ? '・已連接' : ''}`,
            color: '#' + sp.pairColors[p.colorIndex][0].toString(16).padStart(6, '0'),
            actions: [
              { label: '使用', onClick: () => ((sp.activePair = p), game.bus.emit('panel:refresh')) },
              { label: '刪除', kind: 'danger', onClick: () => sp.removePair(p) },
            ],
          })),
      },
      { type: 'buttons', items: [{ label: '新增一組 (N)', onClick: () => sp.newPair() }] },
      { type: 'section', label: '空間區域變換' },
      { type: 'slider', label: '選取半徑', min: 1, max: 14, step: 0.5, unit: ' m', get: () => state.regionRadius, set: (v) => (state.regionRadius = v), visible: () => !sp.region },
      { type: 'buttons', items: [{ label: '以準星選取區域 (T)', kind: 'primary', onClick: pickRegion }], visible: () => !sp.region },
      { type: 'info', visible: () => !!sp.region, get: () => `區域內：${sp.region?.targets.length ?? 0} 個物體、${sp.region?.zones.length ?? 0} 個操控區域（橘色線框為預覽）` },
      regionCtl('位移 X（東西）', (r) => r.offset.x, (r, v) => (r.offset.x = v), -30, 30),
      regionCtl('位移 Y（上下）', (r) => r.offset.y, (r, v) => (r.offset.y = v), -20, 30),
      regionCtl('位移 Z（南北）', (r) => r.offset.z, (r, v) => (r.offset.z = v), -30, 30),
      {
        type: 'select',
        label: '旋轉軸',
        visible: () => !!sp.region,
        options: [
          { value: 'y', label: '垂直軸 (Y)' },
          { value: 'x', label: '東西軸 (X)' },
          { value: 'z', label: '南北軸 (Z)' },
        ],
        get: () => sp.region?.axis ?? 'y',
        set: (v) => {
          if (sp.region) {
            sp.region.axis = v;
            sp.updateRegionPreview();
          }
        },
      },
      regionCtl('旋轉角度', (r) => r.angle, (r, v) => (r.angle = v), -180, 180, 5, '°'),
      {
        type: 'buttons',
        visible: () => !!sp.region,
        items: [
          {
            label: '確認變換',
            kind: 'primary',
            onClick: () => {
              const n = sp.confirmRegion();
              game.bus.emit('toast', { text: `空間區域已變換（${n} 個物體）`, kind: 'good' });
            },
          },
          { label: '取消', onClick: () => sp.clearRegion() },
        ],
      },
    ],
  };
}
