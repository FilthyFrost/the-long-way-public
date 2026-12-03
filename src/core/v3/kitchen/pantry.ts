/**
 * The golden kitchen pantry: 28 streamlined, 100%-obtainable core ingredients designed for
 * rich emergent cooking across 3 cookware vessels (pan, pot, bowl).
 *
 * Pure data.
 */
import type { BuffId } from '../cooking/types';

export type Group = 'veg' | 'aromatic' | 'mushroom' | 'fruit' | 'grain' | 'egg' | 'dairy' | 'meat' | 'seafood' | 'misc';
export type Source = 'garden' | 'wild' | 'larder' | 'rod' | 'shore';

export interface Food {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
  readonly group: Group;
  /** scarcity / tier, 1 … 5 */
  readonly star: number;
  /** base food points of one portion when raw/in-pot */
  readonly food: number;
  /** safe to toss in an unheated mixing bowl without heat (false = raw meat/seafood/egg/uncooked grain; eating raw unmixed ingredients directly still triggers D3 unless in RAW_EXEMPT_IDS) */
  readonly raw: boolean;
  readonly tags: readonly string[];
  readonly from: readonly Source[];
  /** tint in pot & on plate (0xRRGGBB) */
  readonly tint: number;
  /** optional magic-catalyst buff contributed when cooked in a dish */
  readonly catalyst?: BuffId;
}

type Row = readonly [id: string, zh: string, en: string, star: number, food: number, raw: 0 | 1, tags: string, from: string, tint: number, catalyst?: BuffId];

const rows = (group: Group, list: readonly Row[]): Food[] =>
  list.map(([id, zh, en, star, food, raw, tags, from, tint, catalyst]) => ({
    id,
    zh,
    en,
    group,
    star,
    food,
    raw: raw === 1,
    tags: [group, ...tags.split(' ').filter(Boolean)],
    from: from.split(' ') as Source[],
    tint,
    ...(catalyst ? { catalyst } : {}),
  }));

export const FOODS: readonly Food[] = [
  ...rows('veg', [
    ['tomato', '番茄', 'Tomato', 1, 10, 1, '', 'garden larder', 0xd8432e],
    ['potato', '土豆', 'Potato', 1, 12, 1, 'root', 'garden wild larder', 0xd9b877, 'hearty'],
    ['onion', '洋葱', 'Onion', 1, 8, 1, 'root', 'garden larder', 0xd9c2a0],
    ['cabbage', '卷心菜', 'Cabbage', 1, 10, 1, 'leaf', 'garden larder', 0xbfd98a],
    ['lettuce', '生菜', 'Lettuce', 1, 8, 1, 'leaf', 'garden larder', 0x9fd06a, 'cool'],
  ]),
  ...rows('aromatic', [
    ['garlic', '大蒜', 'Garlic', 1, 4, 1, '', 'garden larder', 0xf0e8d8],
    ['chili', '辣椒', 'Chilli', 2, 4, 1, 'hot', 'garden wild larder', 0xd6281e, 'warm'],
  ]),
  ...rows('mushroom', [
    ['porcini', '牛肝菌', 'Porcini', 3, 12, 1, '', 'wild larder', 0xa87342, 'lucky'],
    ['chanterelle', '鸡油菌', 'Chanterelle', 3, 12, 1, '', 'wild larder', 0xf0a830, 'lucky'],
  ]),
  ...rows('fruit', [
    ['apple', '苹果', 'Apple', 1, 12, 1, '', 'garden wild larder', 0xd9482e, 'cool'],
    ['watermelon', '西瓜', 'Watermelon', 3, 14, 1, '', 'garden larder', 0xe8485a, 'cool'],
    ['lemon', '柠檬', 'Lemon', 2, 8, 1, 'citrus', 'garden larder', 0xf2dc4a, 'cool'],
  ]),
  ...rows('grain', [
    ['rice', '大米', 'Rice', 1, 12, 0, '', 'garden wild larder', 0xf4f0e4, 'hearty'],
    ['noodle', '干面条', 'Dried noodles', 1, 12, 0, '', 'larder', 0xe8d49a, 'hearty'],
    ['bread', '面包', 'Bread', 1, 20, 1, '', 'larder', 0xc98f4a, 'hearty'],
  ]),
  ...rows('egg', [
    ['egg', '鸡蛋', 'Egg', 1, 10, 0, '', 'larder', 0xf6d56a],
  ]),
  ...rows('dairy', [
    ['milk', '牛奶', 'Milk', 2, 14, 1, '', 'larder', 0xf8f6ee, 'sturdy'],
    ['butter', '黄油', 'Butter', 2, 12, 1, '', 'larder', 0xf4dc7a],
    ['cheese', '奶酪', 'Cheese', 3, 18, 1, '', 'larder', 0xf0c44a, 'sturdy'],
  ]),
  ...rows('meat', [
    ['chicken', '鸡肉', 'Chicken', 2, 14, 0, 'poultry', 'larder', 0xe8c9a0, 'hearty'],
    ['pork', '猪肉', 'Pork', 2, 15, 0, 'redmeat', 'larder', 0xd98a7a, 'sturdy'],
    ['bacon', '培根', 'Bacon', 2, 14, 1, 'cured', 'larder', 0xc45a48, 'sturdy'],
    ['beef', '牛肉', 'Beef', 3, 16, 0, 'redmeat', 'larder', 0xa83a32, 'sturdy'],
  ]),
  ...rows('seafood', [
    ['salmon', '三文鱼', 'Salmon', 3, 14, 0, 'fish', 'rod shore', 0xf2885a, 'lucky'],
    ['shrimp', '大虾', 'Shrimp', 2, 12, 0, 'shell', 'shore rod', 0xf08a6a, 'lucky'],
    ['crab', '螃蟹', 'Crab', 3, 14, 0, 'shell', 'shore wild', 0xd9482a, 'lucky'],
    ['lobster', '龙虾', 'Lobster', 5, 18, 0, 'shell', 'shore', 0xd8382a, 'lucky'],
  ]),
  ...rows('misc', [
    ['honey', '蜂蜜', 'Honey', 2, 12, 1, 'sweet', 'wild larder', 0xe8a82a, 'speed'],
  ]),
];

export const FOOD: Readonly<Record<string, Food>> = Object.fromEntries(FOODS.map((f) => [f.id, f]));

/** the 8 golden ingredients unified directly with wild forage plants (tagged 'forage' for foraging basket compatibility) */
export const FORAGE_UNIFIED: ReadonlySet<string> = new Set(['porcini', 'chanterelle', 'apple', 'potato', 'chili', 'rice', 'crab', 'honey']);

/**
 * Where roadside places keep the 28 golden ingredients so every single one spawns reliably.
 */
export const LARDER_SHELF: Readonly<Record<string, 'dry' | 'fresh' | 'meat' | 'game' | 'sea'>> = {
  rice: 'dry',
  noodle: 'dry',
  bread: 'dry',
  potato: 'dry',
  onion: 'dry',
  garlic: 'dry',
  honey: 'dry',
  tomato: 'fresh',
  cabbage: 'fresh',
  lettuce: 'fresh',
  chili: 'fresh',
  egg: 'fresh',
  milk: 'fresh',
  butter: 'fresh',
  cheese: 'fresh',
  apple: 'fresh',
  lemon: 'fresh',
  watermelon: 'fresh',
  porcini: 'fresh',
  chanterelle: 'fresh',
  chicken: 'meat',
  pork: 'meat',
  bacon: 'meat',
  beef: 'meat',
  salmon: 'sea',
  shrimp: 'sea',
  crab: 'sea',
  lobster: 'sea',
};

/** what comes up in abandoned garden beds behind houses */
export const GARDEN_BED: readonly string[] = ['tomato', 'potato', 'onion', 'cabbage', 'lettuce', 'garlic', 'chili'];

/** regional temperature preferences */
export const LIKES: Readonly<Record<string, 'hot' | 'cold'>> = {
  lemon: 'hot',
  watermelon: 'hot',
  chili: 'hot',
  tomato: 'hot',
  potato: 'cold',
  cabbage: 'cold',
  onion: 'cold',
  pork: 'cold',
  bacon: 'cold',
  butter: 'cold',
  cheese: 'cold',
  beef: 'cold',
};

/** 32 retired non-golden ingredient ids -> nearest golden replacement for lossless save migration */
export const RETIRED_INGREDIENTS: Readonly<Record<string, string>> = {
  carrot: 'potato',
  cucumber: 'lettuce',
  corn: 'potato',
  pepper: 'chili',
  eggplant: 'tomato',
  pumpkin: 'potato',
  broccoli: 'cabbage',
  scallion: 'onion',
  ginger: 'garlic',
  oyster: 'porcini',
  shiitake: 'porcini',
  matsutake: 'chanterelle',
  truffle: 'porcini',
  shepherds: 'lettuce',
  mint: 'lettuce',
  bamboo: 'cabbage',
  berry: 'apple',
  strawberry: 'apple',
  orange: 'lemon',
  banana: 'apple',
  flour: 'bread',
  bean: 'potato',
  wildegg: 'egg',
  duck: 'chicken',
  lamb: 'beef',
  venison: 'beef',
  brookfish: 'salmon',
  trout: 'salmon',
  tuna: 'salmon',
  clam: 'shrimp',
  walnut: 'honey',
  tofu: 'egg',
};

export const TAG_NAME: Readonly<Record<string, { zh: string; en: string }>> = {
  veg: { zh: '蔬菜', en: 'vegetable' },
  aromatic: { zh: '香料', en: 'aromatic' },
  mushroom: { zh: '菌菇', en: 'mushroom' },
  fruit: { zh: '水果', en: 'fruit' },
  grain: { zh: '主食', en: 'staple' },
  egg: { zh: '蛋', en: 'egg' },
  dairy: { zh: '奶制品', en: 'dairy' },
  meat: { zh: '肉', en: 'meat' },
  seafood: { zh: '海鲜', en: 'seafood' },
  misc: { zh: '杂货', en: 'sundry' },
  root: { zh: '根茎', en: 'root' },
  leaf: { zh: '叶菜', en: 'leaf' },
  hot: { zh: '辛辣', en: 'spicy' },
  citrus: { zh: '柑橘', en: 'citrus' },
  poultry: { zh: '禽肉', en: 'poultry' },
  redmeat: { zh: '红肉', en: 'red meat' },
  cured: { zh: '培根', en: 'cured meat' },
  fish: { zh: '鱼', en: 'fish' },
  shell: { zh: '虾蟹', en: 'shellfish' },
  sweet: { zh: '甜料', en: 'sweetener' },
  dumpling: { zh: '冻饺子', en: 'dumplings' },
  nugget: { zh: '冻鸡块', en: 'nuggets' },
};

export function tokenName(token: string, lang: 'zh' | 'en' = 'zh'): string {
  if (token.startsWith('@')) {
    const t = TAG_NAME[token.slice(1)];
    return t ? (lang === 'zh' ? `任意${t.zh}` : `any ${t.en}`) : token;
  }
  return FOOD[token]?.[lang] ?? token;
}

export const SEASONINGS: readonly { id: string; zh: string; en: string }[] = [
  { id: 'salt', zh: '盐', en: 'Salt' },
  { id: 'soy', zh: '酱油', en: 'Soy sauce' },
  { id: 'oil', zh: '食用油', en: 'Oil' },
  { id: 'sugar', zh: '糖', en: 'Sugar' },
  { id: 'vinegar', zh: '醋', en: 'Vinegar' },
  { id: 'pepper_s', zh: '胡椒', en: 'Pepper' },
];

/** how wild forage & fish classes map onto pantry tags for emergent cooking */
export const STAND_INS: Readonly<Record<string, readonly string[]>> = {
  mushroom: ['mushroom'],
  fruit: ['fruit'],
  veg: ['veg', 'leaf'],
  root: ['veg', 'root'],
  herb: ['veg', 'aromatic'],
  spice: ['aromatic', 'hot'],
  flower: ['fruit'],
  nut: ['misc'],
  grain: ['grain'],
  sweet: ['misc', 'sweet'],
  fish: ['seafood', 'fish'],
  shellfish: ['seafood', 'shell'],
  meat: ['meat', 'redmeat'],
  poultry: ['meat', 'poultry'],
  egg: ['egg'],
};
