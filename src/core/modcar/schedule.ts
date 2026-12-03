/**
 * When the new things first turn up down the road (docs/V3/plan/growth.md §六 3–6, J8): each has its own schedule — the
 * kilometres it first appears between, how far apart it comes again after that, the sorts of place it is found at
 * (three times as likely at one of them, and a planned one waits up to 600 m for one) — and what goes with it: a thing
 * that comes in the same box (a pan with the stove, three in four times), a thing guaranteed within so many kilometres
 * after it (the stove's gas within 2–6 km). Besides the new things, the supplies that keep one going come on a
 * schedule of their own (a can of petrol every 5 km or so, a tyre kit every 2.5 km), their spacing shortened or
 * stretched by the difficulty (more on the comfortable one, less on the hard one).
 *
 * The plan is a pure function of the world's seed: every new game of that world finds the same things at the same
 * places. Pure data and maths.
 */
import { hash2, Rng } from '../math/rng';
import { VINYLS } from '../v3/nd/vinyls';
import type { PlaceSort, SiteKind } from '../world/sites';
import { BLUEPRINT_RECIPES, CHAPTER_END_KM, CHAPTER_END_KM_V9, CHAPTER_KM_V8, chapterRange, chapterRangeV9 } from './crafting';
import { DIFFICULTY, type Difficulty } from './difficulty';
import { frameDef } from './frames';
import { roadParts } from './startKit';
import { CANONICAL_FUEL, type FuelType } from './types';
import { foundLayout } from './wrecks';

/**
 * what is found: an item by id, a tool of a kind (with what the tool's maker takes), a part — or a blueprint, of a
 * chapter of the journey and those before it: which one is not said here but when one comes to its place (the next
 * not learnt yet: crafting.ts nextBlueprint, docs/V3/plan/finish.md §六 2)
 */
export type ScheduledThing =
  /**
   * `food`: it is something to eat that keeps one going (the supply of tins) — further down the road of a world of
   * version 7 it is as often something to cook instead, as the places' own are (loot.ts foundScheduled, LootRules.ready)
   */
  | { item: string; food?: true; litres?: number; firstDetector?: true }
  | { tool: 'jerrycan' | 'bottle' | 'oilcan' | 'spray'; coolant?: boolean; fuel?: FuelType; litres?: number }
  | { part: string; shapeOf?: string }
  | { blueprint: number };

export interface ScheduleEntry {
  /** its name in the plan (the novelty's own: 'stove', 'coffee', 'fuel') */
  id: string;
  thing: ScheduledThing;
  /** a new thing (counted by the pace: at most one in any ten minutes' drive) or a supply */
  novelty: boolean;
  /** first appears between these kilometres */
  firstKm: readonly [number, number];
  /** then again every so many kilometres (absent: once) */
  everyKm?: readonly [number, number];
  /** piecewise distance-dependent [km, minEveryKm, maxEveryKm] schedule interval (v9 gas cadence) */
  everyKmCurve?: readonly (readonly [number, number, number])[];
  /** the sorts of place it is found at (absent: any) */
  themes?: readonly PlaceSort[];
  /** what may come in the same box, and how likely */
  with?: readonly { thing: ScheduledThing; chance: number }[];
  /** what is guaranteed within so many kilometres after its first (the stove's gas) */
  after?: readonly { thing: ScheduledThing; km: readonly [number, number] }[];
  /** a can's litres, between these, each find its own */
  litres?: readonly [number, number];
  /**
   * the set it begins (kits.ts): what goes with it is not in this plan — it comes after this has been picked up,
   * where it was picked up — and once the set has begun another of it down the road is one too many (the game gives
   * that place something else)
   */
  kit?: string;
  /**
   * the chapter of the journey its first belongs to (crafting.ts CHAPTER_KM): it is to turn up within that chapter's
   * kilometres whatever the road is like there (PlannedFind.within, fitToPlaces)
   */
  chapter?: number;
  /** World v10 tight target placement band [minKm, maxKm] for Zeigarnik milestone novelties (falls back to chapter bounds when a short stretch has no boxes) */
  bandKm?: readonly [number, number];
  /** Hard minimum placement distance (km) that fitToPlaces fallbackWithin must never snap earlier than (e.g. cot >= 16, rod >= 21, vinyl >= 28, fridge >= 33) */
  minKm?: number;
  /** Hard maximum placement distance (km) that fitToPlaces fallbackWithin must never spill past (e.g. pot < 21 km wild seed unlock) */
  maxKm?: number;
  /** v9 first metal detector special durability band (55-75%) applied only to the first occurrence */
  firstDetector?: true;
}

const I = (item: string): ScheduledThing => ({ item });

/** the houses, cabins and the motel: where a home's things are */
const HOME: readonly SiteKind[] = ['house'];
const STATION: readonly SiteKind[] = ['station'];
const WORKSHOP: readonly SiteKind[] = ['garage', 'works'];
const SHOP: readonly SiteKind[] = ['shop', 'station'];
const CAMP: readonly SiteKind[] = ['camp', 'jetty'];
/**
 * (a world of version 7) the motel, a sort of place of its own (sites.ts Site.sort; docs/V3/plan/finish.md §二 6): what a
 * traveller left in a room — medicines, something to eat and to drink, a pack, a camera and its film, a tape, a key, a
 * souvenir, a sheet — and a vehicle in its yard. What a household keeps (a stove and its pans, the coffee machine, a
 * flower pot, furniture) is never laid there (OWN_SORTS). No place of a world made before is of this sort.
 */
const MOTEL: readonly PlaceSort[] = ['motel'];
/** the big places a blueprint is found at */
const BLUEPRINT_PLACES: readonly PlaceSort[] = [...WORKSHOP, 'station', 'shop', 'house', ...MOTEL];

/**
 * The blueprints' places down the road (docs/V3/plan/finish.md §六 2): in each chapter as many as it has sheets to
 * learn and one more (for a sheet missed), spread over its kilometres; from the last chapter's start one every 12 to
 * 16 km, as long as the road goes. Which sheet a place has is settled when one comes to it — the next not learnt yet
 * — so that what is found is always new: about one every ten kilometres to some 300 km.
 */
function blueprintSlots(): ScheduleEntry[] {
  const out: ScheduleEntry[] = [];
  for (let c = 1; c <= 6; c++) {
    const count = BLUEPRINT_RECIPES.filter((r) => r.chapter === c && !r.rare).length;
    if (count <= 0) continue;
    const [chStart, chEnd] = chapterRangeV9(c);
    const n = c === 1 ? count : count + 1;
    const a = c === 1 ? 3.0 : chStart + 0.5;
    const b = c === 1 ? Math.min(10.5, chEnd - 0.5) : chEnd - 0.5;
    const w = (b - a) / n;
    for (let k = 0; k < n; k++) out.push({ id: `bp${c}_${k}`, thing: { blueprint: c }, novelty: false, firstKm: [a + k * w, a + (k + 0.8) * w], themes: BLUEPRINT_PLACES });
  }
  out.push({ id: 'bp8', thing: { blueprint: 6 }, novelty: false, firstKm: [CHAPTER_END_KM_V9 + 1, CHAPTER_END_KM_V9 + 8], everyKm: [12, 16], themes: BLUEPRINT_PLACES });
  return out;
}
const BLUEPRINT_SLOTS = blueprintSlots();

/**
 * World v9 (Milestone 3 §4.1) blueprint slots across the 6 chapters (0 -> 150 km):
 * each chapter c = 1..6 allocates count(c) + 1 slots (1 recovery tolerance slot per chapter),
 * plus endless 150 km+ recovery slots every 12-16 km.
 */
function blueprintSlotsV9(): ScheduleEntry[] {
  const out: ScheduleEntry[] = [];
  for (let c = 1; c <= 6; c++) {
    const count = BLUEPRINT_RECIPES.filter((r) => r.chapter === c && !r.rare).length;
    if (count <= 0) continue;
    const [chStart, chEnd] = chapterRangeV9(c);
    const n = count + 1;
    const a = c === 1 ? 1.5 : chStart + 0.5;
    const b = chEnd - 0.5;
    const w = (b - a) / n;
    for (let k = 0; k < n; k++) {
      out.push({
        id: `bp${c}_${k}`,
        thing: { blueprint: c },
        novelty: false,
        chapter: c,
        firstKm: [a + k * w, a + (k + 0.8) * w],
        themes: BLUEPRINT_PLACES,
      });
    }
  }
  out.push({
    id: 'bp_endless',
    thing: { blueprint: 6 },
    novelty: false,
    firstKm: [CHAPTER_END_KM_V9 + 1, CHAPTER_END_KM_V9 + 8],
    everyKm: [12, 16],
    themes: BLUEPRINT_PLACES,
  });
  return out;
}
const BLUEPRINT_SLOTS_V9 = blueprintSlotsV9();

/**
 * World v10 (Compact 0-60 km 3-hour progression arc) blueprint slots across the 6 chapters:
 * each chapter c = 1..6 allocates count(c) + 1 slots (4 + 7 + 9 + 10 + 10 + 4 = 44 finite slots covering all
 * 38 road-unlocked blueprints with 1 recovery tolerance slot per chapter), plus endless 60 km+ recovery every 8-12 km.
 */
function blueprintSlotsV10(): ScheduleEntry[] {
  const out: ScheduleEntry[] = [];
  for (let c = 1; c <= 6; c++) {
    const count = BLUEPRINT_RECIPES.filter((r) => r.chapter === c && !r.rare).length;
    if (count <= 0) continue;
    const [chStart, chEnd] = chapterRange(c);
    const n = count + 1;
    const a = c === 1 ? 1.0 : chStart + 0.4;
    const b = c === 1 ? 7.5 : chEnd - 0.4;
    const w = (b - a) / n;
    for (let k = 0; k < n; k++) {
      out.push({
        id: `bp${c}_${k}`,
        thing: { blueprint: c },
        novelty: false,
        chapter: c,
        firstKm: [a + k * w, a + (k + 0.8) * w],
        themes: BLUEPRINT_PLACES,
      });
    }
  }
  out.push({
    id: 'bp_endless',
    thing: { blueprint: 6 },
    novelty: false,
    firstKm: [CHAPTER_END_KM + 1, CHAPTER_END_KM + 6],
    everyKm: [8, 12],
    themes: BLUEPRINT_PLACES,
  });
  return out;
}
export const BLUEPRINT_SLOTS_V10: readonly ScheduleEntry[] = blueprintSlotsV10();

/**
 * The new things (§六 3's table) and the supplies (§六 4, 6). Where the plan names a thing the game has two of, the
 * Nomad Drive one (重复的东西以 ND 为主); what the game has not got yet (the two-burner camp stove, the four-burner
 * range, the fishing rod's module) is left out until it has.
 */
export const SCHEDULE: readonly ScheduleEntry[] = [
  // ---- 0–3 km: a crowbar, painkillers, a torch
  { id: 'crowbar', thing: I('nd_crowbar'), novelty: true, firstKm: [0.5, 3], everyKm: [25, 40], themes: WORKSHOP },
  { id: 'torch', thing: I('nd_flashlight'), novelty: true, firstKm: [0.5, 3], everyKm: [20, 35], themes: [...WORKSHOP, 'station'], after: [{ thing: I('nd_battery'), km: [3, 6] }] },
  // ---- 3–8 km: the kits, the first-aid pack (things to keep going with: not counted by the pace)
  { id: 'engine_kit', thing: I('nd_engine_kit'), novelty: false, firstKm: [3, 8], everyKm: [10, 16], themes: WORKSHOP },
  { id: 'charger', thing: I('nd_charger'), novelty: false, firstKm: [3, 8], everyKm: [14, 22], themes: [...WORKSHOP, 'station'] },
  { id: 'bandage', thing: I('med_bandage'), novelty: false, firstKm: [3, 8], everyKm: [12, 20], themes: [...HOME, 'shop'] },
  // ---- the blueprints' places (blueprintSlots; the first of them here and the second at the end of the list, where
  // the roof rack's and the ladder's sheets were: an entry's draws are by its place in the list, and the others keep
  // theirs)
  BLUEPRINT_SLOTS[0],
  // ---- 5–10 km: the cassette stove (a pan or a pot with it, gas soon after)
  {
    id: 'stove',
    thing: I('kit_stove'),
    novelty: true,
    firstKm: [5, 10],
    everyKm: [30, 50],
    themes: [...HOME, ...CAMP],
    with: [
      { thing: I('kit_pan'), chance: 0.75 },
      { thing: I('kit_pot'), chance: 0.75 },
    ],
    after: [{ thing: I('kit_gas'), km: [2, 6] }],
  },
  // ---- 5–15 km: a tape deck (a tape later)
  { id: 'radio', thing: { part: 'radio_tape' }, novelty: true, firstKm: [5, 15], everyKm: [30, 50], themes: [...WORKSHOP, ...HOME], after: [{ thing: I('nd_tape_01'), km: [2, 6] }] },
  // ---- 8–15 km: the coffee machine with its pot (beans and a mug after it)
  {
    id: 'coffee',
    thing: I('nd_coffee_machine'),
    novelty: true,
    firstKm: [8, 15],
    everyKm: [40, 60],
    themes: HOME,
    with: [{ thing: I('coffee_pot'), chance: 1 }],
    after: [
      { thing: I('nd_coffee_pack'), km: [2, 6] },
      { thing: I('nd_mug'), km: [2, 6] },
    ],
  },
  // ---- 10–18 km: the instant camera (with its pack of film; more film later)
  { id: 'camera', thing: I('nd_camera'), novelty: true, firstKm: [10, 18], everyKm: [50, 80], themes: [...HOME, 'lookout', 'lighthouse'], after: [{ thing: I('nd_film_pack'), km: [3, 8] }] },
  // ---- 10–20 km: a flower pot (the seeds after it)
  { id: 'pot', thing: I('nd_plant_pot'), novelty: true, firstKm: [10, 20], everyKm: [25, 40], themes: HOME, after: [{ thing: I('nd_seeds_tomato'), km: [2, 6] }] },
  // ---- 12–20 km: the metal detector (a shovel after it; what it finds wants keys)
  { id: 'detector', thing: I('nd_metal_detector'), novelty: true, firstKm: [12, 20], everyKm: [60, 90], themes: [...WORKSHOP, 'house'], after: [{ thing: I('nd_shovel'), km: [2, 6] }] },
  // ---- 15–25 km: a bigger backpack
  { id: 'pack', thing: I('pack_std'), novelty: true, firstKm: [15, 25], everyKm: [40, 60], themes: [...HOME, ...CAMP] },
  // ---- 20–30 km: RV kitchen counter cabinet
  { id: 'kitchen2', thing: I('nd_kitchen_stand'), novelty: true, firstKm: [20, 30], everyKm: [40, 60], themes: HOME, with: [{ thing: I('kit_plate'), chance: 0.6 }] },
  // ---- 25–40 km: the grinder (a battery after it)
  { id: 'grinder', thing: I('nd_grinder'), novelty: true, firstKm: [25, 40], everyKm: [50, 70], themes: WORKSHOP, after: [{ thing: I('nd_battery'), km: [2, 6] }] },
  // ---- 30–45 km: the polisher, spray cans
  { id: 'polisher', thing: I('nd_polisher'), novelty: true, firstKm: [30, 45], everyKm: [50, 70], themes: WORKSHOP },
  { id: 'spray', thing: { tool: 'spray' }, novelty: true, firstKm: [30, 45], everyKm: [6, 10], themes: [...WORKSHOP, 'station'] },
  // ---- 40–60 km: furniture (room for it comes with the bigger vehicles)
  { id: 'furniture', thing: I('nd_chair'), novelty: true, firstKm: [40, 60], everyKm: [10, 16], themes: HOME, with: [{ thing: I('nd_table'), chance: 0.5 }] },
  { id: 'shelves', thing: I('nd_wall_shelf'), novelty: true, firstKm: [45, 65], everyKm: [15, 25], themes: HOME },
  // ---- 50–70 km: the fridge
  { id: 'fridge', thing: I('nd_fridge'), novelty: true, firstKm: [50, 70], everyKm: [60, 90], themes: HOME },
  // ---- 60 km on: what one collects
  { id: 'bobble', thing: I('nd_bobble_1'), novelty: true, firstKm: [60, 80], everyKm: [20, 35], themes: [...HOME, 'shop'] },

  // ---- the supplies (§六 4, 6), as J10 balanced them with what is left in the places' own boxes (loot.ts PLACES_KEEP):
  // over a hundred kilometres at Nomad Drive's pace of play, food 2.5 times what one eats, water twice, petrol to carry
  // 2.6 times what our car burns (27 L), never more than 8.2 km without any (the cans, the pumps, the wrecks' tanks)
  // (the petrol: any place, a can left by a wreck by the road too)
  { id: 'fuel', thing: { tool: 'jerrycan' }, novelty: false, firstKm: [1, 3], everyKm: [2.5, 4], litres: [0.8, 1.8] },
  { id: 'tyre_kit', thing: I('nd_tire_kit'), novelty: false, firstKm: [2, 4], everyKm: [2, 3], themes: [...WORKSHOP, 'station', 'roadside'] },
  { id: 'coolant', thing: { tool: 'bottle', coolant: true }, novelty: false, firstKm: [3, 6], everyKm: [50, 80], themes: [...STATION, ...WORKSHOP], litres: [1, 2.5] },
  { id: 'oil', thing: { tool: 'oilcan' }, novelty: false, firstKm: [4, 8], everyKm: [60, 100], themes: [...STATION, ...WORKSHOP], litres: [1.5, 3] },
  { id: 'painkillers', thing: I('med_pain_2'), novelty: false, firstKm: [1, 3], everyKm: [5, 9], themes: [...HOME, ...SHOP] },
  { id: 'stomach', thing: I('nd_pills'), novelty: false, firstKm: [4, 9], everyKm: [8, 14], themes: [...HOME, ...SHOP] },
  { id: 'water', thing: I('drink_water'), novelty: false, firstKm: [0.5, 2], everyKm: [12, 20], themes: [...SHOP, ...HOME, ...CAMP] },
  { id: 'food', thing: I('nd_baked_beans'), novelty: false, firstKm: [0.5, 2], everyKm: [3, 5], themes: [...SHOP, ...HOME, ...CAMP] },

  // ---- the rest of the blueprints' places
  ...BLUEPRINT_SLOTS.slice(1),
];

/**
 * The plan of a world of version 7 (docs/V3/plan/finish.md §二 1: the journey in chapters, by the kilometre): each
 * chapter's new things first turn up within its kilometres — the first twelve the car's own missing parts, a crowbar,
 * a torch and a camera; to the 30th a radio, a bigger pack, paint; to the 50th coffee and the first meal; to the 75th
 * the garden; to the 105th fishing; to the 140th a home's things. A thing that begins a set (`kit`) comes by itself:
 * what goes with it follows where it was picked up (kits.ts), and it is offered again every 22–30 km until it has
 * been. The supplies and the blueprints' places as in the plan before it. A motel (MOTEL) is named by what a traveller
 * leaves: the medicines, the tins and the water, the pack, the camera, the souvenir, the sheets.
 */
export const SCHEDULE_V7: readonly ScheduleEntry[] = [
  // ---- chapter 1, to the 12th km
  { id: 'crowbar', thing: I('nd_crowbar'), novelty: true, chapter: 1, firstKm: [0.5, 3], everyKm: [25, 40], themes: WORKSHOP },
  { id: 'torch', thing: I('nd_flashlight'), novelty: true, chapter: 1, firstKm: [2, 5], everyKm: [20, 35], themes: [...WORKSHOP, 'station'], after: [{ thing: I('nd_battery'), km: [3, 6] }] },
  { id: 'engine_kit', thing: I('nd_engine_kit'), novelty: false, firstKm: [3, 8], everyKm: [10, 16], themes: WORKSHOP },
  { id: 'charger', thing: I('nd_charger'), novelty: false, firstKm: [3, 8], everyKm: [14, 22], themes: [...WORKSHOP, 'station'] },
  { id: 'bandage', thing: I('med_bandage'), novelty: false, firstKm: [3, 8], everyKm: [12, 20], themes: [...HOME, 'shop', ...MOTEL] },
  { id: 'camera', thing: I('nd_camera'), novelty: true, chapter: 1, firstKm: [7, 10.5], everyKm: [22, 30], kit: 'photo', themes: [...HOME, 'lookout', 'lighthouse', ...MOTEL] },
  // ---- chapter 2, to the 30th: a bigger vehicle (vehiclePlan), a radio, a bigger pack, paint
  { id: 'radio', thing: { part: 'radio_tape' }, novelty: true, chapter: 2, firstKm: [13, 18], everyKm: [22, 30], kit: 'music', themes: [...WORKSHOP, ...HOME] },
  { id: 'pack', thing: I('pack_std'), novelty: true, chapter: 2, firstKm: [19, 24], everyKm: [40, 60], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'spray', thing: { tool: 'spray' }, novelty: true, chapter: 2, firstKm: [24.5, 28.5], everyKm: [6, 10], themes: [...WORKSHOP, 'station'] },
  // ---- chapter 3, to the 50th: coffee, and the first meal
  { id: 'coffee', thing: I('nd_coffee_machine'), novelty: true, chapter: 3, firstKm: [31, 35], everyKm: [22, 30], kit: 'coffee', themes: HOME },
  { id: 'stove', thing: I('kit_stove'), novelty: true, chapter: 3, firstKm: [38.5, 42.5], everyKm: [22, 30], kit: 'cooking', themes: [...HOME, ...CAMP] },
  { id: 'cooler', thing: I('kit_cooler'), novelty: true, chapter: 3, firstKm: [45.5, 48.5], everyKm: [40, 60], themes: [...HOME, ...CAMP, 'shop'] },
  // ---- chapter 4, to the 75th: the garden; a basket for what grows wild (bare-hand harvest, knife retired); the grinder
  { id: 'pot', thing: I('nd_plant_pot'), novelty: true, chapter: 4, firstKm: [50.5, 54.5], everyKm: [22, 30], kit: 'garden', themes: HOME },
  { id: 'forage', thing: I('forage_basket'), novelty: true, chapter: 4, firstKm: [58, 62], everyKm: [40, 60], themes: [...HOME, ...CAMP] },
  { id: 'grinder', thing: I('nd_grinder'), novelty: true, chapter: 4, firstKm: [66, 72], everyKm: [22, 30], kit: 'refit', themes: WORKSHOP },
  // ---- chapter 5, to the 105th: fishing; the metal detector; the spoon
  { id: 'rod', thing: I('rod_willow'), novelty: true, chapter: 5, firstKm: [76, 81], everyKm: [22, 30], kit: 'fishing', themes: ['jetty', 'camp'] },
  { id: 'detector', thing: I('nd_metal_detector'), novelty: true, chapter: 5, firstKm: [86, 92], everyKm: [22, 30], kit: 'treasure', themes: [...WORKSHOP, 'house'] },
  { id: 'spoon', thing: I('bait_spoon'), novelty: true, chapter: 5, firstKm: [95, 102], everyKm: [15, 25], themes: ['jetty', 'camp'] },
  // ---- chapter 6, to the 140th: a home
  { id: 'furniture', thing: I('nd_chair'), novelty: true, chapter: 6, firstKm: [105.5, 110], everyKm: [10, 16], themes: HOME, with: [{ thing: I('nd_table'), chance: 0.5 }] },
  { id: 'shelves', thing: I('nd_wall_shelf'), novelty: true, chapter: 6, firstKm: [113.5, 118], everyKm: [15, 25], themes: HOME },
  { id: 'fridge', thing: I('nd_fridge'), novelty: true, chapter: 6, firstKm: [121.5, 127], everyKm: [60, 90], themes: HOME },
  { id: 'kitchen2', thing: I('nd_kitchen_stand'), novelty: true, chapter: 6, firstKm: [130.5, 136.5], everyKm: [40, 60], themes: HOME, with: [{ thing: I('kit_plate'), chance: 0.6 }] },
  // ---- what one collects (not counted by the pace: there is one or another in many a house)
  { id: 'bobble', thing: I('nd_bobble_1'), novelty: false, firstKm: [60, 80], everyKm: [20, 35], themes: [...HOME, 'shop', ...MOTEL] },

  // ---- the supplies, as the plan before it has them
  { id: 'fuel', thing: { tool: 'jerrycan' }, novelty: false, firstKm: [1, 3], everyKm: [2.5, 4], litres: [0.8, 1.8] },
  { id: 'tyre_kit', thing: I('nd_tire_kit'), novelty: false, firstKm: [2, 4], everyKm: [2, 3], themes: [...WORKSHOP, 'station', 'roadside'] },
  { id: 'coolant', thing: { tool: 'bottle', coolant: true }, novelty: false, firstKm: [3, 6], everyKm: [50, 80], themes: [...STATION, ...WORKSHOP], litres: [1, 2.5] },
  { id: 'oil', thing: { tool: 'oilcan' }, novelty: false, firstKm: [4, 8], everyKm: [60, 100], themes: [...STATION, ...WORKSHOP], litres: [1.5, 3] },
  { id: 'painkillers', thing: I('med_pain_2'), novelty: false, firstKm: [1, 3], everyKm: [5, 9], themes: [...HOME, ...SHOP, ...MOTEL] },
  { id: 'stomach', thing: I('nd_pills'), novelty: false, firstKm: [4, 9], everyKm: [8, 14], themes: [...HOME, ...SHOP, ...MOTEL] },
  { id: 'water', thing: I('drink_water'), novelty: false, firstKm: [0.5, 2], everyKm: [12, 20], themes: [...SHOP, ...HOME, ...CAMP, ...MOTEL] },
  { id: 'food', thing: { item: 'nd_baked_beans', food: true }, novelty: false, firstKm: [0.5, 2], everyKm: [3, 5], themes: [...SHOP, ...HOME, ...CAMP, ...MOTEL] },

  // ---- the blueprints' places
  ...BLUEPRINT_SLOTS,

  // ---- chapter 7, to the 190th: RV upper cabinet, hob & three-bed planter box
  { id: 'oven', thing: I('nd_top_cabinet'), novelty: true, chapter: 7, firstKm: [144, 150], everyKm: [40, 60], themes: HOME },
  { id: 'hob', thing: I('kit_hob'), novelty: true, chapter: 7, firstKm: [158, 166], everyKm: [40, 60], themes: HOME },
  // the garden's second thing (docs/V3/plan/finish.md §八 2): a box of three plants for a van's window or its roof rack
  { id: 'planter', thing: I('nd_planter'), novelty: true, chapter: 7, firstKm: [172, 178], everyKm: [50, 70], themes: HOME },
  // chapter 6's last (docs/V3/plan/finish.md §八 6): the two-burner camp stove — two pots at once
  { id: 'stove2', thing: I('kit_stove2'), novelty: true, chapter: 6, firstKm: [137, 139.5], everyKm: [50, 70], themes: HOME },
];

/** World v8 schedule: extends v7 chapters with guaranteed 8–10 cooking gas canisters per 300 km once cooking unlocks (~40 km) */
export const SCHEDULE_V8: readonly ScheduleEntry[] = [
  ...SCHEDULE_V7,
  { id: 'gas', thing: I('kit_gas'), novelty: false, firstKm: [38, 43], everyKm: [27, 33], themes: [...CAMP, 'shop', 'house'] },
];

/** World v9 piecewise cooking gas cadence (§3.1): generous through Ch.2-3, tightening strongly in Ch.5-6 to push electric hob. */
export const V9_GAS_EVERY_KM: readonly (readonly [number, number, number])[] = [
  [24, 12, 16],
  [35, 14, 18],
  [50, 16, 22],
  [60, 18, 25],
  [90, 24, 34],
  [125, 30, 42],
  [150, 34, 48],
];

/**
 * World v9 (Milestone 3 · 0 -> 150 km) 6-chapter progression schedule (§2.2, §3.1, §4.1, §4.3, §6.6, §9.3).
 * Every entry's firstKm stays strictly inside its chapter bounds; paceGap = 1.5 km prevents cross-chapter spills.
 */
export const SCHEDULE_V9: readonly ScheduleEntry[] = [
  // ---- Ch.1 (0-14 km): repair starter car, crowbar, permanent torch, tape deck, old pack, compass, camera, rainwear guarantee, first aid
  { id: 'crowbar', thing: I('nd_crowbar'), novelty: true, chapter: 1, firstKm: [0.5, 3], everyKm: [25, 40], themes: WORKSHOP },
  { id: 'torch', thing: I('nd_flashlight'), novelty: true, chapter: 1, firstKm: [1, 4], everyKm: [25, 40], themes: [...WORKSHOP, 'station', ...MOTEL], after: [{ thing: I('nd_battery'), km: [2, 5] }] },
  { id: 'radio', thing: { part: 'radio_tape' }, novelty: true, chapter: 1, firstKm: [2, 6], everyKm: [22, 30], kit: 'music', themes: [...WORKSHOP, ...HOME] },
  { id: 'pack_old', thing: I('pack_old'), novelty: true, chapter: 1, firstKm: [2, 8], everyKm: [35, 55], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'camera', thing: I('nd_camera'), novelty: true, chapter: 1, firstKm: [6, 10], everyKm: [22, 30], kit: 'photo', themes: [...HOME, 'lookout', 'lighthouse', ...MOTEL] },
  { id: 'compass', thing: I('nd_compass'), novelty: true, chapter: 1, firstKm: [5, 12], everyKm: [35, 55], themes: [...HOME, ...CAMP, 'lookout', ...MOTEL] },
  // 0-14 km cross-slot rainwear guarantee (§9.3) + scarce Ch.1 guaranteed first-aid kit (§3.1)
  { id: 'rain_top', thing: I('wear_raincoat'), novelty: false, chapter: 1, firstKm: [3, 9], themes: [...HOME, ...SHOP, ...MOTEL, ...CAMP] },
  { id: 'rain_bottom', thing: I('wear_pants'), novelty: false, chapter: 1, firstKm: [5, 12], with: [{ thing: I('wear_shoes'), chance: 0.5 }], themes: [...HOME, ...SHOP, ...MOTEL, ...CAMP] },
  { id: 'first_aid', thing: I('nd_first_aid'), novelty: false, chapter: 1, firstKm: [9, 13], themes: [...HOME, 'shop', ...MOTEL] },

  // ---- Ch.2 (14-35 km): water can, grinder/refit, canvas pack, spray paint, early bobblehead/plate, chair, stove+pan+plate(+gas), old headlamp
  { id: 'plate', thing: I('nd_plate'), novelty: false, chapter: 2, firstKm: [15, 25], everyKm: [28, 42], themes: [...WORKSHOP, 'station', ...HOME, ...MOTEL] },
  { id: 'water_can', thing: I('nd_water_can'), novelty: true, chapter: 2, firstKm: [16, 24], everyKm: [35, 55], themes: [...HOME, ...CAMP, 'works', 'station'] },
  { id: 'grinder', thing: I('nd_grinder'), novelty: true, chapter: 2, firstKm: [16, 26], everyKm: [22, 30], kit: 'refit', themes: WORKSHOP },
  { id: 'pack', thing: I('pack_std'), novelty: true, chapter: 2, firstKm: [18, 26], everyKm: [40, 60], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'spray', thing: { tool: 'spray' }, novelty: true, chapter: 2, firstKm: [18, 28], everyKm: [8, 13], themes: [...WORKSHOP, 'station'] },
  { id: 'bobble', thing: I('nd_bobble_1'), novelty: false, chapter: 2, firstKm: [20, 28], everyKm: [20, 35], themes: [...HOME, 'shop', ...MOTEL] },
  { id: 'furniture', thing: I('nd_chair'), novelty: true, chapter: 2, firstKm: [20, 30], everyKm: [12, 18], themes: HOME, with: [{ thing: I('nd_table'), chance: 0.5 }] },
  {
    id: 'stove',
    thing: I('kit_stove'),
    novelty: true,
    chapter: 2,
    firstKm: [24, 30],
    everyKm: [22, 30],
    kit: 'cooking',
    themes: [...HOME, ...CAMP],
    with: [
      { thing: I('kit_pan'), chance: 1 },
      { thing: I('kit_plate'), chance: 0.75 },
    ],
    after: [{ thing: I('kit_gas'), km: [2, 4] }],
  },
  { id: 'lamp_old', thing: I('lamp_old'), novelty: true, chapter: 2, firstKm: [24, 33], everyKm: [40, 60], themes: [...HOME, ...CAMP, 'station', ...MOTEL] },

  // ---- Ch.3 (35-60 km): coffee machine (alone, staggered kit), forage basket, cooler, cot, plant pot, shelves, soup pot+dish, bowl, non-lake willow rod
  { id: 'coffee', thing: I('nd_coffee_machine'), novelty: true, chapter: 3, firstKm: [35, 42], everyKm: [22, 30], kit: 'coffee', themes: HOME },
  { id: 'forage', thing: I('forage_basket'), novelty: true, chapter: 3, firstKm: [36, 42], everyKm: [40, 60], themes: [...HOME, ...CAMP] },
  { id: 'cooler', thing: I('kit_cooler'), novelty: true, chapter: 3, firstKm: [36, 42], everyKm: [40, 60], themes: [...HOME, ...CAMP, 'shop'] },
  { id: 'cot', thing: I('nd_cot'), novelty: true, chapter: 3, firstKm: [36, 46], everyKm: [35, 55], themes: [...HOME, ...CAMP] },
  { id: 'pot', thing: I('nd_plant_pot'), novelty: true, chapter: 3, firstKm: [38, 44], everyKm: [22, 30], kit: 'garden', themes: HOME },
  { id: 'shelves', thing: I('nd_wall_shelf'), novelty: true, chapter: 3, firstKm: [38, 50], everyKm: [18, 28], themes: HOME },
  { id: 'cook_pot', thing: I('kit_pot'), novelty: true, chapter: 3, firstKm: [40, 48], everyKm: [35, 55], themes: [...HOME, ...CAMP], with: [{ thing: I('kit_dish'), chance: 1 }] },
  { id: 'cook_bowl', thing: I('kit_bowl'), novelty: true, chapter: 3, firstKm: [45, 54], everyKm: [35, 55], themes: [...HOME, ...CAMP] },
  // Strict spatial decoupling (§4.3 & §6.6): bamboo rod found ONLY at non-lake house/camp (never jetty tacklebox)
  { id: 'rod', thing: I('rod_willow'), novelty: true, chapter: 3, firstKm: [50, 56], everyKm: [22, 30], kit: 'fishing', themes: ['house', 'camp'] },

  // ---- Ch.4 (60-90 km): hiking pack (own novelty -> unbound from HELD_KIN), spoon lure, fridge, kitchen counter, std headlamp, 2-burner stove, 3-slot planter
  { id: 'pack_hike', thing: I('pack_hike'), novelty: true, chapter: 4, firstKm: [60, 70], everyKm: [45, 65], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'spoon', thing: I('bait_spoon'), novelty: false, chapter: 4, firstKm: [60, 66], everyKm: [15, 25], themes: ['jetty', 'camp', 'shop'] },
  { id: 'fridge', thing: I('nd_fridge'), novelty: true, chapter: 4, firstKm: [62, 74], everyKm: [50, 75], themes: HOME },
  { id: 'kitchen2', thing: I('nd_kitchen_stand'), novelty: true, chapter: 4, firstKm: [64, 78], everyKm: [40, 60], themes: HOME, with: [{ thing: I('kit_plate'), chance: 0.6 }] },
  { id: 'lamp_std', thing: I('lamp_std'), novelty: true, chapter: 4, firstKm: [65, 80], everyKm: [45, 65], themes: [...HOME, ...CAMP, 'station', ...MOTEL] },
  { id: 'stove2', thing: I('kit_stove2'), novelty: true, chapter: 4, firstKm: [70, 82], everyKm: [45, 65], themes: [...HOME, ...CAMP] },
  { id: 'planter', thing: I('nd_planter'), novelty: true, chapter: 4, firstKm: [78, 88], everyKm: [45, 65], themes: HOME },

  // ---- Ch.5 (90-125 km): first metal detector (55-75% durability -> bridges to 125 km blueprint), electric hob, RV upper cabinet
  { id: 'detector', thing: I('nd_metal_detector'), novelty: true, chapter: 5, firstKm: [90, 98], everyKm: [22, 30], kit: 'treasure', firstDetector: true, themes: [...WORKSHOP, 'house'] },
  { id: 'hob', thing: I('kit_hob'), novelty: true, chapter: 5, firstKm: [92, 110], everyKm: [40, 60], themes: HOME },
  { id: 'oven', thing: I('nd_top_cabinet'), novelty: true, chapter: 5, firstKm: [94, 110], everyKm: [40, 60], themes: HOME },

  // ---- Supplies (§3.1: tightened engine_kit [2,5]/[7,11], piecewise gas schedule)
  { id: 'engine_kit', thing: I('nd_engine_kit'), novelty: false, firstKm: [2, 5], everyKm: [7, 11], themes: WORKSHOP },
  { id: 'charger', thing: I('nd_charger'), novelty: false, firstKm: [3, 8], everyKm: [14, 22], themes: [...WORKSHOP, 'station'] },
  { id: 'bandage', thing: I('med_bandage'), novelty: false, firstKm: [3, 8], everyKm: [12, 20], themes: [...HOME, 'shop', ...MOTEL] },
  { id: 'fuel', thing: { tool: 'jerrycan' }, novelty: false, firstKm: [1, 3], everyKm: [2.5, 4], litres: [0.8, 1.8] },
  { id: 'tyre_kit', thing: I('nd_tire_kit'), novelty: false, firstKm: [2, 4], everyKm: [2, 3], themes: [...WORKSHOP, 'station', 'roadside'] },
  { id: 'coolant', thing: { tool: 'bottle', coolant: true }, novelty: false, firstKm: [3, 6], everyKm: [50, 80], themes: [...STATION, ...WORKSHOP], litres: [1, 2.5] },
  { id: 'oil', thing: { tool: 'oilcan' }, novelty: false, firstKm: [4, 8], everyKm: [60, 100], themes: [...STATION, ...WORKSHOP], litres: [1.5, 3] },
  { id: 'painkillers', thing: I('med_pain_2'), novelty: false, firstKm: [1, 3], everyKm: [5, 9], themes: [...HOME, ...SHOP, ...MOTEL] },
  { id: 'stomach', thing: I('nd_pills'), novelty: false, firstKm: [4, 9], everyKm: [8, 14], themes: [...HOME, ...SHOP, ...MOTEL] },
  { id: 'water', thing: I('drink_water'), novelty: false, firstKm: [0.5, 2], everyKm: [12, 20], themes: [...SHOP, ...HOME, ...CAMP, ...MOTEL] },
  { id: 'food', thing: { item: 'nd_baked_beans', food: true }, novelty: false, firstKm: [0.5, 2], everyKm: [3, 5], themes: [...SHOP, ...HOME, ...CAMP, ...MOTEL] },
  { id: 'gas', thing: I('kit_gas'), novelty: false, firstKm: [24, 30], everyKmCurve: V9_GAS_EVERY_KM, themes: [...CAMP, 'shop', 'house'] },

  // ---- 43 road blueprint slots (3/6/8/9/8/3 + 1 tolerance per chapter) + 150 km+ endless recovery
  ...BLUEPRINT_SLOTS_V9,
];

/** World v10 piecewise cooking gas cadence (0-60 km): generous in Ch.2-3 once stove unlocks at 10-12 km, tightening in Ch.5-6 to push induction hob. */
export const V10_GAS_EVERY_KM: readonly (readonly [number, number, number])[] = [
  [10, 5, 7],
  [26, 6, 9],
  [36, 9, 13],
  [48, 14, 20],
  [60, 18, 26],
];

/**
 * World v10 (Compact 0-60 km 3-hour progression arc + endless 60+ km) 6-chapter Zeigarnik schedule:
 * - Every novelty stays strictly inside its chapter bounds with NOVELTY_GAP_KM_V10 = 0.6 km;
 * - Zeigarnik "tease -> complete" kits arrive solo (or teasingly incomplete) with 1.5-3 km pair follow-ups;
 * - 44 finite road blueprint slots (4/7/9/10/10/4) across 0-60 km cover all 38 road blueprints + endless recovery.
 */
export const SCHEDULE_V10: readonly ScheduleEntry[] = [
  // ---- Ch.1 (0-8 km): crowbar, torch, Polaroid (2-3.5 -> film), old pack, cassette radio, compass, rainwear (2-6), first aid
  { id: 'crowbar', thing: I('nd_crowbar'), novelty: true, chapter: 1, firstKm: [0.5, 1.5], everyKm: [14, 22], themes: WORKSHOP },
  { id: 'torch', thing: I('nd_flashlight'), novelty: true, chapter: 1, firstKm: [1.0, 2.0], everyKm: [14, 22], themes: [...WORKSHOP, 'station', ...MOTEL], after: [{ thing: I('nd_battery'), km: [1.5, 3] }] },
  { id: 'camera', thing: I('nd_camera'), novelty: true, chapter: 1, firstKm: [2.0, 2.8], bandKm: [2.0, 3.5], everyKm: [14, 20], kit: 'photo', themes: [...HOME, 'lookout', 'lighthouse', ...MOTEL] },
  { id: 'pack_old', thing: I('pack_old'), novelty: true, chapter: 1, firstKm: [3.6, 4.8], everyKm: [20, 32], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'radio', thing: { part: 'radio_tape' }, novelty: true, chapter: 1, firstKm: [4.6, 5.8], everyKm: [18, 26], kit: 'music', themes: [...WORKSHOP, ...HOME] },
  { id: 'compass', thing: I('nd_compass'), novelty: true, chapter: 1, firstKm: [5.6, 7.0], everyKm: [22, 35], themes: [...HOME, ...CAMP, 'lookout', ...MOTEL] },
  { id: 'rain_top', thing: I('wear_raincoat'), novelty: false, chapter: 1, firstKm: [2, 6], themes: [...HOME, ...SHOP, ...MOTEL, ...CAMP] },
  { id: 'rain_bottom', thing: I('wear_pants'), novelty: false, chapter: 1, firstKm: [3, 7], with: [{ thing: I('wear_shoes'), chance: 0.5 }], themes: [...HOME, ...SHOP, ...MOTEL, ...CAMP] },
  { id: 'first_aid', thing: I('nd_first_aid'), novelty: false, chapter: 1, firstKm: [5, 7.5], themes: [...HOME, 'shop', ...MOTEL] },

  // ---- Ch.2 (8-16 km): grinder (8-10 -> polisher+paint), camp stove SOLO (10-12 -> gas -> pan+plate), spray, canvas pack, coffee machine+beans [missing pot & mug!] (13-15 -> pot -> mug), headlamp
  { id: 'grinder', thing: I('nd_grinder'), novelty: true, chapter: 2, firstKm: [8.0, 9.0], bandKm: [8.0, 10.0], everyKm: [14, 20], kit: 'refit', themes: WORKSHOP },
  { id: 'plate', thing: I('nd_plate'), novelty: false, chapter: 2, firstKm: [8.5, 13], everyKm: [14, 22], themes: [...WORKSHOP, 'station', ...HOME, ...MOTEL] },
  { id: 'stove', thing: I('kit_stove'), novelty: true, chapter: 2, firstKm: [10.0, 11.0], bandKm: [10.0, 12.0], everyKm: [14, 20], kit: 'cooking', themes: [...HOME, ...CAMP] },
  { id: 'spray', thing: { tool: 'spray' }, novelty: true, chapter: 2, firstKm: [11.3, 12.0], everyKm: [5, 8], themes: [...WORKSHOP, 'station'] },
  { id: 'pack', thing: I('pack_std'), novelty: true, chapter: 2, firstKm: [11.9, 12.4], everyKm: [22, 34], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'coffee', thing: I('nd_coffee_machine'), novelty: true, chapter: 2, firstKm: [13.0, 14.0], bandKm: [13.0, 15.0], minKm: 13.0, everyKm: [14, 20], kit: 'coffee', themes: HOME, with: [{ thing: I('nd_coffee_pack'), chance: 1 }] },
  { id: 'lamp_old', thing: I('lamp_old'), novelty: true, chapter: 2, firstKm: [14.6, 15.4], everyKm: [24, 36], themes: [...HOME, ...CAMP, 'station', ...MOTEL] },

  // ---- Ch.3 (16-26 km): water can (16-19), cot (>= 16), forage basket, soup pot+dish (18-21), cooler (19-22), flower pot SOLO (18-20.9 < 21 km wild seeds -> tomato seed +1.5-3), bowl, bamboo rod SOLO (24-26 -> baits -> 5-slot creel)
  { id: 'water_can', thing: I('nd_water_can'), novelty: true, chapter: 3, firstKm: [16.0, 16.8], everyKm: [20, 32], themes: [...HOME, ...CAMP, 'works', 'station'] },
  { id: 'cot', thing: I('nd_cot'), novelty: true, chapter: 3, firstKm: [16.8, 17.5], minKm: 16.0, everyKm: [22, 34], themes: [...HOME, ...CAMP] },
  { id: 'forage', thing: I('forage_basket'), novelty: true, chapter: 3, firstKm: [17.5, 18.2], everyKm: [24, 36], themes: [...HOME, ...CAMP] },
  { id: 'cook_pot', thing: I('kit_pot'), novelty: true, chapter: 3, firstKm: [18.2, 18.8], everyKm: [22, 34], themes: [...HOME, ...CAMP], with: [{ thing: I('kit_dish'), chance: 1 }] },
  { id: 'cooler', thing: I('kit_cooler'), novelty: true, chapter: 3, firstKm: [18.9, 19.4], everyKm: [24, 36], themes: [...HOME, ...CAMP, 'shop'] },
  { id: 'pot', thing: I('nd_plant_pot'), novelty: true, chapter: 3, firstKm: [18.5, 19.6], bandKm: [18.0, 20.9], maxKm: 20.95, everyKm: [14, 20], kit: 'garden', themes: [...HOME, ...CAMP], after: [{ thing: I('nd_seeds_tomato'), km: [1.5, 3] }] },
  { id: 'cook_bowl', thing: I('kit_bowl'), novelty: true, chapter: 3, firstKm: [21.6, 22.8], everyKm: [22, 34], themes: [...HOME, ...CAMP] },
  // Strict spatial decoupling: bamboo rod found ONLY at non-lake house/camp; baits follow +1.5-2.5 km, 5-slot creel follows via fishing kit
  { id: 'rod', thing: I('rod_willow'), novelty: true, chapter: 3, firstKm: [24.0, 24.9], bandKm: [24.0, 26.0], minKm: 21.0, everyKm: [14, 20], kit: 'fishing', themes: ['house', 'camp'], after: [{ thing: I('bait_worm'), km: [1.5, 2.5] }] },

  // ---- Ch.4 (26-36 km): furniture, hiking pack, spoon lure, turntable junk_record SOLO (28-31 -> vinyls +1.5-3), shelves, kitchen stand (31-35), std headlamp, round-top fridge (>= 33, target 33-36)
  { id: 'furniture', thing: I('nd_chair'), novelty: true, chapter: 4, firstKm: [26.0, 26.7], everyKm: [8, 13], themes: HOME, with: [{ thing: I('nd_table'), chance: 0.5 }] },
  { id: 'pack_hike', thing: I('pack_hike'), novelty: true, chapter: 4, firstKm: [26.7, 27.3], everyKm: [26, 40], themes: [...HOME, ...CAMP, ...MOTEL] },
  { id: 'spoon', thing: I('bait_spoon'), novelty: false, chapter: 4, firstKm: [27, 30], everyKm: [10, 16], themes: ['jetty', 'camp', 'shop'] },
  { id: 'vinyl', thing: I('junk_record'), novelty: true, chapter: 4, firstKm: [28.05, 29.5], bandKm: [28.0, 31.0], minKm: 28.0, maxKm: 31.0, everyKm: [16, 22], kit: 'vinyl', themes: [...HOME, 'shop', ...MOTEL] },
  { id: 'shelves', thing: I('nd_wall_shelf'), novelty: true, chapter: 4, firstKm: [30.2, 31.0], everyKm: [12, 18], themes: HOME },
  { id: 'kitchen2', thing: I('nd_kitchen_stand'), novelty: true, chapter: 4, firstKm: [31.0, 31.6], everyKm: [24, 36], themes: HOME, with: [{ thing: I('kit_plate'), chance: 0.6 }] },
  { id: 'lamp_std', thing: I('lamp_std'), novelty: true, chapter: 4, firstKm: [31.7, 32.3], everyKm: [26, 40], themes: [...HOME, ...CAMP, 'station', ...MOTEL] },
  { id: 'fridge', thing: I('nd_fridge'), novelty: true, chapter: 4, firstKm: [33.05, 34.5], bandKm: [33.0, 36.0], minKm: 33.0, everyKm: [28, 42], themes: HOME },

  // ---- Ch.5 (36-48 km): two-burner stove (36-39), metal detector [missing shovel!] (38-41 -> shovel -> keys), upper cabinet, 3-slot planter, bobblehead, induction hob (43-46)
  { id: 'stove2', thing: I('kit_stove2'), novelty: true, chapter: 5, firstKm: [36.0, 37.3], everyKm: [26, 40], themes: [...HOME, ...CAMP] },
  { id: 'detector', thing: I('nd_metal_detector'), novelty: true, chapter: 5, firstKm: [38.0, 39.5], bandKm: [38.0, 41.0], minKm: 38.0, everyKm: [16, 22], kit: 'treasure', firstDetector: true, themes: [...WORKSHOP, 'house'] },
  { id: 'oven', thing: I('nd_top_cabinet'), novelty: true, chapter: 5, firstKm: [40.4, 41.2], everyKm: [24, 36], themes: HOME },
  { id: 'planter', thing: I('nd_planter'), novelty: true, chapter: 5, firstKm: [41.4, 42.3], everyKm: [26, 40], themes: HOME },
  { id: 'bobble', thing: I('nd_bobble_1'), novelty: false, chapter: 5, firstKm: [38, 46], everyKm: [14, 24], themes: [...HOME, 'shop', ...MOTEL] },
  { id: 'hob', thing: I('kit_hob'), novelty: true, chapter: 5, firstKm: [43.0, 44.5], bandKm: [43.0, 46.0], minKm: 41.5, everyKm: [24, 36], themes: HOME },

  // ---- Supplies calibrated for 0-60 km compact pacing (unified petrol, 2x fuel, 1.4x oil/coolant, bat_repair, 3x hunger/thirst)
  { id: 'engine_kit', thing: I('nd_engine_kit'), novelty: false, firstKm: [4, 8], everyKm: [10, 15], themes: WORKSHOP },
  { id: 'bat_repair', thing: I('nd_bat_repair'), novelty: false, firstKm: [6, 11], everyKm: [12, 18], themes: [...WORKSHOP, 'station'] },
  { id: 'charger', thing: I('nd_charger'), novelty: false, firstKm: [4, 9], everyKm: [12, 18], themes: [...WORKSHOP, 'station'] },
  { id: 'bandage', thing: I('med_bandage'), novelty: false, firstKm: [2, 6], everyKm: [8, 14], themes: [...HOME, 'shop', ...MOTEL] },
  { id: 'fuel', thing: { tool: 'jerrycan', fuel: CANONICAL_FUEL }, novelty: false, firstKm: [2, 4], everyKm: [3.5, 5.5], litres: [1.0, 2.2] },
  { id: 'tyre_kit', thing: I('nd_tire_kit'), novelty: false, firstKm: [3, 6], everyKm: [4, 6], themes: [...WORKSHOP, 'station', 'roadside'] },
  { id: 'coolant', thing: { tool: 'bottle', coolant: true }, novelty: false, firstKm: [4, 7], everyKm: [12, 18], themes: [...STATION, ...WORKSHOP], litres: [1.5, 2.5] },
  { id: 'oil', thing: { tool: 'oilcan' }, novelty: false, firstKm: [4, 8], everyKm: [14, 20], themes: [...STATION, ...WORKSHOP], litres: [1.5, 2.5] },
  { id: 'painkillers', thing: I('med_pain_2'), novelty: false, firstKm: [1.5, 4], everyKm: [5, 9], themes: [...HOME, ...SHOP, ...MOTEL] },
  { id: 'stomach', thing: I('nd_pills'), novelty: false, firstKm: [3, 7], everyKm: [7, 12], themes: [...HOME, ...SHOP, ...MOTEL] },
  { id: 'water', thing: I('drink_water'), novelty: false, firstKm: [0.5, 2], everyKm: [6, 10], themes: [...SHOP, ...HOME, ...CAMP, ...MOTEL] },
  { id: 'food', thing: { item: 'nd_baked_beans', food: true }, novelty: false, firstKm: [0.5, 2], everyKm: [2.5, 4], themes: [...SHOP, ...HOME, ...CAMP, ...MOTEL] },
  { id: 'gas', thing: I('kit_gas'), novelty: false, firstKm: [12.5, 14.5], everyKmCurve: V10_GAS_EVERY_KM, themes: [...CAMP, 'shop', 'house'] },

  // ---- 44 road blueprint slots (3/6/8/9/9/3 + 1 tolerance per chapter) across 0-60 km + endless recovery
  ...BLUEPRINT_SLOTS_V10,
];

/** the plan of a world by its version: v10 compact 0-60 km, v9 0-150 km, v8 chapters + gas cadence, v7 chapters, or legacy schedule */
export function scheduleOf(worldVersion: number): readonly ScheduleEntry[] {
  return worldVersion >= 10
    ? SCHEDULE_V10
    : worldVersion >= 9
      ? SCHEDULE_V9
      : worldVersion >= 8
        ? SCHEDULE_V8
        : worldVersion >= 7
          ? SCHEDULE_V7
          : SCHEDULE;
}

/** Alias for `scheduleOf(version)` selecting the version-appropriate progression schedule. */
export const scheduleFor = scheduleOf;

/** a vehicle to find: of which sort, the tier of the parts beside it, its own roll's seed (core/modcar/wrecks.ts rollFound) */
export interface VehiclePlanned extends PlannedFind {
  frame: string;
  tier: number;
  seed: number;
}

/** the big places a vehicle to find stands at (a yard, a forecourt, a shop's, a house's, a camp's ground; a motel's car park) */
export const VEHICLE_PLACES: readonly PlaceSort[] = ['garage', 'works', 'station', 'shop', 'house', 'camp', ...MOTEL];

/**
 * The vehicles one finds before the 100th kilometre (§六 2's table): the first a Loaf or a Mule, then the Swallow, then
 * a second of the bigger ones, then the Whale with better parts, then the Tadpole, a trailer (J9d: a hitch ball for it a
 * few kilometres before it, vehicleExtras) — each its first kilometres
 */
export const VEHICLE_STEPS: readonly { km: readonly [number, number]; frames: readonly string[]; tier: number }[] = [
  { km: [12, 20], frames: ['van', 'pickup'], tier: 2 },
  { km: [25, 40], frames: ['moto'], tier: 2 },
  { km: [30, 45], frames: ['buffalo', 'wagon', 'goat', 'fox'], tier: 2 },
  { km: [50, 70], frames: ['rv', 'turtle'], tier: 3 },
  { km: [75, 100], frames: ['trailer'], tier: 2 },
];

/** from the 100th kilometre: one every 15–20 km, the Rhino, the Snail, the Old Elephant and the Camel first (docs/V3/plan/rv.md), then all of them in turn */
const LATER_FROM_KM = 100;
const LATER_FIRST: readonly string[] = ['rhino', 'snail', 'elephant', 'camel'];
const LATER_ALL: readonly string[] = ['van', 'pickup', 'moto', 'buffalo', 'wagon', 'goat', 'fox', 'rv', 'rhino', 'snail', 'turtle', 'elephant', 'camel'];

/** World v9 monotonic main progression ladder (T1a -> T5, strict space expansion, §2.3) */
export const VEHICLE_STEPS_V9: readonly { km: readonly [number, number]; frames: readonly string[]; tier: number }[] = [
  { km: [14, 20], frames: ['pickup'], tier: 2 },
  { km: [24, 30], frames: ['van'], tier: 2 },
  { km: [38, 46], frames: ['snail'], tier: 2 },
  { km: [50, 58], frames: ['rhino'], tier: 3 },
  { km: [64, 76], frames: ['turtle'], tier: 3 },
  { km: [95, 110], frames: ['rv'], tier: 3 },
];

/** World v9 independent side-flavor vehicle pool (never consumes a main expansion slot, §2.3) */
export const SIDE_VEHICLES: readonly string[] = ['wagon', 'fox', 'buffalo', 'goat'];
const SIDE_VEHICLE_PLACES: readonly PlaceSort[] = ['station', 'motel', 'camp'];
const ENDLESS_ALL_V9: readonly string[] = ['pickup', 'van', 'moto', 'buffalo', 'wagon', 'goat', 'fox', 'snail', 'rhino', 'turtle', 'trailer', 'rv', 'elephant', 'camel'];

/** two vehicles to find at least so far apart (km) */
const VEHICLE_GAP_KM = 5;

function vehiclePlanV9(seed: number, toKm: number): VehiclePlanned[] {
  const out: VehiclePlanned[] = [];
  let seq = 0;
  const add = (km: number, frame: string, tier: number, themes: readonly PlaceSort[], salt: number): void => {
    out.push({ entry: `vehicle:${frame}`, thing: { item: 'vehicle' }, s: km * 1000, themes, novelty: true, frame, tier, seed: hash2(seed | 0, seq++, salt) });
  };

  // 1. Strictly monotonic main progression (T1a pickup -> T4 rv -> T5 elephant/camel)
  const rMain = new Rng(hash2(seed | 0, 0x7e41c, 9));
  let lastMain = -Infinity;
  for (const st of VEHICLE_STEPS_V9) {
    const km = Math.max(st.km[0] + (st.km[1] - st.km[0]) * rMain.next(), lastMain + 4);
    lastMain = km;
    if (km < toKm) add(km, st.frames[0], st.tier, VEHICLE_PLACES, 0x7e41d);
  }
  const t5First = rMain.next() < 0.5 ? 'elephant' : 'camel';
  const t5Second = t5First === 'elephant' ? 'camel' : 'elephant';
  // Schedule due point in 128-138 km so the ~4 km big-yard placement runway lands reliably inside 130-150 km (§2.3)
  const t5aKm = 128 + 10 * rMain.next();
  if (t5aKm < toKm) add(t5aKm, t5First, 3, VEHICLE_PLACES, 0x7e41d);
  const t5bKm = Math.max(155 + 20 * rMain.next(), t5aKm + 15);
  if (t5bKm < toKm) add(t5bKm, t5Second, 3, VEHICLE_PLACES, 0x7e41d);

  // 2. Independent companion vehicles (moto 45-55 km, trailer 70-85 km)
  const rComp = new Rng(hash2(seed | 0, 0x7e42c, 9));
  const motoKm = 45 + 10 * rComp.next();
  if (motoKm < toKm) add(motoKm, 'moto', 2, VEHICLE_PLACES, 0x7e42d);
  const trailerKm = 70 + 15 * rComp.next();
  if (trailerKm < toKm) add(trailerKm, 'trailer', 2, VEHICLE_PLACES, 0x7e42d);

  // 3. Independent side-flavor vehicles every 28-42 km at station/motel/camp (< 175 km)
  const rSide = new Rng(hash2(seed | 0, 0x7e43c, 9));
  const sideBag = [...SIDE_VEHICLES];
  for (let i = sideBag.length - 1; i > 0; i--) {
    const j = rSide.int(i + 1);
    [sideBag[i], sideBag[j]] = [sideBag[j], sideBag[i]];
  }
  const sideLimit = Math.min(toKm, 175);
  for (let idx = 0, km = 28 + 14 * rSide.next(); km < sideLimit; idx++, km += 28 + 14 * rSide.next()) {
    const frame = sideBag[idx % sideBag.length];
    add(km, frame, km >= 60 ? 3 : 2, SIDE_VEHICLE_PLACES, 0x7e43d);
  }

  // 4. Endless rotation (175 km+): every 22-30 km across all 14 non-starter frames, no immediate repeat
  const rEnd = new Rng(hash2(seed | 0, 0x7e44c, 9));
  let prev = t5Second;
  for (let km = Math.max(175, t5bKm + 15) + 8 * rEnd.next(); km < toKm; km += 22 + 8 * rEnd.next()) {
    let frame = ENDLESS_ALL_V9[rEnd.int(ENDLESS_ALL_V9.length)];
    if (frame === prev) frame = ENDLESS_ALL_V9[(ENDLESS_ALL_V9.indexOf(frame) + 1 + rEnd.int(ENDLESS_ALL_V9.length - 1)) % ENDLESS_ALL_V9.length];
    prev = frame;
    add(km, frame, 3, VEHICLE_PLACES, 0x7e44d);
  }

  out.sort((a, b) => a.s - b.s);
  return out;
}

/** World v10 compact 0-60 km clean showcase vehicle ladder: pickup -> van -> snail -> turtle -> rv Whale (3h graduation) */
export const VEHICLE_STEPS_V10: readonly { km: readonly [number, number]; frames: readonly string[]; tier: number }[] = [
  { km: [7, 9], frames: ['pickup'], tier: 2 },
  { km: [16, 19], frames: ['van'], tier: 2 },
  { km: [25, 29], frames: ['snail'], tier: 2 },
  { km: [36, 41], frames: ['turtle'], tier: 3 },
  { km: [50, 56], frames: ['rv'], tier: 3 },
];

/** World v10 independent side-flavor vehicle pool (interleaved every 12-16 km without consuming main expansion slots) */
export const SIDE_VEHICLES_V10: readonly string[] = ['wagon', 'fox', 'buffalo', 'goat', 'rhino'];

function vehiclePlanV10(seed: number, toKm: number): VehiclePlanned[] {
  const out: VehiclePlanned[] = [];
  let seq = 0;
  const add = (km: number, frame: string, tier: number, themes: readonly PlaceSort[], salt: number, priority?: number): void => {
    out.push({
      entry: `vehicle:${frame}`,
      thing: { item: 'vehicle' },
      s: km * 1000,
      themes,
      novelty: true,
      frame,
      tier,
      seed: hash2(seed | 0, seq++, salt),
      ...(priority !== undefined ? { priority } : {}),
    });
  };

  // 1. Clean showcase main progression across 0-60 km (pickup -> van -> snail -> turtle -> rv Whale).
  // Roll due in the leading 35% of each nominal band (leaving 1.3-3.9 km big-yard placement runway) with priority 2
  // so side-flavor vehicles can never steal a scarce big yard from main expansion vehicles.
  const rMain = new Rng(hash2(seed | 0, 0x7e41c, 10));
  let lastMain = -Infinity;
  for (const st of VEHICLE_STEPS_V10) {
    const km = Math.max(st.km[0] + (st.km[1] - st.km[0]) * 0.35 * rMain.next(), lastMain + 3);
    lastMain = km;
    if (km < toKm) add(km, st.frames[0], st.tier, VEHICLE_PLACES, 0x7e41d, 2);
  }
  // Endless mode T5 giant easter eggs: elephant (75-82 km) & camel (92-100 km) — due in leading 35% for large-yard runway.
  const t5aKm = 75 + 2.4 * rMain.next();
  if (t5aKm < toKm) add(t5aKm, 'elephant', 3, VEHICLE_PLACES, 0x7e41d, 2);
  const t5bKm = Math.max(92 + 2.8 * rMain.next(), t5aKm + 12);
  if (t5bKm < toKm) add(t5bKm, 'camel', 3, VEHICLE_PLACES, 0x7e41d, 2);

  // 2. Independent companion vehicles (moto 20-24 km, trailer 42-46 km) with priority 1 (ahead of side flavor, behind main)
  const rComp = new Rng(hash2(seed | 0, 0x7e42c, 10));
  const motoKm = 20 + 1.6 * rComp.next();
  if (motoKm < toKm) add(motoKm, 'moto', 2, VEHICLE_PLACES, 0x7e42d, 1);
  const trailerKm = 42 + 1.6 * rComp.next();
  if (trailerKm < toKm) add(trailerKm, 'trailer', 2, VEHICLE_PLACES, 0x7e42d, 1);

  // 3. Independent side-flavor vehicles (wagon/fox/buffalo/goat/rhino) every 12-16 km at station/motel/camp (< 100 km), priority 0
  const rSide = new Rng(hash2(seed | 0, 0x7e43c, 10));
  const sideBag = [...SIDE_VEHICLES_V10];
  for (let i = sideBag.length - 1; i > 0; i--) {
    const j = rSide.int(i + 1);
    [sideBag[i], sideBag[j]] = [sideBag[j], sideBag[i]];
  }
  const sideLimit = Math.min(toKm, 100);
  for (let idx = 0, km = 12 + 4 * rSide.next(); km < sideLimit; idx++, km += 12 + 4 * rSide.next()) {
    const frame = sideBag[idx % sideBag.length];
    add(km, frame, km >= 30 ? 3 : 2, SIDE_VEHICLE_PLACES, 0x7e43d, 0);
  }

  // 4. Endless rotation (100 km+): every 15-20 km across all 14 non-starter frames, no immediate repeat
  const rEnd = new Rng(hash2(seed | 0, 0x7e44c, 10));
  let prev = 'camel';
  for (let km = Math.max(102, t5bKm + 8) + 5 * rEnd.next(); km < toKm; km += 15 + 5 * rEnd.next()) {
    let frame = ENDLESS_ALL_V9[rEnd.int(ENDLESS_ALL_V9.length)];
    if (frame === prev) frame = ENDLESS_ALL_V9[(ENDLESS_ALL_V9.indexOf(frame) + 1 + rEnd.int(ENDLESS_ALL_V9.length - 1)) % ENDLESS_ALL_V9.length];
    prev = frame;
    add(km, frame, 3, VEHICLE_PLACES, 0x7e44d, 0);
  }

  out.sort((a, b) => a.s - b.s);
  return out;
}

/**
 * The vehicles to find down a world's road (§六 2 / v9 §2.3 / v10 §3.1):
 * - worldVersion >= 10: compact 0-60 km pickup->van->snail->turtle->rv + independent moto/trailer + elephant/camel (75-100 km) + 100 km+ rotation;
 * - worldVersion === 9: Milestone 3 0-150 km monotonic progression;
 * - worldVersion < 9: legacy table (default for compatibility).
 */
export function vehiclePlan(seed: number, toKm: number, worldVersion = 8): VehiclePlanned[] {
  if (worldVersion >= 10) return vehiclePlanV10(seed, toKm);
  if (worldVersion >= 9) return vehiclePlanV9(seed, toKm);
  const r = new Rng(hash2(seed | 0, 0x7e41c, 2));
  const out: VehiclePlanned[] = [];
  const add = (km: number, frame: string, tier: number): void => {
    out.push({ entry: `vehicle:${frame}`, thing: { item: 'vehicle' }, s: km * 1000, themes: VEHICLE_PLACES, novelty: true, frame, tier, seed: hash2(seed | 0, out.length, 0x7e41d) });
  };
  let last = -Infinity;
  for (const st of VEHICLE_STEPS) {
    const km = Math.max(st.km[0] + (st.km[1] - st.km[0]) * r.next(), last + VEHICLE_GAP_KM);
    const frame = st.frames[r.int(st.frames.length)];
    last = km;
    if (km < toKm) add(km, frame, st.tier);
  }
  let prev = out[out.length - 1]?.frame ?? '';
  for (let k = 0, km = Math.max(LATER_FROM_KM, last + 15) + 5 * r.next(); km < toKm; k++, km += 15 + 5 * r.next()) {
    let frame = k < LATER_FIRST.length ? LATER_FIRST[k] : LATER_ALL[r.int(LATER_ALL.length)];
    if (frame === prev) frame = LATER_ALL[(LATER_ALL.indexOf(frame) + 1 + r.int(LATER_ALL.length - 1)) % LATER_ALL.length];
    prev = frame;
    add(km, frame, 3);
  }
  return out;
}

/**
 * The panels missing from each vehicle to find (its roll's `missing`), each coming 2–6 km after where the vehicle is due
 * (§六 2: 缺的 2–6 km 后补上) — at a workshop, a filling station, a house or a shop, shaped for its frame; a trailer's
 * hitch ball 3–8 km before it, at a workshop or a filling station (what tows it, on whatever one drives); the
 * motorcycle rack's blueprint 2–5 km after the motorcycle (§六 2: 摩托车架跟着摩托车出现, J9e), at the big places a
 * blueprint is found at
 */
export function vehicleExtras(seed: number, toKm: number, worldVersion = 8): PlannedFind[] {
  const out: PlannedFind[] = [];
  const compact = worldVersion >= 10;
  for (const v of vehiclePlan(seed, toKm, worldVersion)) {
    const r = new Rng(hash2(v.seed, 0x7e41e, 3));
    if (frameDef(v.frame).towed) {
      const leadKm = compact ? 1.5 + 1.5 * r.next() : 3 + 5 * r.next();
      out.push({ entry: 'vehicle+', thing: { part: 'hitch_ball' }, s: Math.max(1000, v.s - leadKm * 1000), themes: ['garage', 'works', 'station'], novelty: false });
    }
    // (its own draw: the panels' after it keep theirs)
    if (frameDef(v.frame).balance) {
      const followKm = compact ? 1.5 + 1.5 * new Rng(hash2(v.seed, 0xb1e9, 5)).next() : 2 + 3 * new Rng(hash2(v.seed, 0xb1e9, 5)).next();
      out.push({ entry: 'moto_rack', thing: { item: 'bp_moto_rack' }, s: v.s + followKm * 1000, themes: ['garage', 'works', 'station', 'shop', 'house', ...MOTEL], novelty: false });
    }
    for (const m of foundLayout(v.frame, v.seed).missing) {
      const lagKm = compact ? 1.5 + 2.5 * r.next() : 2 + 4 * r.next();
      out.push({ entry: 'vehicle+', thing: { part: m.part, shapeOf: v.frame }, s: v.s + lagKm * 1000, themes: ['garage', 'works', 'station', 'house', 'shop'], novelty: false });
    }
  }
  return out;
}

/** the driver's door of the car one starts with is found within this far down the road (km) */
export const DOOR_BY_KM = 3;

/** where the rest of the car one starts with is found: at a workshop or a filling station, or by a wreck on the verge */
const CAR_PLACES: readonly SiteKind[] = ['garage', 'works', 'station', 'roadside'];

/**
 * The car one starts with, in a world of version 7 (docs/V3/plan/finish.md §二 2: 把方糖拼完整): the sixteen parts its
 * workshop does not have (startKit.ts ROAD_MOUNTS), each somewhere down the first chapter of the road — the driver's
 * door first, at a workshop or a filling station between the first kilometre and the third; the rest one after
 * another from there to the tenth and a half, in an order of the world's own, at a workshop, a filling station or by a
 * wreck on the verge. Every one of them within the chapter whatever the road is like (`within`: fitToPlaces).
 */
export function startExtras(seed: number): PlannedFind[] {
  const r = new Rng(hash2(seed | 0, 0x57a27, 4));
  const parts = roadParts();
  const first = parts.find((p) => p.mount === 'door_FL');
  const rest = parts.filter((p) => p !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const chapter = [0, CHAPTER_KM_V8[2] * 1000] as const;
  const find = (p: (typeof parts)[number], km: number, themes: readonly SiteKind[], within: readonly [number, number] = chapter): PlannedFind => ({ entry: `start:${p.mount}`, thing: { part: p.part, ...(p.shapeOf ? { shapeOf: p.shapeOf } : {}) }, s: km * 1000, themes, novelty: false, within });
  const out: PlannedFind[] = [];
  // (the driver's door: within the first three kilometres whatever the road is like — a cab with no door is cold)
  if (first) out.push(find(first, 1 + 1.5 * r.next(), ['garage', 'works', 'station'], [0, DOOR_BY_KM * 1000]));
  const from = 1.5;
  const to = 10.5;
  rest.forEach((p, i) => out.push(find(p, from + ((i + r.next()) / rest.length) * (to - from), CAR_PLACES)));
  return out;
}

/**
 * World v10 compact Ch.1 (0-8 km) starter Sugar Cube completion parts: driver's door within 0.8-2.0 km,
 * and the remaining 15 missing body/cabin parts across 1.0-5.5 km (completing before the 7-9 km Pickup).
 */
export function startExtrasV10(seed: number): PlannedFind[] {
  const r = new Rng(hash2(seed | 0, 0x57a27, 10));
  const parts = roadParts();
  const first = parts.find((p) => p.mount === 'door_FL');
  const rest = parts.filter((p) => p !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const chapter = [0, 7_500] as const;
  const find = (p: (typeof parts)[number], km: number, themes: readonly SiteKind[], within: readonly [number, number] = chapter): PlannedFind => ({
    entry: `start:${p.mount}`,
    thing: { part: p.part, ...(p.shapeOf ? { shapeOf: p.shapeOf } : {}) },
    s: km * 1000,
    themes,
    novelty: false,
    within,
  });
  const out: PlannedFind[] = [];
  if (first) out.push(find(first, 0.8 + 1.2 * r.next(), ['garage', 'works', 'station'], [0, DOOR_BY_KM * 1000]));
  const from = 1.0;
  const to = 5.5;
  rest.forEach((p, i) => out.push(find(p, from + ((i + r.next()) / rest.length) * (to - from), CAR_PLACES)));
  return out;
}

/**
 * The plan the places lay (places.ts): the things (plan) and the panels missing from the vehicles to find, by where
 * each is due — and, by version 7+ tables, the rest of the car one starts with (startExtras / startExtrasV10)
 */
export function placesPlan(seed: number, toKm: number, difficulty: Difficulty = 'standard', table: readonly ScheduleEntry[] = SCHEDULE): PlannedFind[] {
  const worldVersion = table === SCHEDULE_V10 ? 10 : table === SCHEDULE_V9 ? 9 : 8;
  const extras = table === SCHEDULE_V10 ? startExtrasV10(seed) : table === SCHEDULE_V7 || table === SCHEDULE_V8 || table === SCHEDULE_V9 ? startExtras(seed) : [];
  return [...plan(seed, toKm, difficulty, table), ...vehicleExtras(seed, toKm, worldVersion), ...extras].sort((a, b) => a.s - b.s);
}

/**
 * What stands for a new thing among a place's own (heldBackUntil): the other bobbleheads for the first; the hiking pack,
 * a bigger one than the plan's canvas rucksack, for it; and all 51 vinyl records for the turntable (v10: held back until 28-31 km;
 * v7-v9 has no turntable novelty so vinyl entries are unaffected).
 */
const HELD_KIN: Readonly<Record<string, string>> = {
  nd_bobble_2: 'nd_bobble_1',
  nd_bobble_3: 'nd_bobble_1',
  nd_bobble_4: 'nd_bobble_1',
  pack_hike: 'pack_std',
  ...Object.fromEntries(VINYLS.map((v) => [v.id, 'junk_record'])),
};
/** the new things that are a building's furnishing: FIX-8b removes 'fridge' so nd_fridge strictly unlocks in Ch.6 (121.5-127 km) */
const FURNISHING: ReadonlySet<string> = new Set(['furniture', 'shelves', 'kitchen2', 'oven']);

/**
 * How far down the road a place's own may first have each of the new things (§六 3: 新东西按里程放出): where the plan's
 * first of it is due (m), by item — a Nomad Drive building's own (core/v3/nd/cards.ts: a cabin's coffee machine and its
 * camera, a filling station's store room's grinder) waits for it and for the THEME_WAIT_M it may wait for its place
 * (places.ts), so that the new things come one at a time as the plan has them; after it they may be anywhere as Nomad
 * Drive has them. The furniture is the buildings' furnishing and waits for nothing. `finds` the places' plan in road
 * order (placesPlan). `all` (a world of version 7 on: docs/V3/plan/finish.md §二 1): by the thing's key (thingKey) —
 * the parts and the tools among the new things too (a car radio, a spray can), and what comes in the same box — for
 * the places' own boxes to wait as well as what lies in plain sight: nothing of a chapter turns up before it.
 */
export function heldBackUntil(finds: readonly PlannedFind[], all = false): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of finds) {
    if (!f.novelty || FURNISHING.has(f.entry)) continue;
    if (all) {
      // (a world of version 7: every new thing by its key — a part, a tool as an item — and what comes in its box with it)
      for (const t of [f.thing, ...(f.with ?? [])]) {
        const key = thingKey(t);
        if (key !== 'blueprint' && !out.has(key)) out.set(key, f.s);
      }
    } else if ('item' in f.thing && !out.has(f.thing.item)) out.set(f.thing.item, f.s);
  }
  for (const [kin, of] of Object.entries(HELD_KIN)) {
    const s = out.get(of);
    if (s !== undefined && !out.has(kin)) out.set(kin, s);
  }
  return out;
}

/** a thing's key: an item's id, a part's with `part:` before it, a tool's with `tool:` (the sets', the hold-back's, a found thing's: loot.ts foundKey) */
export function thingKey(t: ScheduledThing): string {
  return 'item' in t ? t.item : 'part' in t ? `part:${t.part}` : 'tool' in t ? `tool:${t.tool}` : 'blueprint';
}

/** a planned find: what, at how far down the road (m) it is due, and which entry it is of */
export interface PlannedFind {
  entry: string;
  thing: ScheduledThing;
  /** due here (m): the first place it fits at or after this takes it */
  s: number;
  /** the sorts of place it wants (absent: any) */
  themes?: readonly PlaceSort[];
  /**
   * it waits for none of its sorts: the first place that takes it from where it is due has it (a set's step put at a
   * place chosen for it, a chapter's thing where the chapter has none of its sorts) — its sorts still say which of the
   * places that keep to their own (OWN_SORTS) may have it
   */
  any?: true;
  novelty: boolean;
  /** what comes in the same box */
  with?: ScheduledThing[];
  /** the set it begins (ScheduleEntry.kit) */
  kit?: string;
  /** the first of a chapter's new thing: the stretch of road (m, from–to) it is to turn up within (ScheduleEntry.chapter; fitToPlaces) */
  within?: readonly [number, number];
  /** chapter-level fallback stretch (m) when a tight v10 Zeigarnik band has no boxed site */
  fallbackWithin?: readonly [number, number];
  /** hard minimum placement distance (m) that SitePlanner/fitToPlaces must never place earlier than */
  hardMin?: number;
  /** hard maximum placement distance (m) that fitToPlaces should preserve even by snapping before fallbackWithin[0] when unconstrained below */
  hardMax?: number;
  /** placement priority when multiple pending finds compete for a capped site (higher placed first; default 0) */
  priority?: number;
}

/**
 * a novelty pushed later when another came too close before it (§六 3: at most one new thing in any ten minutes — of
 * play, the stops at the places with it: about three and a half kilometres of road)
 */
export const NOVELTY_GAP_KM = 3.5;
/** World v9 novelty spacing (km): tightened from 3.5 km to 1.5 km to prevent cross-chapter spills on the 0-150 km scale. */
export const NOVELTY_GAP_KM_V9 = 1.5;
/** World v10 novelty spacing (km): compressed to 0.6 km so all Zeigarnik windows stay strictly inside 0-60 km chapters. */
export const NOVELTY_GAP_KM_V10 = 0.6;

/** Piecewise linear interpolation of `[km, minEvery, maxEvery]` intervals (clamped at endpoints). */
function everyKmAt(curve: readonly (readonly [number, number, number])[], km: number): readonly [number, number] {
  if (km <= curve[0][0]) return [curve[0][1], curve[0][2]];
  for (let i = 1; i < curve.length; i++) {
    if (km <= curve[i][0]) {
      const [x0, a0, b0] = curve[i - 1];
      const [x1, a1, b1] = curve[i];
      const t = (km - x0) / (x1 - x0);
      return [a0 + (a1 - a0) * t, b0 + (b1 - b0) * t];
    }
  }
  const last = curve[curve.length - 1];
  return [last[1], last[2]];
}

/**
 * The plan of what turns up down a world's road as far as `toKm`: each entry's finds (its first in its band, then
 * again at its spacing, the spacing of the supplies by the difficulty's), the novelties spaced at least NOVELTY_GAP_KM
 * (or NOVELTY_GAP_KM_V9 / NOVELTY_GAP_KM_V10) apart (a later one pushed on), what comes after one guaranteed within its
 * kilometres, and what comes with one in the same box rolled now. Sorted by where each is due.
 */
export function plan(seed: number, toKm: number, difficulty: Difficulty = 'standard', table: readonly ScheduleEntry[] = SCHEDULE): PlannedFind[] {
  const out: PlannedFind[] = [];
  const supply = DIFFICULTY[difficulty].supply;
  const isV10 = table === SCHEDULE_V10;
  const isV9 = table === SCHEDULE_V9;
  const paceGap = isV10 ? NOVELTY_GAP_KM_V10 : isV9 ? NOVELTY_GAP_KM_V9 : NOVELTY_GAP_KM;
  const withinOf = (
    e: ScheduleEntry,
  ): { within: readonly [number, number]; fallbackWithin?: readonly [number, number]; hardMin?: number; hardMax?: number } | null => {
    if (e.chapter === undefined) return null;
    if (isV10 && e.chapter >= 1 && e.chapter <= 6) {
      const [a, b] = chapterRange(e.chapter);
      // v10 road blueprint slots: keep all 44 finite slots <= 60 km without dragging late-chapter slots backward before recipe minKm
      if ('blueprint' in e.thing) return { within: [a * 1000, CHAPTER_END_KM * 1000] as const };
      const lo = Math.max(a, e.minKm ?? a);
      const hi = Math.min(b, e.maxKm ?? b);
      const hard = {
        ...(e.minKm !== undefined ? { hardMin: e.minKm * 1000 } : {}),
        ...(e.maxKm !== undefined ? { hardMax: e.maxKm * 1000 } : {}),
      };
      if (e.bandKm) {
        const wLo = Math.max(lo, e.bandKm[0]);
        const wHi = Math.min(hi, e.bandKm[1]);
        return {
          within: [wLo * 1000, wHi * 1000] as const,
          fallbackWithin: [lo * 1000, hi * 1000] as const,
          ...hard,
        };
      }
      return { within: [lo * 1000, hi * 1000] as const, ...hard };
    }
    if (isV9 && e.chapter >= 1 && e.chapter <= 6) {
      const [a, b] = chapterRangeV9(e.chapter);
      return { within: [a * 1000, b * 1000] as const };
    }
    return CHAPTER_KM_V8[e.chapter + 1] !== undefined ? { within: [CHAPTER_KM_V8[e.chapter] * 1000, CHAPTER_KM_V8[e.chapter + 1] * 1000] as const } : null;
  };
  const firsts: { e: ScheduleEntry; km: number }[] = [];
  table.forEach((e, i) => {
    const r = new Rng(hash2(seed | 0, 0x5c4ed, i));
    let km = e.firstKm[0] + (e.firstKm[1] - e.firstKm[0]) * r.next();
    if (isV10 && e.minKm !== undefined && km < e.minKm + 0.002) km = e.minKm + 0.002;
    firsts.push({ e, km });
    if (!e.novelty) {
      // (supplies: their spacing by the difficulty's supply — more of them on the comfortable one)
      let n = 0;
      while (km < toKm) {
        const baseThing = e.litres && 'tool' in e.thing ? { ...e.thing, litres: Math.round((e.litres[0] + (e.litres[1] - e.litres[0]) * r.next()) * 10) / 10 } : e.thing;
        const thing = n === 0 && e.firstDetector && 'item' in baseThing ? { ...baseThing, firstDetector: true as const } : baseThing;
        const w: ScheduledThing[] = [];
        for (const c of e.with ?? []) if (r.next() < c.chance) w.push(c.thing);
        const wb = n === 0 ? withinOf(e) : null;
        out.push({
          entry: e.id,
          thing,
          s: km * 1000,
          themes: e.themes,
          novelty: false,
          ...(w.length ? { with: w } : {}),
          ...(wb
            ? {
                within: wb.within,
                ...(wb.fallbackWithin ? { fallbackWithin: wb.fallbackWithin } : {}),
                ...(wb.hardMin !== undefined ? { hardMin: wb.hardMin } : {}),
                ...(wb.hardMax !== undefined ? { hardMax: wb.hardMax } : {}),
              }
            : {}),
        });
        n++;
        const step = e.everyKmCurve ? everyKmAt(e.everyKmCurve, km) : e.everyKm;
        if (!step) break;
        km += (step[0] + (step[1] - step[0]) * r.next()) / supply;
      }
    }
  });
  // the novelties' firsts, spaced: one pushed on past the one before it by the gap
  const novel = firsts.filter((f) => f.e.novelty).sort((a, b) => a.km - b.km);
  let last = -Infinity;
  for (const f of novel) {
    if (f.km < last + paceGap) f.km = last + paceGap;
    // (the first three, the ones of the first kilometres, come together: a crowbar and a torch at the first station)
    if (f.e.firstKm[1] <= 3) f.km = Math.min(f.km, f.e.firstKm[1]);
    else {
      if (isV10 && f.e.bandKm) {
        const maxDue = Math.min(f.e.bandKm[1], f.e.maxKm ?? f.e.bandKm[1]) - 0.4;
        if (f.km > maxDue) f.km = maxDue;
      } else if ((isV10 || isV9) && f.e.chapter !== undefined && f.e.chapter >= 1 && f.e.chapter <= 6) {
        const [, chEnd] = isV10 ? chapterRange(f.e.chapter) : chapterRangeV9(f.e.chapter);
        const cap = (isV10 && f.e.maxKm !== undefined ? Math.min(chEnd, f.e.maxKm) : chEnd) - 0.5;
        if (f.km > cap) f.km = cap;
      }
      if (isV10 && f.e.minKm !== undefined && f.km < f.e.minKm + 0.002) f.km = f.e.minKm + 0.002;
      last = f.km;
    }
  }
  table.forEach((e, i) => {
    if (!e.novelty) return;
    const f = firsts.find((x) => x.e === e)!;
    const r = new Rng(hash2(seed | 0, 0x5c4ee, i));
    let km = f.km;
    let n = 0;
    while (km < toKm) {
      const w: ScheduledThing[] = [];
      for (const c of e.with ?? []) if (r.next() < c.chance) w.push(c.thing);
      const wb = n === 0 ? withinOf(e) : null;
      const thing = n === 0 && e.firstDetector && 'item' in e.thing ? { ...e.thing, firstDetector: true as const } : e.thing;
      out.push({
        entry: e.id,
        thing,
        s: km * 1000,
        themes: e.themes,
        novelty: true,
        ...(w.length ? { with: w } : {}),
        ...(e.kit ? { kit: e.kit } : {}),
        ...(wb
          ? {
              within: wb.within,
              ...(wb.fallbackWithin ? { fallbackWithin: wb.fallbackWithin } : {}),
              ...(wb.hardMin !== undefined ? { hardMin: wb.hardMin } : {}),
              ...(wb.hardMax !== undefined ? { hardMax: wb.hardMax } : {}),
            }
          : {}),
      });
      // what goes after the first one, within its kilometres
      if (n === 0) for (const a of e.after ?? []) out.push({ entry: `${e.id}+`, thing: a.thing, s: (km + a.km[0] + (a.km[1] - a.km[0]) * r.next()) * 1000, novelty: false });
      n++;
      if (!e.everyKm) break;
      km += e.everyKm[0] + (e.everyKm[1] - e.everyKm[0]) * r.next();
    }
  });
  out.sort((a, b) => a.s - b.s);
  return out;
}

/** a place down the road that may take a planned find: where it is (m), what sort, how many boxes it has to put things in */
export interface PlanPlace {
  s: number;
  /** its sort (sites.ts Site.sort: its kind, or a sort of its own) */
  kind: PlaceSort;
  boxes: number;
  /**
   * no box of its own, but the ground by a wreck (loot.ts planGround): it takes only what wants no sort of place (the
   * petrol) or wants this sort (a verge's tyre kit)
   */
  ground?: boolean;
  /** has it room for this one (absent: for any) — a vehicle to find wants ground of its own size (wrecks.ts VehicleFinds) */
  room?: (f: PlannedFind) => boolean;
}

/**
 * The sorts of place that keep to their own (a world of version 7's motel): a find that names the sorts of place it is
 * found at is never laid at one of these unless it names it, however long it has waited for a place (a stove is not
 * left in a motel's room); what names none (a can of petrol, what one is all but out of) may be, as anywhere.
 */
export const OWN_SORTS: ReadonlySet<PlaceSort> = new Set<PlaceSort>(MOTEL);

/** may a place of this sort have a find of these sorts at all: yes anywhere but at a place that keeps to its own and is not named */
export function takesSorts(kind: PlaceSort, sorts: readonly PlaceSort[] | undefined): boolean {
  return !sorts || sorts.includes(kind) || !OWN_SORTS.has(kind);
}

/** true for a blueprint slot or explicit blueprint item (e.g. bp_moto_rack) */
const isBlueprintFind = (f: PlannedFind): boolean =>
  'blueprint' in f.thing || ('item' in f.thing && f.thing.item.startsWith('bp_'));

/** may this place take this find: a box of its own, or the ground by a wreck for what may lie by the road — and room for it; blueprints stay at big places (never roadside/lookout/pier), and v9/v10 bamboo rod stays strictly decoupled from jetties */
function fits(f: PlannedFind, p: Pick<PlanPlace, 'kind' | 'boxes' | 'ground' | 'room'>): boolean {
  if (isBlueprintFind(f) && f.themes && !f.themes.includes(p.kind)) return false;
  if (f.entry === 'rod' && p.kind === 'jetty' && f.themes && !f.themes.includes('jetty')) return false;
  return takesSorts(p.kind, f.themes) && (p.boxes > 0 || (!!p.ground && (!f.themes || f.themes.includes(p.kind)))) && (!p.room || p.room(f));
}

/** how far a planned find waits for a place of its own sort before it takes any (m: Nomad Drive's) */
export const THEME_WAIT_M = 600;
/** blueprints wait up to 2,500 m for a themed big place and never overflow to roadside (v8 FIX-9) */
export const BLUEPRINT_THEME_WAIT_M = 2500;
const themeWaitOf = (f: PlannedFind): number => (isBlueprintFind(f) ? BLUEPRINT_THEME_WAIT_M : THEME_WAIT_M);

/**
 * The plan laid over a world's places as one comes down the road (the game's; placeFinds does the same at once): fed
 * the places in road order, each takes what is due at it — a find waiting up to THEME_WAIT_M for a place of its sorts,
 * then any place with boxes — and says what it holds. The same places give the same answer however they come in.
 */
export class SitePlanner {
  private readonly pending: PlannedFind[] = [];
  /** finds added as the game goes (add), not due yet: in the order they are due */
  private readonly later: PlannedFind[] = [];
  private next = 0;
  private readonly at = new Map<string, PlannedFind[]>();
  /** where the place that took each find is (m) */
  private readonly where = new Map<PlannedFind, number>();
  /** places taken in up to here (m) */
  private to = -Infinity;

  constructor(private readonly finds: readonly PlannedFind[]) {}

  /** how far down the road the places have been taken in (m) */
  get through(): number {
    return this.to;
  }

  /** the places from where the last ended, in road order: what each holds is decided */
  take(places: readonly (PlanPlace & { id: string })[]): void {
    for (const p of places) {
      if (p.s <= this.to) continue;
      this.to = p.s;
      while (this.next < this.finds.length && this.finds[this.next].s <= p.s + 1) this.pending.push(this.finds[this.next++]);
      while (this.later.length && this.later[0].s <= p.s + 1) this.pending.push(this.later.shift()!);
      if (p.boxes <= 0 && !p.ground) continue;
      // Preserve legacy FIFO order when all pending finds have equal priority; otherwise evaluate higher-priority finds first.
      if (this.pending.length > 1 && this.pending.some((x) => (x.priority ?? 0) !== (this.pending[0].priority ?? 0))) {
        this.pending.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.s - b.s);
      }
      for (let i = 0; i < this.pending.length; i++) {
        const f = this.pending[i];
        if (!fits(f, p)) continue;
        const sorts = f.any || !f.themes || f.themes.includes(p.kind);
        if (!sorts && p.s < f.s + themeWaitOf(f)) continue;
        const list = this.at.get(p.id) ?? [];
        list.push(f);
        this.at.set(p.id, list);
        this.where.set(f, p.s);
        this.pending.splice(i--, 1);
      }
    }
  }

  /**
   * Finds added to the plan as the game goes (a set's next step, put out where the one before it was picked up:
   * kits.ts): laid as the plan's own are, at the first place that takes them from where each is due — never at a place
   * taken in already: one due behind where the places have been taken in to is due just beyond it (so that a planner
   * made again with the same finds — a game taken up — lays it at the same place). Returns the finds as they were
   * added: these are what a game keeps.
   */
  add(finds: readonly PlannedFind[]): PlannedFind[] {
    const out: PlannedFind[] = [];
    for (const g of finds) {
      // (a place takes what is due up to a metre past it: beyond that)
      const f = g.s > this.to + 1 ? g : { ...g, s: this.to + 2 };
      let i = this.later.length;
      while (i > 0 && this.later[i - 1].s > f.s) i--;
      this.later.splice(i, 0, f);
      out.push(f);
    }
    return out;
  }

  /** where the place that took a find is (m of road), or undefined: none has yet */
  laidAt(f: PlannedFind): number | undefined {
    return this.where.get(f);
  }

  /** what of the plan a place holds (taken in already) */
  findsAt(id: string): readonly PlannedFind[] {
    return this.at.get(id) ?? [];
  }
}

/** where the planner's rule lays a find among these places (road order): the place's distance down the road (m), or Infinity: none takes it */
function laidWhere(f: PlannedFind, places: readonly PlanPlace[]): number {
  const wait = themeWaitOf(f);
  for (const p of places) {
    if (p.s < f.s - 1 || !fits(f, p)) continue;
    if (f.any || !f.themes || f.themes.includes(p.kind) || p.s >= f.s + wait) return p.s;
  }
  return Infinity;
}

/** Strict World v10 Zeigarnik milestone chain (0-60 km progression order). */
const V10_MILESTONE_ORDER: readonly string[] = [
  'camera',
  'grinder',
  'stove',
  'coffee',
  'pot',
  'rod',
  'vinyl',
  'fridge',
  'detector',
  'hob',
];

/**
 * The plan fitted to a world's places (docs/V3/plan/finish.md §二 4: 每章的主玩具在它的里程段里一定出现). A chapter's
 * new thing (PlannedFind.within) that would be laid beyond its chapter — the road has no place with a box in it from
 * where it is due to the chapter's end — is due instead at the last place within the chapter that takes it: one of its
 * own sorts if the chapter has one, else any with a box of its own that may have it (and then it waits for no sort of
 * place: PlannedFind.any). The rest of the plan as it was. `places` in road order, down to the end of the last chapter there is to fit.
 */
export function fitToPlaces(finds: readonly PlannedFind[], places: readonly PlanPlace[]): PlannedFind[] {
  const inRange = (f: PlannedFind, range: readonly [number, number]): PlanPlace[] =>
    places.filter((p) => p.boxes > 0 && p.s >= range[0] && p.s <= range[1] && fits(f, p));
  const snapS = (atS: number, minS: number): number => {
    let s = Math.max(minS, atS - 0.5);
    // Avoid SitePlanner's <= p.s + 1 lookup tolerance grabbing an immediately preceding site < atS
    for (let i = places.length - 1; i >= 0; i--) {
      if (places[i].s < atS) {
        if (s <= places[i].s + 1 && places[i].s + 1.01 <= atS + 1) s = places[i].s + 1.01;
        break;
      }
    }
    return s;
  };
  const assignSite = (f: PlannedFind, p: PlanPlace, minS: number): PlannedFind => {
    const s = snapS(p.s, minS);
    if (!f.themes || f.themes.includes(p.kind)) {
      if (!f.any) return { ...f, s };
      const { any: _a, ...rest } = f;
      return { ...rest, s };
    }
    return { ...f, s, any: true as const };
  };
  const advancePastFloor = (f: PlannedFind, laid: number, hardMin: number): { f: PlannedFind; laid: number } => {
    if (laid >= hardMin) return { f, laid };
    let lastEarly = laid;
    for (const p of places) {
      if (p.s >= hardMin) break;
      if (p.s > lastEarly && fits(f, p)) lastEarly = p.s;
    }
    const nextF = { ...f, s: Math.max(f.s, Math.min(hardMin + 1, lastEarly + 1.01)) };
    return { f: nextF, laid: laidWhere(nextF, places) };
  };
  const out = finds.map((orig) => {
    let f = orig;
    const hardMin = orig.hardMin ?? -Infinity;
    const within = orig.within;
    if (!within) {
      if (hardMin > -Infinity) {
        const laid0 = laidWhere(f, places);
        if (laid0 < hardMin) return advancePastFloor(f, laid0, hardMin).f;
      }
      return f;
    }
    let laid = laidWhere(f, places);
    if (laid < hardMin) ({ f, laid } = advancePastFloor(f, laid, hardMin));
    if (laid <= within[1]) return f;
    const boxes = inRange(f, within);
    const own = boxes.filter((p) => !f.themes || f.themes.includes(p.kind));
    const at = own.length ? own[own.length - 1] : boxes[boxes.length - 1];
    if (at) return assignSite(f, at, hardMin);
    const fallbackWithin = orig.fallbackWithin;
    if (!fallbackWithin) return f;
    // Tight v10 milestone band had no boxed site: prefer the nearest eligible boxed site just after the band (still inside fallbackWithin)
    if (laid <= fallbackWithin[1]) {
      const anyAfter = places.find(
        (p) => p.s >= Math.max(f.s - 1, fallbackWithin[0], hardMin) && p.s < laid && p.boxes > 0 && fits(f, p),
      );
      if (anyAfter) return assignSite(f, anyAfter, hardMin);
      return f;
    }
    // Would spill past fallbackWithin end: snap to the closest eligible boxed site inside fallbackWithin (respecting hard minKm floor)
    const fbBoxes = inRange(f, fallbackWithin);
    const fbOwn = fbBoxes.filter((p) => !f.themes || f.themes.includes(p.kind));
    const nearOwn = fbOwn.length && f.s - fbOwn[fbOwn.length - 1].s <= 3000 ? fbOwn[fbOwn.length - 1] : undefined;
    const fbAt = nearOwn ?? fbBoxes[fbBoxes.length - 1];
    if (fbAt) return assignSite(f, fbAt, hardMin);
    // Hard upper ceiling (e.g. pot < 21 km wild seed unlock) with an empty fallbackWithin: snap to the closest eligible boxed site below hardMax without violating hardMin
    if (f.hardMax !== undefined) {
      const preBoxes = inRange(f, [Math.max(0, hardMin), f.hardMax]);
      const preAt = preBoxes[preBoxes.length - 1];
      if (preAt) return assignSite(f, preAt, hardMin);
    }
    return f;
  });
  out.sort((a, b) => a.s - b.s);
  let shifted = false;
  // World v10 Zeigarnik chain & stove < gas guard: eliminate same-site collisions when a dry stretch spills a milestone forward
  if (out.some((f) => f.fallbackWithin !== undefined)) {
    const chain: number[] = [];
    for (const id of V10_MILESTONE_ORDER) {
      const idx = out.findIndex((f) => f.entry === id);
      if (idx >= 0) chain.push(idx);
    }
    for (let k = 1; k < chain.length; k++) {
      const prevIdx = chain[k - 1];
      const curIdx = chain[k];
      const prev = out[prevIdx];
      const cur = out[curIdx];
      const prevAt = laidWhere(prev, places);
      const curAt = laidWhere(cur, places);
      if (!Number.isFinite(prevAt) || !Number.isFinite(curAt) || curAt > prevAt) continue;
      const curHardMax = cur.hardMax ?? Infinity;
      const ownCap = Math.min(prevAt + THEME_WAIT_M, curHardMax, cur.within?.[1] ?? Infinity);
      const afterOwn = places.find(
        (p) => p.s > prevAt && p.s <= ownCap && p.boxes > 0 && fits(cur, p) && (!cur.themes || cur.themes.includes(p.kind)),
      );
      const afterAny = places.find((p) => p.s > prevAt && p.s <= curHardMax && p.boxes > 0 && fits(cur, p));
      const target = afterOwn ?? afterAny;
      if (target) {
        out[curIdx] = assignSite(cur, target, cur.hardMin ?? -Infinity);
        shifted = true;
        continue;
      }
      // Advancing cur would cross cur.hardMax: pull prev back to the last eligible boxed site strictly before curAt (respecting prev.hardMin & predecessor)
      const prevPrevAt = k >= 2 ? laidWhere(out[chain[k - 2]], places) : -Infinity;
      const floor = Math.max(prev.hardMin ?? 0, Number.isFinite(prevPrevAt) ? prevPrevAt + 1 : 0);
      const before = inRange(prev, [floor, curAt - 1]);
      if (before.length) {
        out[prevIdx] = assignSite(prev, before[before.length - 1], prev.hardMin ?? -Infinity);
        shifted = true;
      }
    }
    // Keep scheduled cooking gas supply strictly after the stove's actual laid site across all difficulties
    const stoveIdx = out.findIndex((f) => f.entry === 'stove');
    if (stoveIdx >= 0) {
      const stoveAt = laidWhere(out[stoveIdx], places);
      if (Number.isFinite(stoveAt)) {
        for (let i = 0; i < out.length; i++) {
          if (out[i].entry !== 'gas') continue;
          const gasAt = laidWhere(out[i], places);
          if (Number.isFinite(gasAt) && gasAt <= stoveAt) {
            out[i] = { ...out[i], s: stoveAt + 2 };
            shifted = true;
          }
        }
      }
    }
  }
  // Keep guaranteed `after` follow-ups (`<id>+`, e.g. pot's tomato seed, rod's bait) strictly after their parent's actual laid site
  const firstLaid = new Map<string, number>();
  for (const f of out) {
    if (f.entry.endsWith('+') || firstLaid.has(f.entry)) continue;
    const at = laidWhere(f, places);
    if (Number.isFinite(at)) firstLaid.set(f.entry, at);
  }
  for (let i = 0; i < out.length; i++) {
    const f = out[i];
    if (!f.entry.endsWith('+')) continue;
    const parentAt = firstLaid.get(f.entry.slice(0, -1));
    if (parentAt === undefined || f.s > parentAt + 1) continue;
    out[i] = { ...f, s: parentAt + 2 };
    shifted = true;
  }
  return shifted ? out.sort((a, b) => a.s - b.s) : out;
}

/**
 * Where each planned find is found: the first place at or after where it is due that is of its sorts (if one comes
 * within THEME_WAIT_M), else the first place with boxes at all from there on. `places` in road order. Returns, for
 * each place's index, the finds it holds.
 */
export function placeFinds(finds: readonly PlannedFind[], places: readonly PlanPlace[]): Map<number, PlannedFind[]> {
  const out = new Map<number, PlannedFind[]>();
  let from = 0;
  for (const f of finds) {
    const wait = themeWaitOf(f);
    while (from < places.length && places[from].s < f.s - 1) from++;
    let at = -1;
    for (let i = from; i < places.length && places[i].s <= f.s + wait; i++) {
      if (fits(f, places[i]) && (f.any || !f.themes || f.themes.includes(places[i].kind))) {
        at = i;
        break;
      }
    }
    if (at < 0) for (let i = from; i < places.length; i++) if (fits(f, places[i]) && places[i].s >= f.s + (f.themes && !f.any ? wait : 0)) {
      at = i;
      break;
    }
    if (at < 0) continue;
    const list = out.get(at) ?? [];
    list.push(f);
    out.set(at, list);
  }
  return out;
}
