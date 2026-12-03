/**
 * The kitchen's catalog items:
 *   ing_<id>    the 28 golden ingredients, all edible (with full raw water/temp/buff/sick stats)
 *   cut_<id>    cut versions (inheriting the exact raw eat properties!)
 *   kit_*       the 12 cookware items (3 core vessels: kit_pan, kit_pot, kit_bowl)
 *   dish_<id>   signature & emergent dishes with REAL star-tier default hunger/water/buffs (never +0!)
 */
import { RAW_EXEMPT_IDS, rawUnsafeEffect, type ItemRow } from '../../modcar/items';
import type { Text } from '../../modcar/types';
import type { BuffGrant } from '../cooking/types';
import { defaultDishBuffs, STAR_DEFAULT_FOOD } from './cook';
import { DISHES, WAYS, type DishDef, type Way } from './dishes';
import { DISH_LOOK, FAIL_LOOK, FOOD_LOOK } from './looks';
import { FOOD, FOODS, FORAGE_UNIFIED, tokenName, type Food, type Group } from './pantry';

export interface Portion {
  id: string;
  cut?: 1;
  /** optional raw food override (e.g. caught fish 3-tier weight/rarity nutrition: 6 / 10 / 14) */
  food?: number;
}

export interface PotState {
  items: Portion[];
  done?: number;
  season?: string[];
  stirs?: number;
  toss?: number;
  out?: number;
  /** true once boiling soup has consumed its 0.25 L cooking water for this batch */
  waterSpent?: 1;
}

export interface KitState {
  gas?: number;
  fire?: 0 | 1 | 2;
  on?: string;
  onYaw?: number;
  under?: string;
  /** cooking water in kit_pot (L, 0..1.0; soup boiling requires/consumes 0.25 L) */
  water?: number;
  pot?: PotState;
  food?: Portion & { chops?: number };
}

/** what a dished-up serving carries: dynamic food, water, buffs, optional custom emergent name, and its plate/bowl */
export interface MealState {
  food: number;
  water?: number;
  stars?: number;
  perfect?: 1;
  ware?: string;
  zh?: string;
  en?: string;
  buffs?: readonly BuffGrant[];
}

declare module '../../modcar/items' {
  interface ItemState {
    kit?: KitState;
    meal?: MealState;
    burners?: ItemInstance[];
  }
}

export const INGREDIENT_CAT = { id: 'ingredient', name: { zh: '食材', en: 'Ingredients' }, order: 5 } as const;
export const MEAL_CAT = { id: 'meal', name: { zh: '菜肴', en: 'Dishes' }, order: 6 } as const;
export const COOKWARE_CAT = 'kitchen';

export const ingItem = (id: string): string => `ing_${id}`;
export const cutItem = (id: string): string => `cut_${id}`;
export const dishItem = (id: string): string => `dish_${id}`;

export const STOVE = 'kit_stove';
export const STOVE2 = 'kit_stove2';
export const HOB = 'kit_hob';
export const GAS = 'kit_gas';
export const PLATE = 'kit_plate';
export const BOWL = 'kit_dish';
export const COOLER = 'kit_cooler';
export const SPOILED = 'ing_spoiled';
export const COOLER_DECAY = 0.5;

/** the 3 core cookware vessels (pan, pot, bowl) */
export const VESSEL: Readonly<Record<Way, string>> = { fry: 'kit_pan', boil: 'kit_pot', mix: 'kit_bowl' };
export const WAY_OF: Readonly<Record<string, Way>> = Object.fromEntries((Object.keys(VESSEL) as Way[]).map((w) => [VESSEL[w], w]));

/** retired legacy cookware -> core vessel save migration */
export const RETIRED_COOKWARE: Readonly<Record<string, string>> = {
  kit_grill: 'kit_pan',
  kit_steamer: 'kit_pot',
  kit_oven: 'kit_pot',
  kit_kettle: 'kit_pot',
};

/** Full gas canister duration on high flame (s): 360 s (~15-20 meals per canister; Milestone 3 §6.1) */
export const GAS_FULL = 360;

export function portionOf(item: string): Portion | null {
  if (item.startsWith('ing_') && FOOD[item.slice(4)]) return { id: item.slice(4) };
  if (item.startsWith('cut_') && FOOD[item.slice(4)]) return { id: item.slice(4), cut: 1 };
  return null;
}

export function itemOfPortion(p: Portion): string {
  if (!FOOD[p.id]) return p.id;
  return p.cut && FOOD_LOOK[p.id]?.chop ? cutItem(p.id) : ingItem(p.id);
}

// ------------------------------------------------------------------ the 28 golden ingredients

const GROUP_KG: Readonly<Record<Group, number>> = { veg: 0.2, aromatic: 0.05, mushroom: 0.1, fruit: 0.18, grain: 0.4, egg: 0.06, dairy: 0.3, meat: 0.4, seafood: 0.35, misc: 0.3 };
const KG: Readonly<Record<string, number>> = {
  cabbage: 0.8, lettuce: 0.3, chili: 0.02, watermelon: 3, rice: 0.5, noodle: 0.3, milk: 1, bacon: 0.2,
  salmon: 1.2, shrimp: 0.12, crab: 0.4, lobster: 0.7,
};

const BLURB: Readonly<Record<string, string>> = {
  tomato: '熟透的番茄，入锅煎炒炖汤或拌沙拉酸甜补水，直接生吃会闹肚子。',
  potato: '土豆。耐饿顶饱，煎炒炖煮样样行，生吃会闹肚子。',
  onion: '洋葱，炒出来甜香浓郁，牛肉绝配，生吃会闹肚子。',
  cabbage: '一整颗卷心菜，耐放又脆甜，入锅或拌沙拉更佳。',
  lettuce: '清爽嫩生菜，进搅拌碗做沙拉和三明治的灵魂。',
  garlic: '大蒜。爆锅奇香，入菜提鲜暖胃，直接生啃会闹肚子。',
  chili: '魔法配料·红辣椒！入菜强效暖身抗寒，直接生吃会闹肚子。',
  porcini: '肥厚的牛肝菌，山珍美味，入菜触发幸运星！生吃会闹肚子。',
  chanterelle: '金灿灿的鸡油菌，黄油煎一下满屋飘香，自带幸运星。',
  apple: '红苹果，进搅拌碗做奶昔沙拉或炖果汤清甜补水，生吃会闹肚子。',
  watermelon: '魔法配料·大西瓜！进搅拌碗榨汁或拌沙拉强效冰爽降温解渴，生吃会闹肚子。',
  lemon: '魔法配料·黄柠檬！配蜂蜜或刺身强效降温，直接生吃会闹肚子。',
  rice: '一袋大米。炒饭煮粥耐饿持久，也能在花盆里种稻穗。',
  noodle: '干面条，炒面汤面几分钟就是一顿管饱热饭。',
  bread: '一条面包，可直接吃，配培根奶酪做三明治，也能掰碎当鱼饵。',
  egg: '万能鸡蛋，随便搭什么都能炒出好菜。',
  milk: '一瓶鲜牛奶，直接喝补水补饱，还能入锅做奶汤奶昔。',
  butter: '一块黄油，可直接吃，也是煎牛排龙虾必放的提香升星神器！',
  cheese: '魔法配料·奶酪！可直接吃，入菜触发强效大力士！',
  chicken: '一只鸡腿肉，炖菌菇汤或配蜂蜜香煎都超赞。',
  pork: '五花肉，香煎炖煮都能带来大力士与饱腹感。',
  bacon: '烟熏培根，可直接吃，配蛋或面包就是招牌早饭。',
  beef: '魔法配料·雪花牛排！平底锅一煎即成「香煎牛排」，强效大力士！',
  salmon: '橙红三文鱼，煎排炖汤或搅拌碗做冰爽刺身，自带幸运星！',
  shrimp: '鲜甜大虾，蒜蓉爆炒或煮粥，触发幸运星。',
  crab: '肥美大螃蟹，海鲜面与海皇锅主力，强效幸运星！',
  lobster: '★5 稀世波士顿龙虾！下锅直升五星大餐，传说级幸运与满饱食！',
  honey: '魔法配料·蜂蜜！可直接吃，入菜更能触发强效疾风加速！',
};

const FOOD_GLOSS = 0.22;

const KEEP_GROUP: Readonly<Record<Group, number | null>> = { veg: 72, aromatic: 168, mushroom: 48, fruit: 96, grain: null, egg: 96, dairy: 72, meat: 24, seafood: 24, misc: null };
const KEEP: Readonly<Record<string, number | null>> = {
  potato: 168, onion: 168, cabbage: 96, lettuce: 36,
  tomato: 72,
  garlic: 168, chili: 96,
  apple: 96, lemon: 96, watermelon: 72,
  bread: 96, butter: 96, cheese: 96, milk: 48, bacon: 72,
};

export function keepHours(id: string): number | null {
  const f = FOOD[id];
  if (!f) return null;
  return id in KEEP ? KEEP[id] : KEEP_GROUP[f.group];
}

/**
 * Nominal raw eat definitions for all 28 golden ingredients (shared identically by cut_*):
 *   - D3: all non-exempt raw ingredients carry unified `sick1` and ZERO free raw buffs/healing;
 *     `food` remains nominal so ModGame.consume() / itemInfo.ts applies `rawUnsafeFood` (30%) once.
 *   - Exempt ready-to-eat items (`RAW_EXEMPT_IDS`: bread, cheese, butter, honey, bacon, milk) stay safe.
 */
const RAW_EAT_DEF: Readonly<Record<string, NonNullable<ItemRow['eat']>>> = {
  tomato: { food: 10, hp: 0, water: 6, sec: 2.6, effect: 'sick1' },
  potato: { food: 12, hp: 0, water: -2, sec: 2.8, effect: 'sick1' },
  onion: { food: 8, hp: 0, water: 2, sec: 2.6, effect: 'sick1' },
  cabbage: { food: 10, hp: 0, water: 4, sec: 2.6, effect: 'sick1' },
  lettuce: { food: 8, hp: 0, water: 6, sec: 2.4, effect: 'sick1' },
  garlic: { food: 4, hp: 0, sec: 2.2, effect: 'sick1' },
  chili: { food: 4, hp: 0, water: -8, sec: 2.2, effect: 'sick1' },
  porcini: { food: 12, hp: 0, sec: 2.6, effect: 'sick1' },
  chanterelle: { food: 12, hp: 0, sec: 2.6, effect: 'sick1' },
  apple: { food: 12, hp: 0, water: 8, sec: 2.6, effect: 'sick1' },
  watermelon: { food: 14, hp: 0, water: 25, sec: 2.8, effect: 'sick1' },
  lemon: { food: 8, hp: 0, water: 8, sec: 2.4, effect: 'sick1' },
  rice: { food: 8, hp: 0, water: -4, sec: 2.8, effect: 'sick1' },
  noodle: { food: 8, hp: 0, water: -4, sec: 2.8, effect: 'sick1' },
  bread: { food: 20, hp: 1, sec: 3.0 },
  egg: { food: 10, hp: 0, sec: 2.5, effect: 'sick1' },
  milk: { food: 12, hp: 0, sec: 2.5, buffs: [{ id: 'sturdy', sec: 20, strength: 0.9, slot: 'drink' }] },
  butter: { food: 12, hp: 0, sec: 2.5 },
  cheese: { food: 18, hp: 1, sec: 2.8, buffs: [{ id: 'sturdy', sec: 15, strength: 0.9, slot: 'meal' }] },
  chicken: { food: 12, hp: 0, sec: 3.0, effect: 'sick1' },
  pork: { food: 13, hp: 0, sec: 3.0, effect: 'sick1' },
  bacon: { food: 14, hp: 0, sec: 2.8 },
  beef: { food: 14, hp: 0, sec: 3.0, effect: 'sick1' },
  salmon: { food: 14, hp: 0, sec: 3.0, effect: 'sick1' },
  shrimp: { food: 10, hp: 0, sec: 2.8, effect: 'sick1' },
  crab: { food: 12, hp: 0, sec: 3.0, effect: 'sick1' },
  lobster: { food: 16, hp: 0, sec: 3.0, effect: 'sick1' },
  honey: { food: 12, hp: 1, sec: 2.5, buffs: [{ id: 'speed', sec: 20, strength: 1.0, slot: 'meal' }] },
};

function eatDefFor(id: string, f: Food): NonNullable<ItemRow['eat']> {
  const base = RAW_EAT_DEF[f.id] ?? { food: f.food, hp: 0, sec: 2.8 };
  if (RAW_EXEMPT_IDS.has(id)) return base;
  const { buffs: _dropBuffs, temp: _dropTemp, cure: _dropCure, ...safe } = base;
  return { ...safe, hp: Math.min(0, safe.hp), effect: rawUnsafeEffect(safe.effect) };
}

function ingRow(f: Food): ItemRow {
  const id = ingItem(f.id);
  const look = FOOD_LOOK[f.id];
  const kg = KG[f.id] ?? GROUP_KG[f.group];
  const keep = keepHours(f.id);
  const eat = eatDefFor(id, f);
  return {
    id,
    cat: INGREDIENT_CAT.id,
    name: { zh: f.zh, en: f.en },
    stars: f.star,
    mass: kg,
    carry: kg >= 2 ? 'medium' : 'small',
    salvage: {},
    blurb: BLURB[f.id] ?? '',
    model: `food_${f.id}`,
    paint: look.paint,
    paint2: look.paint2,
    matte: FOOD_GLOSS,
    tags: ['ingredient', ...(FORAGE_UNIFIED.has(f.id) ? ['forage'] : []), ...f.tags],
    ...(f.id === 'milk' ? { drink: { litres: 1, liquid: 'milk' as const, rate: 0.1 } } : { eat }),
    ...(keep ? { perish: { hours: keep, into: SPOILED } } : {}),
  };
}

function cutRow(f: Food): ItemRow | null {
  const look = FOOD_LOOK[f.id];
  if (!look.chop || !look.prep) return null;
  const id = cutItem(f.id);
  const kg = KG[f.id] ?? GROUP_KG[f.group];
  const keep = keepHours(f.id);
  const eat = eatDefFor(id, f);
  const exempt = RAW_EXEMPT_IDS.has(id);
  return {
    id,
    cat: INGREDIENT_CAT.id,
    name: { zh: `切好的${f.zh}`, en: `${f.en}, cut` },
    stars: f.star,
    mass: kg,
    carry: 'small',
    salvage: {},
    blurb: exempt ? `切好的${f.zh}：熟得快，下锅更入味，也可直接吃。` : `切好的${f.zh}：熟得快，下锅更入味；直接生吃会闹肚子。`,
    model: `prep_${look.prep}`,
    paint: look.flesh,
    paint2: look.skin,
    matte: FOOD_GLOSS,
    tags: ['ingredient', 'cut', ...f.tags],
    eat,
    ...(keep ? { perish: { hours: Math.max(12, Math.round(keep / 2)), into: SPOILED } } : {}),
  };
}

export const SPOILED_ITEM: ItemRow = {
  id: SPOILED,
  cat: 'junk',
  name: { zh: '坏掉的食材', en: 'Spoiled food' },
  stars: 0,
  mass: 0.1,
  carry: 'small',
  salvage: {},
  model: 'forage_lump',
  paint: 0x5b4a3a,
  paint2: 0x3a3a28,
  blurb: '放坏了的食材。丢进锅里会做出黑暗料理，生吃准闹肚子。',
  eat: { food: 8, hp: 0, sec: 3.2, effect: 'sick2' },
};

export const INGREDIENT_ITEMS: readonly ItemRow[] = [...FOODS.map(ingRow), ...FOODS.map(cutRow).filter((r): r is ItemRow => r !== null)];

// ------------------------------------------------------------------ the 10 core cookware items (3 core vessels; kit_board & kit_spice retired in Milestone 3)

const T = (zh: string, en: string): Text => ({ zh, en });

export const COOKWARE_ITEMS: readonly ItemRow[] = [
  { id: STOVE, cat: COOKWARE_CAT, name: T('卡式炉', 'Cassette stove'), stars: 2, mass: 1.8, carry: 'medium', salvage: { scrap: 6 }, blurb: '便携的卡式炉。装一罐燃气，放上平底锅或汤锅就能开火。', paint: 0x3e8e87, paint2: 0xede3c8 },
  { id: STOVE2, cat: COOKWARE_CAT, name: T('双头野营炉', 'Two-burner stove'), stars: 3, mass: 3.4, carry: 'medium', salvage: { scrap: 12 }, blurb: '两个炉头并排的野营炉，两口锅能同时开火。', paint: 0xc8553d, paint2: 0xede3c8 },
  { id: HOB, cat: COOKWARE_CAT, name: T('车载电磁炉', 'Induction hob'), stars: 3, mass: 2.4, carry: 'medium', salvage: { scrap: 8, components: 3 }, blurb: '纯电车载电磁炉（低火 450 W / 高火 850 W，零燃气消耗），放在车内或 12 m 内运行发电机旁通电即可开火。', paint: 0xede3c8, paint2: 0x2f3236 },
  { id: GAS, cat: COOKWARE_CAT, name: T('燃气罐', 'Gas canister'), stars: 1, mass: 0.35, carry: 'small', salvage: { scrap: 2 }, blurb: '一罐卡式炉用的燃气（满罐大火可烧 6 分钟，约煮 15–20 顿热饭）。', paint: 0xc8323a, paint2: 0xf4efe2 },
  { id: VESSEL.fry, cat: COOKWARE_CAT, name: T('平底锅', 'Frying pan'), stars: 1, mass: 1.1, carry: 'small', salvage: { scrap: 5 }, blurb: '煎炒烤全能锅！出菜偏力量与速度，牛排一煎就香。', paint: 0x2f3236, paint2: 0xb85c3e },
  { id: VESSEL.boil, cat: COOKWARE_CAT, name: T('汤锅', 'Soup pot'), stars: 1, mass: 1.6, carry: 'small', salvage: { scrap: 6 }, blurb: '炖煮焖汤全能锅！出菜暖身耐饿还自动补水。', paint: 0xd8c29a, paint2: 0x2f3236 },
  { id: VESSEL.mix, cat: COOKWARE_CAT, name: T('搅拌碗', 'Mixing bowl'), stars: 1, mass: 0.4, carry: 'small', salvage: { scrap: 2 }, blurb: '不用火！做沙拉、三明治、刺身、冰镇奶昔果汁，降温又解渴。', paint: 0x7fb3d5, paint2: 0xf4efe2 },
  { id: PLATE, cat: COOKWARE_CAT, name: T('盘子', 'Plate'), stars: 0, mass: 0.3, carry: 'small', salvage: { scrap: 1 }, blurb: '一只盘子；吃完了盘子还在。', paint: 0xf4efe2, paint2: 0x3e8e87 },
  { id: BOWL, cat: COOKWARE_CAT, name: T('碗', 'Bowl'), stars: 0, mass: 0.2, carry: 'small', salvage: { scrap: 1 }, blurb: '一只碗；吃完了碗还在。', paint: 0xf4efe2, paint2: 0xb85c3e },
  {
    id: COOLER,
    cat: COOKWARE_CAT,
    name: T('保温箱', 'Cooler'),
    stars: 2,
    mass: 3.2,
    carry: 'medium',
    salvage: { scrap: 2 },
    blurb: '12 格便携保温箱（0 W 免供电）：食材腐坏减慢一半，且酷热沙漠中最多受 1.25× 影响。',
    paint: 0x3f86b8,
    paint2: 0xf2efe6,
    holds: { slots: 12, accepts: ['*'], maxKg: 30, decay: COOLER_DECAY },
  },
];

// ------------------------------------------------------------------ the dishes (REAL default stats, never +0!)

const MEAL_SEC = 3.5;

export function recipeLine(d: DishDef, lang: 'zh' | 'en' = 'zh'): string {
  const seen = new Map<string, number>();
  for (const t of d.need) seen.set(t, (seen.get(t) ?? 0) + 1);
  const parts = [...seen].map(([t, n]) => `${tokenName(t, lang)}${n > 1 ? ` ×${n}` : ''}`);
  return `${parts.join(lang === 'zh' ? '、' : ', ')} · ${WAYS[d.way][lang]}`;
}

const EMERGENT_BLURB: Readonly<Record<string, string>> = {
  em_fry_meat: '旺火香煎的家常硬菜，焦香扑鼻、吃完整个人充满力量。',
  em_fry_seafood: '热油快煎的鲜美海味，保留大海的鲜甜与香气。',
  em_fry_rice: '粒粒分明的家常炒饭，管饱又香喷喷。',
  em_fry_noodle: '锅气十足的热炒面条，一盘下肚浑身带劲。',
  em_fry_veg: '现炒家常时蔬，脆嫩爽口、营养均衡。',
  em_boil_meat: '小火慢炖的暖身肉锅，连汤带肉暖到心窝。',
  em_boil_seafood: '奶白鲜香的海鲜热汤，补水暖胃又提运。',
  em_boil_noodle: '热气腾腾的一碗汤面，寒风里最治愈的味道。',
  em_boil_rice: '熬得软糯鲜香的热烩粥，养胃又耐饿。',
  em_boil_soup: '清甜润喉的家常热汤，既解渴又暖身。',
  em_mix_salad: '清爽解腻的冰凉拌菜，夏日降温补水首选。',
  em_mix_drink: '现调冰镇鲜果特饮，一口下去透心凉。',
};

function dishRow(d: DishDef): ItemRow {
  const look = DISH_LOOK[d.id];
  const food = STAR_DEFAULT_FOOD[Math.max(1, Math.min(5, d.stars))];
  const water = WAYS[d.way].water;
  const buffs = defaultDishBuffs(d);
  return {
    id: dishItem(d.id),
    cat: MEAL_CAT.id,
    name: { zh: d.zh, en: d.en },
    stars: d.stars,
    mass: 0.4,
    carry: 'small',
    salvage: {},
    blurb: d.emergent ? (EMERGENT_BLURB[d.id] ?? '现做现吃的家常美味。') : `${recipeLine(d)}。`,
    model: `meal_${look.meal}`,
    paint: look.paint,
    paint2: look.paint2,
    matte: FOOD_GLOSS,
    tags: ['meal'],
    eat: { food, hp: d.stars * 2, ...(water > 0 ? { water } : {}), buffs, sec: MEAL_SEC },
    perish: { hours: 48, into: SPOILED },
  };
}

const FAIL_NAMES: Readonly<Record<'mess' | 'burnt' | 'raw', { name: Text; blurb: string; food: number; effect?: 'sick1' }>> = {
  mess: { name: T('可疑黑暗料理', 'Dubious dark dish'), blurb: '锅里混进了毒蘑菇或坏食材……吃下去后果自负！', food: 10, effect: 'sick1' },
  burnt: { name: T('焦炭', 'Charred lump'), blurb: '火开太久了。黑乎乎的一坨，还冒着烟。', food: 4 },
  raw: { name: T('夹生的一锅', 'Half-raw pot'), blurb: '里面还是生的。再煮一会儿就好了，可惜已经出锅。', food: 8, effect: 'sick1' },
};

export const FAIL_ITEMS: readonly ItemRow[] = (['mess', 'burnt', 'raw'] as const).map((k) => ({
  id: dishItem(k),
  cat: MEAL_CAT.id,
  name: FAIL_NAMES[k].name,
  stars: 0,
  mass: 0.4,
  carry: 'small' as const,
  salvage: {},
  blurb: FAIL_NAMES[k].blurb,
  model: `meal_${FAIL_LOOK[k].meal}`,
  paint: FAIL_LOOK[k].paint,
  paint2: FAIL_LOOK[k].paint2,
  matte: FOOD_GLOSS,
  tags: ['meal', 'failed'],
  eat: { food: FAIL_NAMES[k].food, hp: 0, sec: MEAL_SEC, ...(FAIL_NAMES[k].effect ? { effect: FAIL_NAMES[k].effect } : {}) },
}));

export const DISH_ITEMS: readonly ItemRow[] = [...DISHES.map(dishRow), ...FAIL_ITEMS];

export const KITCHEN_ITEMS: readonly ItemRow[] = [...INGREDIENT_ITEMS, SPOILED_ITEM, ...COOKWARE_ITEMS, ...DISH_ITEMS];
