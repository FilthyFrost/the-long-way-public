/**
 * How non-pantry items (wild forage, caught fish, cookable frozen foods, toxic items) enter a cooking pot.
 */
import { ingredient } from '../cooking/ingredients';
import type { ClassOf } from './cook';
import { portionOf, SPOILED, type Portion } from './items';
import { STAND_INS } from './pantry';
import { SPOILED_FORAGE } from '../forage/items';

/** items that map directly to a golden pantry ingredient (plus legacy forage twins & road wild mushrooms) */
export const SAME_AS: Readonly<Record<string, string>> = {
  // unified forage twins (kept for any direct lookup)
  porcini: 'porcini',
  chanterelle: 'chanterelle',
  wild_apple: 'apple',
  potato: 'potato',
  chili: 'chili',
  wild_rice: 'rice',
  crab: 'crab',
  honeycomb: 'honey',
  // ND roadside wild mushrooms become safe & tasty porcini when cooked hot!
  nd_mushroom: 'porcini',
};

/** special cookable packaged foods and toxic dark-dish ingredients accepted into pots */
export const SPECIAL_POT_ITEMS: ReadonlySet<string> = new Set([
  'food_dumplings',
  'food_nuggets',
  'fly_agaric',
  SPOILED,
  SPOILED_FORAGE,
]);

const ALSO_SAME: Record<string, string> = {};

export function addSameAs(map: Readonly<Record<string, string>>): void {
  Object.assign(ALSO_SAME, map);
}

export function sameAs(item: string): string | null {
  return SAME_AS[item] ?? ALSO_SAME[item] ?? null;
}

export const classOf: ClassOf = (item) => {
  if (item === 'food_dumplings') return 'dumpling';
  if (item === 'food_nuggets') return 'nugget';
  const i = ingredient(item);
  if (!i || i.processed) return null;
  return STAND_INS[i.cls] ? i.cls : null;
};

export function portionOfItem(item: string): Portion | null {
  const p = portionOf(item);
  if (p) return p;
  if (SPECIAL_POT_ITEMS.has(item)) return { id: item };
  const same = sameAs(item);
  if (same) return { id: same };
  return classOf(item) ? { id: item } : null;
}
