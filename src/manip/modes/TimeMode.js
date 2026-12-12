import { zoneListControl, placeZone } from './shared.js';

// 時間操控：全域時間（子彈時間）、局部時間區域、暫停物體、記錄與倒流。
export function timeMode(game, tool) {
  const ts = game.time;
  const state = { zoneScale: 0.25, zoneRadius: 6 };
  const setGlobal = (v) => {
    const old = ts.globalScale;
    tool.tx.begin('time', '全域時間流速', () => ts.setGlobalScale(old));
    ts.setGlobalScale(v);
  };
  const togglePause = (e) => {
    if (!e || !e.isDynamic) {
      game.bus.emit('toast', { text: '只能暫停可移動的物體', kind: 'warn' });
      return;
    }
    if (e.userData.puzzleHold) {
      // 原本由機關支撐的物體：改為玩家的時間鎖定
      e.userData.puzzleHold = false;
      game.bus.emit('toast', { text: `${e.name} 已時間鎖定`, kind: 'info' });
    } else game.objects.setFrozen(e, !e.frozen);
    game.effects.burst(e.mesh.position, 0x7cc8ff, 20, 3);
    game.bus.emit('sfx', 'time');
    game.stats.manipulations++;
  };
  const rewindFor = (sec) => {
    ts.startRewind(tool.selection);
    game._buttonRewind = true;
    setTimeout(() => {
      ts.stopRewind();
      game._buttonRewind = false;
    }, sec * 500);
  };
  return {
    id: 'time',
    name: '時間',
    glyph: '◷',
    color: 0xffc93d,
    hints: ['左鍵 暫停／恢復物體', '右鍵 建立時間區域', '按住 R 倒流（選取物體或全部）', '面板可調全域時間'],
    primary(hit) {
      if (hit?.entity) togglePause(hit.entity);
    },
    secondary(hit) {
      placeZone(game, hit, { type: 'time', radius: state.zoneRadius, timeScale: state.zoneScale });
    },
    controls: () => [
      { type: 'section', label: '全域時間（玩家不受影響）' },
      { type: 'slider', label: '世界流速', min: 0.1, max: 3, step: 0.05, unit: '×', get: () => ts.globalScale, set: setGlobal },
      { type: 'buttons', grid: 4, items: [0.25, 0.5, 1, 2].map((v) => ({ label: `${v}×`, active: () => Math.abs(ts.globalScale - v) < 0.01, onClick: () => setGlobal(v) })) },
      { type: 'section', label: '局部時間區域' },
      { type: 'slider', label: '區域流速', min: 0.05, max: 3, step: 0.05, unit: '×', get: () => state.zoneScale, set: (v) => (state.zoneScale = v) },
      { type: 'slider', label: '區域半徑', min: 2, max: 12, step: 0.5, unit: ' m', get: () => state.zoneRadius, set: (v) => (state.zoneRadius = v) },
      { type: 'buttons', items: [{ label: '在準星處建立（右鍵）', kind: 'primary', onClick: () => placeZone(game, tool.aim(), { type: 'time', radius: state.zoneRadius, timeScale: state.zoneScale }) }] },
      zoneListControl(game, ['time']),
      { type: 'section', label: '物體時間' },
      { type: 'info', get: () => `時間紀錄：${ts.recordedSeconds.toFixed(1)} / 10 秒・已選取 ${tool.selection.length} 個` },
      {
        type: 'buttons',
        items: [
          { label: '暫停／恢復選取', onClick: () => tool.selection.forEach(togglePause), disabled: () => !tool.selection.length },
          {
            label: '解除所有暫停',
            onClick: () => {
              for (const e of game.objects.entities) if (e.frozen && !e.userData.puzzleHold) game.objects.setFrozen(e, false);
            },
          },
        ],
      },
      {
        type: 'buttons',
        items: [
          {
            label: '記錄狀態',
            disabled: () => !tool.selection.length,
            onClick: () => {
              const n = ts.bookmark(tool.selection);
              game.bus.emit('toast', { text: `已記錄 ${n} 個物體的狀態`, kind: 'info' });
              game.bus.emit('sfx', 'time');
            },
          },
          {
            label: '還原狀態',
            disabled: () => !tool.selection.some((e) => ts.bookmarks.has(e)),
            onClick: () => {
              const n = ts.restoreBookmark(tool.selection);
              game.bus.emit('toast', { text: `已還原 ${n} 個物體`, kind: 'info' });
              game.bus.emit('sfx', 'time');
            },
          },
          { label: '倒流 3 秒', onClick: () => rewindFor(3) },
        ],
      },
    ],
  };
}
