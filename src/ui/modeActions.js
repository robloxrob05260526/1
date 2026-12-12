// 每個操控模式的動作定義。桌機版用來顯示按鍵提示，觸控版用來產生螢幕按鈕。
// key：對應的鍵盤按鍵（觸控按鈕會模擬按下）；hold：需要按住；wheel：模擬滾輪。
export const MODE_ACTIONS = {
  object: {
    primary: '選取',
    secondary: '放開',
    actions: [
      { key: 'KeyE', label: '抓取／放開', short: '抓取', icon: 'grab', kbd: 'E' },
      { key: 'KeyQ', label: '投擲', icon: 'throw', kbd: 'Q' },
      { key: 'KeyG', label: '吸附表面', icon: 'snap', kbd: 'G' },
      { key: 'KeyV', label: '拉近', icon: 'pull', kbd: 'V', hold: true },
      { key: 'KeyB', label: '推開', icon: 'push', kbd: 'B', hold: true },
      { key: 'KeyZ', label: '旋轉', icon: 'rotate', kbd: 'Z', hold: true },
      { wheel: -1, label: '推遠', short: '推遠', icon: 'zoom', kbd: '滾輪', touchOnly: true },
    ],
    multi: true,
  },
  gravity: {
    primary: '重力指向表面',
    secondary: '建立重力區域',
    actions: [{ key: 'KeyU', label: '重置重力', icon: 'reset', kbd: 'U' }],
  },
  terrain: {
    primary: '套用筆刷',
    secondary: '降低地形',
    actions: [
      { key: 'KeyP', label: '建立平台', icon: 'platform', kbd: 'P' },
      { wheel: 1, label: '筆刷縮小', icon: 'zoom', kbd: '滾輪', touchOnly: true },
      { wheel: -1, label: '筆刷放大', icon: 'zoom', kbd: '滾輪', touchOnly: true },
    ],
  },
  time: {
    primary: '暫停／恢復物體',
    secondary: '建立時間區域',
    actions: [{ key: 'KeyR', label: '時間倒流', icon: 'rewind', kbd: 'R', hold: true }],
  },
  space: {
    primary: '傳送門 A',
    secondary: '傳送門 B',
    actions: [
      { key: 'KeyN', label: '新增一組傳送門', short: '新傳送門', icon: 'portal', kbd: 'N' },
      { key: 'KeyT', label: '選取空間區域', short: '選取區域', icon: 'region', kbd: 'T' },
    ],
  },
  energy: {
    primary: '能量脈衝',
    secondary: '吸收能量（按住）',
    actions: [
      { key: 'KeyX', label: '注入能量', icon: 'inject', kbd: 'X' },
      { key: 'KeyG', label: '能量球', icon: 'orb', kbd: 'G' },
      { key: 'KeyH', label: '能量場', icon: 'field', kbd: 'H' },
      { key: 'KeyT', label: '轉移能量', icon: 'transfer', kbd: 'T' },
    ],
  },
  rules: {
    primary: '選取物體',
    secondary: '建立規則區域',
    actions: [{ key: 'KeyL', label: '規則編輯器', icon: 'rules', kbd: 'L' }],
  },
};
