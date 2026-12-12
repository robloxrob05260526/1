// 物質定義：每種材質都有真實的物理參數（摩擦、彈性、密度），不只是顏色。
export const MATERIALS = {
  stone: { name: '石材', friction: 0.7, restitution: 0.05, density: 2.4, roughness: 0.9, metalness: 0.0, tint: 0x9aa0ab },
  metal: { name: '金屬', friction: 0.35, restitution: 0.15, density: 7.8, roughness: 0.3, metalness: 0.9, tint: 0xc6ccd6 },
  wood: { name: '木材', friction: 0.6, restitution: 0.25, density: 0.7, roughness: 0.8, metalness: 0.0, tint: 0xb98a5a },
  rubber: { name: '橡膠', friction: 0.9, restitution: 0.9, density: 1.1, roughness: 0.6, metalness: 0.0, tint: 0x555a66 },
  ice: { name: '冰', friction: 0.0, restitution: 0.1, density: 0.9, roughness: 0.05, metalness: 0.1, tint: 0xbfe8ff },
  crystal: { name: '水晶', friction: 0.3, restitution: 0.4, density: 2.6, roughness: 0.1, metalness: 0.2, tint: 0xd59bff },
};

export const MATERIAL_KEYS = Object.keys(MATERIALS);
