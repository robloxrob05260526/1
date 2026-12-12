// 全域常數與效能上限。所有系統都從這裡讀取上限，避免無限制建立物件。
export const CONFIG = {
  physics: {
    fixedStep: 1 / 60,
    maxSubSteps: 6,
    defaultGravity: 20,
    maxGravity: 40,
    killY: -70,
    playerKillY: -27, // 掉進深淵即重新定位（物體則可留在谷底供倒流）
  },
  terrain: {
    samples: 81, // 每邊取樣點
    elementSize: 3, // 每格公尺
    minHeight: -40,
    maxHeight: 40,
  },
  limits: {
    entities: 160, // 所有受管理物體
    spawnedProps: 40, // 玩家自行生成的物體
    fragments: 48, // 破壞產生的碎塊
    orbs: 16,
    zones: 10,
    portalPairs: 3,
    fields: 6,
    rules: 12,
    presets: 10,
    platforms: 8,
    multiSelect: 12,
    rewindSeconds: 10,
    recordInterval: 0.1,
  },
  player: {
    radius: 0.55,
    walkSpeed: 7,
    sprintSpeed: 12,
    jumpSpeed: 9,
    maxEnergy: 100,
    energyRegen: 3,
  },
  energy: {
    volatileThreshold: 50,
    pulseCost: 8,
    orbCost: 15,
    fieldCost: 25,
    giveAmount: 20,
    absorbRate: 45,
    receptorCapacity: 100,
  },
  difficulties: {
    normal: { id: 'normal', name: '普通', desc: '世界正在崩壞，但仍給你時間。', glitchInterval: 0, timeLimit: 0, regenMul: 1 },
    hard: { id: 'hard', name: '困難', desc: '現實故障頻繁發生，限時 20 分鐘內修復能源塔。', glitchInterval: 45, timeLimit: 20 * 60, regenMul: 0.8 },
    chaos: { id: 'chaos', name: '混沌', desc: '規則每 25 秒崩解一次，限時 12 分鐘，能量回復減半。', glitchInterval: 25, timeLimit: 12 * 60, regenMul: 0.5 },
  },
};

export const COLORS = {
  red: { name: '紅色', hex: 0xff4d5e },
  blue: { name: '藍色', hex: 0x3d8bff },
  green: { name: '綠色', hex: 0x3ddc84 },
  yellow: { name: '黃色', hex: 0xffc93d },
  purple: { name: '紫色', hex: 0xb26bff },
  white: { name: '白色', hex: 0xe8ecf4 },
};

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
