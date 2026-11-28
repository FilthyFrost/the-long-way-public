/**
 * Visual models and color pairs for the 28 golden ingredients (whole + cut) and all dishes.
 * Pure data.
 */
import { DISH } from './dishes';
import { FOOD } from './pantry';

export type Prep =
  | 'slices' | 'dice' | 'shreds' | 'wedges' | 'florets' | 'caps' | 'fillet'
  | 'mince' | 'strips' | 'beef_slices' | 'egg' | 'mound' | 'nest' | 'pool';

export const PREPS: readonly Prep[] = [
  'slices', 'dice', 'shreds', 'wedges', 'florets', 'caps', 'fillet',
  'mince', 'strips', 'beef_slices', 'egg', 'mound', 'nest', 'pool',
];

export interface FoodLook {
  readonly paint: number;
  readonly paint2: number;
  readonly prep: Prep | null;
  readonly flesh: number;
  readonly skin: number;
  readonly chop: boolean;
}

type FoodRow = readonly [paint: number, paint2: number, prep: Prep | null, flesh: number, skin: number, chop?: 0];

const FOOD_ROWS: Readonly<Record<string, FoodRow>> = {
  // vegetables (5)
  tomato: [0xd8432e, 0x4f8a3a, 'wedges', 0xe8604a, 0xd8432e],
  potato: [0xc9a468, 0x8a6a40, 'dice', 0xf0dc9a, 0xe8cc80],
  onion: [0xc88a45, 0xe8dcc0, 'shreds', 0xf4ecd8, 0xe8d8b0],
  cabbage: [0xb4d684, 0x7fb060, 'shreds', 0xd4e89a, 0xa9cf7a],
  lettuce: [0x8fca5a, 0xd4e89a, 'shreds', 0xa9d870, 0xd4e89a],
  // aromatics (2)
  garlic: [0xf0e8d8, 0xc9b890, 'mince', 0xf4ecd0, 0xe8dcb0],
  chili: [0xd6281e, 0x4f8a3a, 'mince', 0xd6281e, 0xf0c060],
  // mushrooms (2)
  porcini: [0xa86a38, 0xf0e0c0, 'caps', 0xa86a38, 0xf0e0c0],
  chanterelle: [0xf0a830, 0xd88a20, 'caps', 0xf0a830, 0xf6c860],
  // fruit (3)
  apple: [0xd8382e, 0x5fa84a, 'wedges', 0xf8e8b0, 0xd8382e],
  watermelon: [0x3f8a3a, 0x1f5a2a, 'dice', 0xe8404a, 0x3f8a3a],
  lemon: [0xf4d83a, 0xa8a030, 'slices', 0xf8e880, 0xf4d83a],
  // grain (3)
  rice: [0xe8dcc0, 0xc8323a, 'mound', 0xf4f0e4, 0xe8e0cc, 0],
  noodle: [0xf0d890, 0xc8323a, 'nest', 0xf0d890, 0xe8c870, 0],
  bread: [0xc98a45, 0xf0d8a0, 'slices', 0xf0d8a0, 0xc98a45],
  // egg & dairy (4)
  egg: [0xf0d8b8, 0xfaf0e0, 'egg', 0xf4b82a, 0xfaf6ea, 0],
  milk: [0x3a6a9a, 0x9fc4e8, 'pool', 0xfaf6ea, 0xffffff, 0],
  butter: [0xf4d870, 0xf0f0e8, 'dice', 0xf4d870, 0xf8e490, 0],
  cheese: [0xf0b83a, 0xd8902a, 'dice', 0xf0b83a, 0xf8d060],
  // meat (4)
  chicken: [0xf0b8a0, 0xf4d8b0, 'dice', 0xf0b8a0, 0xf4c8b0],
  pork: [0xe07a7a, 0xf8e8e0, 'strips', 0xe07a7a, 0xf8e8e0],
  bacon: [0xb8483a, 0xf4d8c8, 'strips', 0xb8483a, 0xf4d8c8],
  beef: [0xa82a2a, 0xf8ece0, 'beef_slices', 0xb22828, 0xf8ece0],
  // seafood (4)
  salmon: [0x7a8a9a, 0xe8e8e8, 'fillet', 0xf08a5a, 0x7a8a9a],
  shrimp: [0xe8a090, 0xd86a4a, null, 0xe8a090, 0xd86a4a, 0],
  crab: [0xc84a2a, 0xe06a3a, null, 0xc84a2a, 0xe06a3a, 0],
  lobster: [0xb8302a, 0xd84a30, null, 0xb8302a, 0xd84a30, 0],
  // misc (1)
  honey: [0xe8a020, 0x8a5a2a, 'pool', 0xe8a020, 0xf8c850, 0],
};

export const FOOD_LOOK: Readonly<Record<string, FoodLook>> = Object.fromEntries(
  Object.entries(FOOD_ROWS).map(([id, [paint, paint2, prep, flesh, skin, chop]]) => [id, { paint, paint2, prep, flesh, skin, chop: chop !== 0 }]),
);

export type Meal =
  | 'stirfry' | 'cutlet' | 'fish' | 'egg' | 'omelette' | 'friedrice' | 'noodles' | 'toast' | 'pancake' | 'sandwich' | 'skewer' | 'roast' | 'shell'
  | 'sashimi' | 'dumpling' | 'stuffed' | 'curry' | 'cookie' | 'loaf' | 'soup' | 'stew' | 'noodlesoup' | 'congee' | 'ricebowl' | 'salad' | 'custard'
  | 'hotpot' | 'glass' | 'mug' | 'pie' | 'pizza' | 'cake' | 'mess' | 'burnt';

export const MEALS: readonly Meal[] = [
  'stirfry', 'cutlet', 'fish', 'egg', 'omelette', 'friedrice', 'noodles', 'toast', 'pancake', 'sandwich', 'skewer', 'roast', 'shell',
  'sashimi', 'dumpling', 'stuffed', 'curry', 'cookie', 'loaf', 'soup', 'stew', 'noodlesoup', 'congee', 'ricebowl', 'salad', 'custard',
  'hotpot', 'glass', 'mug', 'pie', 'pizza', 'cake', 'mess', 'burnt',
];

export interface DishLook {
  readonly meal: Meal;
  readonly paint: number;
  readonly paint2: number;
  readonly bowl: boolean;
}

const BOWLS: ReadonlySet<Meal> = new Set<Meal>(['soup', 'stew', 'noodlesoup', 'congee', 'ricebowl', 'salad', 'custard', 'hotpot', 'glass', 'mug']);

type DishRow = readonly [meal: Meal, paint: number, paint2: number];

const DISH_ROWS: Readonly<Record<string, DishRow>> = {
  // Layer 2 emergent templates
  em_fry_meat: ['cutlet', 0x9a5230, 0x6fb84a],
  em_fry_seafood: ['shell', 0xe8603a, 0xf4d83a],
  em_fry_rice: ['friedrice', 0xf0d070, 0x6fb84a],
  em_fry_noodle: ['noodles', 0xd8a850, 0x6fb84a],
  em_fry_veg: ['stirfry', 0x6fb84a, 0xe8a03a],
  em_boil_meat: ['stew', 0x8a4a2a, 0xb87850],
  em_boil_seafood: ['soup', 0xf0e0c8, 0xe8603a],
  em_boil_noodle: ['noodlesoup', 0xd8b070, 0x6fb84a],
  em_boil_rice: ['congee', 0xe8dcc0, 0x5fae4a],
  em_boil_soup: ['soup', 0xd8c070, 0x6fb84a],
  em_mix_salad: ['salad', 0x8fca5a, 0xd8432e],
  em_mix_drink: ['glass', 0xf08a6a, 0xf8e080],

  // Layer 1 pan dishes
  steak: ['cutlet', 0x7a3a22, 0x5fa84a],
  butter_steak: ['cutlet', 0x6e321a, 0xf4d870],
  porcini_beef: ['stirfry', 0x8a4028, 0xa86a38],
  onion_beef: ['stirfry', 0x8a4028, 0xf0e0b8],
  chili_beef: ['stirfry', 0x9a3022, 0xd6281e],
  salmon_steak: ['cutlet', 0xf08a5a, 0x6fb84a],
  garlic_shrimp: ['shell', 0xf07050, 0xf0e8c0],
  butter_chanterelle: ['stirfry', 0xf0a830, 0xf4e090],
  tomato_egg: ['stirfry', 0xe0482e, 0xf4c84a],
  veg_egg: ['stirfry', 0x6fb84a, 0xf4c84a],
  bacon_egg: ['egg', 0xf4b82a, 0xb8483a],
  fried_egg: ['egg', 0xf4b82a, 0x5fae4a],
  cheese_omelette: ['omelette', 0xf4c84a, 0xf0b83a],
  cheese_toast: ['toast', 0xe8b060, 0xf0b83a],
  french_toast: ['toast', 0xe8a850, 0xe8a020],
  egg_fried_rice: ['friedrice', 0xf0d070, 0x6fb84a],
  bacon_fried_rice: ['friedrice', 0xf0d070, 0xb8483a],
  fried_noodle: ['noodles', 0xd8a850, 0x6fb84a],
  cabbage_bacon: ['stirfry', 0xb4d684, 0xb8483a],
  potato_hash: ['stirfry', 0xe8c060, 0xb87838],
  pork_belly: ['cutlet', 0xb85838, 0xf4d8c0],
  honey_chicken: ['roast', 0xc8782a, 0xe8a82a],
  pan_dumplings: ['dumpling', 0xe8b860, 0x8a4a2a],
  crispy_nuggets: ['cutlet', 0xe8a83a, 0xc85a2a],

  // Layer 1 pot dishes
  potato_beef: ['stew', 0x8a4a2a, 0xe8c070],
  potato_stew: ['stew', 0xc8a460, 0x6fb84a],
  pork_stew: ['stew', 0x9a3822, 0xe89040],
  tomato_beef: ['stew', 0xc8402a, 0x8a4028],
  beef_noodle: ['noodlesoup', 0x8a4a2a, 0x7a3a22],
  mushroom_chicken: ['hotpot', 0xd8b870, 0xa86a38],
  cream_mushroom: ['soup', 0xf0e4c8, 0x8a5a3a],
  mushroom_soup: ['soup', 0xa87848, 0xf0e0c0],
  chili_stew: ['hotpot', 0xc83022, 0x8a4028],
  salmon_soup: ['soup', 0xf0e8d0, 0xf08a5a],
  shrimp_congee: ['congee', 0xf08a70, 0x5fae4a],
  tomato_egg_noodle: ['noodlesoup', 0xe0583a, 0xf4c84a],
  egg_drop: ['soup', 0xe0583a, 0xf4d060],
  hot_dumplings: ['dumpling', 0xf4f0e4, 0x5fae4a],
  honey_lemon_tea: ['mug', 0xe8c040, 0xf4d83a],

  // Layer 1 bowl dishes
  salmon_sashimi: ['sashimi', 0xf08a5a, 0xf4a070],
  beef_tartare: ['sashimi', 0xa8322a, 0xf4c84a],
  blt_sandwich: ['sandwich', 0xb8483a, 0x8fca5a],
  cheese_sandwich: ['sandwich', 0xf0b83a, 0x8fca5a],
  caesar_salad: ['salad', 0x8fca5a, 0xf0d8a0],
  watermelon_juice: ['glass', 0xe8404a, 0x4fb06a],
  iced_lemon_honey: ['glass', 0xf4e060, 0xe8a820],
  fruit_milk: ['glass', 0xf8d8c8, 0xe86a5a],
  fruit_salad: ['salad', 0xf4c84a, 0xe8485a],

  // Feasts
  butter_lobster: ['shell', 0xd8402a, 0xf4d870],
  pan_lobster: ['shell', 0xd8382a, 0xe86a3a],
  surf_turf: ['cutlet', 0x7a3a22, 0xd8402a],
  lobster_bisque: ['soup', 0xe8703a, 0xfaf0e0],
  seafood_pot: ['hotpot', 0xe8703a, 0xe0502a],
  crab_noodle: ['noodlesoup', 0xe8a050, 0xe0502a],
  lobster_salad: ['salad', 0xd8402a, 0x8fca5a],
};

export const DISH_LOOK: Readonly<Record<string, DishLook>> = Object.fromEntries(
  Object.entries(DISH_ROWS).map(([id, [meal, paint, paint2]]) => [id, { meal, paint, paint2, bowl: BOWLS.has(meal) }]),
);

export const FAIL_LOOK: Readonly<Record<'mess' | 'burnt' | 'raw', DishLook>> = {
  mess: { meal: 'mess', paint: 0x6a5a7a, paint2: 0x8fa04a, bowl: false },
  burnt: { meal: 'burnt', paint: 0xe86a1e, paint2: 0x8a8a8a, bowl: false },
  raw: { meal: 'mess', paint: 0xe0a0a0, paint2: 0xf0e0d0, bowl: false },
};

export function lookProblems(): string[] {
  const bad: string[] = [];
  for (const id of Object.keys(FOOD)) if (!FOOD_LOOK[id]) bad.push(`ingredient ${id} has no look`);
  for (const id of Object.keys(FOOD_LOOK)) if (!FOOD[id]) bad.push(`a look for ${id}, which is no ingredient`);
  for (const id of Object.keys(DISH)) if (!DISH_LOOK[id]) bad.push(`dish ${id} has no look`);
  for (const id of Object.keys(DISH_LOOK)) if (!DISH[id]) bad.push(`a look for ${id}, which is no dish`);
  return bad;
}
