import type { ShopCatalogItem } from '../../shared/types.js';

/**
 * 呼噜岛商店目录。价格、增益均与游戏内经济保持一致：
 * - 零食：喂给小狸，立即提升饥饿度 / 心情 / 亲密度
 * - 配饰：戴在小狸身上（同时只能戴一件）
 * - 岛屿装饰：可以放到 3D 小岛上（可反复摆放 / 收回）
 */
export const SHOP_CATALOG: ShopCatalogItem[] = [
  /* ------------------------------ 零食 ------------------------------ */
  {
    id: 'dried_fish',
    category: 'snack',
    name: '香脆小鱼干',
    description: '晒得香香脆脆的小鱼干，小狸闻到就会竖起耳朵。',
    price: 10,
    emoji: '🐟',
    hungerBoost: 25,
    moodBoost: 10,
    intimacyBoost: 8,
  },
  {
    id: 'cat_can',
    category: 'snack',
    name: '鲜肉猫罐头',
    description: '满满一罐鲜肉，是小狸表现特别棒时的奖励。',
    price: 20,
    emoji: '🥫',
    hungerBoost: 45,
    moodBoost: 18,
    intimacyBoost: 15,
  },
  {
    id: 'catnip_treat',
    category: 'snack',
    name: '猫薄荷曲奇',
    description: '带一点点猫薄荷香气的曲奇，小狸会开心地打呼噜。',
    price: 15,
    emoji: '🍪',
    hungerBoost: 15,
    moodBoost: 30,
    intimacyBoost: 12,
  },

  /* ------------------------------ 配饰 ------------------------------ */
  {
    id: 'acc_scarf',
    category: 'accessory',
    name: '小红领巾',
    description: '小狸的贴身小领巾，软软的，像一团暖暖的晚霞。',
    price: 35,
    emoji: '🧣',
  },
  {
    id: 'acc_bow',
    category: 'accessory',
    name: '珊瑚蝴蝶结',
    description: '珊瑚色的蝴蝶结，戴上它小狸走路都轻轻的。',
    price: 45,
    emoji: '🎀',
  },
  {
    id: 'acc_hat',
    category: 'accessory',
    name: '阳光小草帽',
    description: '去沙滩晒太阳时戴的小草帽，帽檐刚好遮住耳朵。',
    price: 55,
    emoji: '👒',
  },

  /* --------------------------- 3D 岛屿装饰 --------------------------- */
  {
    id: 'decor_bowl',
    category: 'decor',
    name: '小鱼干陶瓷猫碗',
    description: '印着小鱼图案的陶瓷碗，摆在猫屋门口刚刚好。',
    price: 30,
    emoji: '🥣',
  },
  {
    id: 'decor_lantern',
    category: 'decor',
    name: '暖光猫咪路灯',
    description: '天一黑就亮起暖黄的光，照着小狸回家的路。',
    price: 45,
    emoji: '🏮',
  },
  {
    id: 'decor_umbrella',
    category: 'decor',
    name: '沙滩太阳伞',
    description: '插在沙滩上的条纹太阳伞，伞下有一小片阴凉。',
    price: 60,
    emoji: '⛱️',
  },
  {
    id: 'decor_cat_tree',
    category: 'decor',
    name: '三层毛绒猫爬架',
    description: '三层毛绒平台加一个小吊球，是小狸的专属游乐场。',
    price: 80,
    emoji: '🌳',
  },
];

/** 便于按 id 快速查表（商店、喂食、配饰、装饰都复用同一份数据）。 */
export const SHOP_CATALOG_BY_ID: Record<string, ShopCatalogItem> = Object.fromEntries(
  SHOP_CATALOG.map((item) => [item.id, item]),
);

export function getShopItem(itemId: string): ShopCatalogItem | undefined {
  return SHOP_CATALOG_BY_ID[itemId];
}
