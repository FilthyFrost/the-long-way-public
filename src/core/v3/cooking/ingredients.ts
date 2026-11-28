/**
 * What non-pantry items (wild forage, caught fish, cookable frozen packs) mean to the cooking pot.
 * Pure data and lookups.
 */
import { FISH } from '../fishing/species';
import { FORAGE_KINDS } from '../forage/kinds';
import type { ForageCat } from '../forage/types';
import type { IngClass, Ingredient, Taste } from './types';

const T = (salt = 0, sweet = 0, sour = 0, hot = 0, umami = 0): Taste => [salt, sweet, sour, hot, umami];

const BY_CAT: Readonly<Record<ForageCat, { cls: IngClass; taste: Taste } | null>> = {
  mushroom: { cls: 'mushroom', taste: T(0, 0, 0, 0, 2) },
  fruit: { cls: 'fruit', taste: T(0, 2, 1, 0, 0) },
  greens: { cls: 'veg', taste: T(0, 0, 0, 0, 1) },
  root: { cls: 'root', taste: T(0, 1, 0, 0, 0) },
  herb: { cls: 'herb', taste: T(0, 0, 0, 0, 1) },
  nut: { cls: 'nut', taste: T(0, 1, 0, 0, 1) },
  flower: { cls: 'flower', taste: T(0, 1, 0, 0, 0) },
  medicinal: { cls: 'herb', taste: T(0, 0, 0, 0, 0) },
  shore: { cls: 'shellfish', taste: T(1, 0, 0, 0, 2) },
  resource: null,
};

const KIND: Readonly<Record<string, { cls?: IngClass; taste?: Taste; food?: number; raw?: boolean } | null>> = {
  morel: { food: 8, raw: true },
  cactus_fruit: { taste: T(0, 2, 0, 0, 0) },
  saguaro_fruit: { taste: T(0, 2, 0, 0, 0) },
  persimmon: { taste: T(0, 3, 0, 0, 0) },
  bamboo_shoot: { raw: true, food: 8, taste: T(0, 1, 0, 0, 2) },
  nettle: { taste: T(0, 0, 0, 0, 2) },
  purslane: { taste: T(0, 0, 1, 0, 0) },
  potato: { food: 12, taste: T(0, 0, 0, 0, 1), raw: true },
  agave_heart: { raw: true, food: 10, taste: T(0, 3, 0, 0, 0) },
  sichuan_pepper: { cls: 'spice', taste: T(0, 0, 0, 2, 0) },
  chili: { cls: 'spice', taste: T(0, 0, 0, 3, 0) },
  mint: { taste: T(0, 1, 0, 0, 0) },
  pine_needle: null,
  wild_rice: { cls: 'grain', taste: T(0, 1, 0, 0, 0), raw: false },
  rose_hip: { taste: T(0, 1, 2, 0, 0) },
  tea_leaf: { taste: T(0, 0, 0, 0, 1) },
  kelp: { cls: 'veg', taste: T(1, 0, 0, 0, 2) },
  crab: { taste: T(1, 1, 0, 0, 3) },
  honeycomb: { cls: 'sweet', taste: T(0, 3, 0, 0, 0) },
};

const ALL = new Map<string, Ingredient>();

function add(i: Ingredient): void {
  if (ALL.has(i.item)) throw new Error(`ingredient ${i.item} is in the table already`);
  ALL.set(i.item, i);
}

for (const k of FORAGE_KINDS) {
  if (k.id in KIND && KIND[k.id] === null) continue;
  const cat = BY_CAT[k.cat];
  const own = KIND[k.id];
  if (!cat && !own) continue;
  const eat = k.item.eat;
  add({
    item: k.id,
    cls: own?.cls ?? cat!.cls,
    food: own?.food ?? eat?.food ?? 6,
    hp: eat?.hp ?? 0,
    sick: eat?.effect === 'sick2' ? 2 : eat?.effect === 'sick1' ? 1 : 0,
    taste: own?.taste ?? cat!.taste,
    tags: ['forage', k.cat, ...(k.item.tags ?? [])],
    raw: own?.raw ?? true,
    processed: false,
  });
}

// Packaged foods (kept for reference; frozen dumplings, nuggets, and wild nd_mushroom can enter cooking pots via standins.ts)
const PACKED: readonly [string, IngClass, number, Taste, readonly string[], (0 | 1 | 2)?][] = [
  ['food_chips', 'grain', 20, T(2, 0, 0, 0, 1), ['packed', 'crisp']],
  ['food_chips_ginger', 'grain', 26, T(2, 0, 0, 1, 1), ['packed', 'crisp', 'hot']],
  ['food_chips_ginger_xl', 'grain', 40, T(2, 0, 0, 1, 1), ['packed', 'crisp', 'hot']],
  ['food_licorice', 'sweet', 20, T(0, 3, 0, 0, 0), ['packed']],
  ['food_nuggets', 'poultry', 22, T(1, 0, 0, 0, 2), ['packed', 'meat']],
  ['food_dumplings', 'grain', 22, T(1, 0, 0, 0, 2), ['packed', 'dumpling', 'meat']],
  ['food_fish_can', 'fish', 44, T(1, 0, 0, 0, 2), ['packed', 'fish', 'tin']],
  ['food_dog_old', 'meat', 22, T(1, 0, 0, 0, 1), ['packed', 'meat', 'petfood'], 1],
  ['food_cat_old', 'fish', 22, T(1, 0, 0, 0, 1), ['packed', 'fish', 'petfood'], 1],
  ['food_nuts_old', 'nut', 30, T(1, 0, 0, 0, 1), ['packed']],
  ['drink_water', 'liquid', 0, T(), ['water']],
  ['drink_soda', 'liquid', 6, T(0, 2, 1, 0, 0), ['soda']],
  ['drink_cola', 'liquid', 10, T(0, 3, 0, 0, 0), ['soda']],
  ['drink_beer', 'liquid', 12, T(0, 0, 0, 0, 1), ['alcohol']],
  ['drink_spirit', 'liquid', 5, T(0, 0, 0, 1, 0), ['alcohol']],
];
for (const [item, cls, food, taste, tags, sick] of PACKED) add({ item, cls, food, hp: 0, sick: sick ?? 0, taste, tags, raw: true, processed: true });

for (const k of FISH) {
  const sea = k.water === 'sea' || k.water === 'reef';
  add({
    item: k.id,
    cls: k.cls ?? 'fish',
    food: k.food,
    hp: 0,
    sick: 0,
    taste: T(sea ? 1 : 0, 0, 0, 0, k.cls === 'shellfish' ? 3 : 2),
    tags: [k.cls === 'shellfish' ? 'seafood' : k.cls === 'poultry' ? 'meat' : 'fish', sea ? 'sea' : 'fresh', ...(k.cls === 'shellfish' ? ['shellfish'] : []), ...(k.kg[1] >= 1.5 ? ['bigfish'] : [])],
    raw: false,
    processed: false,
  });
}

export function registerIngredients(rows: readonly Ingredient[]): void {
  for (const r of rows) add(r);
}

export function ingredient(item: string): Ingredient | null {
  return ALL.get(item) ?? null;
}

export function ingredients(): Ingredient[] {
  return [...ALL.values()];
}
