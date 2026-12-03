/**
 * (world version 11) The belts of a journey: what the road goes through is no longer a new country every place, it is
 * a belt of one country — two or three places under one sky, one season and one palette — and then another belt,
 * unlike it. Each belt has at most one great place (five kilometres of road: a glacier's valley, a volcano, a sea of
 * dunes, a canyon, a sea cliff, a karst's towers, or one of the great forms — the sky's mirror, the crater's lake, the
 * karst's pits) led up to and followed by its lesser places (two and a half kilometres each: the same country's
 * plainer ground — its lake, its river, its foothills, its beach).
 *
 * Why (docs: the play-test of 2026-12-03): a new country every 1.7 km gave each landform a third of the room it was
 * drawn for, a road steeper than it was meant to be, and a far horizon that was already the next place's — a slide
 * show. A belt lets a country be arrived in, seen at its best and left; the change of country is kept for the
 * gates between belts (world/gates.ts), where it is hidden by a ridge and its tunnel, a pass or a bridge.
 *
 * Pure, deterministic, DOM-free: a journey's belts are its seed's.
 */
import { Rng, hash2 } from '../math/rng';
import { monthWarmthAt, snowAt, type Macro } from './climate';
import type { MoveId } from './director';
import { lookOf, monthToward } from './look';

export type BeltId = 'alpine' | 'desert' | 'coast' | 'forest' | 'canyon' | 'volcanic' | 'karst' | 'wetland' | 'grassland' | 'rainforest' | 'tundra';
export type WonderId = 'salt_flat' | 'crater_lake' | 'sinkholes';

/** the lengths of a belt's places on the road (m, the chapters' scale not reckoned in): its great place, its lesser places */
export const BIG_M = 5000;
export const SMALL_M = 2500;
/** the most the roads of two neighbouring places differ in height: this share of the shorter one's length */
export const STEP_GRADE = 0.04;
/** the furthest a belt's level lies above or below the level the journey comes to it at (m): what its first places can climb at STEP_GRADE */
export const BELT_CLIMB = 300;
/** the furthest a place's latitude is moved to keep its own warmth at the height the journey has it at (°C) */
export const RELEVEL_MOST = 2.5;

/** a belt's weather: what all its places share */
export interface BeltClimate {
  tSea: number;
  wet: number;
  cont: number;
  month: number;
  windward: number;
}

type Make = (r: Rng, c: BeltClimate) => Macro;

export interface BeltTheme {
  id: BeltId;
  zh: string;
  /** the move its places are said to come by (the landforms it goes to see: director.ts THEME; the roads' tests: roads.ts) */
  move: MoveId;
  /** what it is to the eye, for the contrast between two belts: under snow, dry, by the sea, green */
  kind: 'snow' | 'dry' | 'sea' | 'green';
  climate(r: Rng): BeltClimate;
  /** its great places (none: a quiet belt of lesser places only) */
  heroes: readonly Make[];
  /** its lesser places: three at the least, each another landform */
  minors: readonly Make[];
  /** the great forms that can stand in its country */
  wonders: readonly WonderId[];
  /** where a journey that begins in it begins: a mild place at its edge (absent: its own lesser places are mild) */
  doorstep?: Make;
}

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

/**
 * The great forms, each in its belt's own weather — its warmth, its season, its sky as they are (a belt is one
 * country: a pit in an autumn wood is in the autumn wood) — but for what the form cannot stand without: a salt pan
 * its dryness, a crater's lake and a karst's pits their rain.
 */
const WONDER: Readonly<Record<WonderId, Make>> = {
  salt_flat: (r, c) => ({ ...c, wet: Math.min(c.wet, 0.2), base: r.range(140, 520), relief: r.range(80, 220), context: 'basin', rock: 'salt', water: 'salt', disturb: 'none', landform: 'salt_flat' }),
  crater_lake: (r, c) => ({ ...c, wet: Math.max(c.wet, 0.36), base: r.range(380, 900), relief: r.range(360, 740), context: r.pick(['mountain', 'plateau'] as const), rock: r.pick(['basalt', 'rhyolite', 'cinder'] as const), water: 'lake', disturb: 'none', landform: 'crater_lake' }),
  sinkholes: (r, c) => ({ ...c, wet: Math.max(c.wet, 0.52), base: r.range(160, 700), relief: r.range(180, 420), context: r.pick(['hills', 'plateau'] as const), rock: 'limestone', water: 'none', disturb: 'none', landform: 'sinkholes' }),
};

/** the move a great form's place is said to come by (director.ts WONDER_MOVE, the other way round) */
export const WONDER_MOVE_OF: Readonly<Record<WonderId, MoveId>> = { salt_flat: 'saltpan', crater_lake: 'crater', sinkholes: 'tiankeng' };

/**
 * The belts there are, in the order a journey's first is drawn in (director.ts startOf: the same dice, so a seed
 * begins in the country it began in before).
 */
export const THEMES: readonly BeltTheme[] = [
  {
    id: 'alpine',
    zh: '雪山',
    move: 'glacial',
    kind: 'snow',
    climate: (r) => ({ tSea: r.range(-5.5, -1), wet: r.range(0.5, 0.8), cont: r.range(0.3, 0.55), month: r.pick([1, 2, 12] as const), windward: 0.3 }),
    heroes: [
      (r, c) => ({ ...c, tSea: Math.min(c.tSea, -2.5), cont: Math.min(c.cont, 0.42), base: r.range(680, 1000), relief: r.range(1050, 1450), context: 'mountain', rock: r.pick(['granite', 'till', 'schist'] as const), water: r.pick(['river', 'lake'] as const), disturb: 'none', landform: 'glacier' }),
      (r, c) => ({ ...c, base: r.range(480, 900), relief: r.range(820, 1250), context: 'mountain', rock: r.pick(['granite', 'schist', 'till'] as const), water: r.chance(0.4) ? 'lake' : 'none', disturb: 'none', landform: r.pick(['u_valley', 'horn_arete'] as const) }),
    ],
    minors: [
      (r, c) => ({ ...c, cont: Math.min(c.cont, 0.45), base: r.range(420, 760), relief: r.range(440, 680), context: 'valley', rock: r.pick(['till', 'granite', 'schist'] as const), water: 'lake', disturb: 'none', landform: 'moraine_lake' }),
      (r, c) => ({ ...c, base: r.range(380, 700), relief: r.range(320, 560), context: 'valley', rock: r.pick(['till', 'schist', 'granite'] as const), water: 'river', disturb: 'none', landform: 'braided_river' }),
      (r, c) => ({ ...c, base: r.range(420, 800), relief: r.range(480, 720), context: 'mountain', rock: r.pick(['granite', 'schist'] as const), water: 'none', disturb: 'none', landform: 'mountain_slopes' }),
    ],
    wonders: [],
    // (the valley below the snow: an autumn wood under peaks already white — the tunnel at its head leads into the winter)
    doorstep: (r, c) => ({ tSea: r.range(4.5, 6.5), wet: c.wet, cont: r.range(0.4, 0.6), month: 10, windward: 0.3, base: r.range(260, 400), relief: r.range(440, 680), context: 'valley', rock: r.pick(['granite', 'schist'] as const), water: 'river', disturb: 'none', landform: 'meander_valley' }),
  },
  {
    id: 'desert',
    zh: '沙海',
    move: 'dunes',
    kind: 'dry',
    climate: (r) => ({ tSea: r.range(20, 27), wet: r.range(0.05, 0.15), cont: r.range(0.65, 0.9), month: r.pick([3, 5, 8, 10] as const), windward: -0.5 }),
    heroes: [
      (r, c) => ({ ...c, base: r.range(160, 520), relief: r.range(150, 260), context: r.pick(['basin', 'plain'] as const), rock: r.pick(['quartz_sand', 'sandstone_red'] as const), water: 'none', disturb: 'none', landform: 'dune_star' }),
      (r, c) => ({ ...c, base: r.range(220, 580), relief: r.range(260, 480), context: r.pick(['plain', 'plateau', 'basin'] as const), rock: 'sandstone_red', water: 'none', disturb: 'none', landform: 'mesas_buttes' }),
    ],
    minors: [
      (r, c) => ({ ...c, base: r.range(140, 480), relief: r.range(50, 130), context: r.pick(['basin', 'plain'] as const), rock: r.pick(['quartz_sand', 'sandstone_red'] as const), water: 'none', disturb: 'none', landform: r.pick(['dune_barchan', 'dune_linear'] as const) }),
      (r, c) => ({ ...c, base: r.range(140, 420), relief: r.range(40, 110), context: 'basin', rock: 'quartz_sand', water: 'oasis', disturb: 'none', landform: 'dune_barchan' }),
      (r, c) => ({ ...c, wet: Math.min(c.wet, 0.12), base: r.range(160, 480), relief: r.range(60, 160), context: r.pick(['basin', 'plain'] as const), rock: r.pick(['shale', 'sandstone_pale'] as const), water: 'none', disturb: 'none', landform: 'yardang' }),
      (r, c) => ({ ...c, base: r.range(140, 420), relief: r.range(40, 120), context: 'basin', rock: 'gypsum', water: 'none', disturb: 'none', landform: 'gypsum_dunes' }),
    ],
    wonders: ['salt_flat'],
    // (the steppe at the desert's edge: grass thinning toward the sand)
    doorstep: (r, c) => ({ tSea: r.range(16, 20), wet: r.range(0.36, 0.44), cont: c.cont, month: r.pick([4, 5] as const), windward: -0.2, base: r.range(180, 420), relief: r.range(60, 150), context: r.pick(['plain', 'hills'] as const), rock: r.pick(['loess', 'sandstone_pale'] as const), water: 'none', disturb: 'none', landform: r.pick(['rolling_hills', 'cuestas'] as const) }),
  },
  {
    id: 'coast',
    zh: '海岸',
    move: 'coast',
    kind: 'sea',
    climate: (r) => ({ tSea: r.range(10, 25), wet: r.range(0.45, 0.82), cont: r.range(0.02, 0.12), month: r.pick([5, 6, 7, 9] as const), windward: 0.35 }),
    heroes: [
      (r, c) => ({ ...c, base: r.range(40, 115), relief: r.range(140, 320), context: 'coast', rock: r.pick(['limestone', 'sandstone_pale', 'basalt'] as const), water: 'coast', disturb: 'none', landform: 'sea_stacks' }),
      (r, c) => ({ ...c, base: r.range(40, 115), relief: r.range(140, 320), context: 'coast', rock: r.pick(['granite', 'limestone', 'basalt', 'sandstone_pale'] as const), water: 'coast', disturb: 'none', landform: 'sea_cliffs' }),
    ],
    minors: [
      (r, c) => ({ ...c, base: r.range(6, 22), relief: r.range(15, 70), context: 'coast', rock: c.tSea > 20 ? r.pick(['coral_sand', 'quartz_sand'] as const) : 'quartz_sand', water: 'coast', disturb: 'none', landform: 'beach_spit' }),
      (r, c) => ({ ...c, base: r.range(8, 30), relief: r.range(30, 110), context: 'coast', rock: 'quartz_sand', water: 'coast', disturb: 'none', landform: 'dune_coastal' }),
      (r, c) => ({ ...c, base: r.range(25, 70), relief: r.range(70, 130), context: 'coast', rock: r.pick(['granite', 'basalt'] as const), water: 'coast', disturb: 'none', landform: 'sea_cliffs' }),
    ],
    wonders: [],
  },
  {
    id: 'forest',
    zh: '林地',
    move: 'river',
    kind: 'green',
    climate: (r) => ({ tSea: r.range(9, 15), wet: r.range(0.68, 0.9), cont: r.range(0.35, 0.7), month: r.pick([4, 5, 6, 10, 10] as const), windward: 0.3 }),
    heroes: [(r, c) => ({ ...c, base: r.range(260, 700), relief: r.range(480, 920), context: 'valley', rock: r.pick(['granite', 'basalt', 'sandstone_red'] as const), water: 'river', windward: 0.6, disturb: 'none', landform: 'waterfall_gorge' })],
    minors: [
      (r, c) => ({ ...c, base: r.range(120, 420), relief: r.range(120, 300), context: r.pick(['valley', 'hills'] as const), rock: r.pick(['granite', 'limestone', 'loess'] as const), water: 'river', disturb: 'none', landform: 'meander_valley' }),
      (r, c) => ({ ...c, base: r.range(140, 460), relief: r.range(100, 260), context: 'hills', rock: r.pick(['limestone', 'loess'] as const), water: 'none', disturb: 'none', landform: 'rolling_hills' }),
      (r, c) => ({ ...c, base: r.range(160, 480), relief: r.range(120, 280), context: 'hills', rock: 'granite', water: 'none', disturb: 'none', landform: 'tors' }),
      (r, c) => ({ ...c, base: r.range(140, 440), relief: r.range(140, 320), context: r.pick(['hills', 'valley'] as const), rock: r.pick(['granite', 'limestone'] as const), water: 'lake', disturb: 'none', landform: 'rolling_hills' }),
    ],
    wonders: ['sinkholes', 'crater_lake'],
  },
  {
    id: 'canyon',
    zh: '红岩',
    move: 'plateau',
    kind: 'dry',
    climate: (r) => ({ tSea: r.range(14, 23), wet: r.range(0.14, 0.3), cont: r.range(0.65, 0.9), month: r.pick([4, 5, 9, 10] as const), windward: -0.4 }),
    heroes: [
      (r, c) => ({ ...c, base: r.range(380, 900), relief: r.range(320, 620), context: r.pick(['plateau', 'valley'] as const), rock: r.pick(['sandstone_red', 'sandstone_pale'] as const), water: r.chance(0.35) ? 'river' : 'none', disturb: 'none', landform: 'canyon' }),
      (r, c) => ({ ...c, base: r.range(380, 900), relief: r.range(280, 520), context: r.pick(['plateau', 'plain'] as const), rock: 'sandstone_red', water: 'none', disturb: 'none', landform: 'mesas_buttes' }),
    ],
    minors: [
      (r, c) => ({ ...c, base: r.range(350, 820), relief: r.range(120, 300), context: r.pick(['hills', 'basin', 'plateau'] as const), rock: r.pick(['shale', 'rhyolite'] as const), water: 'none', disturb: 'none', landform: 'badlands' }),
      (r, c) => ({ ...c, base: r.range(350, 820), relief: r.range(120, 320), context: r.pick(['plateau', 'valley', 'hills'] as const), rock: r.pick(['rhyolite', 'sandstone_pale', 'shale'] as const), water: 'none', disturb: 'none', landform: 'hoodoos' }),
      (r, c) => ({ ...c, base: r.range(380, 860), relief: r.range(60, 160), context: 'plateau', rock: r.pick(['sandstone_red', 'sandstone_pale'] as const), water: 'none', disturb: 'none', landform: 'plateau' }),
    ],
    wonders: ['salt_flat'],
    // (the red country's greener edge: open woods on its sandstone before the bare rock)
    doorstep: (r, c) => ({ tSea: r.range(14, 19), wet: r.range(0.38, 0.46), cont: c.cont, month: r.pick([4, 5] as const), windward: -0.2, base: r.range(350, 700), relief: r.range(80, 180), context: 'hills', rock: r.pick(['sandstone_red', 'sandstone_pale'] as const), water: 'none', disturb: 'none', landform: r.pick(['rolling_hills', 'cuestas'] as const) }),
  },
  {
    id: 'volcanic',
    zh: '火山',
    move: 'volcanic',
    kind: 'green',
    climate: (r) => ({ tSea: r.range(4, 18), wet: r.range(0.35, 0.68), cont: r.range(0.25, 0.65), month: r.pick([6, 7, 8, 9] as const), windward: 0 }),
    heroes: [(r, c) => ({ ...c, base: r.range(260, 900), relief: r.range(560, 1100), context: r.pick(['mountain', 'plateau'] as const), rock: r.pick(['basalt', 'rhyolite', 'cinder'] as const), water: 'none', disturb: r.chance(0.5) ? 'lava' : 'none', landform: 'stratovolcano' })],
    minors: [
      (r, c) => ({ ...c, base: r.range(220, 680), relief: r.range(60, 200), context: r.pick(['plain', 'plateau'] as const), rock: 'basalt', water: 'none', disturb: r.chance(0.5) ? 'lava' : 'none', landform: 'lava_field' }),
      (r, c) => ({ ...c, base: r.range(220, 680), relief: r.range(180, 420), context: r.pick(['plain', 'plateau'] as const), rock: r.pick(['cinder', 'basalt'] as const), water: r.chance(0.3) ? 'lake' : 'none', disturb: 'none', landform: 'cinder_cones' }),
      (r, c) => ({ ...c, base: r.range(260, 760), relief: r.range(120, 380), context: 'plateau', rock: r.pick(['rhyolite', 'basalt'] as const), water: r.chance(0.35) ? 'lake' : 'none', disturb: 'none', landform: 'geothermal' }),
    ],
    wonders: ['crater_lake'],
  },
  {
    id: 'karst',
    zh: '峰林',
    move: 'karst',
    kind: 'green',
    climate: (r) => ({ tSea: r.range(16, 24), wet: r.range(0.68, 0.92), cont: r.range(0.3, 0.55), month: r.pick([4, 5, 6, 9] as const), windward: 0.3 }),
    heroes: [
      (r, c) => ({ ...c, base: r.range(140, 420), relief: r.range(260, 520), context: r.pick(['valley', 'plain', 'hills'] as const), rock: 'limestone', water: r.chance(0.6) ? 'river' : 'none', disturb: 'none', landform: 'tower_karst' }),
      (r, c) => ({ ...c, base: r.range(260, 620), relief: r.range(420, 760), context: 'mountain', rock: r.pick(['limestone', 'sandstone_pale'] as const), water: 'none', disturb: 'none', landform: 'pillar_mountain' }),
    ],
    minors: [
      (r, c) => ({ ...c, base: r.range(160, 520), relief: r.range(200, 420), context: 'hills', rock: 'limestone', water: 'none', disturb: 'none', landform: 'cone_karst' }),
      (r, c) => ({ ...c, base: r.range(180, 560), relief: r.range(80, 220), context: r.pick(['plateau', 'hills'] as const), rock: 'limestone', water: 'none', disturb: 'none', landform: 'stone_forest' }),
      (r, c) => ({ ...c, base: r.range(140, 420), relief: r.range(120, 300), context: r.pick(['valley', 'plain'] as const), rock: 'limestone', water: 'river', disturb: 'none', landform: 'meander_valley' }),
    ],
    wonders: ['sinkholes'],
  },
  {
    id: 'wetland',
    zh: '湖沼',
    move: 'wetland',
    kind: 'green',
    climate: (r) => ({ tSea: r.range(10, 22), wet: r.range(0.72, 0.94), cont: r.range(0.2, 0.55), month: r.pick([5, 6, 7, 9] as const), windward: 0.1 }),
    heroes: [],
    minors: [
      (r, c) => ({ ...c, base: r.range(12, 160), relief: r.range(12, 60), context: 'plain', rock: r.pick(['peat', 'loess'] as const), water: 'wetland', disturb: 'none', landform: 'delta' }),
      (r, c) => ({ ...c, base: r.range(20, 200), relief: r.range(20, 75), context: 'plain', rock: r.pick(['loess', 'limestone'] as const), water: 'lake', disturb: 'none', landform: 'plain' }),
      (r, c) => ({ ...c, base: r.range(30, 220), relief: r.range(40, 120), context: r.pick(['plain', 'hills'] as const), rock: 'loess', water: 'river', disturb: 'none', landform: 'meander_valley' }),
    ],
    wonders: [],
  },
  {
    id: 'grassland',
    zh: '草原',
    move: 'latitude',
    kind: 'green',
    climate: (r) => ({ tSea: r.range(11, 22), wet: r.range(0.42, 0.65), cont: r.range(0.5, 0.8), month: r.pick([4, 5, 6, 7] as const), windward: 0 }),
    heroes: [],
    minors: [
      (r, c) => ({ ...c, base: r.range(120, 400), relief: r.range(60, 180), context: 'hills', rock: r.pick(['loess', 'limestone', 'granite'] as const), water: 'none', disturb: 'none', landform: 'rolling_hills' }),
      (r, c) => ({ ...c, base: r.range(140, 420), relief: r.range(80, 220), context: r.pick(['hills', 'plain'] as const), rock: r.pick(['limestone', 'sandstone_pale'] as const), water: 'none', disturb: 'none', landform: 'cuestas' }),
      (r, c) => ({ ...c, base: r.range(140, 420), relief: r.range(120, 300), context: r.pick(['plain', 'hills'] as const), rock: 'granite', water: 'none', disturb: 'none', landform: 'inselberg' }),
      (r, c) => ({ ...c, base: r.range(100, 360), relief: r.range(40, 85), context: 'plain', rock: 'loess', water: 'lake', disturb: 'none', landform: 'plain' }),
    ],
    wonders: ['crater_lake'],
  },
  {
    id: 'rainforest',
    zh: '雨林',
    move: 'wetter',
    kind: 'green',
    climate: (r) => ({ tSea: r.range(23, 27), wet: r.range(0.8, 0.96), cont: r.range(0.15, 0.4), month: r.pick([5, 6, 8, 9] as const), windward: 0.6 }),
    heroes: [
      (r, c) => ({ ...c, base: r.range(100, 420), relief: r.range(520, 900), context: r.pick(['hills', 'plain'] as const), rock: r.pick(['sandstone_red', 'sandstone_pale'] as const), water: r.chance(0.5) ? 'river' : 'none', disturb: 'none', landform: 'tepui' }),
      (r, c) => ({ ...c, base: r.range(160, 480), relief: r.range(480, 880), context: 'valley', rock: r.pick(['basalt', 'granite'] as const), water: 'river', disturb: 'none', landform: 'waterfall_gorge' }),
    ],
    minors: [
      (r, c) => ({ ...c, wet: Math.min(c.wet, 0.88), base: r.range(120, 440), relief: r.range(200, 420), context: 'hills', rock: 'sandstone_red', water: 'none', disturb: 'none', landform: 'danxia' }),
      (r, c) => ({ ...c, base: r.range(100, 400), relief: r.range(160, 360), context: r.pick(['valley', 'hills'] as const), rock: r.pick(['laterite', 'basalt'] as const), water: 'river', disturb: 'none', landform: 'meander_valley' }),
      (r, c) => ({ ...c, base: r.range(120, 440), relief: r.range(140, 320), context: 'hills', rock: 'laterite', water: 'none', disturb: 'none', landform: 'rolling_hills' }),
    ],
    wonders: ['sinkholes'],
  },
  {
    id: 'tundra',
    zh: '雪原',
    move: 'latitude',
    kind: 'snow',
    climate: (r) => ({ tSea: r.range(-11, -5.5), wet: r.range(0.32, 0.58), cont: r.range(0.18, 0.38), month: r.pick([1, 2, 11, 12] as const), windward: 0 }),
    heroes: [],
    minors: [
      (r, c) => ({ ...c, base: r.range(60, 300), relief: r.range(45, 140), context: r.pick(['plain', 'plateau'] as const), rock: r.pick(['till', 'granite'] as const), water: 'none', disturb: 'none', landform: 'patterned_ground' }),
      (r, c) => ({ ...c, base: r.range(60, 280), relief: r.range(45, 110), context: 'plain', rock: r.pick(['till', 'schist'] as const), water: r.chance(0.5) ? 'lake' : 'none', disturb: 'none', landform: 'pingo' }),
      (r, c) => ({ ...c, tSea: Math.max(c.tSea, -9.5), base: r.range(80, 300), relief: r.range(50, 115), context: r.pick(['plain', 'hills'] as const), rock: 'till', water: r.chance(0.4) ? 'lake' : 'none', disturb: 'none', landform: 'drumlins' }),
    ],
    wonders: [],
    // (the taiga's edge in its short autumn: the last larches gold, the snow a week away)
    doorstep: (r, c) => ({ tSea: r.range(0.5, 2.5), wet: c.wet, cont: r.range(0.4, 0.6), month: 9, windward: 0, base: r.range(80, 240), relief: r.range(60, 160), context: r.pick(['plain', 'hills'] as const), rock: r.pick(['till', 'granite'] as const), water: r.chance(0.5) ? 'lake' : 'none', disturb: 'none', landform: 'rolling_hills' }),
  },
];

export const THEME: Readonly<Record<BeltId, BeltTheme>> = Object.fromEntries(THEMES.map((t) => [t.id, t])) as Record<BeltId, BeltTheme>;

/** a place of a belt as it is designed (the journey lays it at the height it has come to: director.ts) */
export interface BeltPlace {
  macro: Macro;
  /** its belt's great place: five kilometres of road */
  big: boolean;
  wonder: WonderId | null;
  /** a gate stands at its start: the country changes there */
  gate: boolean;
}

export interface BeltPlan {
  index: number;
  theme: BeltTheme;
  wonder: WonderId | null;
  places: BeltPlace[];
}

/** is a place one a journey may begin in: no snow lying, no frost and no furnace in its month, not the desert's own country */
export function mildStart(m: Macro): boolean {
  if (snowAt(m, m.base, m.month)) return false;
  const t = monthWarmthAt(m, m.base, m.month);
  if (t < 6 || t > 30) return false;
  const e = lookOf(m).efg;
  return !(e.struct === 'desert' || e.struct === 'ice' || e.group === 'T5');
}

/** the belt a journey begins in: the dice of director.ts startOf (the same seed, the same country as before) */
export function startTheme(seed: number): BeltTheme {
  return THEMES[new Rng(hash2(seed | 0, 0xe0, 10)).int(THEMES.length)];
}

/** after how many belts without one a great form is due, and how many belts lie between two of the same */
const WONDER_EVERY = 2;
const WONDER_AGAIN_BELTS = 5;
/** how much more often a belt not yet met this round of the Earth is the next */
const FRESH = 8;

/** the belts of a journey, in order */
export class Belts {
  private readonly plans: BeltPlan[] = [];
  /** the belts met this round (every belt once before any twice, near enough) */
  private readonly round = new Set<BeltId>();
  private lastWonder = -1;
  private readonly wonderAt = new Map<WonderId, number>();

  constructor(readonly seed: number) {}

  belt(i: number): BeltPlan {
    while (this.plans.length <= i) this.plans.push(this.next());
    return this.plans[i];
  }

  private pickTheme(i: number, r: Rng, due: boolean): BeltTheme {
    if (i === 0) return startTheme(this.seed);
    const prev = this.plans[i - 1].theme;
    const before = this.plans[i - 2]?.theme ?? null;
    const recent = this.plans.slice(-4).map((p) => p.theme.id);
    const w = THEMES.map((t) => {
      if (t.id === prev.id) return 0;
      let x = 1;
      if (before && t.id === before.id) x *= 0.08;
      else if (recent.includes(t.id)) x *= 0.3;
      // (the contrast between two belts: never snow after snow, seldom dry after dry — two green belts are unlike enough)
      if (t.kind === prev.kind && t.kind !== 'green') x *= t.kind === 'snow' ? 0.02 : 0.12;
      if (!this.round.has(t.id)) x *= FRESH;
      if (due && t.wonders.some((k) => i - (this.wonderAt.get(k) ?? -99) >= WONDER_AGAIN_BELTS)) x *= 3;
      return x;
    });
    return THEMES[r.weighted(w)];
  }

  private next(): BeltPlan {
    const i = this.plans.length;
    const r = new Rng(hash2(this.seed | 0, i, 0xea));
    // (the first great form in the journey's second or third belt, then one every other belt)
    const due = i >= 1 && i - this.lastWonder >= WONDER_EVERY;
    const theme = this.pickTheme(i, r, due);
    if (this.round.size >= THEMES.length - 1) this.round.clear();
    this.round.add(theme.id);
    let wonder: WonderId | null = null;
    if (due) {
      // (the one longest unseen of those its country can hold)
      let age = WONDER_AGAIN_BELTS - 1;
      for (const k of theme.wonders) {
        const a = i - (this.wonderAt.get(k) ?? -99) + r.next() * 0.5;
        if (a > age) {
          age = a;
          wonder = k;
        }
      }
    }
    if (wonder) {
      this.lastWonder = i;
      this.wonderAt.set(wonder, i);
    }
    const c = theme.climate(r);
    const hero: Macro | null = wonder ? WONDER[wonder](r, c) : theme.heroes.length ? theme.heroes[r.int(theme.heroes.length)](r, c) : null;
    // its lesser places, in the dice's order: each another landform than its great place's and than each other's — and
    // its first another than the last place's of the belt before (two river valleys either side of a gate are one)
    const order = theme.minors.map((_, k) => k);
    for (let k = order.length - 1; k > 0; k--) {
      const j = r.int(k + 1);
      [order[k], order[j]] = [order[j], order[k]];
    }
    const before = this.plans[i - 1]?.places;
    const last = before ? before[before.length - 1].macro.landform : null;
    const used = new Set<string | null>(hero ? [hero.landform] : []);
    const drawn: Macro[] = [];
    for (const k of order) {
      const m = theme.minors[k](r, c);
      if (used.has(m.landform)) continue;
      used.add(m.landform);
      drawn.push(m);
    }
    // (the one like the last place's kept for the belt's end)
    drawn.sort((a, b) => (a.landform === last ? 1 : 0) - (b.landform === last ? 1 : 0));
    const minor = (k: number): Macro => drawn[k % drawn.length];
    const roll = r.next();
    const places: BeltPlace[] = [];
    const small = (m: Macro): BeltPlace => ({ macro: m, big: false, wonder: null, gate: false });
    if (hero) {
      const great: BeltPlace = { macro: hero, big: true, wonder, gate: false };
      // (led up to and followed; or led up to; or come upon at once and followed — a journey's first belt is always led up to)
      if (roll < 0.6 && drawn.length >= 2) places.push(small(minor(0)), great, small(minor(1)));
      else if (roll < 0.8 || i === 0) places.push(small(minor(0)), great);
      else places.push(great, small(minor(0)));
    } else if (roll < 0.7 && drawn.length >= 3) places.push(small(minor(0)), small(minor(1)), small(minor(2)));
    else places.push(small(minor(0)), small(minor(1)));
    if (i === 0) {
      // (where the journey begins: a mild place — the belt's own lesser place in a month it is mild in, or its doorstep,
      // the country at its edge, the belt itself beyond a gate)
      const first = places[0];
      if (theme.doorstep) {
        first.macro = theme.doorstep(r, c);
        places[1].gate = true;
      }
      for (let k = 0; k < 8 && !mildStart(first.macro); k++) {
        const m = first.macro;
        const t = monthWarmthAt(m, m.base, m.month);
        // (too cold: on toward the summer; too hot: toward the winter; too dry: the next valley over, a little greener)
        if (snowAt(m, m.base, m.month) || t < 6) first.macro = m.month === 7 ? { ...m, tSea: m.tSea + 2 } : { ...m, month: monthToward(m.month, 7, 1) };
        else if (t > 30) first.macro = m.month === 1 ? { ...m, tSea: m.tSea - 2 } : { ...m, month: monthToward(m.month, 1, 1) };
        else first.macro = { ...m, wet: Math.min(0.9, m.wet + 0.06) };
      }
    } else places[0].gate = true;
    return { index: i, theme, wonder, places };
  }
}
