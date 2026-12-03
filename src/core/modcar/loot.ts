/**
 * What is found at the places by the road (docs/MODCAR.md §20, Arctic Drive's buildings): every container the
 * world lays out (core/world/sites.ts: a kitchen's cupboard, a filling station's till, a garage's drawers and its
 * shelves of big parts, a crate by the verge …) holds ModCar's own things, by what it is and where it stands —
 * food and drink in a kitchen, snacks, drinks and oil at a till, clothes in a wardrobe, spray cans, scrapers and
 * small parts in a toolbox, engines, wheels and radiators on a garage's shelves — and the things lying about in
 * plain sight at a place become junk to recycle, a tyre, a jerrycan. Better things the further down the road, as
 * the wrecks' finds (wrecks.ts findOdds). A filling station's pumps share one underground petrol tank.
 *
 * A roll is a pure function of its seed: the same cupboard holds the same things for every player. Pure data
 * and maths.
 */
import type { ContainerKind } from '../items/loot';
import { Rng, hash2 } from '../math/rng';
import { fitSub, newInstance } from './build';
import { BLUEPRINT_RECIPES, blueprintOf, partStars } from './crafting';
import { BASE_ITEMS, ITEMS, hasItem, itemDef as ITEMS_BY_ID, type ItemCat, type ItemDef } from './items';
import { BASIC_PAINTS, PALETTE } from './palette';
import { sprayFound } from './paint';
import { keepInsideClean, PARTS, partDef } from './parts';
import { newTool, type Tool, type ToolKind } from './tools';
import { batteryCapShare, CANONICAL_FUEL, type FuelType, type PartDef, type PartInstance } from './types';
import { findOdds, type FindRules } from './wrecks';
import type { ScheduledThing } from './schedule';
import { needOf, type Stocks } from './needs';
import { curvesFor, v8Curve } from './v8Curves';
import { durabilitySpec, rollFoundDurability } from './durability';
import { GAS_FULL } from '../v3/kitchen/items';
import { ND_BAT_REPAIR } from '../v3/nd/items';

/**
 * A thing found: an item (its id), a tool, or a part. An item may be found as a stack of `n`, of a quality `q`
 * (1-5 stars), optional partial liquid fill `litres`, and with its system's own `state`; without them it is one plain
 * thing, as every table here gives. Its freshness starts counting when it is found (where a Found becomes an instance:
 * places.ts heldOfFound).
 */
export type Found = { item: string; n?: number; q?: number; litres?: number; state?: import('./items').ItemState } | { tool: Tool } | { part: PartInstance };

type Pick =
  /** one of the items of a category (graded: better further on) */
  | { cat: ItemCat }
  /** one of these items */
  | { one: readonly string[] }
  /** junk of the place's own sort (a kitchen's mug, a garage's paint bucket) */
  | { junk: true }
  | { tool: ToolKind; coolant?: boolean }
  /** a part of one of these categories (graded); optional ids excluded from narrow shelves */
  | { part: readonly string[]; exclude?: readonly string[] }
  /** something to cook with, of a shelf of the larder (addLarder: what the kitchen has registered), no better than the road allows this far */
  | { larder: LarderShelf };

interface Entry {
  pick: Pick;
  w: number;
  /** only from this far down the road (m): before it the entry is not in the table */
  from?: number;
  /** only at these sorts of place (sites.ts Site.sort): a cool box's shellfish on a jetty, under a lighthouse */
  at?: readonly string[];
}

interface Table {
  /** how many things (each a pick) */
  picks: readonly [number, number];
  /** the chance of nothing at all (somebody was here first) */
  empty: number;
  entries: readonly Entry[];
  /** one thing more now and then, over its picks (a packet of seeds in a kitchen's cupboard): each by its own chance, from so far down the road */
  also?: readonly { pick: Pick; chance: number; from?: number }[];
}

const E = (pick: Pick, w: number, from?: number, at?: readonly string[]): Entry => ({ pick, w, ...(from === undefined ? {} : { from }), ...(at ? { at } : {}) });

/** the small parts a toolbox keeps */
const SMALL_PARTS = ['ignition', 'horn', 'gearLever', 'handbrake', 'headlight', 'taillight', 'mirror', 'radio'];

export const LOOT_TABLES: Record<ContainerKind, Table> = {
  // a crate by the verge or at a lay-by: whatever was packed and never fetched
  crate: { picks: [1, 3], empty: 0.15, entries: [E({ junk: true }, 3), E({ cat: 'crate' }, 2.5), E({ cat: 'food' }, 1.5), E({ cat: 'drink' }, 1.2), E({ cat: 'wear' }, 0.8), E({ tool: 'spray' }, 0.5), E({ cat: 'gear' }, 0.25), E({ tool: 'bottle' }, 0.3)] },
  // a workshop's drawers
  toolbox: { picks: [1, 3], empty: 0.05, entries: [E({ cat: 'crate' }, 2.5), E({ tool: 'spray' }, 1.2), E({ tool: 'scraper' }, 0.6), E({ part: SMALL_PARTS }, 1.4), E({ tool: 'oilcan' }, 0.8), E({ cat: 'lamp' }, 0.3)] },
  // a shop's shelves
  shelf: { picks: [2, 5], empty: 0.05, entries: [E({ cat: 'food' }, 4), E({ cat: 'drink' }, 3), E({ cat: 'med' }, 0.6), E({ one: ['crate_supps', 'crate_chem'] }, 0.5), E({ cat: 'wear' }, 0.4), E({ junk: true }, 0.5), E({ tool: 'spray' }, 0.3)] },
  // a filling station's till
  counter: { picks: [2, 4], empty: 0.05, entries: [E({ cat: 'food' }, 3), E({ cat: 'drink' }, 3), E({ one: ['med_bandage', 'med_pain_2'] }, 0.8), E({ tool: 'oilcan' }, 1.0), E({ cat: 'lamp' }, 0.4), E({ tool: 'spray' }, 0.3), E({ one: ['crate_parts'] }, 0.3)] },
  // a kitchen
  cupboard: { picks: [1, 3], empty: 0.1, entries: [E({ cat: 'food' }, 3), E({ cat: 'drink' }, 2), E({ junk: true }, 2), E({ one: ['med_warm_2', 'med_bandage'] }, 0.5)] },
  // a bedroom
  wardrobe: { picks: [1, 3], empty: 0.1, entries: [E({ cat: 'wear' }, 4), E({ cat: 'pack' }, 0.6), E({ one: ['junk_pillow', 'junk_pillow_s', 'junk_ball'] }, 1)] },
  // an office
  desk: { picks: [1, 2], empty: 0.2, entries: [E({ junk: true }, 2), E({ cat: 'med' }, 0.6), E({ cat: 'lamp' }, 0.5), E({ one: ['crate_parts', 'crate_parts_s'] }, 0.6)] },
  // a clinic's cabinet
  medicine: { picks: [1, 3], empty: 0.05, entries: [E({ cat: 'med' }, 4)] },
  // (a wreck's glovebox and boot: in ModCar a wreck is a vehicle with its own things, wrecks.ts)
  glovebox: { picks: [0, 0], empty: 1, entries: [] },
  boot: { picks: [0, 0], empty: 1, entries: [] },
  // an oil drum cut open, a rain barrel
  barrel: { picks: [0, 2], empty: 0.35, entries: [E({ junk: true }, 3), E({ cat: 'crate' }, 1.5), E({ tool: 'jerrycan' }, 0.4)] },
  // on a jetty: somebody's fishing things
  tacklebox: { picks: [1, 2], empty: 0.1, entries: [E({ one: ['junk_rod'] }, 1.5), E({ one: ['food_fish_can', 'food_nuts_old'] }, 1.5), E({ one: ['drink_beer', 'drink_water'] }, 1), E({ cat: 'lamp' }, 0.3)] },
  // in a hide at the edge of a wood
  gamebag: { picks: [1, 2], empty: 0.1, entries: [E({ cat: 'food' }, 2), E({ cat: 'wear' }, 1.5), E({ one: ['drink_spirit', 'drink_water'] }, 1), E({ cat: 'lamp' }, 0.5), E({ one: ['flare_gun'] }, 0.08)] },
  // a garage's shelves and floor: the big parts
  garage: {
    picks: [1, 2],
    empty: 0,
    entries: [
      E({ part: ['engine'] }, 1.0),
      E({ part: ['radiator'] }, 1.2),
      E({ part: ['battery'] }, 1.2),
      E({ part: ['gearbox'] }, 0.8),
      E({ part: ['exhaust'] }, 0.8),
      E({ part: ['rim'] }, 1.3),
      E({ part: ['tire'] }, 1.6),
      E({ part: ['suspension'] }, 0.6),
      E({ part: ['brakes'] }, 0.7),
      E({ part: ['diff'] }, 0.4),
      E({ part: ['turbo'] }, 0.3),
      E({ part: ['seat'] }, 0.5),
      E({ part: ['steering'] }, 0.5),
      E({ part: ['bumperFront', 'bumperRear'] }, 0.6),
      E({ part: ['hood'] }, 0.3),
      E({ part: ['roof'] }, 0.3),
      E({ part: ['fuelTank'] }, 0.4),
      E({ tool: 'jerrycan' }, 0.6),
    ],
  },
  // (a world of version 7 on: docs/V3/plan/finish.md §二 4, §八 1)
  // a place's refrigerator, long without power but shut: what keeps — eggs, a cabbage, a cheese, a joint (from 35 km); drinks & snacks from day one
  fridge: { picks: [2, 4], empty: 0.12, entries: [E({ larder: 'fresh' }, 4.5, 35_000), E({ larder: 'meat' }, 2, 35_000), E({ cat: 'drink' }, 2.0), E({ cat: 'food' }, 1.2)] },
  // a camp's cool box
  // (by the water — on a jetty, under a lighthouse — from the fishing's chapter on: what the shore gives, on ice)
  coolbox: { picks: [1, 3], empty: 0.18, entries: [E({ cat: 'drink' }, 2.4), E({ larder: 'fresh' }, 2.4, 35_000), E({ larder: 'meat' }, 1, 35_000), E({ cat: 'food' }, 1.2), E({ larder: 'sea' }, 4.5, 75_000, ['jetty', 'lighthouse']), E({ one: ['bait_shrimp'] }, 1.6, 110_000, ['jetty', 'lighthouse']), E({ one: ['bait_squid_strip'] }, 1, 150_000, ['jetty', 'lighthouse'])] },
};

/**
 * The packets of seeds (core/v3/nd/items.ts CROP_INFO; docs/V3/plan/finish.md §八 2: 种子在房子的抽屉、信箱里，高星的种子
 * 越远越多): found from the garden's chapter on in a kitchen's cupboard, a desk's drawer, on a house's mailbox — the
 * plainer ones first, the better further down the road (a pick of a list takes the ones up to its grade)
 */
const SEEDS: readonly string[] = ['tomato', 'potato', 'onion', 'cabbage', 'lettuce', 'garlic', 'chili', 'apple', 'watermelon', 'lemon', 'rice'].map((id) => `nd_seeds_${id}`);

/** how far down the road the first rod is found in a tackle box (m): the fishing's chapter (crafting.ts CHAPTER_KM[5]) */
const ROD_FROM_M = 75_000;

/**
 * A world of version 7's own tables for the kinds that change in it (docs/V3/plan/finish.md §二 4: 钓具箱里出竿和饵): a
 * tackle box has a rod and bait in it from the fishing's chapter on (the bait kept back until one has a rod: kits.ts)
 */
const LOOT_TABLES_V7: Partial<Record<ContainerKind, Table>> = {
  tacklebox: {
    picks: [1, 3],
    empty: 0.1,
    entries: [
      E({ one: ['rod_willow'] }, 1.4, ROD_FROM_M),
      E({ one: ['bait_worm'] }, 2.2, ROD_FROM_M),
      E({ one: ['bait_spoon'] }, 1, 95_000),
      E({ one: ['junk_rod'] }, 1.2),
      E({ one: ['food_fish_can', 'food_nuts_old'] }, 1.3),
      E({ one: ['drink_beer', 'drink_water'] }, 0.9),
      E({ cat: 'lamp' }, 0.3),
    ],
  },
  // a kitchen's cupboard, a desk: as they were, plus packets of seeds from 0 km so players can scavenge & hoard seeds
  // (one thing more, not one of its picks: what there is to eat in it stays as much as ever)
  cupboard: { ...LOOT_TABLES.cupboard, also: [{ pick: { one: SEEDS }, chance: 0.24, from: 0 }] },
  desk: { ...LOOT_TABLES.desk, also: [{ pick: { one: SEEDS }, chance: 0.18, from: 0 }] },
  // a hunter's bag at his stand: as it was, and from the garden's chapter on a joint of what he shot (docs/V3/plan/finish.md §八 1: 鹿肉在猎人小屋)
  gamebag: { picks: [1, 2], empty: 0.1, entries: [E({ cat: 'food' }, 2), E({ cat: 'wear' }, 1.5), E({ one: ['drink_spirit', 'drink_water'] }, 1), E({ cat: 'lamp' }, 0.5), E({ one: ['flare_gun'] }, 0.08), E({ larder: 'game' }, 1.6, 50_000)] },
  // narrow garage shelves: keep oversized meme seat_toilet off shelves (it belongs on open ground/wrecks)
  garage: {
    ...LOOT_TABLES.garage,
    entries: LOOT_TABLES.garage.entries.map((e) => ('part' in e.pick && e.pick.part.includes('seat') ? { ...e, pick: { part: e.pick.part, exclude: ['seat_toilet'] } } : e)),
  },
};

/**
 * World v8 container tables (FIX-1 / FIX-3 / D10):
 * - garage adds coolant bottles, armor (`arm_planks`/`arm_plates`), and tow hitches (`hitch_ball`), resolving Ch.2-3 coolant drought & extinct parts;
 * - toolbox & gas-station counter also stock coolant bottles;
 * - semantic bait distribution across camps, shops, houses, fridges, coolboxes, and jetties (populated cleanly for v8).
 */
const LOOT_TABLES_V8: Partial<Record<ContainerKind, Table>> = {
  ...LOOT_TABLES_V7,
  garage: {
    ...LOOT_TABLES_V7.garage!,
    entries: [
      ...LOOT_TABLES_V7.garage!.entries,
      E({ tool: 'bottle', coolant: true }, 0.9),
      E({ part: ['armor'] }, 0.45),
      E({ part: ['hitch'] }, 0.35),
    ],
  },
  toolbox: {
    ...LOOT_TABLES.toolbox,
    entries: [...LOOT_TABLES.toolbox.entries, E({ tool: 'bottle', coolant: true }, 0.55)],
  },
  counter: {
    ...LOOT_TABLES.counter,
    entries: [...LOOT_TABLES.counter.entries, E({ tool: 'bottle', coolant: true }, 0.5)],
  },
  crate: {
    ...LOOT_TABLES.crate,
    entries: [
      ...LOOT_TABLES.crate.entries,
      E({ one: ['bait_worm'] }, 0.5, 65_000, ['camp', 'jetty']),
      E({ one: ['bait_spoon'] }, 0.35, 75_000, ['camp', 'jetty']),
    ],
  },
  shelf: {
    ...LOOT_TABLES.shelf,
    entries: [
      ...LOOT_TABLES.shelf.entries,
      E({ one: ['bait_worm'] }, 0.45, 65_000, ['shop']),
      E({ one: ['bait_bread'] }, 0.5, 65_000, ['shop']),
      E({ one: ['bait_spoon'] }, 0.35, 75_000, ['shop']),
    ],
    also: [{ pick: { one: SEEDS }, chance: 0.18, from: 0 }],
  },
  cupboard: {
    ...LOOT_TABLES_V7.cupboard!,
    entries: [
      ...LOOT_TABLES_V7.cupboard!.entries,
      E({ one: ['kit_plate'] }, 0.65, undefined, ['house', 'cabin', 'motel']),
      E({ one: ['bait_bread'] }, 0.45, 65_000, ['house', 'cabin', 'motel']),
      E({ one: ['bait_worm'] }, 0.3, 65_000, ['house', 'cabin']),
    ],
  },
  fridge: {
    ...LOOT_TABLES.fridge,
    entries: [
      ...LOOT_TABLES.fridge.entries,
      E({ one: ['bait_shrimp'] }, 0.85, 105_000, ['shop', 'station', 'motel', 'house', 'cabin']),
      E({ one: ['bait_squid_strip'] }, 0.65, 140_000, ['shop', 'station', 'motel', 'house', 'cabin']),
    ],
  },
  coolbox: {
    ...LOOT_TABLES.coolbox,
    entries: [
      ...LOOT_TABLES.coolbox.entries,
      E({ one: ['bait_worm'] }, 0.7, 65_000, ['camp', 'jetty', 'lighthouse']),
      E({ one: ['bait_shrimp'] }, 0.9, 105_000, ['shop', 'station', 'motel', 'house', 'camp']),
      E({ one: ['bait_squid_strip'] }, 0.7, 140_000, ['shop', 'station', 'motel', 'house', 'camp']),
    ],
  },
};

/** Retired items excluded from all World v9 pools, containers, loose drops, and wrecks (§4.1 / §6.1). */
export const RETIRED_V9: ReadonlySet<string> = new Set(['flare_gun', 'hammer_1', 'hammer_2', 'hammer_3', 'kit_board', 'kit_spice']);

/** World v9 3-tier seed gating (§4.3): ★1 basic at 15 km+, ★2 chili/apple/lemon at 60 km+, ★3 watermelon at 85 km+. */
const SEEDS_T1: readonly string[] = ['tomato', 'potato', 'onion', 'cabbage', 'lettuce', 'garlic', 'rice'].map((id) => `nd_seeds_${id}`);
const SEEDS_T2: readonly string[] = ['chili', 'apple', 'lemon'].map((id) => `nd_seeds_${id}`);
const SEEDS_T3: readonly string[] = ['watermelon'].map((id) => `nd_seeds_${id}`);
const SEEDS_T2_SET = new Set<string>(SEEDS_T2);
const SEEDS_T3_SET = new Set<string>(SEEDS_T3);

/** World v10 minimum road distance (m) before the scheduled vinyl turntable kit begins (28-31 km). */
export const VINYL_TURNTABLE_FROM_M_V10 = 28_000;
/** World v10 minimum road distance (m) before wild turntables (`junk_record`) and physical vinyl records (`nd_vinyl_*`) may drop. */
export const VINYL_RECORD_FROM_M_V10 = 31_000;

/** True when `id` is the portable turntable (`junk_record`) or any physical/retired vinyl record (`nd_vinyl_*` / `junk_vinyl`). */
export function isVinylItem(id: string): boolean {
  return id === 'junk_record' || id === 'junk_vinyl' || id.startsWith('nd_vinyl_');
}

/** World v10 vinyl/turntable early-leak seal: blocks all wild `junk_record` and `nd_vinyl_*` prior to 31 km (after the 28-31 km vinyl kit unlock). */
export function vinylAllowedAt(id: string, s: number, version: number): boolean {
  if (version < 10) return true;
  return !isVinylItem(id) || s >= VINYL_RECORD_FROM_M_V10;
}

/** Minimum road distance (m) before a seed packet may spawn in World v9. */
export function v9SeedMinM(id: string): number {
  if (SEEDS_T3_SET.has(id)) return 85_000;
  if (SEEDS_T2_SET.has(id)) return 60_000;
  return 15_000;
}

/** Seed packets unlocked at road distance `s` (m) in World v9 (empty before 15 km). */
export function v9AllowedSeeds(s: number): readonly string[] {
  if (s < 15_000) return [];
  if (s < 60_000) return SEEDS_T1;
  if (s < 85_000) return [...SEEDS_T1, ...SEEDS_T2];
  return SEEDS;
}

/** Minimum road distance (m) before a seed packet may spawn in World v10 (compressed 21 / 32 / 44 km tiers; pot first at 20-22 km). */
export function v10SeedMinM(id: string): number {
  if (SEEDS_T3_SET.has(id)) return 44_000;
  if (SEEDS_T2_SET.has(id)) return 32_000;
  return 21_000;
}

/** Seed packets unlocked at road distance `s` (m) in World v10 (empty before 21 km). */
export function v10AllowedSeeds(s: number): readonly string[] {
  if (s < 21_000) return [];
  if (s < 32_000) return SEEDS_T1;
  if (s < 44_000) return [...SEEDS_T1, ...SEEDS_T2];
  return SEEDS;
}

function seedMinM(id: string, version: number): number {
  if (version >= 10) return v10SeedMinM(id);
  if (version >= 9) return v9SeedMinM(id);
  return 0;
}

/**
 * World v9 (Milestone 3 · §3.1, §4.3, §5, §6.6) container tables:
 * - tacklebox is 100% forbidden from spawning complete rods; stocks all 5 fish baits at §6.6 calibrated weights;
 * - crate replaces retired `cat:'gear'` with non-retired gear, carries shore/camp baits, and provides low-prob non-lake rod_willow backup (50 km+);
 * - coolbox / fridge / shelf / cupboard carry the complete real-container 5-bait topology (~400 casts over 0-150 km at 65% loot rate);
 * - cupboard / desk / shelf gate all 11 seeds via 3-tier distance thresholds (15 / 60 / 85 km);
 * - medicine cabinet rolls scarce `nd_first_aid` at 14%;
 * - gamebag removes retired `flare_gun` and unlocks game meat at 35 km.
 */
const LOOT_TABLES_V9: Partial<Record<ContainerKind, Table>> = {
  garage: LOOT_TABLES_V8.garage!,
  toolbox: LOOT_TABLES_V8.toolbox!,
  counter: LOOT_TABLES_V8.counter!,
  tacklebox: {
    picks: [1, 3],
    empty: 0.1,
    entries: [
      E({ one: ['bait_worm'] }, 3.0, 45_000),
      E({ one: ['bait_bread'] }, 1.4, 45_000),
      E({ one: ['bait_spoon'] }, 1.6, 58_000),
      E({ one: ['bait_shrimp'] }, 2.2, 78_000),
      E({ one: ['bait_squid_strip'] }, 2.0, 95_000),
      E({ one: ['junk_rod'] }, 1.2),
      E({ one: ['food_fish_can', 'food_nuts_old'] }, 1.3),
      E({ one: ['drink_beer', 'drink_water'] }, 0.9),
      E({ cat: 'lamp' }, 0.3),
    ],
  },
  crate: {
    picks: [1, 3],
    empty: 0.15,
    entries: [
      E({ junk: true }, 3),
      E({ cat: 'crate' }, 2.5),
      E({ cat: 'food' }, 1.5),
      E({ cat: 'drink' }, 1.2),
      E({ cat: 'wear' }, 0.8),
      E({ tool: 'spray' }, 0.5),
      E({ one: ['nd_battery', 'nd_compass', 'nd_crowbar'] }, 0.25),
      E({ tool: 'bottle' }, 0.3),
      E({ one: ['bait_worm'] }, 1.6, 45_000, ['jetty', 'lighthouse']),
      E({ one: ['bait_worm'] }, 1.0, 45_000, ['camp']),
      E({ one: ['bait_bread'] }, 0.6, 45_000, ['camp', 'jetty']),
      E({ one: ['bait_spoon'] }, 0.7, 58_000, ['camp', 'jetty', 'lighthouse']),
      E({ one: ['bait_shrimp'] }, 1.4, 78_000, ['jetty', 'lighthouse']),
      E({ one: ['bait_squid_strip'] }, 1.3, 95_000, ['jetty', 'lighthouse']),
      E({ one: ['rod_willow'] }, 0.35, 50_000, ['house', 'camp']),
    ],
  },
  coolbox: {
    picks: [1, 3],
    empty: 0.18,
    entries: [
      E({ cat: 'drink' }, 2.4),
      E({ larder: 'fresh' }, 2.4, 14_000),
      E({ larder: 'meat' }, 1.0, 14_000),
      E({ cat: 'food' }, 1.2),
      E({ larder: 'sea' }, 4.5, 54_000, ['jetty', 'lighthouse']),
      E({ one: ['bait_worm'] }, 1.4, 45_000, ['camp']),
      E({ one: ['bait_shrimp'] }, 1.8, 78_000, ['camp']),
      E({ one: ['bait_squid_strip'] }, 1.4, 95_000, ['camp']),
    ],
  },
  shelf: {
    ...LOOT_TABLES.shelf,
    entries: [
      ...LOOT_TABLES.shelf.entries,
      E({ one: ['bait_worm'] }, 0.8, 45_000, ['shop']),
      E({ one: ['bait_bread'] }, 0.9, 45_000, ['shop']),
      E({ one: ['bait_spoon'] }, 0.6, 58_000, ['shop']),
    ],
    also: [{ pick: { one: SEEDS }, chance: 0.18, from: 15_000 }],
  },
  cupboard: {
    ...LOOT_TABLES.cupboard,
    entries: [
      ...LOOT_TABLES.cupboard.entries,
      E({ one: ['kit_plate'] }, 0.65, undefined, ['house', 'cabin', 'motel']),
      E({ one: ['bait_worm'] }, 0.6, 45_000, ['house', 'cabin', 'lighthouse', 'camp']),
      E({ one: ['bait_bread'] }, 0.8, 45_000, ['house', 'cabin', 'motel', 'lighthouse']),
    ],
    also: [{ pick: { one: SEEDS }, chance: 0.24, from: 15_000 }],
  },
  desk: {
    ...LOOT_TABLES.desk,
    also: [{ pick: { one: SEEDS }, chance: 0.18, from: 15_000 }],
  },
  fridge: {
    picks: [2, 4],
    empty: 0.12,
    entries: [
      E({ larder: 'fresh' }, 4.5, 14_000),
      E({ larder: 'meat' }, 2.0, 14_000),
      E({ cat: 'drink' }, 2.0),
      E({ cat: 'food' }, 1.2),
      E({ one: ['bait_shrimp'] }, 2.0, 78_000, ['shop', 'station']),
      E({ one: ['bait_squid_strip'] }, 1.7, 95_000, ['shop', 'station']),
    ],
  },
  medicine: {
    ...LOOT_TABLES.medicine,
    also: [{ pick: { one: ['nd_first_aid'] }, chance: 0.14, from: 0 }],
  },
  gamebag: {
    picks: [1, 2],
    empty: 0.1,
    entries: [
      E({ cat: 'food' }, 2),
      E({ cat: 'wear' }, 1.5),
      E({ one: ['drink_spirit', 'drink_water'] }, 1),
      E({ cat: 'lamp' }, 0.5),
      E({ larder: 'game' }, 1.6, 35_000),
    ],
  },
};

/**
 * World v10 (Compact Pacing · 0 -> 60 km 3-hour arc + endless) container tables:
 * - Adds `nd_bat_repair` drops to garage/toolbox/counter/workshop crates (gated by `curves.batRepairKeep`);
 * - Compresses 3-tier seeds to 21 / 32 / 44 km (pot first at 20-22 km);
 * - Compresses 5-bait topology & fishing larder to match 24-26 km rod unlock & 7.5 km wild fish steps;
 * - Compresses fridge/coolbox fresh/meat larder to 8 km (ahead of 10-12 km stove) & gamebag meat to 16 km.
 */
const LOOT_TABLES_V10: Partial<Record<ContainerKind, Table>> = {
  garage: {
    ...LOOT_TABLES_V8.garage!,
    entries: [...LOOT_TABLES_V8.garage!.entries, E({ part: ['trunk'] }, 0.35), E({ one: [ND_BAT_REPAIR] }, 0.55)],
  },
  toolbox: {
    ...LOOT_TABLES_V8.toolbox!,
    entries: [...LOOT_TABLES_V8.toolbox!.entries, E({ part: ['horn'] }, 0.35), E({ one: [ND_BAT_REPAIR] }, 0.45)],
  },
  counter: {
    ...LOOT_TABLES_V8.counter!,
    entries: [...LOOT_TABLES_V8.counter!.entries, E({ one: [ND_BAT_REPAIR] }, 0.35)],
  },
  tacklebox: {
    picks: [1, 3],
    empty: 0.1,
    entries: [
      E({ one: ['bait_worm'] }, 3.0, 24_000),
      E({ one: ['bait_bread'] }, 1.4, 24_000),
      E({ one: ['bait_spoon'] }, 1.6, 30_000),
      E({ one: ['bait_shrimp'] }, 2.2, 36_000),
      E({ one: ['bait_squid_strip'] }, 2.0, 44_000),
      E({ larder: 'sea' }, 2.8, 24_000, ['jetty', 'lighthouse']),
      E({ one: ['junk_rod'] }, 1.2),
      E({ one: ['food_fish_can', 'food_nuts_old'] }, 1.3),
      E({ one: ['drink_beer', 'drink_water'] }, 0.9),
      E({ cat: 'lamp' }, 0.3),
    ],
  },
  crate: {
    picks: [1, 3],
    empty: 0.15,
    entries: [
      E({ junk: true }, 3),
      E({ cat: 'crate' }, 2.5),
      E({ cat: 'food' }, 1.5),
      E({ cat: 'drink' }, 1.2),
      E({ cat: 'wear' }, 0.8),
      E({ tool: 'spray' }, 0.5),
      E({ one: ['nd_battery', 'nd_compass', 'nd_crowbar'] }, 0.25),
      E({ one: [ND_BAT_REPAIR] }, 0.2, 8_000, ['garage', 'works', 'station']),
      E({ tool: 'bottle' }, 0.3),
      E({ larder: 'sea' }, 2.0, 24_000, ['jetty', 'lighthouse']),
      E({ one: ['bait_worm'] }, 1.6, 24_000, ['jetty', 'lighthouse']),
      E({ one: ['bait_worm'] }, 1.0, 24_000, ['camp']),
      E({ one: ['bait_bread'] }, 0.6, 24_000, ['camp', 'jetty']),
      E({ one: ['bait_spoon'] }, 0.7, 30_000, ['camp', 'jetty', 'lighthouse']),
      E({ one: ['bait_shrimp'] }, 1.4, 36_000, ['jetty', 'lighthouse']),
      E({ one: ['bait_squid_strip'] }, 1.3, 44_000, ['jetty', 'lighthouse']),
      E({ one: ['rod_willow'] }, 0.35, 28_000, ['house', 'camp']),
    ],
  },
  coolbox: {
    picks: [1, 3],
    empty: 0.18,
    entries: [
      E({ cat: 'drink' }, 2.4),
      E({ larder: 'fresh' }, 2.4, 8_000),
      E({ larder: 'meat' }, 1.2, 8_000),
      E({ cat: 'food' }, 1.2),
      E({ larder: 'sea' }, 4.5, 24_000, ['jetty', 'lighthouse']),
      E({ larder: 'sea' }, 1.2, 24_000, ['camp']),
      E({ one: ['bait_worm'] }, 1.4, 24_000, ['camp']),
      E({ one: ['bait_shrimp'] }, 1.8, 36_000, ['camp']),
      E({ one: ['bait_squid_strip'] }, 1.4, 44_000, ['camp']),
    ],
  },
  shelf: {
    ...LOOT_TABLES.shelf,
    entries: [
      ...LOOT_TABLES.shelf.entries,
      E({ one: ['bait_worm'] }, 0.8, 24_000, ['shop']),
      E({ one: ['bait_bread'] }, 0.9, 24_000, ['shop']),
      E({ one: ['bait_spoon'] }, 0.6, 30_000, ['shop']),
    ],
    also: [{ pick: { one: SEEDS }, chance: 0.18, from: 21_000 }],
  },
  cupboard: {
    ...LOOT_TABLES.cupboard,
    entries: [
      ...LOOT_TABLES.cupboard.entries,
      E({ one: ['kit_plate'] }, 0.65, undefined, ['house', 'cabin', 'motel']),
      E({ one: ['bait_worm'] }, 0.6, 24_000, ['house', 'cabin', 'lighthouse', 'camp']),
      E({ one: ['bait_bread'] }, 0.8, 24_000, ['house', 'cabin', 'motel', 'lighthouse']),
    ],
    also: [{ pick: { one: SEEDS }, chance: 0.24, from: 21_000 }],
  },
  desk: {
    ...LOOT_TABLES.desk,
    also: [{ pick: { one: SEEDS }, chance: 0.18, from: 21_000 }],
  },
  fridge: {
    picks: [2, 4],
    empty: 0.12,
    entries: [
      E({ larder: 'fresh' }, 4.5, 8_000),
      E({ larder: 'meat' }, 2.4, 8_000),
      E({ larder: 'sea' }, 1.4, 24_000, ['shop', 'lighthouse', 'house', 'cabin']),
      E({ cat: 'drink' }, 2.0),
      E({ cat: 'food' }, 1.2),
      E({ one: ['bait_shrimp'] }, 2.0, 36_000, ['shop', 'station']),
      E({ one: ['bait_squid_strip'] }, 1.7, 44_000, ['shop', 'station']),
    ],
  },
  medicine: {
    ...LOOT_TABLES.medicine,
    also: [{ pick: { one: ['nd_first_aid'] }, chance: 0.14, from: 0 }],
  },
  gamebag: {
    picks: [1, 2],
    empty: 0.1,
    entries: [
      E({ cat: 'food' }, 2),
      E({ cat: 'wear' }, 1.5),
      E({ one: ['drink_spirit', 'drink_water'] }, 1),
      E({ cat: 'lamp' }, 0.5),
      E({ larder: 'game' }, 1.6, 16_000),
    ],
  },
};

/** from where a garden gone wild behind a house still has something in its bed (m: the garden's chapter, crafting.ts CHAPTER_KM[4]) */
export const BED_FROM_M = 50_000;

// ------------------------------------------------------------------ the rules of what is found, by the world's version

/**
 * How what is found goes with the distance, by the world's version (docs/V3/plan/finish.md §二 4: 档次, 转型). A world
 * made before version 7 is as it always was: better things out to the 100th kilometre, anything anywhere, everything
 * to eat ready to eat.
 */
export interface LootRules extends FindRules {
  readonly version: number;
  /** the best an ingredient may be at s (0: none — the kitchen's chapter has not come) */
  larderTop(s: number): number;
  /** thick clothes (items.ts warmth 7 and over) only from here on (m) — but where the road ahead is cold */
  readonly thickFromM: number;
  /** the share of the picks of food that are something ready to eat at s; the rest are an ingredient that keeps */
  ready(s: number): number;
  /** its own tables for the kinds that have one */
  readonly tables?: Partial<Record<ContainerKind, Table>>;
}

export const LOOT_V6: LootRules = { version: 6, farM: 100_000, top: () => 5, larderTop: () => 0, thickFromM: 0, ready: () => 1 };

/**
 * Version 7's (docs/V3/plan/finish.md §二 4): better things out to the 250th kilometre; a part, a tool, a tin no better
 * than ★2 before the 20th, ★3 to the 60th, ★4 to the 120th; ingredients from the 35th (★1–2), ★3 from the 70th, ★4
 * from the 120th, ★5 from the 170th; thick clothes from the 60th; and what there is to eat less and less ready to
 * eat — all of it to the 35th kilometre, three parts in ten at the 150th and after.
 */
export const LOOT_V7: LootRules = {
  version: 7,
  farM: 250_000,
  top: (s) => (s < 20_000 ? 2 : s < 60_000 ? 3 : s < 120_000 ? 4 : 5),
  larderTop: (s) => (s < 35_000 ? 0 : s < 70_000 ? 2 : s < 120_000 ? 3 : s < 170_000 ? 4 : 5),
  thickFromM: 60_000,
  ready: (s) => (s <= 35_000 ? 1 : s >= 150_000 ? 0.3 : 1 - (0.7 * (s - 35_000)) / 115_000),
  tables: LOOT_TABLES_V7,
};

/**
 * World v8 survival & progression loot rules (FIX-1 / FIX-3):
 * - Single-pass V8_READY_SHARE curve for ready-to-eat -> raw cooking transition;
 * - larderTop(0) >= 1 so early ready->raw conversions always succeed;
 * - ★5 star cap unlocked at Ch.7 (140 km) so roof_solar & top-tier parts never leak into Ch.1-6;
 * - LOOT_TABLES_V8 fixes coolant/armor/hitch & full-map semantic bait.
 */
export const LOOT_V8: LootRules = {
  version: 8,
  farM: 250_000,
  top: (s) => (s < 20_000 ? 2 : s < 60_000 ? 3 : s < 140_000 ? 4 : 5),
  larderTop: (s) => (s < 35_000 ? 1 : s < 70_000 ? 2 : s < 120_000 ? 3 : s < 170_000 ? 4 : 5),
  thickFromM: 60_000,
  ready: (s) => v8Curve(curvesFor(8).readyShare, s),
  tables: LOOT_TABLES_V8,
};

/**
 * World v9 (Milestone 3 · 0 -> 150 km) calibrated loot rules (§3.1, §4.2, §4.3, §6.6):
 * - Part star caps: 0-14 km ★2, 14-45 km ★3, 45-95 km ★4, 95+ km ★5;
 * - Ingredient tiers: 0-14 km ★1, 14-35 km ★2, 35-60 km ★3, 60-90 km ★4, 90+ km ★5;
 * - Ready-to-eat ratio follows V9_READY_RATIO; thick clothes unlock at 35 km (or earlier ahead of cold);
 * - Real-container 5-bait topology, 3-tier seeds, zero retired items, zero tacklebox rods.
 */
export const LOOT_V9: LootRules = {
  version: 9,
  farM: 150_000,
  top: (s) => (s < 14_000 ? 2 : s < 45_000 ? 3 : s < 95_000 ? 4 : 5),
  larderTop: (s) => (s < 14_000 ? 1 : s < 35_000 ? 2 : s < 60_000 ? 3 : s < 90_000 ? 4 : 5),
  thickFromM: 35_000,
  ready: (s) => v8Curve(curvesFor(9).readyShare, s),
  tables: LOOT_TABLES_V9,
};

/**
 * World v10 (Compact Pacing · 0 -> 60 km 3-hour arc + endless) loot rules:
 * - Part star caps: 0-8 km ★2, 8-26 km ★3, 26-48 km ★4, 48+ km ★5;
 * - Ingredient tiers: 0-8 km ★1, 8-16 km ★2, 16-26 km ★3, 26-36 km ★4, 36+ km ★5;
 * - Ready-to-eat scissor-cross follows `curvesFor(10).readyShare` (`V10_READY_RATIO`);
 * - Thick clothes unlock at 15 km (matching 4/15/28 km temperature envelope, or earlier ahead of cold);
 * - Unified petrol, `nd_bat_repair` drops, 21/32/44 km 3-tier seeds, and full vinyl/turntable early-leak sealing.
 */
export const LOOT_V10: LootRules = {
  version: 10,
  farM: 60_000,
  top: (s) => (s < 8_000 ? 2 : s < 26_000 ? 3 : s < 48_000 ? 4 : 5),
  larderTop: (s) => (s < 8_000 ? 1 : s < 16_000 ? 2 : s < 26_000 ? 3 : s < 36_000 ? 4 : 5),
  thickFromM: 15_000,
  ready: (s) => v8Curve(curvesFor(10).readyShare, s),
  tables: LOOT_TABLES_V10,
};

/** the rules of a world by its version */
export function lootRules(worldVersion: number): LootRules {
  return worldVersion >= 10 ? LOOT_V10 : worldVersion >= 9 ? LOOT_V9 : worldVersion >= 8 ? LOOT_V8 : worldVersion >= 7 ? LOOT_V7 : LOOT_V6;
}

/** what the road is like where a place stands and a little way on, for what its wardrobe holds (docs/V3/plan/finish.md §二 4: 衣柜里的衣服看前方的气候) */
export type Climate = 'mild' | 'cold' | 'hot';

/** the warmth of a garment from which it is a thick one (items.ts: the padded jacket, the lined trousers, the trapper hat and up) */
export const THICK_WARMTH = 7;

// ------------------------------------------------------------------ the larder

/**
 * a shelf of the larder: what keeps in a cupboard (rice, beans, an onion), what wants the cold (eggs, greens, cheese),
 * the meat — and what is no cupboard's: a hunter's game, a shore's shellfish, what still comes up in a garden's bed
 */
export type LarderShelf = 'dry' | 'fresh' | 'meat' | 'game' | 'sea' | 'bed';

interface LarderRow {
  item: string;
  star: number;
  shelf: LarderShelf;
  /** the country it is likelier in (absent: any): a warm one's bananas and oranges, a cold one's potatoes and cabbage */
  likes?: 'hot' | 'cold';
}

const LARDER: LarderRow[] = [];

/**
 * A system's things to cook with among what the places hold (docs/V3/plan/finish.md §八 1), as the system's module is
 * loaded — the kitchen's pantry: each an item, how hard it is to come by (1–5) and the shelf it is found on. With
 * nothing registered a pick of the larder finds nothing, and a place holds what it always did.
 */
export function addLarder(rows: readonly { item: string; star: number; shelf: LarderShelf; likes?: 'hot' | 'cold' }[]): void {
  // (a thing may be on two shelves — a tomato in a refrigerator and in a garden's bed: once on each)
  for (const x of rows) if (!LARDER.some((y) => y.item === x.item && y.shelf === x.shelf)) LARDER.push({ item: x.item, star: x.star, shelf: x.shelf, ...(x.likes ? { likes: x.likes } : {}) });
}

/** the larder as registered (for the tests and the robot traveller) */
export function larder(): readonly { item: string; star: number; shelf: LarderShelf; likes?: 'hot' | 'cold' }[] {
  return LARDER;
}

/** how many of an ingredient are found together: a bag of rice is several meals, a joint one or two */
const LARDER_N: Record<LarderShelf, readonly [number, number]> = { dry: [1, 3], fresh: [1, 3], meat: [1, 2], game: [1, 2], sea: [1, 3], bed: [1, 3] };
/** how much likelier a thing is in the country it likes, and how much less in the other (docs/V3/plan/finish.md §八 1: 食材按地区有偏好) */
const LIKED = 2.6;
const UNLIKED = 0.3;
/** the plainer the likelier: ★1 … ★5 */
const LARDER_W = [1, 0.75, 0.45, 0.25, 0.12];

/** an ingredient of a shelf, no better than `top` stars (null: none registered, or none so plain) */
function larderOf(r: Rng, shelf: LarderShelf, top: number, climate: Climate = 'mild', v9 = false): Found | null {
  const list = LARDER.filter((x) => x.shelf === shelf && x.star <= top);
  if (!list.length) return null;
  // (by the country: in a warm one or a cold one, what it likes likelier and what the other likes rarer; a mild one has all alike)
  const row = list[
    r.weighted(
      list.map((x) => {
        let w = LARDER_W[Math.max(0, Math.min(4, x.star - 1))] * (climate === 'mild' || !x.likes ? 1 : x.likes === climate ? LIKED : UNLIKED);
        if (v9 && climate === 'hot' && (x.item === 'ing_watermelon' || x.item === 'ing_lemon') && x.likes !== 'hot') w *= 2.5;
        return w;
      }),
    )
  ];
  const [lo, hi] = LARDER_N[shelf];
  return { item: row.item, n: lo + r.int(hi - lo + 1) };
}

/** the junk each sort of place has about it (what its kitchen, its forecourt, its workshop leave) */
const JUNK: Record<string, readonly string[]> = {
  house: ['junk_mug', 'junk_plate', 'junk_pillow', 'junk_pillow_s', 'junk_lamp', 'junk_clockradio', 'junk_chair', 'junk_chair_wood', 'junk_stool', 'junk_record', 'junk_cage', 'junk_candle', 'junk_box_food', 'junk_ball', 'junk_food_bucket', 'junk_bucket_old', 'junk_tv'],
  station: ['junk_sign', 'junk_cone', 'junk_bucket', 'junk_bin', 'junk_bag', 'junk_bag_s', 'junk_crate_plastic', 'junk_sign_wet', 'junk_mop', 'junk_stool_tall'],
  garage: ['junk_bucket_paint', 'junk_crate_plastic', 'junk_bag', 'junk_bucket', 'junk_stool', 'junk_chair_office', 'junk_lamp', 'junk_clockradio', 'junk_cone', 'junk_mop'],
  shop: ['junk_box_food', 'junk_crate_plastic', 'junk_mug', 'junk_plate', 'junk_bag_s', 'junk_sign_wet', 'junk_mop', 'junk_bin', 'junk_stool_tall'],
  camp: ['junk_chair_fold', 'junk_bucket', 'junk_bag', 'junk_bag_s', 'junk_mug', 'junk_solar_lamp', 'junk_ball', 'junk_crate_plastic', 'junk_food_bucket'],
  jetty: ['junk_rod', 'junk_bucket_old', 'junk_bag_s', 'junk_chair_fold', 'junk_mug'],
  works: ['junk_bucket_paint', 'junk_fax', 'junk_chair_office', 'junk_transceiver', 'junk_lamp', 'junk_bag', 'junk_crate_plastic', 'junk_camera'],
  lighthouse: ['junk_lamp', 'junk_camera', 'junk_clockradio', 'junk_trumpet', 'junk_mug', 'junk_plate', 'junk_pillow_s'],
  // (a world of version 7's motel, a sort of place of its own — sites.ts Site.sort: what its rooms leave)
  motel: ['junk_pillow', 'junk_pillow_s', 'junk_lamp', 'junk_clockradio', 'junk_mug', 'junk_plate', 'junk_candle', 'junk_hanger', 'junk_bag_s', 'junk_bin', 'junk_tv'],
  other: ['junk_bag_s', 'junk_bucket_old', 'junk_crate_plastic', 'junk_mug', 'junk_cone', 'junk_ball'],
};

/** what systems added to the places' junk (addJunk), by the sort of place: read after the place's own */
const ADDED: Record<string, string[]> = {};

/** the junk a sort of place has about it: its own list (the other sorts' for one that has none) with what systems added to it */
export function junkOf(siteKind: string): readonly string[] {
  const own = JUNK[siteKind] ?? JUNK.other;
  const more = ADDED[JUNK[siteKind] ? siteKind : 'other'];
  return more ? MERGED[siteKind] ??= [...own, ...more] : own;
}
/** each sort of place's junk with what was added to it, made when first asked */
const MERGED: Record<string, readonly string[]> = {};

/**
 * A system's kinds among the junk a sort of place has lying about (docs/V3/nodes/M2-rv.md: the coffee maker
 * without its pot, a coffee pot and ground coffee in a house's kitchen), as the system's module is loaded: from
 * then on a place of that sort finds them as often as each of its own. The places' own lists stay as they are,
 * and with nothing added a place finds what it always did.
 */
export function addJunk(siteKind: string, ids: readonly string[]): void {
  (ADDED[siteKind] ??= []).push(...ids);
  for (const k of Object.keys(MERGED)) delete MERGED[k];
}

/** the grade a pick may go up to at s metres down the road: mostly plain things (★0-2), now and then a find (★3-5) */
function gradeRoll(r: Rng, s: number, rules: LootRules = LOOT_V6): number {
  const fo = findOdds(s, rules.farM, rules.version);
  const g = r.chance(Math.min(0.6, fo.mean / 3)) ? 3 + r.weighted(fo.grades) : r.weighted([0.25, 0.45, 0.3]);
  return Math.min(g, rules.top(s));
}

/** an item of a category, of a grade at most `top` (the better ones as likely as the plain ones under it) */
function itemOf(r: Rng, cat: ItemCat, top: number, rules: LootRules = LOOT_V6, s = 0, climate: Climate = 'mild'): string | null {
  const isV9 = rules.version >= 9;
  const maxS = Math.max(top, minStars(cat));
  const poolOf = (allWear = false): ItemDef[] => {
    const out: ItemDef[] = [];
    for (const it of BASE_ITEMS) {
      if (it.cat !== cat || it.carry === 'large') continue;
      if (isV9 && RETIRED_V9.has(it.id)) continue;
      if (!vinylAllowedAt(it.id, s, rules.version)) continue;
      if (allWear ? it.stars <= maxS || (it.wear?.warmth ?? 0) >= THICK_WARMTH : it.stars <= maxS) out.push(it);
    }
    // World v9 (§9.3): include externally registered wear_raincoat (outside BASE_ITEMS so v3_items.test stays green)
    if (isV9 && cat === 'wear' && hasItem('wear_raincoat')) {
      const rc = ITEMS_BY_ID('wear_raincoat');
      if (rc.carry !== 'large' && rc.stars <= maxS) out.push(rc);
    }
    return out;
  };
  let list = poolOf(false);
  if (cat === 'wear' && rules.version >= 7) {
    // (the cold ahead: whatever is warm, however good — a wardrobe by the snow has a winter coat in it; else thick
    // clothes only from where the rules have them)
    if (climate === 'cold') list = poolOf(true);
    else if (s < rules.thickFromM) list = list.filter((it) => (it.wear?.warmth ?? 0) < THICK_WARMTH);
    if (!list.length) return null;
    // (and by what the road asks for: the warm ones before the cold, the light ones in the heat)
    if (climate !== 'mild') {
      return list[
        r.weighted(
          list.map((it) => {
            if (climate === 'cold') {
              const base = (it.wear?.warmth ?? 1) ** 2;
              return isV9 && (it.wear?.warmth ?? 0) >= THICK_WARMTH ? base * 2.8 : base;
            }
            return (11 - (it.wear?.warmth ?? 5)) ** 2;
          }),
        )
      ].id;
    }
  }
  if (isV9 && cat === 'med' && climate === 'cold' && list.length) {
    return list[r.weighted(list.map((it) => (it.id === 'med_warm_2' ? 2.8 : 1)))].id;
  }
  return list.length ? r.pick(list).id : null;
}

/** the lowest grade a category has (so a category with nothing under ★1 still gives something) */
function minStars(cat: ItemCat): number {
  let m = 9;
  for (const it of BASE_ITEMS) if (it.cat === cat && it.stars < m) m = it.stars;
  return m;
}

/** how likely a part is to be found on a shelf (any frame's: a motorcycle's too), by what it is */
function shelfWeight(p: PartDef, v9 = false, climate: Climate = 'mild', heavyVehicle = false): number {
  let w = p.tags?.includes('meme') ? 0.2 : p.tags?.includes('apoc') ? 0.4 : 1;
  if (v9) {
    if (climate === 'cold' && (p.id === 'tire_snow' || p.id === 'tire_studded' || p.id === 'bf_plow')) w *= 2.8;
    if (climate === 'hot' && p.id === 'rad_big') w *= 2.5;
    if (heavyVehicle && ((p.cat === 'engine' && p.mass >= 180) || p.id === 'rad_big' || p.id === 'tire_truck' || p.id === 'susp_leaf')) w *= 1.8;
  }
  return w;
}

/** the tyre a rim would be found with */
function tyreFor(rim: string): string | null {
  const d = partDef(rim).rim;
  if (!d?.tire) return null;
  if (rim === 'rim_moto18') return 'tire_moto';
  if (rim === 'rim_truck19' || rim === 'rim_dually') return 'tire_truck';
  if (rim === 'rim_off16') return 'tire_offroad';
  return 'tire_road';
}

/** a part of one of the categories, of a grade by the distance, used but not wrecked */
export function foundPart(r: Rng, cats: readonly string[], s: number, rules: LootRules = LOOT_V6, exclude?: readonly string[], climate: Climate = 'mild', heavyVehicle = false): PartInstance | null {
  const g = Math.max(1, gradeRoll(r, s, rules));
  const rawCands = PARTS.filter((p) => cats.includes(p.cat) && (!exclude || !exclude.includes(p.id)));
  if (!rawCands.length) return null;
  // v8+: enforce strict star ceiling so ★5 parts (e.g. roof_solar, eng_v12, turbo_big) never leak ahead of their chapter
  const cap = rules.top(s);
  const capped = rules.version >= 8 ? rawCands.filter((p) => partStars(p.id) <= cap) : rawCands;
  const cands = capped.length ? capped : rawCands;
  const isV9 = rules.version >= 9;
  // the grade rolled, else the nearest below, else above
  let pick: PartDef | null = null;
  for (const want of [g, g - 1, g + 1, g - 2, g + 2, g - 3, g + 3, g - 4, g + 4]) {
    const at = cands.filter((p) => partStars(p.id) === want);
    if (!at.length) continue;
    pick = at[r.weighted(at.map((p) => shelfWeight(p, isV9, climate, heavyVehicle)))];
    break;
  }
  if (!pick) return null;
  const inst = newInstance(pick.id, { charge: 0.1 + 0.5 * r.next(), oil: 0.2 + 0.7 * r.next(), coolant: 0.5 * r.next(), tread: 0.25 + 0.65 * r.next() });
  inst.cond = 0.35 + 0.55 * r.next();
  if (rules.version >= 10 && pick.battery && inst.fluids.charge !== undefined) {
    inst.fluids.charge = Math.min(inst.fluids.charge, batteryCapShare(inst.cond));
  }
  inst.dirt = 0.15 + 0.45 * r.next();
  inst.rust = 0.05 + 0.35 * r.next();
  inst.crust = r.chance(0.4) ? 0.25 * r.next() : 0;
  // (what goes inside a car is clean however it was found: docs/V3/plan/hands.md §五)
  keepInsideClean(inst);
  const t = tyreFor(pick.id);
  if (t) {
    const ti = newInstance(t, { tread: 0.2 + 0.7 * r.next() });
    ti.cond = 0.4 + 0.5 * r.next();
    ti.dirt = 0.2 + 0.5 * r.next();
    fitSub(inst, 'tire', ti);
  }
  return inst;
}

/** a tool as one finds it: a spray can partly used, a jerrycan with a little in it, a worn scraper */
export function foundTool(r: Rng, kind: ToolKind, s: number, rules: LootRules = LOOT_V6, coolant = false): Tool {
  switch (kind) {
    case 'spray': {
      const g = gradeRoll(r, s, rules);
      const tier: 1 | 2 | 3 = g >= 4 ? 3 : g >= 2 && r.chance(0.6) ? 2 : 1;
      const colour = tier === 2 ? r.int(PALETTE.length) : r.pick(tier === 3 ? BASIC_PAINTS.filter((c) => c !== 9) : BASIC_PAINTS);
      return newTool('spray', { tier, colour, paint: sprayFound(tier, r.next()) });
    }
    case 'scraper': {
      if (rules.version >= 9) return newTool('scraper', { tier: 1, life: 0.4 + 0.35 * r.next() });
      const g = gradeRoll(r, s, rules);
      return newTool('scraper', { tier: g >= 5 ? 3 : g >= 3 ? 2 : 1, life: 0.35 + 0.6 * r.next() });
    }
    case 'jerrycan':
      return newTool('jerrycan', { fuel: CANONICAL_FUEL, litres: Math.round(8 * r.next() * r.next() * 10) / 10 });
    case 'oilcan':
      return newTool('oilcan', { litres: Math.round((0.3 + 3.2 * r.next()) * 10) / 10 });
    case 'bottle':
      return newTool('bottle', { litres: Math.round((coolant ? 1.5 + 2.5 * r.next() : 4 * r.next()) * 10) / 10, ...(coolant ? { coolant: true } : {}) });
    default:
      return newTool(kind, { life: 0.4 + 0.6 * r.next() });
  }
}

/**
 * World v9 wild-found state stamper (§3.3, §6.1):
 * - `kit_gas`: explicit partial canister fill (`state.kit.gas`): 60-90% in Ch.2-3 (<60 km), 40-75% in Ch.4-6 (60 km+);
 * - `nd_crowbar`: 2-4 remaining pries (`state.pries`);
 * - Durable appliances/tools/rods: tier-graded initial durability (`rollFoundDurability`), with firstDetector 55-75% override.
 * Never touches non-v9 finds or already-stamped state fields.
 */
export function stampWildFound(f: Found, r: Rng, s: number, rules: LootRules, opts?: { firstDetector?: boolean }): Found {
  if (rules.version < 9 || !('item' in f)) return f;
  if (f.item === 'kit_gas' && f.state?.kit?.gas === undefined) {
    const cutoff = rules.version >= 10 ? 26_000 : 60_000;
    const frac = s < cutoff ? 0.6 + 0.3 * r.next() : 0.4 + 0.35 * r.next();
    return { ...f, state: { ...(f.state ?? {}), kit: { ...(f.state?.kit ?? {}), gas: Math.round(GAS_FULL * frac) } } };
  }
  if (f.item === 'nd_crowbar' && f.state?.pries === undefined) {
    return { ...f, state: { ...(f.state ?? {}), pries: 2 + r.int(3) } };
  }
  if (durabilitySpec(f.item) && f.state?.durability === undefined) {
    const d = rollFoundDurability(f.item, () => r.next(), opts);
    if (d !== undefined) return { ...f, state: { ...(f.state ?? {}), durability: d } };
  }
  return f;
}

/**
 * A thing of the plan (schedule.ts) as it is found: an item, a can of petrol or coolant or oil as much in it as the
 * plan says, a spray can as one finds it, a part used but sound
 */
export function foundScheduled(t: ScheduledThing, seed: number, s: number, rules: LootRules = LOOT_V6): Found {
  const r = new Rng(hash2(seed | 0, 0x5ced, 0x91));
  if ('item' in t) {
    // (the supply of tins, further down the road of a world of version 7+: as often something that keeps, to cook)
    if (t.food && rules.ready(s) < 1 && !r.chance(rules.ready(s))) {
      const raw = larderOf(r, 'dry', rules.larderTop(s), 'mild', rules.version >= 9);
      if (raw) return raw;
    }
    const base: Found = t.litres !== undefined ? { item: t.item, litres: t.litres } : { item: t.item };
    return stampWildFound(base, r, s, rules, { firstDetector: t.firstDetector });
  }
  // (a blueprint's place with nobody to say what has been learnt: the first sheet of its chapter — the game asks its
  // own, places.ts)
  if ('blueprint' in t) return { item: blueprintOf((BLUEPRINT_RECIPES.find((x) => x.chapter === t.blueprint && !x.rare) ?? BLUEPRINT_RECIPES[0]).id) };
  if ('part' in t) {
    const inst = newInstance(t.part, { charge: 0.5, oil: 0.8, coolant: 0.5 });
    inst.cond = 0.55 + 0.35 * r.next();
    inst.dirt = 0.15 + 0.35 * r.next();
    // (a panel for a found vehicle: shaped for it)
    if (t.shapeOf) inst.shapeOf = t.shapeOf;
    keepInsideClean(inst);
    return { part: inst };
  }
  if (t.tool === 'spray') return { tool: foundTool(r, 'spray', s, rules) };
  const tool = t.tool === 'jerrycan' ? newTool('jerrycan', { fuel: CANONICAL_FUEL, litres: t.litres ?? 15 }) : newTool(t.tool, { litres: t.litres ?? 3 });
  if (t.tool === 'bottle' && t.coolant) tool.coolant = true;
  return { tool };
}

/**
 * What a container holds: its kind's table, picked so many times, each pick graded by the distance down the road
 * (s, m); the junk the place's own (siteKind). By the rules of the world's version (the table too, where the version
 * has its own of the kind), and by what the road is like there and a little way on (a wardrobe's clothes). The same
 * for the same seed.
 */
export function rollContainer(kind: ContainerKind, seed: number, s: number, siteKind = 'other', rules: LootRules = LOOT_V6, climate: Climate = 'mild', heavyVehicle = false): Found[] {
  const t = rules.tables?.[kind] ?? LOOT_TABLES[kind];
  const r = new Rng(hash2(seed | 0, 0x10c7, 0x5a));
  if (!t.entries.length || r.chance(t.empty)) return [];
  const n = t.picks[0] + r.int(t.picks[1] - t.picks[0] + 1);
  const out: Found[] = [];
  const isV9 = rules.version >= 9;
  // (an entry that begins further down the road is not in the table yet)
  // (… nor one that is another sort of place's)
  const w = t.entries.map((x) => {
    if ((x.from !== undefined && s < x.from) || (x.at && !x.at.includes(siteKind))) return 0;
    if (isV9 && climate === 'hot' && 'tool' in x.pick && x.pick.tool === 'bottle' && x.pick.coolant) return x.w * 2.5;
    return x.w;
  });
  for (let i = 0; i < n; i++) {
    const e = t.entries[r.weighted(w)];
    const f = foundOf(r, e.pick, s, siteKind, rules, climate, kind === 'fridge' || kind === 'coolbox' ? 'fresh' : 'dry', heavyVehicle);
    if (f) out.push(f);
  }
  // (one thing more now and then: asked after its picks, so that they are what they were)
  for (const b of t.also ?? []) {
    if ((b.from !== undefined && s < b.from) || !r.chance(b.chance)) continue;
    const f = foundOf(r, b.pick, s, siteKind, rules, climate, 'dry', heavyVehicle);
    if (f) out.push(f);
  }
  return out;
}

/**
 * What a place's container holds of its own: its kind's roll (rollContainer) — none in a prefab building's box for the
 * plan's finds (sites.ts SiteContainer.plan: the building's own things lie at its spots)
 */
export function ownRoll(c: { readonly kind: ContainerKind; readonly seed: number; readonly plan?: boolean }, s: number, siteKind = 'other', rules: LootRules = LOOT_V6, climate: Climate = 'mild', heavyVehicle = false): Found[] {
  return c.plan ? [] : rollContainer(c.kind, c.seed, s, siteKind, rules, climate, heavyVehicle);
}

/**
 * How much of the places' own food, drink, petrol and oil is still there (docs/V3/plan/growth.md §六 6, J10): an
 * abandoned road — most of what was on the shelves is gone; what is left and the plan's finds (schedule.ts) are what
 * one lives on. Over a hundred kilometres at Nomad Drive's pace of play (10 km an hour: it budgets for it) this is food
 * two and a half times what one eats, water nearly twice what one drinks (no taps on the road yet), on the normal
 * difficulty; the difficulty's supply scales it (DIFFICULTY).
 */
export const PLACES_KEEP = 0.27;

/**
 * How much of what a place's refrigerator or cool box held is still there, on the normal difficulty (against
 * PLACES_KEEP for the rest of its boxes): shut all these years, it was passed over — what a kitchen's cupboard lost
 * to whoever came first, the cold box mostly kept (docs/V3/plan/finish.md §二 4: 冰箱和保温箱里出食材)
 */
export const COLD_KEEP = 0.6;

/** how much of a box's own is still there, by its kind: `keep` the places' (PLACES_KEEP by the difficulty's supply; 1: all of it) */
export function keepOf(kind: ContainerKind, keep: number): number {
  return kind === 'fridge' || kind === 'coolbox' ? Math.min(1, (keep / PLACES_KEEP) * COLD_KEEP) : keep;
}

/** a found thing's key, as the sets know it (kits.ts thingKey): an item's id, `part:` and a part's, `tool:` and a tool's kind */
export function foundKey(f: Found): string {
  return 'item' in f ? f.item : 'part' in f ? `part:${f.part.part}` : `tool:${f.tool.kind}`;
}

/**
 * World v8 single-pass attenuation probability for a found thing (FIX-1):
 * returns `null` when the thing is not gated by v8 consumable/wear curves (e.g. non-tyre parts, junk,
 * furniture, clothing, seeds, blueprints, coolant bottles, empty/large water vessels gated at fill time).
 */
export function v8KeepProb(f: Found, s: number, supplyScale: number, isColdBox: boolean, factors?: Stocks, _fuelType: FuelType = CANONICAL_FUEL): number | null {
  const curves = curvesFor(8);
  const coldMult = isColdBox ? curves.coldMult : 1;
  if ('part' in f) {
    if (partDef(f.part.part).cat === 'tire') return Math.min(1, v8Curve(curves.looseTyreKeep, s) * supplyScale);
    return null;
  }
  if ('tool' in f) {
    if (f.tool.kind === 'bottle') {
      if (f.tool.coolant) return null;
      return Math.min(1, v8Curve(curves.waterKeep, s) * supplyScale * (factors?.water ?? 1));
    }
    if (f.tool.kind === 'jerrycan') {
      return Math.min(1, PLACES_KEEP * supplyScale * (factors?.petrol ?? 1));
    }
    if (f.tool.kind === 'oilcan') return Math.min(1, PLACES_KEEP * supplyScale);
    return null;
  }
  if (!hasItem(f.item)) return null;
  if (f.item === 'nd_engine_kit') return Math.min(1, v8Curve(curves.engKitKeep, s) * supplyScale);
  if (f.item === 'nd_tire_kit') return Math.min(1, v8Curve(curves.tireKitKeep, s) * supplyScale * (factors?.tyres ?? 1));
  if (f.item === ND_BAT_REPAIR) return Math.min(1, v8Curve(curves.batRepairKeep, s) * supplyScale);
  // Large reusable water containers stay physically present; their initial water fill is gated by V8_VESSEL_FILL.
  if (f.item === 'nd_water_can' || f.item === 'nd_bucket' || f.item === 'nd_hand_pump') return null;
  const d = ITEMS_BY_ID(f.item);
  if (d.cat === 'med') return Math.min(1, curves.medKeep(s) * supplyScale * (factors?.meds ?? 1));
  if (d.tags?.includes('ingredient') || (d.eat && d.eat.food > 0)) {
    return Math.min(1, v8Curve(curves.foodKeep, s) * coldMult * supplyScale * (factors?.food ?? 1));
  }
  if (d.drink && !d.drink.empty) {
    return Math.min(1, v8Curve(curves.waterKeep, s) * coldMult * supplyScale * (factors?.water ?? 1));
  }
  return null;
}

/**
 * World v8 L1 planned-supply gate (FIX-1, matching verify_v8_final.mts):
 * Attenuates recurring consumables & repair kits in SCHEDULE_V8 along v8 distance curves so late-game
 * scavenging decays cleanly and forces cooking/farming/rain-catching/crafting.
 * Never attenuates rescues (`need:*`), lookahead safety drops (`ahead:*`), fuel, coolant, oil, gas, novelties, kits, or blueprints.
 */
export function plannedKeptV8(entry: string, s: number, seed: number, supplyScale = 1, factors?: Stocks): boolean {
  const curves = curvesFor(8);
  let p = 1;
  if (entry === 'food') p = v8Curve(curves.foodKeep, s) * 2.5 * supplyScale * (factors?.food ?? 1);
  else if (entry === 'water') p = v8Curve(curves.waterKeep, s) * 2.5 * supplyScale * (factors?.water ?? 1);
  else if (entry === 'engine_kit') p = v8Curve(curves.engKitKeep, s) * supplyScale;
  else if (entry === 'tyre_kit') p = v8Curve(curves.tireKitKeep, s) * supplyScale * (factors?.tyres ?? 1);
  else if (entry === 'bat_repair') p = v8Curve(curves.batRepairKeep, s) * supplyScale;
  else if (entry === 'painkillers' || entry === 'bandage' || entry === 'stomach') p = curves.medKeep(s) * supplyScale * (factors?.meds ?? 1);
  else if (entry === 'charger') p = 0.35 * supplyScale;
  else return true;
  if (p >= 1) return true;
  return new Rng(hash2(seed | 0, 0x71b8, entry.length * 37 + entry.charCodeAt(0))).next() < Math.max(0, p);
}

/**
 * World v9 (Milestone 3 · §3.1, §3.2) single-pass attenuation probability:
 * uses V9_* curves, V9_COLD_MULT = 1.40, 6th `engines` need dimension, and exempts scarce `nd_first_aid`.
 */
export function v9KeepProb(f: Found, s: number, supplyScale: number, isColdBox: boolean, factors?: Stocks, _fuelType: FuelType = CANONICAL_FUEL): number | null {
  const curves = curvesFor(9);
  const coldMult = isColdBox ? curves.coldMult : 1;
  if ('part' in f) {
    if (partDef(f.part.part).cat === 'tire') return Math.min(1, v8Curve(curves.looseTyreKeep, s) * supplyScale);
    return null;
  }
  if ('tool' in f) {
    if (f.tool.kind === 'bottle') {
      if (f.tool.coolant) return null;
      return Math.min(1, v8Curve(curves.waterKeep, s) * supplyScale * (factors?.water ?? 1));
    }
    if (f.tool.kind === 'jerrycan') {
      return Math.min(1, PLACES_KEEP * supplyScale * (factors?.petrol ?? 1));
    }
    if (f.tool.kind === 'oilcan') return Math.min(1, PLACES_KEEP * supplyScale);
    return null;
  }
  if (!hasItem(f.item)) return null;
  if (f.item === 'nd_engine_kit') return Math.min(1, v8Curve(curves.engKitKeep, s) * supplyScale * (factors?.engines ?? 1));
  if (f.item === 'nd_tire_kit') return Math.min(1, v8Curve(curves.tireKitKeep, s) * supplyScale * (factors?.tyres ?? 1));
  if (f.item === ND_BAT_REPAIR) return Math.min(1, v8Curve(curves.batRepairKeep, s) * supplyScale);
  if (f.item === 'nd_water_can' || f.item === 'nd_bucket' || f.item === 'nd_hand_pump') return null;
  // Scarce first-aid kit is gated by its dedicated source channels (medicine 14%, locked 18%, chest 22%); never double-attenuate.
  if (f.item === 'nd_first_aid') return null;
  const d = ITEMS_BY_ID(f.item);
  if (d.cat === 'med') return Math.min(1, curves.medKeep(s) * supplyScale * (factors?.meds ?? 1));
  if (d.tags?.includes('ingredient') || (d.eat && d.eat.food > 0)) {
    return Math.min(1, v8Curve(curves.foodKeep, s) * coldMult * supplyScale * (factors?.food ?? 1));
  }
  if (d.drink && !d.drink.empty) {
    return Math.min(1, v8Curve(curves.waterKeep, s) * coldMult * supplyScale * (factors?.water ?? 1));
  }
  return null;
}

/**
 * World v9 (Milestone 3 · §3.1, §3.2) L1 planned-supply gate:
 * attenuates recurring consumables & repair kits along V9_* curves (with 6th `engines` need factor),
 * never attenuating rescues, lookahead drops, rainwear, scarce first_aid, fuel, coolant, oil, gas, baits, novelties, kits, or blueprints.
 */
export function plannedKeptV9(entry: string, s: number, seed: number, supplyScale = 1, factors?: Stocks): boolean {
  const curves = curvesFor(9);
  let p = 1;
  if (entry === 'food') p = v8Curve(curves.foodKeep, s) * 2.5 * supplyScale * (factors?.food ?? 1);
  else if (entry === 'water') p = v8Curve(curves.waterKeep, s) * 2.5 * supplyScale * (factors?.water ?? 1);
  else if (entry === 'engine_kit') p = v8Curve(curves.engKitKeep, s) * supplyScale * (factors?.engines ?? 1);
  else if (entry === 'tyre_kit') p = v8Curve(curves.tireKitKeep, s) * supplyScale * (factors?.tyres ?? 1);
  else if (entry === 'bat_repair') p = v8Curve(curves.batRepairKeep, s) * supplyScale;
  else if (entry === 'painkillers' || entry === 'bandage' || entry === 'stomach') p = curves.medKeep(s) * supplyScale * (factors?.meds ?? 1);
  else if (entry === 'charger') p = 0.35 * supplyScale;
  else return true;
  if (p >= 1) return true;
  return new Rng(hash2(seed | 0, 0x71b8, entry.length * 37 + entry.charCodeAt(0))).next() < Math.max(0, p);
}

/**
 * World v10 (Compact Pacing · 0 -> 60 km + endless) single-pass attenuation probability:
 * consumes `curvesFor(10)` (`BUNDLE_V10`, including `batRepairKeep` for `nd_bat_repair`),
 * 8-dimension `Stocks` (unified petrol, `oil`, `coolant`, `engines`), and exempts scarce `nd_first_aid`.
 */
export function v10KeepProb(f: Found, s: number, supplyScale: number, isColdBox: boolean, factors?: Stocks, _fuelType: FuelType = CANONICAL_FUEL): number | null {
  const curves = curvesFor(10);
  const safeS = Number.isFinite(s) ? Math.max(0, s) : 0;
  const safeScale = Number.isFinite(supplyScale) ? Math.max(0, supplyScale) : 1;
  const fac = (v?: number): number => (v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 1);
  const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
  const coldMult = isColdBox ? curves.coldMult : 1;
  if ('part' in f) {
    if (partDef(f.part.part).cat === 'tire') return clamp01(v8Curve(curves.looseTyreKeep, safeS) * safeScale);
    return null;
  }
  if ('tool' in f) {
    const hasCoolant = !!f.tool.coolant || (f.tool.coolantRatio ?? 0) > 1e-4;
    if (f.tool.kind === 'bottle') {
      if (hasCoolant) {
        const cf = factors?.coolant;
        return cf !== undefined && Number.isFinite(cf) && cf < 1 ? clamp01(cf) : null;
      }
      return clamp01(v8Curve(curves.waterKeep, safeS) * safeScale * fac(factors?.water));
    }
    if (f.tool.kind === 'jerrycan') {
      if (f.tool.water) {
        if (hasCoolant) {
          const cf = factors?.coolant;
          return cf !== undefined && Number.isFinite(cf) && cf < 1 ? clamp01(cf) : null;
        }
        return clamp01(v8Curve(curves.waterKeep, safeS) * safeScale * fac(factors?.water));
      }
      return clamp01(PLACES_KEEP * safeScale * fac(factors?.petrol));
    }
    if (f.tool.kind === 'oilcan') {
      return clamp01(0.35 * safeScale * fac(factors?.oil));
    }
    return null;
  }
  if (!hasItem(f.item)) return null;
  if (f.item === 'nd_engine_kit') return clamp01(v8Curve(curves.engKitKeep, safeS) * safeScale * fac(factors?.engines));
  if (f.item === 'nd_tire_kit') return clamp01(v8Curve(curves.tireKitKeep, safeS) * safeScale * fac(factors?.tyres));
  if (f.item === ND_BAT_REPAIR) return clamp01(v8Curve(curves.batRepairKeep, safeS) * safeScale);
  if (f.item === 'nd_water_can' || f.item === 'nd_bucket' || f.item === 'nd_hand_pump') return null;
  if (f.item === 'nd_first_aid') return null;
  const d = ITEMS_BY_ID(f.item);
  if (d.cat === 'med') return clamp01(curves.medKeep(safeS) * safeScale * fac(factors?.meds));
  if (d.tags?.includes('ingredient')) {
    const baseKeep = v8Curve(curves.foodKeep, safeS) * coldMult;
    // Cold boxes (fridge / coolbox / nd_fridge) preserve raw cooking ingredients (meat, dairy, eggs, seafood)
    // rather than starving them down to the packaged ready-to-eat scarcity tail.
    const coldFloor = isColdBox ? 0.58 : 0;
    return clamp01(Math.max(baseKeep, coldFloor) * safeScale * fac(factors?.food));
  }
  if (d.eat && d.eat.food > 0) {
    return clamp01(v8Curve(curves.foodKeep, safeS) * coldMult * safeScale * fac(factors?.food));
  }
  if (d.drink && !d.drink.empty) {
    return clamp01(v8Curve(curves.waterKeep, safeS) * coldMult * safeScale * fac(factors?.water));
  }
  return null;
}

/**
 * World v10 L1 planned-supply gate:
 * attenuates recurring consumables & repair kits (`engine_kit`, `tyre_kit`, `bat_repair`) along `curvesFor(10)`,
 * never attenuating rescues, lookahead drops, rainwear, scarce first_aid, fuel, coolant, oil, gas, baits, novelties, kits, or blueprints.
 */
export function plannedKeptV10(entry: string, s: number, seed: number, supplyScale = 1, factors?: Stocks): boolean {
  const curves = curvesFor(10);
  const safeS = Number.isFinite(s) ? Math.max(0, s) : 0;
  const safeScale = Number.isFinite(supplyScale) ? Math.max(0, supplyScale) : 1;
  const fac = (v?: number): number => (v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 1);
  let p = 1;
  if (entry === 'food') p = v8Curve(curves.foodKeep, safeS) * 2.5 * safeScale * fac(factors?.food);
  else if (entry === 'water') p = v8Curve(curves.waterKeep, safeS) * 2.5 * safeScale * fac(factors?.water);
  else if (entry === 'engine_kit') p = v8Curve(curves.engKitKeep, safeS) * safeScale * fac(factors?.engines);
  else if (entry === 'tyre_kit') p = v8Curve(curves.tireKitKeep, safeS) * safeScale * fac(factors?.tyres);
  else if (entry === 'bat_repair') p = v8Curve(curves.batRepairKeep, safeS) * safeScale;
  else if (entry === 'painkillers' || entry === 'bandage' || entry === 'stomach') p = curves.medKeep(safeS) * safeScale * fac(factors?.meds);
  else if (entry === 'charger') p = 0.35 * safeScale;
  else return true;
  if (p >= 1) return true;
  return new Rng(hash2(seed | 0, 0x71b8, entry.length * 37 + entry.charCodeAt(0))).next() < Math.max(0, p);
}

/** Apply v8/v9/v10 per-item independent RNG attenuation across a container/furniture list (SIM-2). */
function thinOutV8(found: Found[], seed: number, s: number, keep: number, isColdBox: boolean, factors?: Stocks, salt = 0x31, fuelType: FuelType = CANONICAL_FUEL, version = 8): Found[] {
  if (keep >= 0.999 && !factors) return found;
  const supplyScale = keep >= 0.999 ? 1 : keep / PLACES_KEEP;
  return found.filter((f, i) => {
    const p = version >= 10
      ? v10KeepProb(f, s, supplyScale, isColdBox, factors, fuelType)
      : version >= 9
        ? v9KeepProb(f, s, supplyScale, isColdBox, factors, fuelType)
        : v8KeepProb(f, s, supplyScale, isColdBox, factors, fuelType);
    if (p === null) return true;
    return p >= 1 || new Rng(hash2(seed | 0, i, salt)).next() < p;
  });
}

/**
 * What a place's container holds of its own as one finds it: its roll by the rules of the world's version and by the
 * road ahead, what is still there of it (thinOut / thinOutV8), and nothing that is kept back
 * for now (`withheld`: a piece of a set whose earlier pieces have not been picked up — kits.ts); more or less of what
 * one lives on by what one is short of (`factors`: needs.ts supplyFactors). The game's and the robot traveller's.
 */
export function ownFound(c: { readonly kind: ContainerKind; readonly seed: number; readonly plan?: boolean }, s: number, siteKind: string, rules: LootRules, climate: Climate, keep: number, withheld?: (key: string) => boolean, factors?: Stocks, fuelType: FuelType = 'petrol', heavyVehicle = false): Found[] {
  const rolled = ownRoll(c, s, siteKind, rules, climate, heavyVehicle);
  const all = rules.version >= 8
    ? thinOutV8(rolled, c.seed, s, keep, c.kind === 'fridge' || c.kind === 'coolbox', factors, 0x31, fuelType, rules.version)
    : thinOut(rolled, c.seed, keepOf(c.kind, keep), factors);
  return withheld ? all.filter((f) => !withheld(foundKey(f))) : all;
}

/**
 * What a piece of a place's furniture holds inside as one finds it (world version >= 7):
 * covers carryable storage furniture across residential, motel, and utility/prefab sites
 * (`nd_fridge`, `nd_cabinet`, `nd_kitchen_stand`, `nd_top_cabinet`, `nd_table`, `nd_nightstand`, `nd_bookshelf`).
 */
const INSIDE_MOTEL_NIGHTSTAND: Table = {
  picks: [1, 2],
  empty: 0.3,
  entries: [
    E({ one: ['med_bandage', 'med_pain_2', 'nd_pills'] }, 2.2),
    E({ one: ['nd_battery'] }, 1.1),
    E({ one: ['nd_flashlight'] }, 0.6),
    E({ one: ['nd_film_pack'] }, 0.8),
    E({ one: ['nd_tape_01'] }, 0.6),
    E({ one: ['nd_key_1'] }, 0.5),
    E({ one: ['nd_chocolate_1', 'food_licorice', 'food_nuts_old'] }, 1.4),
    E({ one: ['nd_compass'] }, 0.5),
    E({ one: ['junk_clockradio', 'junk_mug', 'nd_vinyl_01', 'nd_vinyl_05', 'nd_vinyl_08', 'nd_vinyl_11'] }, 1.5),
  ],
};

const INSIDE_FRIDGE: Table = {
  picks: [2, 4],
  empty: 0.25,
  entries: [
    E({ larder: 'fresh' }, 4.0, 35_000),
    E({ larder: 'meat' }, 1.8, 35_000),
    E({ cat: 'drink' }, 2.6),
    E({ one: ['drink_soda', 'drink_cola', 'drink_water', 'drink_beer', 'drink_energy'] }, 1.8),
    E({ one: ['food_nuggets', 'food_dumplings', 'nd_tomato_soup', 'nd_tuna', 'nd_chocolate_1'] }, 1.6),
  ],
};

const INSIDE_CABINET: Table = {
  picks: [1, 3],
  empty: 0.4,
  entries: [
    E({ one: ['nd_baked_beans', 'nd_tomato_soup', 'nd_tuna', 'nd_cereal', 'food_chips', 'food_biscuits', 'food_fish_can'] }, 3.2),
    E({ one: ['drink_water', 'drink_soda', 'drink_cola', 'drink_beer'] }, 2.2),
    E({ one: ['nd_mug', 'kit_plate', 'junk_mug', 'junk_plate', 'nd_peanut_butter', 'nd_coffee_pack'] }, 1.8),
    E({ one: ['med_bandage', 'med_pain_2', 'med_warm_2', 'nd_pills'] }, 1.0),
    E({ one: ['nd_battery', 'nd_flashlight', 'junk_bag_s'] }, 0.9),
  ],
  also: [{ pick: { one: SEEDS }, chance: 0.26, from: 0 }],
};

const INSIDE_KITCHEN_STAND: Table = {
  picks: [1, 3],
  empty: 0.4,
  entries: [
    E({ one: ['nd_baked_beans', 'nd_tomato_soup', 'nd_tuna', 'nd_peanut_butter', 'nd_cereal', 'food_biscuits', 'food_chips'] }, 3.4),
    E({ one: ['drink_water', 'drink_soda', 'drink_cola'] }, 2.0),
    E({ one: ['nd_mug', 'kit_plate', 'junk_mug', 'junk_plate', 'nd_coffee_pack'] }, 2.2),
    E({ one: ['med_warm_2', 'nd_pills', 'nd_battery'] }, 0.9),
  ],
  also: [{ pick: { one: SEEDS }, chance: 0.26, from: 0 }],
};

const INSIDE_TOP_CABINET: Table = {
  picks: [1, 2],
  empty: 0.4,
  entries: [
    E({ one: ['nd_mug', 'kit_plate', 'junk_mug', 'junk_plate', 'nd_coffee_pack'] }, 2.6),
    E({ one: ['nd_baked_beans', 'nd_tomato_soup', 'nd_cereal', 'food_biscuits', 'nd_chocolate_1'] }, 2.4),
    E({ one: ['drink_water', 'drink_soda', 'drink_spirit'] }, 1.6),
    E({ one: ['med_bandage', 'med_pain_2', 'nd_pills'] }, 0.9),
  ],
};

const INSIDE_TABLE: Table = {
  picks: [1, 2],
  empty: 0.45,
  entries: [
    E({ one: ['med_bandage', 'med_pain_2', 'med_warm_2', 'nd_pills'] }, 1.6),
    E({ one: ['nd_battery', 'nd_compass', 'nd_key_1', 'nd_film_pack', 'nd_tape_01'] }, 1.8),
    E({ one: ['nd_chocolate_1', 'food_licorice', 'food_nuts_old', 'food_biscuits'] }, 1.6),
    E({ one: ['nd_mug', 'junk_mug', 'junk_clockradio'] }, 1.4),
  ],
};

const INSIDE_NIGHTSTAND_HOME: Table = {
  picks: [1, 2],
  empty: 0.45,
  entries: [
    E({ one: ['med_bandage', 'med_pain_2', 'nd_pills', 'med_warm_2'] }, 2.0),
    E({ one: ['nd_battery', 'nd_flashlight', 'nd_compass', 'nd_key_1'] }, 1.6),
    E({ one: ['nd_film_pack', 'nd_tape_01', 'nd_chocolate_1', 'food_licorice'] }, 1.6),
    E({ one: ['junk_clockradio', 'junk_mug'] }, 1.2),
  ],
};

const INSIDE_BOOKSHELF: Table = {
  picks: [1, 3],
  empty: 0.45,
  entries: [
    E({ one: ['nd_vinyl_01', 'nd_vinyl_05', 'nd_vinyl_08', 'nd_vinyl_11', 'nd_tape_01'] }, 2.4),
    E({ one: ['junk_clockradio', 'junk_mug', 'junk_candle', 'nd_mug', 'nd_compass'] }, 2.0),
    E({ one: ['nd_battery', 'nd_film_pack', 'nd_flashlight', 'med_pain_2'] }, 1.4),
    E({ one: ['nd_chocolate_1', 'food_biscuits', 'drink_water', 'drink_soda'] }, 1.6),
  ],
};

const INSIDE_UTILITY_CABINET: Table = {
  picks: [1, 3],
  empty: 0.4,
  entries: [
    E({ one: ['nd_battery', 'nd_flashlight', 'nd_compass', 'nd_key_1'] }, 2.0),
    E({ one: ['med_bandage', 'med_pain_2', 'med_warm_2', 'nd_pills'] }, 1.6),
    E({ one: ['drink_water', 'drink_energy', 'nd_baked_beans', 'nd_tuna', 'food_chips'] }, 2.2),
    E({ one: ['junk_mug', 'junk_bag_s', 'crate_parts_s'] }, 1.4),
  ],
};

const INSIDE_HOME: Readonly<Record<string, Table>> = {
  nd_fridge: INSIDE_FRIDGE,
  nd_cabinet: INSIDE_CABINET,
  nd_kitchen_stand: INSIDE_KITCHEN_STAND,
  nd_top_cabinet: INSIDE_TOP_CABINET,
  nd_table: INSIDE_TABLE,
  nd_nightstand: INSIDE_NIGHTSTAND_HOME,
  nd_bookshelf: INSIDE_BOOKSHELF,
};

const INSIDE_UTILITY: Readonly<Record<string, Table>> = {
  nd_fridge: INSIDE_FRIDGE,
  nd_cabinet: INSIDE_UTILITY_CABINET,
  nd_kitchen_stand: INSIDE_KITCHEN_STAND,
  nd_top_cabinet: INSIDE_TOP_CABINET,
  nd_table: INSIDE_TABLE,
  nd_nightstand: INSIDE_NIGHTSTAND_HOME,
  nd_bookshelf: INSIDE_BOOKSHELF,
};

const INSIDE: Readonly<Record<string, Readonly<Record<string, Table>>>> = {
  house: INSIDE_HOME,
  commune: INSIDE_HOME,
  starter: INSIDE_HOME,
  cabin: INSIDE_HOME,
  motel: {
    ...INSIDE_HOME,
    nd_nightstand: INSIDE_MOTEL_NIGHTSTAND,
  },
  containeryard: INSIDE_UTILITY,
  works: INSIDE_UTILITY,
  garage: INSIDE_UTILITY,
  camp: INSIDE_UTILITY,
  station: INSIDE_UTILITY,
  shop: INSIDE_UTILITY,
};

/**
 * What a piece of furniture standing at a place holds inside (INSIDE), by its seed — the same every time: its roll,
 * no thing twice, what is still there of what one lives on (thinOut: as a box's own, by what one is short of), and
 * nothing that is kept back for now (`withheld`: a piece of a set whose main thing has not been picked up, a new
 * thing of the plan's before its first). Null: this piece holds nothing of its own at a place of this sort (every
 * piece of a world made before version 7).
 */
export function insideFound(item: string, sort: string, seed: number, s: number, rules: LootRules, keep: number, withheld?: (key: string) => boolean, factors?: Stocks, fuelType: FuelType = CANONICAL_FUEL): Found[] | null {
  const t = rules.version >= 7 ? INSIDE[sort]?.[item] : undefined;
  if (!t) return null;
  const r = new Rng(hash2(seed | 0, 0x9157, 0x4d));
  if (r.chance(t.empty)) return [];
  const n = t.picks[0] + r.int(t.picks[1] - t.picks[0] + 1);
  const isV10 = rules.version >= 10;
  const isV9 = rules.version >= 9;
  let entries: readonly Entry[] = t.entries;
  if (item === 'nd_fridge') {
    if (isV10) {
      entries = t.entries.map((e) => ('larder' in e.pick && e.from === 35_000 ? { ...e, from: 8_000 } : e));
    } else if (isV9) {
      entries = t.entries.map((e) => ('larder' in e.pick && e.from === 35_000 ? { ...e, from: 14_000 } : e));
    } else if (rules.version >= 8) {
      entries = [...t.entries, E({ one: ['bait_shrimp'] }, 0.85, 105_000), E({ one: ['bait_squid_strip'] }, 0.65, 140_000)];
    }
  } else if (isV10 && item === 'nd_bookshelf') {
    entries = t.entries.flatMap((e) =>
      'one' in e.pick && e.pick.one.some(isVinylItem)
        ? [
            E({ one: e.pick.one.filter((id) => !isVinylItem(id)) }, 0.8),
            E({ one: e.pick.one.filter(isVinylItem) }, 1.6, VINYL_RECORD_FROM_M_V10),
          ]
        : [e],
    );
  } else if (isV10 && item === 'nd_nightstand' && sort === 'motel') {
    entries = t.entries.flatMap((e) =>
      'one' in e.pick && e.pick.one.some(isVinylItem)
        ? [
            E({ one: e.pick.one.filter((id) => !isVinylItem(id)) }, 0.75),
            E({ one: e.pick.one.filter(isVinylItem) }, 0.75, VINYL_RECORD_FROM_M_V10),
          ]
        : [e],
    );
  }
  const also = item === 'nd_fridge' && isV10
    ? [
        ...(t.also ?? []),
        { pick: { one: ['bait_shrimp'] } as Pick, chance: 0.15, from: 36_000 },
        { pick: { one: ['bait_squid_strip'] } as Pick, chance: 0.12, from: 44_000 },
      ]
    : item === 'nd_fridge' && isV9
      ? [
          ...(t.also ?? []),
          { pick: { one: ['bait_shrimp'] } as Pick, chance: 0.15, from: 78_000 },
          { pick: { one: ['bait_squid_strip'] } as Pick, chance: 0.12, from: 95_000 },
        ]
      : (t.also ?? []);
  const w = entries.map((x) => (x.from !== undefined && s < x.from ? 0 : x.w));
  const shelf: LarderShelf = item === 'nd_fridge' ? 'fresh' : 'dry';
  const all: Found[] = [];
  for (let i = 0; i < n; i++) {
    const f = foundOf(r, entries[r.weighted(w)].pick, s, sort, rules, 'mild', shelf);
    if (f && 'item' in f && hasItem(f.item) && !all.some((x) => 'item' in x && x.item === f.item)) all.push(f);
  }
  for (const b of also) {
    if ((b.from !== undefined && s < b.from) || !r.chance(b.chance)) continue;
    const f = foundOf(r, b.pick, s, sort, rules, 'mild', shelf);
    if (f && 'item' in f && hasItem(f.item) && !all.some((x) => 'item' in x && x.item === f.item)) all.push(f);
  }
  const left = rules.version >= 8
    ? thinOutV8(all, seed, s, keep, item === 'nd_fridge', factors, 0x33, fuelType, rules.version)
    : thinOut(all, seed, item === 'nd_fridge' ? keepOf('fridge', keep) : keep, factors);
  return withheld ? left.filter((f) => !withheld(foundKey(f))) : left;
}

/** is it one of what one lives on: food (what fills one), drink, water bottle, a can of petrol or of oil — the medicines are not */
export function isConsumable(f: Found): boolean {
  if ('item' in f) {
    if (!hasItem(f.item)) return false;
    const d = ITEMS_BY_ID(f.item);
    // (what is to cook with is food as much as a tin is, raw or not: rice went off the shelves with the beans)
    return (!!d.eat && d.eat.food > 0) || (!!d.drink && !d.drink.empty) || !!d.tags?.includes('ingredient');
  }
  if ('tool' in f) return f.tool.kind === 'jerrycan' || f.tool.kind === 'oilcan' || (f.tool.kind === 'bottle' && !f.tool.coolant);
  return false;
}

/** what of a container's roll is still there: its consumables thinned out to `keep` (the rest as rolled), the same every time */
export function thinOut(found: Found[], seed: number, keep: number, factors?: Stocks): Found[] {
  if (keep >= 1 && !factors) return found;
  const r = new Rng(hash2(seed | 0, 0x7417, 0x2c));
  if (!factors) return found.filter((f) => !isConsumable(f) || r.next() < keep);
  // (by what one is short of: needs.ts — more of it still there, or less; what was never thinned — a tyre kit, a
  // medicine — only less, where one has plenty)
  const r2 = new Rng(hash2(seed | 0, 0x7419, 0x2e));
  return found.filter((f) => {
    const need = needOf(f);
    const k = need ? (factors[need] ?? 1) : 1;
    if (isConsumable(f)) return keep * k >= 1 ? (r.next(), true) : r.next() < keep * k;
    return k >= 1 || r2.next() < k;
  });
}

/** is a thing lying about still there: a consumable one only so often (as the boxes' are), the same every time */
export function looseKept(f: Found, seed: number, keep: number, factors?: Stocks, v8?: { s: number; rules: LootRules; fuelType?: FuelType }): boolean {
  if (v8 && v8.rules.version >= 8) {
    if (keep >= 0.999 && !factors) return true;
    const supplyScale = keep >= 0.999 ? 1 : keep / PLACES_KEEP;
    const p = v8.rules.version >= 10
      ? v10KeepProb(f, v8.s, supplyScale, false, factors, v8.fuelType)
      : v8.rules.version >= 9
        ? v9KeepProb(f, v8.s, supplyScale, false, factors, v8.fuelType)
        : v8KeepProb(f, v8.s, supplyScale, false, factors, v8.fuelType);
    if (p === null) return true;
    return p >= 1 || new Rng(hash2(seed | 0, 0x7418, 0x2d)).next() < p;
  }
  if (!factors) return keep >= 1 || !isConsumable(f) || new Rng(hash2(seed | 0, 0x7418, 0x2d)).next() < keep;
  const need = needOf(f);
  const k = need ? (factors[need] ?? 1) : 1;
  const u = new Rng(hash2(seed | 0, 0x7418, 0x2d)).next();
  return isConsumable(f) ? u < keep * k : k >= 1 || u < k;
}

/** a place's containers as the plan sees them: where they are on the road and what sort of place it is */
interface PlanSite {
  readonly s: number;
  readonly kind: string;
  readonly containers: readonly { readonly kind: ContainerKind; readonly seed: number; readonly plan?: boolean }[];
}

/**
 * The boxes of a place the plan's finds (schedule.ts) go in: its own containers — a wreck's glovebox and boot are the
 * wreck's (wrecks.ts: the places never open them)
 */
export function planBoxes<C extends PlanSite['containers'][number]>(site: { readonly containers: readonly C[] }): C[] {
  // (nor a refrigerator, nor a cool box: what is in those is to eat and to drink)
  return site.containers.filter((c) => c.kind !== 'glovebox' && c.kind !== 'boot' && c.kind !== 'fridge' && c.kind !== 'coolbox');
}

/**
 * A place with no box of its own for the plan's finds but a wreck by the road: the ground by the wreck's door takes
 * what may lie by the road (schedule.ts PlanPlace.ground; places.ts lays them there)
 */
export function planGround(site: { readonly containers: PlanSite['containers']; readonly objects: readonly { readonly kind: string }[] }): boolean {
  return !planBoxes(site).length && site.objects.some((o) => o.kind === 'wreck');
}

/** how many things a box of a kind holds before it is full (the plan's finds go where there is the most room) */
const BOX_ROOM: Partial<Record<ContainerKind, number>> = { shelf: 6, counter: 5, crate: 4, cupboard: 4, wardrobe: 4, garage: 3, barrel: 2, toolbox: 2, desk: 2, medicine: 1, tacklebox: 1, gamebag: 1, fridge: 4, coolbox: 3 };

/** the small boxes: nothing bigger than a hand goes in them while a bigger box is there */
const SMALL_BOXES: ReadonlySet<ContainerKind> = new Set<ContainerKind>(['toolbox', 'desk', 'medicine', 'tacklebox', 'gamebag']);

/** the boxes of a home: what a car is built of, when it is bulky, is not kept in them while the place has another box */
const HOME_BOXES: ReadonlySet<ContainerKind> = new Set<ContainerKind>(['cupboard', 'wardrobe', 'desk', 'medicine']);

/** the parts too big for a cupboard: laid there they do not go in and lie on the room's floor before it */
const BULKY_PART_CATS: ReadonlySet<string> = new Set(['door', 'hood', 'trunk', 'roof', 'bumperFront', 'bumperRear', 'engine', 'gearbox', 'exhaust', 'fuelTank', 'seat', 'armor', 'tire', 'rim', 'radiator', 'suspension', 'diff', 'ladder', 'hitch']);

/** is a planned thing a bulky part of a car (a door, a bonnet, a bumper, an engine)? */
function bulkyPart(t: ScheduledThing): boolean {
  return 'part' in t && BULKY_PART_CATS.has(partDef(t.part).cat);
}

/** is a planned thing bigger than a hand (a coffee machine, a stove, a chair, a part)? */
function bigThing(t: ScheduledThing): boolean {
  if ('part' in t) return true;
  return 'item' in t && hasItem(t.item) && ITEMS_BY_ID(t.item).carry !== 'small';
}

/**
 * Which of a place's boxes (planBoxes) each of its planned finds goes in: the one with the most room left for it — what
 * it holds of its own and the finds put in it already against how much a box of its kind holds; what is bigger than a
 * hand not in a small box while a bigger one is there; the first on a tie. The same every time.
 * A world of version 10 on: a bulky part of a car (a door, a bonnet, a bumper) not in a home's cupboard, wardrobe or
 * desk while the place has a crate, a barrel, shelves or a rack — it does not go into a cupboard, and lay on the
 * bedroom's floor before it (the playtest of 2026-12-03).
 */
export function boxesOfFinds(site: PlanSite, finds: readonly { readonly thing: ScheduledThing }[], rules: LootRules = LOOT_V6): number[] {
  const boxes = planBoxes(site);
  if (!boxes.length) return [];
  const count = boxes.map((c) => ownRoll(c, site.s, site.kind, rules).length);
  const room = boxes.map((c) => BOX_ROOM[c.kind] ?? 2);
  const anyBig = boxes.some((c) => !SMALL_BOXES.has(c.kind));
  const anyYard = rules.version >= 10 && boxes.some((c) => !SMALL_BOXES.has(c.kind) && !HOME_BOXES.has(c.kind));
  const out: number[] = [];
  for (const f of finds) {
    const big = bigThing(f.thing) && anyBig;
    const bulky = anyYard && bulkyPart(f.thing);
    let best = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (big && SMALL_BOXES.has(boxes[i].kind)) continue;
      if (bulky && HOME_BOXES.has(boxes[i].kind)) continue;
      if (best < 0 || (count[i] + 1) / room[i] < (count[best] + 1) / room[best]) best = i;
    }
    out.push(best);
    count[best]++;
  }
  return out;
}

function foundOf(r: Rng, p: Pick, s: number, siteKind: string, rules: LootRules = LOOT_V6, climate: Climate = 'mild', shelf: LarderShelf = 'dry', heavyVehicle = false): Found | null {
  const isV9 = rules.version >= 9;
  if ('cat' in p) {
    // (further down the road of a world of version 7 some of what there is to eat is not ready to eat but to cook:
    // an ingredient in its place, of the shelf the box is — one that keeps, in a cupboard; one that wants the cold, in
    // a refrigerator — where the kitchen has registered any so plain)
    if (p.cat === 'food' && rules.ready(s) < 1 && !r.chance(rules.ready(s))) {
      const raw = larderOf(r, shelf, rules.larderTop(s), climate, isV9);
      if (raw) return raw;
    }
    const id = itemOf(r, p.cat, gradeRoll(r, s, rules), rules, s, climate);
    return id ? stampWildFound({ item: id }, r, s, rules) : null;
  }
  if ('larder' in p) return larderOf(r, p.larder, rules.larderTop(s), climate, isV9);
  if ('one' in p) {
    // World v9+: enforce retirement, 3-tier seed gating, and v10 vinyl early-leak seal on all `{ one: [...] }` lists uniformly
    const pool = isV9
      ? p.one.filter((id) => !RETIRED_V9.has(id) && vinylAllowedAt(id, s, rules.version) && (!id.startsWith('nd_seeds_') || s >= seedMinM(id, rules.version)))
      : p.one;
    if (!pool.length) return null;
    // (the better of a list further on: a pick of grade g takes the ones up to it)
    const g = gradeRoll(r, s, rules);
    const ok = pool.filter((id) => (ITEMS.find((it) => it.id === id)?.stars ?? 0) <= Math.max(g, 1));
    const id = r.pick(ok.length ? ok : pool);
    if (rules.version >= 8 && rules.ready(s) < 1 && hasItem(id)) {
      const d = ITEMS_BY_ID(id);
      if (d.cat === 'food' && d.eat && d.eat.food > 0 && !d.tags?.includes('ingredient') && !r.chance(rules.ready(s))) {
        const raw = larderOf(r, shelf, rules.larderTop(s), climate, isV9);
        if (raw) return raw;
      }
    }
    return stampWildFound({ item: id }, r, s, rules);
  }
  if ('junk' in p) {
    const raw = junkOf(siteKind);
    const pool = isV9 ? raw.filter((id) => !RETIRED_V9.has(id) && vinylAllowedAt(id, s, rules.version)) : raw;
    if (!pool.length) return null;
    return stampWildFound({ item: r.pick(pool) }, r, s, rules);
  }
  if ('tool' in p) return { tool: foundTool(r, p.tool, s, rules, !!p.coolant) };
  const part = foundPart(r, p.part, s, rules, p.exclude, climate, heavyVehicle);
  return part ? { part } : null;
}

/**
 * A thing lying in plain sight at a place (the world's own list names the old game's things: sites.ts `loose`):
 * what it is in ModCar — a tyre, a jerrycan, an oil can, food, a drink, a battery; the rest junk of the place's
 * sort, to recycle. Null: nothing (bait, ammunition).
 * A kind of ModCar's own (an id without a dot: the old game's all have one) is itself — a prefab building's
 * furniture and what lies on it (core/world/prefabs.ts, docs/ND/PLAN.md).
 * A world of version 7 (docs/V3/plan/finish.md §二 4, §八 1): an ingredient lying at a place is not there before the
 * road allows one so hard to come by (a cabin's steak waits for the 70th kilometre as a refrigerator's does); and a
 * garden's bed behind a house (`plot.bed`, and the potatoes the old game left on it) still has a vegetable or two in
 * it from the garden's chapter on — by the country's warmth (`climate`).
 */
export function looseFound(old: string, seed: number, s: number, siteKind: string, rules: LootRules = LOOT_V6, climate: Climate = 'mild'): Found | null {
  const isV10 = rules.version >= 10;
  const isV9 = rules.version >= 9;
  if (!old.includes('.') && hasItem(old)) {
    if (isV9 && RETIRED_V9.has(old)) return null;
    if (!vinylAllowedAt(old, s, rules.version)) return null;
    if (isV9 && old.startsWith('nd_seeds_') && s < seedMinM(old, rules.version)) return null;
    const d = ITEMS_BY_ID(old);
    if (rules.version >= 7 && d.tags?.includes('ingredient')) {
      const row = LARDER.find((x) => x.item === old);
      if (rules.larderTop(s) < (row ? row.star : 1)) return null;
    }
    // World v8+: ND loose ready-to-eat tins also obey V8/V9/V10 ready ratio -> raw cooking transition
    // (preserve raw wild mushroom `nd_mushroom` / `sick2` items instead of replacing them as packaged tins)
    if (rules.version >= 8 && d.cat === 'food' && d.eat && d.eat.food > 0 && !d.tags?.includes('ingredient') && d.eat.effect !== 'sick2' && rules.ready(s) < 1) {
      const rr = new Rng(hash2(seed | 0, 0x1005f, 0x79));
      if (!rr.chance(rules.ready(s))) {
        const raw = larderOf(rr, 'dry', rules.larderTop(s), climate, isV9);
        if (raw) return raw;
      }
    }
    return isV9 ? stampWildFound({ item: old }, new Rng(hash2(seed | 0, 0x1005a, 0x7b)), s, rules) : { item: old };
  }
  const r = new Rng(hash2(seed | 0, 0x1005e, 0x77));
  const head = old.split('.')[0];
  const bedFrom = isV10 ? 20_000 : isV9 ? 35_000 : BED_FROM_M;
  if (old === 'plot.bed' || (old === 'food.potato' && rules.version >= 7 && s >= bedFrom)) return rules.version >= 7 && s >= bedFrom ? larderOf(r, 'bed', rules.larderTop(s), climate, isV9) : null;
  // (a packet of seeds left on a house's mailbox: v7/v8 from 0 km; v9 15/60/85 km; v10 21/32/44 km)
  if (old === 'plot.seeds') {
    if (rules.version < 7) return null;
    const base = isV10 ? v10AllowedSeeds(s) : isV9 ? v9AllowedSeeds(s) : SEEDS;
    if (!base.length) return null;
    const g = gradeRoll(r, s, rules);
    const known = base.filter((id) => hasItem(id));
    const ok = known.filter((id) => ITEMS_BY_ID(id).stars <= Math.max(g, 1));
    return known.length ? { item: r.pick(ok.length ? ok : known) } : null;
  }
  if (old.startsWith('tyre.')) {
    if (isV9) {
      const curves = curvesFor(rules.version);
      const tMax = v8Curve(curves.wreckTreadMax, s);
      const tread = 0.15 + Math.max(0.1, tMax - 0.15) * r.next();
      const t = newInstance('tire_road', { tread });
      t.dirt = 0.3 + 0.5 * r.next();
      t.flat = r.chance(v8Curve(curves.wreckFlatRate, s));
      t.cond = t.flat ? 0 : tread;
      return { part: t };
    }
    const t = newInstance('tire_road', { tread: 0.15 + 0.6 * r.next() });
    t.cond = 0.4 + 0.5 * r.next();
    t.dirt = 0.3 + 0.5 * r.next();
    t.flat = r.chance(0.2);
    return { part: t };
  }
  if (old === 'fuel.jerrycan') return { tool: foundTool(r, 'jerrycan', s, rules) };
  if (old === 'fuel.oil') return { tool: foundTool(r, 'oilcan', s, rules) };
  if (old === 'fuel.drum') return { item: 'junk_barrel' };
  if (old === 'part.battery.1') {
    const b = foundPart(r, ['battery'], s, rules, undefined, climate);
    return b ? { part: b } : null;
  }
  if (head === 'part' || old === 'tool.wrench') return { item: r.pick(['crate_parts', 'crate_parts_s']) };
  if (old === 'tool.jack') return { item: 'junk_jack' };
  if (head === 'food') {
    // (as in a cupboard: further down the road of a world of version 7, as often something to cook)
    if (rules.ready(s) < 1 && !r.chance(rules.ready(s))) {
      const raw = larderOf(r, 'dry', rules.larderTop(s), climate, isV9);
      if (raw) return raw;
    }
    return { item: itemOf(r, 'food', gradeRoll(r, s, rules), rules, s, climate) ?? 'food_chips' };
  }
  if (head === 'drink') return { item: itemOf(r, 'drink', gradeRoll(r, s, rules), rules, s, climate) ?? 'drink_water' };
  if (head === 'bait' || head === 'ammo' || head === 'spice') return null;
  const rawJunk = junkOf(siteKind);
  const junkPool = isV9 ? rawJunk.filter((id) => !RETIRED_V9.has(id) && vinylAllowedAt(id, s, rules.version)) : rawJunk;
  if (!junkPool.length) return null;
  return stampWildFound({ item: r.pick(junkPool) }, r, s, rules);
}

/**
 * Single shared underground petrol reserve for a gas station (World v10+):
 * 16-28 L through 20 km decaying via `curvesFor(version).fuelDecay(s)` to ~10.2-17.9 L by 60 km.
 * All pumps at the station read from this single petrol reserve.
 */
export function stationPetrolTank(seed: number, s = 0, version = 10): number {
  const r = new Rng(hash2(seed | 0, 0xf0e1, 0x3));
  const safeS = Number.isFinite(s) ? Math.max(0, s) : 0;
  const base = 16 + 12 * r.next();
  const scale = curvesFor(version).fuelDecay(safeS);
  return Math.round(base * scale * 10) / 10;
}

/**
 * A filling station's shared underground petrol tank (sites.ts SiteFuel):
 * 100% unified petrol (`diesel` is always 0 so zero diesel ever spawns).
 * - World v10+: single shared underground petrol tank (`16-28 L × V10_FUEL_DECAY(s)` -> `10.2-17.9 L` at 60 km).
 * - World v9: `V9_FUEL_DECAY(s)` with 22 L floor.
 * - Legacy v1-v8: linear decay 50->200 km to 0.45x with 20 L floor.
 */
export function stationFuel(litres: number, seed: number, s?: number, version?: number): { petrol: number; diesel: number } {
  if ((version ?? 8) >= 10) {
    return { petrol: stationPetrolTank(seed, s ?? 0, version ?? 10), diesel: 0 };
  }
  const r = new Rng(hash2(seed | 0, 0xf0e1, 0x3));
  const rawP = 30 + litres * 4 * (0.8 + 0.4 * r.next());
  if (s === undefined) return { petrol: Math.round(rawP), diesel: 0 };
  if ((version ?? 8) >= 9) {
    const scale = curvesFor(9).fuelDecay(s);
    return { petrol: Math.max(22, Math.round(rawP * scale)), diesel: 0 };
  }
  const scale = s <= 50_000 ? 1 : s >= 200_000 ? 0.45 : 1 - 0.55 * ((s - 50_000) / 150_000);
  return { petrol: Math.max(20, Math.round(rawP * scale)), diesel: 0 };
}

/** what a container is called */
export const CONTAINER_NAMES: Record<ContainerKind, string> = {
  crate: '木箱',
  toolbox: '工具箱',
  shelf: '货架',
  counter: '柜台',
  cupboard: '橱柜',
  wardrobe: '衣柜',
  desk: '书桌',
  medicine: '药柜',
  glovebox: '手套箱',
  boot: '后备箱',
  barrel: '铁桶',
  tacklebox: '钓具箱',
  gamebag: '猎包',
  garage: '零件架',
  fridge: '冰箱',
  coolbox: '保温箱',
};

/** what a search sounds like by the container (foley.ts rummage's material: a crate's lid prised up on its nails) */
export const CONTAINER_MATERIAL: Record<ContainerKind, 'wood' | 'crate' | 'metal' | 'cloth' | 'card'> = {
  crate: 'crate',
  toolbox: 'metal',
  shelf: 'card',
  counter: 'card',
  cupboard: 'wood',
  wardrobe: 'cloth',
  desk: 'wood',
  medicine: 'metal',
  glovebox: 'card',
  boot: 'metal',
  barrel: 'metal',
  tacklebox: 'metal',
  gamebag: 'cloth',
  garage: 'metal',
  fridge: 'metal',
  coolbox: 'card',
};
