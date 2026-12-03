/**
 * Two-Layer Emergent Cooking Engine + Zelda-Style Magic Catalysts:
 *   Layer 1 (Signature dishes): matches iconic recipes (`pan(beef)` = 香煎牛排, `pan(beef+butter)` = 黄油蒜香牛排,
 *     `pan(food_dumplings)` = 金黄脆底锅贴, etc.) while TOLERATING any extra normal ingredients!
 *   Layer 2 (100% Emergent Fallback): ANY combination of 1–5 normal edible ingredients ALWAYS produces a real,
 *     appetizing, dynamically named dish with real hunger, hydration (pot/bowl), and 1–2 short-burst buffs.
 *   Only fails when: empty, burnt (`焦炭`), undercooked heated raw food (`夹生的一锅`), or containing toxic/spoiled
 *     items (`fly_agaric`, `ing_spoiled` -> `可疑黑暗料理`).
 *
 * Pure: deterministic function of pot state.
 */
import type { BuffGrant, BuffId } from '../cooking/types';
import { ingredient } from '../cooking/ingredients';
import { FORAGE_INDEX, FORAGE_KINDS } from '../forage/kinds';
import { DISH, DISHES, WAYS, type DishDef, type Way } from './dishes';
import { FOOD, STAND_INS } from './pantry';

export const POT_MAX = 5;
export const DONE_UNDER = 0.6;
export const DONE_BURNT = 1.4;
export const DONE_RIGHT: readonly [number, number] = [0.85, 1.15];
const FAIL_FOOD = { mess: 10, burnt: 4, raw: 8, empty: 0 } as const;
export const FOOD_CAP = 95;

/** cooked meal buff duration & strength by star tier (90–150 s normal, 108–180 s perfect) */
export const STAR_BUFF_SEC: readonly number[] = [0, 90, 105, 120, 135, 150];
export const STAR_BUFF_STR: readonly number[] = [0, 1.0, 1.1, 1.25, 1.35, 1.5];
/** default hunger value by star tier (45–95 hunger, strictly rewarding over 16–34 canned goods) */
export const STAR_DEFAULT_FOOD: readonly number[] = [10, 45, 58, 72, 84, 95];

export interface Pot {
  readonly way: Way;
  readonly items: readonly string[];
  /** optional per-item raw food overrides (e.g. caught fish 3-tier weight/rarity nutrition: 6 / 10 / 14) */
  readonly itemFoods?: readonly (number | undefined)[];
  readonly done?: number;
  /** Milestone 3 Zelda-lite: true when stirred/tossed in-pot (or bowl tossed to completion) */
  readonly stirred?: boolean;
  /** alias for `stirred` */
  readonly tossed?: boolean;
  /** @deprecated Retired in Milestone 3 (ignored by cook(); retained only for devTab compile compatibility) */
  readonly cut?: number;
  /** @deprecated Retired in Milestone 3 (ignored by cook(); retained only for devTab compile compatibility) */
  readonly seasoned?: boolean;
  /** real cooking water in a boil pot (L, 0..0.25); omitted by pure recipe-book callers defaults to 0.25 L */
  readonly waterL?: number;
}

/**
 * Milestone 3 §6.1: Whole proteins that remain unchopped when pan-fried alone (or with catalyst garnishes),
 * allowing single-main-protein frying (e.g. steak, chicken leg, fried fish, fried egg, lobster) to achieve `perfect`.
 */
export const WHOLE_PROTEINS: ReadonlySet<string> = new Set([
  'beef',
  'pork',
  'chicken',
  'salmon',
  '@fish',
  'egg',
  'shrimp',
  'crab',
  'lobster',
  'food_dumplings',
  'food_nuggets',
]);

/** Milestone 3 §6.1: Light catalyst garnishes that auto-prep/melt around a whole protein during pan-frying. */
export const CATALYST_GARNISHES: ReadonlySet<string> = new Set([
  'butter',
  'garlic',
  'chili',
  'honey',
  'lemon',
]);

/** True when `id` (or its resolved tags) belongs to `WHOLE_PROTEINS` (including any `@fish` / `fish_*` catch). */
export function isWholeProtein(id: string, tags?: readonly string[]): boolean {
  if (WHOLE_PROTEINS.has(id)) return true;
  if (id.startsWith('fish_')) return true;
  if (tags && tags.includes('fish')) return true;
  const f = FOOD[id];
  if (f && f.tags.includes('fish')) return true;
  return false;
}

/**
 * True when all non-catalyst items in `items` belong to one single `WHOLE_PROTEINS` id/fish
 * (e.g. `[beef]`, `[beef, butter, garlic]`, `[chicken, honey]`, `[fish_carp, lemon]`).
 */
export function isSingleWholeProtein(items: readonly string[], classOf?: ClassOf): boolean {
  let mainId: string | null = null;
  for (let i = 0; i < items.length; i++) {
    const id = items[i];
    if (CATALYST_GARNISHES.has(id)) continue;
    const cls = classOf?.(id);
    const tags = FOOD[id]?.tags ?? (cls ? STAND_INS[cls] : undefined);
    if (!isWholeProtein(id, tags)) return false;
    if (mainId === null) mainId = id;
    else if (mainId !== id) return false;
  }
  return mainId !== null;
}

/** Intrinsic hydration points per portion aligned with RAW_EAT_DEF (dry ingredients yield 0). */
const INGREDIENT_MOISTURE: Readonly<Record<string, number>> = {
  watermelon: 25,
  milk: 20,
  apple: 8,
  lemon: 8,
  tomato: 6,
  lettuce: 6,
  cabbage: 4,
  onion: 2,
  cucumber: 8,
  cactus_fruit: 10,
  saguaro_fruit: 10,
  wild_berry: 6,
  wild_grape: 6,
  persimmon: 6,
  watercress: 4,
  purslane: 4,
  dandelion: 3,
  shepherds_purse: 3,
};

/** Intrinsic water points of one ingredient portion (aligned with RAW_EAT_DEF; dry garlic/bread/cheese = 0). */
export function ingredientMoisture(id: string): number {
  return INGREDIENT_MOISTURE[id] ?? 0;
}

export type Fail = 'mess' | 'burnt' | 'raw' | 'empty';

export interface Outcome {
  readonly dish: DishDef | null;
  readonly fail: Fail | null;
  readonly zh: string;
  readonly en: string;
  readonly stars: number;
  readonly perfect: boolean;
  readonly food: number;
  readonly water: number;
  readonly buffs: readonly BuffGrant[];
  readonly servings: number;
}

export type ClassOf = (item: string) => string | null;

interface Portion {
  id: string;
  zh: string;
  en: string;
  tags: readonly string[];
  food: number;
  star: number;
  raw: boolean;
  toxic: boolean;
  catalyst?: BuffId;
}

const UNCOOKED = new Set(['meat', 'seafood', 'egg', 'grain']);
const TOXIC_ITEMS = new Set(['fly_agaric', 'ing_spoiled', 'forage_spoiled']);

/** priority order for magic catalysts (highest priority first so honey/chili/cool/sturdy/lucky pop clearly) */
const CATALYST_PRIORITY: readonly BuffId[] = ['speed', 'warm', 'cool', 'sturdy', 'lucky', 'hearty'];

function portionOf(id: string, classOf?: ClassOf): Portion | null {
  if (TOXIC_ITEMS.has(id)) {
    return { id, zh: id === 'fly_agaric' ? '毒蝇伞' : '坏食材', en: id, tags: ['toxic'], food: 4, star: 0, raw: false, toxic: true };
  }
  if (id === 'food_dumplings') {
    return { id, zh: '饺子', en: 'Dumplings', tags: ['dumpling', 'grain', 'meat'], food: 22, star: 3, raw: false, toxic: false, catalyst: 'warm' };
  }
  if (id === 'food_nuggets') {
    return { id, zh: '鸡块', en: 'Chicken nuggets', tags: ['nugget', 'meat', 'poultry'], food: 22, star: 3, raw: false, toxic: false, catalyst: 'sturdy' };
  }
  if (id === 'nd_mushroom') {
    return { id, zh: '野蘑菇', en: 'Wild mushroom', tags: ['mushroom', 'veg'], food: 12, star: 2, raw: false, toxic: false, catalyst: 'lucky' };
  }
  const f = FOOD[id];
  if (f) {
    return { id, zh: f.zh, en: f.en, tags: f.tags, food: f.food, star: f.star, raw: f.raw, toxic: false, catalyst: f.catalyst };
  }
  const cls = classOf?.(id);
  const tags = cls ? STAND_INS[cls] : undefined;
  if (!tags) return null;
  const fi = FORAGE_INDEX[id];
  const fk = fi !== undefined ? FORAGE_KINDS[fi] : undefined;
  const catalyst: BuffId | undefined =
    id === 'sichuan_pepper' ? 'warm' :
    id === 'mint' || id === 'cactus_fruit' || id === 'saguaro_fruit' ? 'cool' :
    cls === 'mushroom' || cls === 'shellfish' || cls === 'fish' ? 'lucky' :
    cls === 'fruit' ? 'cool' :
    cls === 'nut' || cls === 'grain' || cls === 'root' ? 'hearty' :
    undefined;
  const ing = ingredient(id);
  return {
    id,
    zh: fk?.name.zh ?? id,
    en: fk?.name.en ?? id,
    tags,
    food: ing?.food ?? Math.max(8, fk?.item.eat?.food ?? 10),
    star: fk?.item.stars ?? 2,
    raw: !tags.some((t) => UNCOOKED.has(t)),
    toxic: false,
    catalyst,
  };
}

const fits = (p: Portion, token: string): boolean => (token.startsWith('@') ? p.tags.includes(token.slice(1)) : p.id === token);

function assign(need: readonly string[], pot: readonly Portion[], k = 0, used: boolean[] = pot.map(() => false)): boolean[] | null {
  if (k === need.length) return used.slice();
  for (let i = 0; i < pot.length; i++) {
    if (used[i] || !fits(pot[i], need[k])) continue;
    used[i] = true;
    const got = assign(need, pot, k + 1, used);
    used[i] = false;
    if (got) return got;
  }
  return null;
}

const KIND_SIZE = new Map<string, number>();
for (const f of Object.values(FOOD)) for (const t of f.tags) KIND_SIZE.set(t, (KIND_SIZE.get(t) ?? 0) + 1);

function weight(d: DishDef): number {
  let w = 0;
  for (const t of d.need) w += t.startsWith('@') ? 4 + 4 / (KIND_SIZE.get(t.slice(1)) ?? 1) : 12;
  return w + 0.6 * d.stars + (d.layer === 'feast' ? 3 : d.layer === 'named' ? 2 : 0);
}

/** light garnish/seasoning items that never stop a 1-ingredient signature dish (e.g. steak + garlic = steak) */
const GARNISH_IDS = new Set(['butter', 'garlic', 'chili', 'honey', 'lemon']);

/** Layer 1 matcher: 2+ need recipes tolerate any extra normal items; 1-need recipes require extras to be duplicates, listed extras, or garnish so combos like chicken+egg or beef+rice don't get hijacked! */
export function makes(d: DishDef, way: Way, pot: readonly Portion[]): boolean {
  if (d.way !== way || d.emergent || pot.length < d.need.length) return false;
  if (pot.some((p) => p.toxic)) return false;
  const need = [...d.need].sort((a, b) => Number(a.startsWith('@')) - Number(b.startsWith('@')));
  const used = assign(need, pot);
  if (!used) return false;
  if (d.need.length === 1 && pot.length > 1) {
    for (let i = 0; i < pot.length; i++) {
      if (used[i]) continue;
      const p = pot[i];
      if (fits(p, d.need[0])) continue;
      if (d.extra.some((tok) => fits(p, tok))) continue;
      if (GARNISH_IDS.has(p.id)) continue;
      return false;
    }
  }
  return true;
}

/** True when a bowl mix contains ONLY fruit/milk/honey (suitable for chilled drinks/smoothies, not salads) */
function isSweetMix(pot: readonly Portion[]): boolean {
  const hasSweet = pot.some((p) => p.tags.includes('fruit') || p.id === 'milk' || p.id === 'honey');
  if (!hasSweet) return false;
  return !pot.some((p) => p.tags.includes('meat') || p.tags.includes('veg') || p.tags.includes('grain') || p.tags.includes('seafood') || p.tags.includes('egg') || p.tags.includes('mushroom') || p.id === 'cheese' || p.id === 'butter');
}

/** Pick the Layer 2 emergent template best matching the pot's dominant ingredients */
function emergentTemplate(way: Way, pot: readonly Portion[]): DishDef {
  const has = (tag: string): boolean => pot.some((p) => p.tags.includes(tag) || p.id === tag);
  if (way === 'fry') {
    if (has('rice')) return DISH.em_fry_rice;
    if (has('noodle')) return DISH.em_fry_noodle;
    if (has('meat')) return DISH.em_fry_meat;
    if (has('seafood')) return DISH.em_fry_seafood;
    return DISH.em_fry_veg;
  }
  if (way === 'boil') {
    if (has('noodle')) return DISH.em_boil_noodle;
    if (has('rice')) return DISH.em_boil_rice;
    if (has('seafood')) return DISH.em_boil_seafood;
    if (has('meat')) return DISH.em_boil_meat;
    return DISH.em_boil_soup;
  }
  // mix (bowl)
  if (isSweetMix(pot)) return DISH.em_mix_drink;
  return DISH.em_mix_salad;
}

/** Synthesize an appetizing dynamic name for any Layer 2 emergent combination */
function emergentName(way: Way, pot: readonly Portion[]): { zh: string; en: string } {
  // Rank ingredients: seafood/meat > mushroom/cheese/egg > grain/fruit > veg/milk > seasoning/butter/honey/chili
  const score = (p: Portion): number => {
    if (p.id === 'lobster') return 100;
    if (p.tags.includes('meat') || p.tags.includes('seafood')) return 80 + p.star;
    if (p.tags.includes('mushroom') || p.id === 'cheese' || p.tags.includes('egg')) return 60 + p.star;
    if (p.tags.includes('grain') || p.tags.includes('fruit')) return 45 + p.star;
    if (p.id === 'butter' || p.id === 'honey' || p.id === 'chili' || p.id === 'garlic' || p.id === 'sichuan_pepper') return 15 + p.star;
    if (p.tags.includes('veg') || p.tags.includes('dairy')) return 35 + p.star;
    return 15 + p.star;
  };
  const unique: Portion[] = [];
  const seen = new Set<string>();
  for (const p of [...pot].sort((a, b) => score(b) - score(a))) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    unique.push(p);
  }
  const hasChili = seen.has('chili') || seen.has('sichuan_pepper');
  const hasHoney = seen.has('honey');
  const hasButter = seen.has('butter');
  const hasCheese = seen.has('cheese');
  const hasMilk = seen.has('milk');
  const hasRice = seen.has('rice');
  const hasNoodle = seen.has('noodle');
  const hasBread = seen.has('bread');
  const p1 = unique[0];
  const p2 = unique.find((p) => p !== p1 && p.id !== 'butter' && p.id !== 'garlic' && p.id !== 'chili' && p.id !== 'honey' && p.id !== 'sichuan_pepper');
  const shownIds = new Set([p1.id, ...(p2 ? [p2.id] : [])]);

  const useChili = hasChili && !shownIds.has('chili') && !shownIds.has('sichuan_pepper');
  const useHoney = !useChili && hasHoney && !shownIds.has('honey');
  const useButter = !useChili && !useHoney && hasButter && !shownIds.has('butter');
  const useCheese = !useChili && !useHoney && !useButter && hasCheese && !shownIds.has('cheese');
  const prefixZh = useChili ? '香辣' : useHoney ? '蜜汁' : useButter ? '黄油' : useCheese ? '芝士' : '';
  const prefixEn = useChili ? 'Spicy ' : useHoney ? 'Honey ' : useButter ? 'Buttered ' : useCheese ? 'Cheesy ' : '';

  if (way === 'fry') {
    if (hasRice && p1.id !== 'rice') return { zh: `${prefixZh}${p1.zh}炒饭`, en: `${prefixEn}${p1.en} fried rice` };
    if (hasNoodle && p1.id !== 'noodle') return { zh: `${prefixZh}${p1.zh}炒面`, en: `${prefixEn}${p1.en} stir-fried noodles` };
    if (hasBread && p1.id !== 'bread') return { zh: `${prefixZh}${p1.zh}煎吐司`, en: `${prefixEn}${p1.en} pan toast` };
    if (p2) return { zh: `${prefixZh}${p1.zh}炒${p2.zh}`, en: `${prefixEn}pan-fried ${p1.en.toLowerCase()} & ${p2.en.toLowerCase()}` };
    const verb = prefixZh === '香辣' ? '煎' : '香煎';
    return { zh: `${prefixZh}${verb}${p1.zh}`, en: `${prefixEn}pan-seared ${p1.en.toLowerCase()}` };
  }
  if (way === 'boil') {
    if (hasNoodle && p1.id !== 'noodle') return { zh: `${prefixZh}${p1.zh}汤面`, en: `${prefixEn}${p1.en} noodle soup` };
    if (hasRice && p1.id !== 'rice') return { zh: `${prefixZh}${p1.zh}鲜粥`, en: `${prefixEn}${p1.en} porridge` };
    if (hasMilk && p1.id !== 'milk') return { zh: `奶油${p1.zh}浓汤`, en: `Creamy ${p1.en.toLowerCase()} soup` };
    if (p2) return { zh: `${prefixZh}${p1.zh}${p2.zh}鲜汤`, en: `${prefixEn}${p1.en} & ${p2.en.toLowerCase()} stew` };
    return { zh: `${prefixZh}热炖${p1.zh}`, en: `${prefixEn}simmered ${p1.en.toLowerCase()}` };
  }
  // mix (bowl)
  if (hasBread && p1.id !== 'bread') return { zh: `${prefixZh}${p1.zh}三明治`, en: `${prefixEn}${p1.en} sandwich` };
  if (hasMilk && (p1.tags.includes('fruit') || p2?.tags.includes('fruit'))) {
    const fr = p1.tags.includes('fruit') ? p1 : p2!;
    return { zh: `冰爽${fr.zh}奶昔`, en: `Chilled ${fr.en.toLowerCase()} shake` };
  }
  if (isSweetMix(pot)) {
    if (p1.id === 'milk' && !p2) return { zh: hasHoney ? '冰爽蜂蜜鲜奶' : '冰镇鲜奶', en: hasHoney ? 'Iced honey milk' : 'Chilled milk' };
    if (p2) return { zh: `冰镇${p1.zh}${p2.zh}饮`, en: `Iced ${p1.en.toLowerCase()} & ${p2.en.toLowerCase()} drink` };
    if (p1.id === 'honey') return { zh: '冰爽蜂蜜饮', en: 'Iced honey drink' };
    return { zh: `冰镇${p1.zh}汁`, en: `Iced ${p1.en.toLowerCase()} juice` };
  }
  if (hasNoodle) return { zh: `${prefixZh}凉拌${p1.id === 'noodle' ? '面' : `${p1.zh}面`}`, en: `${prefixEn}cold tossed noodles` };
  if (p2) return { zh: `${prefixZh}${p1.zh}${p2.zh}沙拉`, en: `${prefixEn}${p1.en} & ${p2.en.toLowerCase()} salad` };
  return { zh: `冰爽凉拌${p1.zh}`, en: `Chilled ${p1.en.toLowerCase()} bowl` };
}

/** Calculate 1–2 short-burst buffs from cookware base + highest-priority Zelda magic catalyst */
export function mealBuffsOf(way: Way, pot: readonly Portion[], stars: number, perfect: boolean): BuffGrant[] {
  const s = Math.max(1, Math.min(5, Math.round(stars)));
  const sec = Math.round(STAR_BUFF_SEC[s] * (perfect ? 1.2 : 1));
  const baseStr = STAR_BUFF_STR[s];

  const baseBuff: BuffId =
    way === 'fry'
      ? (pot.some((p) => p.tags.includes('meat') || p.id === 'cheese' || p.id === 'bacon' || p.tags.includes('nugget')) ? 'sturdy' : pot.some((p) => p.id === 'honey' || p.tags.includes('fruit')) ? 'speed' : 'hearty')
      : way === 'boil'
        ? (pot.some((p) => p.tags.includes('grain') || p.id === 'potato') && !pot.some((p) => p.id === 'chili') ? 'hearty' : 'warm')
        : 'cool';

  // Pick strongest magic catalyst present in the pot
  let catBuff: BuffId | null = null;
  for (const cid of CATALYST_PRIORITY) {
    if (pot.some((p) => p.catalyst === cid)) {
      catBuff = cid;
      break;
    }
  }
  if (!catBuff || catBuff === baseBuff) {
    const boosted = catBuff === baseBuff ? Math.min(1.8, Math.round((baseStr + 0.25) * 100) / 100) : baseStr;
    return [{ id: baseBuff, sec, strength: boosted, slot: 'meal' }];
  }
  return [
    { id: baseBuff, sec, strength: baseStr, slot: 'meal' },
    { id: catBuff, sec, strength: baseStr, slot: 'meal' },
  ];
}

/** Default buffs for a dish definition (used for DevPanel-spawned dishes and item cards) */
export function defaultDishBuffs(d: DishDef): BuffGrant[] {
  const pot: Portion[] = [];
  for (const tok of d.need) {
    if (!tok.startsWith('@') && FOOD[tok]) {
      const p = portionOf(tok);
      if (p) pot.push(p);
    } else if (tok === '@meat') {
      const p = portionOf('beef');
      if (p) pot.push(p);
    } else if (tok === '@seafood') {
      const p = portionOf('salmon');
      if (p) pot.push(p);
    } else if (tok === '@mushroom') {
      const p = portionOf('porcini');
      if (p) pot.push(p);
    } else if (tok === '@fruit') {
      const p = portionOf('watermelon');
      if (p) pot.push(p);
    } else if (tok === '@veg') {
      const p = portionOf('tomato');
      if (p) pot.push(p);
    } else if (tok === '@dumpling') {
      const p = portionOf('food_dumplings');
      if (p) pot.push(p);
    } else if (tok === '@nugget') {
      const p = portionOf('food_nuggets');
      if (p) pot.push(p);
    }
  }
  return mealBuffsOf(d.way, pot, d.stars, false);
}

/** Match Layer 1 signature dish, or fall back to Layer 2 emergent template (never null for valid edible combos) */
export function dishOf(way: Way, items: readonly string[], classOf?: ClassOf): DishDef | null {
  if (items.length === 0) return null;
  const pot: Portion[] = [];
  for (const id of items) {
    const p = portionOf(id, classOf);
    if (!p || p.toxic) return null;
    pot.push(p);
  }
  let best: DishDef | null = null;
  let bw = -1;
  for (const d of DISHES) {
    if (!makes(d, way, pot)) continue;
    const w = weight(d);
    if (w > bw) {
      best = d;
      bw = w;
    }
  }
  return best ?? emergentTemplate(way, pot);
}

const FAILED: Readonly<Record<Fail, { zh: string; en: string }>> = {
  mess: { zh: '可疑黑暗料理', en: 'Dubious dark dish' },
  burnt: { zh: '焦炭', en: 'Charred lump' },
  raw: { zh: '夹生的一锅', en: 'Half-raw pot' },
  empty: { zh: '空锅', en: 'Empty pot' },
};

function failed(fail: Fail): Outcome {
  return { dish: null, fail, zh: FAILED[fail].zh, en: FAILED[fail].en, stars: 0, perfect: false, food: FAIL_FOOD[fail], water: 0, buffs: [], servings: 1 };
}

/** Compute dynamic star tier (1–5) from base dish stars, ingredient rarity, count, and butter/garlic bonus */
function computeStars(dish: DishDef, pot: readonly Portion[]): number {
  let stars = dish.stars;
  const maxIngStar = pot.reduce((m, p) => Math.max(m, p.star), 1);
  if (pot.some((p) => p.id === 'lobster')) stars = 5;
  else {
    const uniqueCount = new Set(pot.map((p) => p.id)).size;
    if (uniqueCount >= 5) stars = Math.max(stars, 5);
    else if (uniqueCount >= 4) stars = Math.max(stars, 4);
    else if (uniqueCount >= 3 || maxIngStar >= 3) stars = Math.max(stars, 3);
    else if (uniqueCount >= 2) stars = Math.max(stars, 2);
    if (pot.some((p) => p.id === 'butter') && pot.some((p) => p.tags.includes('meat') || p.tags.includes('seafood') || p.tags.includes('mushroom'))) {
      stars = Math.min(5, stars + (stars < 4 ? 1 : 0));
    }
  }
  return Math.max(1, Math.min(5, stars));
}

export function cook(pot: Pot, classOf?: ClassOf): Outcome {
  const items = pot.items.slice(0, POT_MAX);
  if (items.length === 0) return failed('empty');
  const way = WAYS[pot.way];
  const done = way.heats ? pot.done ?? 1 : 1;
  if (way.heats && done > DONE_BURNT) return failed('burnt');
  const portions = items.map((id) => portionOf(id, classOf));
  if (portions.some((p) => p === null || p.toxic)) return failed('mess');
  const ps = portions as Portion[];
  // Undercooked check: boil pots ALWAYS require real heat (>= DONE_UNDER) even for raw-safe ingredients;
  // other heated vessels pulled off too early with unsafe raw items, OR unheated bowl containing unsafe raw items not allowed by Layer-1 raw recipes
  if (pot.way === 'boil' && done < DONE_UNDER) return failed('raw');
  const uncooked = ps.filter((p) => !p.raw);
  if (way.heats && done < DONE_UNDER && uncooked.length > 0) return failed('raw');

  const dish = dishOf(pot.way, items, classOf)!;
  if (!way.heats && uncooked.length > 0) {
    const allowedRaw =
      !dish.emergent &&
      dish.raw &&
      uncooked.every((p) => dish.need.some((tok) => fits(p, tok)) || dish.extra.some((tok) => fits(p, tok)));
    if (!allowedRaw) return failed('raw');
  }
  let stars = computeStars(dish, ps);
  // Prevent zero-fuel cold bowls from reaching ★4-5 off cheap ★1 aromatics/veggies alone
  if (!way.heats && dish.emergent && !ps.some((p) => p.star >= 3)) stars = Math.min(stars, 3);
  let rawSum = 0;
  for (let i = 0; i < ps.length; i++) rawSum += pot.itemFoods?.[i] ?? ps[i].food;
  const uniqueCount = new Set(ps.map((p) => p.id)).size;
  const rightHeat = !way.heats || (done >= DONE_RIGHT[0] && done <= DONE_RIGHT[1]);
  const tossedOrStirred = !!pot.stirred || !!pot.tossed;
  const perfect =
    pot.way === 'fry'
      ? rightHeat && tossedOrStirred && (isSingleWholeProtein(items, classOf) || uniqueCount >= 2)
      : rightHeat && tossedOrStirred && uniqueCount >= 2;
  const servings = items.length >= 4 && rawSum >= 44 ? 2 : 1;

  // Calibrated for 3× compact survival (45–95 satiety on all real cooked meals vs 16–34 canned goods):
  //   - Smooth quadratic ease-in from rawPerServ 4 -> 10 preserves strict FIX-5 anti-alchemy on tiny
  //     single aromatics (1 garlic/chili <= 8 even if perfect) without a discontinuous cliff.
  //   - Concave ingredient mass scaling + star-tier culinary bonus spreads ★1–★5 cleanly across 45–95
  //     so ★5 feasts outshine ★3 staples and boiled soups reward their 0.25 L water investment.
  const rawPerServ = rawSum / servings;
  const mealRamp = Math.max(0, Math.min(1, (rawPerServ - 4) / 6));
  const mealT = mealRamp * mealRamp;
  const effMass = Math.min(rawPerServ, 24) + Math.max(0, rawPerServ - 24) * 0.45;
  const massGain = pot.way === 'boil' ? 1.15 : pot.way === 'fry' ? 1.1 : 1.0;
  const baseBonus =
    mealT *
    ((way.heats ? 27 : 20) +
      stars * (way.heats ? 7.0 : 5.5) +
      Math.min(3, uniqueCount - 1) * 3.0 +
      (pot.way === 'boil' ? 2 : 0));
  const cap = rawPerServ <= 4 ? Math.round(rawPerServ * 2) : FOOD_CAP;
  const baseFood = Math.max(1, Math.min(cap, Math.round(effMass * massGain + baseBonus)));
  const food = Math.min(cap, Math.round(baseFood * (perfect ? 1.12 : 1)));

  // Strict volumetric water conservation: soups hydrate solely from real water added (0.25 L = 25 pts) + ingredient moisture;
  // cold bowls hydrate solely from ingredient moisture (dry garlic/bread/cheese = 0); frying yields 0.
  let ingWater = 0;
  for (let i = 0; i < ps.length; i++) ingWater += ingredientMoisture(ps[i].id);
  let water = 0;
  if (pot.way === 'boil') {
    const usedWaterL = pot.waterL !== undefined ? Math.max(0, Math.min(0.25, pot.waterL)) : 0.25;
    water = Math.floor((usedWaterL * 100 + ingWater) / servings);
  } else if (pot.way === 'mix') {
    water = Math.floor(ingWater / servings);
  }

  const buffs = mealBuffsOf(pot.way, ps, stars, perfect);
  const title = dish.emergent ? emergentName(pot.way, ps) : { zh: dish.zh, en: dish.en };

  return { dish, fail: null, zh: title.zh, en: title.en, stars, perfect, food, water, buffs, servings };
}

/** Generate a valid sample pot for a dish (for recipe book / tests) */
export function potOf(d: DishDef): string[] {
  const all = Object.values(FOOD);
  const choices = d.need.map((t) => {
    if (t === '@dumpling') return ['food_dumplings'];
    if (t === '@nugget') return ['food_nuggets'];
    return t.startsWith('@') ? all.filter((f) => f.tags.includes(t.slice(1))).sort((a, b) => a.star - b.star).map((f) => f.id) : [t];
  });
  const out: string[] = [];
  const walk = (k: number): boolean => {
    if (k === choices.length) return dishOf(d.way, out) === d;
    for (const id of choices[k]) {
      if (out.includes(id) && choices[k].length > 1) continue;
      out.push(id);
      if (walk(k + 1)) return true;
      out.pop();
    }
    return false;
  };
  if (walk(0)) return out.slice();
  return choices.map((c) => c[0]);
}

export function dishesWith(id: string): { named: DishDef[]; kind: DishDef[] } {
  const f = FOOD[id];
  const named: DishDef[] = [];
  const kind: DishDef[] = [];
  if (!f) return { named, kind };
  for (const d of DISHES) {
    if (d.emergent) continue;
    if (d.need.includes(id) || d.extra.includes(id)) named.push(d);
    else if ([...d.need, ...d.extra].some((t) => t.startsWith('@') && f.tags.includes(t.slice(1)))) kind.push(d);
  }
  return { named, kind };
}
