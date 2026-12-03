/**
 * Where the things one forages from the ground grow (docs/V3/nodes/W3-forage.md): one row per forage plant,
 * saying how common it is, which kind of spot it likes, and in which regions it grows. The rows are grown into
 * the regions' flora tables as rules (withForage), so the flora field answers "what grows here" for them as
 * for trees: there is no second generator.
 *
 * A spot is one of a handful of named niches (the wood's floor, its edge, a meadow, a bank, the shallows, the
 * strand …): bands of the ecotope's quantities. How common is a number of plants to the hectare where the spot
 * suits; things come in patches (groves), so a hectare that has a kind has several and the next has none.
 *
 * To make a kind grow somewhere else, add the region's id to its row (or give it a second row, where it
 * grows in another kind of spot there); to add a kind, add its plant to plants.ts and a row here.
 */
import type { Band, FloraRule, FloraTable } from './flora';
import { ROAD_FOODS, ROAD_LIFE, type RoadLife } from './data/ecoFauna';
import { routeProfileId } from './routeProfiles';
import { plantDef } from './plants';

const LAKE = 1;
const RIVER = 2;
const SEA = 4;
const FRESH = LAKE | RIVER;

/** the kinds of spot */
type Niche = Omit<FloraRule, 'plant' | 'perHa' | 'grove' | 'size'>;
const b = (lo: number, hi: number): Band => [lo, hi];
const N = {
  /** under closed wood, on damp ground */
  woodFloor: { canopy: b(0.5, 1), moisture: b(0.4, 0.95) },
  /** under wood on drier ground: pine woods */
  woodDry: { canopy: b(0.4, 1), moisture: b(0.12, 0.55) },
  /** where wood meets open ground */
  woodEdge: { canopy: b(0.15, 0.55) },
  /** open grass, neither dry nor wet */
  meadow: { canopy: b(0, 0.2), moisture: b(0.3, 0.8) },
  /** open wet ground */
  wetMeadow: { canopy: b(0, 0.35), moisture: b(0.7, 1) },
  /** open ground that is damp rather than wet: the hollows and shaded sides of the high country */
  dampOpen: { canopy: b(0, 0.35), moisture: b(0.5, 1) },
  /** open dry ground */
  dryOpen: { canopy: b(0, 0.2), moisture: b(0, 0.3) },
  /** by the road: verges and waste ground */
  verge: { road: b(8, 40), canopy: b(0, 0.4) },
  /** level open ground within reach of the road: old fields and gardens */
  field: { slope: b(0, 0.07), canopy: b(0, 0.15), road: b(8, 170) },
  /** the bank of fresh water */
  bank: { water: b(0, 10), waterKinds: FRESH },
  /** in the shallows of fresh water (the plant is one of the water) */
  shallows: { water: b(0, 2), waterKinds: FRESH },
  /** the sea's strand */
  strand: { water: b(0, 14), waterKinds: SEA, slope: b(0, 0.2) },
  /** rock by the sea */
  seaRock: { water: b(0, 10), waterKinds: SEA, slope: b(0.12, 2) },
} satisfies Record<string, Niche>;

/** plants to the hectare where the spot suits, by how common the kind is */
const PER_HA = { common: 7, uncommon: 3.2, rare: 1.1, legendary: 0.12 };

interface Row {
  /** the plant (plants.ts): `<kind>_plant` */
  readonly plant: string;
  readonly perHa: number;
  readonly niche: Niche;
  /** the size of its patches (m) */
  readonly grove: number;
  readonly regions: readonly string[];
}

const ROWS: Row[] = [];

function G(kind: string, common: keyof typeof PER_HA, niche: Niche, grove: number, regions: readonly string[], times = 1): void {
  ROWS.push({ plant: `${kind}_plant`, perHa: PER_HA[common] * times, niche, grove, regions });
}

// ---- mushrooms
G('porcini', 'common', N.woodDry, 60, ['forest']);
G('chanterelle', 'common', N.woodFloor, 50, ['forest', 'maple', 'plains']);
G('morel', 'uncommon', N.woodEdge, 60, ['plains', 'maple']);
G('pine_needle', 'common', N.woodDry, 40, ['alpine', 'forest'], 2);
G('fly_agaric', 'uncommon', N.woodDry, 60, ['forest']);

// ---- wild greens
G('dandelion', 'common', N.meadow, 50, ['plains', 'maple', 'flower_fields'], 1.5);
G('shepherds_purse', 'common', N.verge, 40, ['plains', 'terraces', 'karst_peaks']);
G('watercress', 'common', N.shallows, 40, ['lakes', 'wetland', 'forest', 'plains'], 6);
G('purslane', 'common', N.verge, 40, ['plains', 'desert']);
G('nettle', 'common', N.woodEdge, 50, ['forest', 'plains', 'maple']);
G('bamboo_shoot', 'common', { canopy: b(0.55, 1), moisture: b(0.45, 1) }, 40, ['bamboo_sea', 'karst_peaks'], 1.5);
// ---- roots
G('lotus_root', 'common', { ...N.field, ...N.shallows }, 50, ['terraces'], 6);
G('burdock', 'common', N.verge, 50, ['plains', 'forest', 'maple']);
G('potato', 'common', N.field, 40, ['plains']);
// ---- herbs and spices
G('coriander', 'common', N.field, 40, ['terraces', 'karst_peaks']);
G('mint', 'common', N.bank, 40, ['plains', 'forest', 'alpine'], 2);
G('chili', 'common', N.field, 40, ['terraces', 'karst_peaks']);
G('perilla', 'common', N.field, 40, ['terraces', 'bamboo_sea']);
// ---- flowers
G('chamomile', 'common', N.field, 50, ['plains']);


// ---- waterside and shore
G('kelp', 'common', N.seaRock, 40, ['lakes'], 5);
G('clam', 'common', N.strand, 40, ['lakes'], 6);
G('mussel', 'common', N.seaRock, 40, ['lakes'], 6);
G('crab', 'uncommon', N.strand, 50, ['lakes'], 4);
// ---- resources
G('clay', 'common', N.bank, 60, ['plains', 'lakes', 'red_canyon', 'karst_peaks', 'terraces', 'wetland']);
G('honeycomb', 'rare', N.woodEdge, 80, ['plains', 'flower_fields'], 2);

/** every row, for the tests and the developer's preview */
export const FORAGE_ROWS: readonly Row[] = ROWS;

/** Regional records supply the food identity; the corresponding rule supplies its host or microsite. */
const FOOD_PLANTS: Readonly<Record<string, FloraRule>> = {
  acorn: { plant: 'oak', perHa: 5, ...N.woodEdge },
  saguaro_fruit: { plant: 'saguaro', perHa: 9, ...N.dryOpen },
  pine_nut: { plant: 'pinyon', perHa: 8, relief: b(10, 180), moisture: b(0, 0.4) },
  cactus_fruit: { plant: 'prickly_pear', perHa: 12, ...N.dryOpen },
  wild_berry: { plant: 'berry_bush', perHa: 9, ...N.woodEdge },
  rose_hip: { plant: 'rose_bush', perHa: 5, ...N.woodEdge },
  walnut: { plant: 'walnut_tree', perHa: 3, ...N.woodEdge },
  porcini: { plant: 'porcini_plant', perHa: 3, ...N.woodFloor },
  morel: { plant: 'morel_plant', perHa: 3, ...N.woodEdge },
  bamboo_shoot: { plant: 'bamboo_shoot_plant', perHa: 6, canopy: b(0.55, 1), moisture: b(0.45, 1) },
  shepherds_purse: { plant: 'shepherds_purse_plant', perHa: 5, ...N.verge },
  kelp: { plant: 'kelp_plant', perHa: 4, ...N.seaRock },
};

// The legacy authored landscapes have additional documented native, naturalised or farm species.
// Geography alone cannot place a plant: these only retain existing rules (including their site constraints).
const LOCAL: Readonly<Record<string, readonly string[]>> = {
  plains: ['acorn', 'wild_apple', 'rose_hip', 'reed'],
  forest: ['resin', 'reed'],
  maple: ['acorn', 'wild_grape', 'persimmon', 'rose_hip', 'walnut'],
  flower_fields: ['rose_hip', 'reed'],
  alpine: ['resin'],
  red_canyon: ['fibre_grass', 'reed'],
  desert: ['agave_heart', 'fibre_grass', 'reed'],
  lakes: ['wild_berry', 'reed'],
  wetland: ['reed'],
  terraces: ['tea_leaf', 'bamboo_cane', 'reed'],
  karst_peaks: ['bamboo_cane', 'sichuan_pepper', 'reed'],
  bamboo_sea: ['bamboo_cane', 'reed'],
};

/**
 * Roadside shoulder & building-perimeter conspicuous forage band (7.5–22 m from road centre):
 * ensures players stopping at roadside houses, cabins, farms, camps, motels & stations spot lush
 * berry bushes, mushroom clusters, herbs and greens right outside the fence without hiking deep off-road.
 */
const ROADSIDE_BAND: Band = [7.5, 22];
/**
 * How many of the roadside band's forage plants there are against what there were (the play-test of 2026-12-03: "路边能
 * 采的东西太多" — 82 to 117 forage plants of 11 to 18 kinds within 140 m of five stops): two in five, which with the plants of the woods and fields beyond the band leaves about half. A plant's own yield and
 * the share of its kind that bears are as they were (plants.ts). The emergent Earth's places only — every place of a
 * journey of world version 4 on; the regions written by hand (the worlds before, the tests' fixtures) keep their band.
 */
export const ROADSIDE_SHARE = 0.4;

/** species allowed on dry open roadside shoulders without requiring deep canopy or water */
const ROADSIDE_GROUND_OK: ReadonlySet<string> = new Set([
  'dandelion_plant',
  'shepherds_purse_plant',
  'purslane_plant',
  'nettle_plant',
  'burdock_plant',
  'potato_plant',
  'coriander_plant',
  'mint_plant',
  'chili_plant',
  'perilla_plant',
  'chamomile_plant',
  'morel_plant',
  'porcini_plant',
  'chanterelle_plant',
  'fly_agaric_plant',
]);

const ROADSIDE_SHRUB_OK: ReadonlySet<string> = new Set(['berry_bush', 'rose_bush', 'prickly_pear', 'grape_vine']);

/** Map emergent Earth routeProfileId values onto their closest ecological forage region in LOCAL/ROWS. */
const EARTH_PROFILE_REGION: Readonly<Record<string, string>> = {
  'karst-river': 'karst_peaks',
  'south-china-paddy': 'terraces',
  fiordland: 'lakes',
  appalachian: 'forest',
  'shenandoah-farm': 'maple',
  redrock: 'red_canyon',
  sonoran: 'desert',
  'sierra-high': 'alpine',
  'eglinton-grass': 'plains',
  'blue-meadow': 'plains',
  'sierra-valley': 'plains',
};

/** Sea-only coastal forage rows (`waterKinds: SEA` guarantees zero inland spawn; active on every coastal chapter). */
const COASTAL_FORAGE_PLANTS: ReadonlySet<string> = new Set(['kelp_plant', 'clam_plant', 'mussel_plant', 'crab_plant']);

export function withForage(region: string, table: FloraTable, kin?: string): FloraTable {
  const profileId = routeProfileId(region);
  // Emergent Earth regions (5 km+, table.earth === true) resolve their forage suite from their aliased
  // ecological template / kin + live climate (eco.wood, eco.moist, cover.bare) while preserving all native trees/shrubs/brush.
  if (table.earth) {
    // Pure ice or salt pans remain barren
    if (table.cover.bare >= 0.95) return table;
    const matchRegion =
      LOCAL[profileId]
        ? profileId
        : EARTH_PROFILE_REGION[profileId]
          ? EARTH_PROFILE_REGION[profileId]
          : kin && LOCAL[kin]
            ? kin
            : 'plains';
    const arid = table.cover.bare >= 0.55 || table.eco.moist < 0.22;
    const wooded = table.eco.wood >= 0.14;
    const moist = table.eco.moist >= 0.32;

    const shrubs: FloraRule[] = [...table.shrubs];
    const ground: FloraRule[] = [...table.ground];
    const hasShrubAny = (p: string): boolean => shrubs.some((r) => r.plant === p);
    const hasShrub = (p: string): boolean => shrubs.some((r) => r.plant === p && !!r.road);
    const hasGroundAny = (p: string): boolean => ground.some((r) => r.plant === p);
    const hasGround = (p: string): boolean => ground.some((r) => r.plant === p && !!r.road);

    // 1. Native biome ground rows (forest floor, meadow, stream banks, karst/terrace specialties)
    const matched = ROWS.filter((row) => row.regions.includes(matchRegion));
    for (const row of matched) {
      ground.push({ plant: row.plant, perHa: row.perHa, grove: row.grove, ...row.niche });
    }
    // 1b. Sea-shore rows (`kelp`, `clam`, `mussel`, `crab`): strictly gated on `waterKinds: SEA`,
    //     so they appear naturally on every coastal Earth chapter and nowhere inland.
    for (const row of ROWS) {
      if (COASTAL_FORAGE_PLANTS.has(row.plant) && !hasGroundAny(row.plant)) {
        ground.push({ plant: row.plant, perHa: row.perHa, grove: row.grove, ...row.niche });
      }
    }
    // 1c. Regional arid forage shrub (`fibre_tuft`) — note: trees stay strictly in `earth/flora.ts`
    //     so `floraTableOf(id).trees` always equals `FLORA[id].trees` (e2_earth_land invariant).
    if ((arid || matchRegion === 'desert' || matchRegion === 'red_canyon') && !hasShrubAny('fibre_tuft')) {
      shrubs.push({ plant: 'fibre_tuft', perHa: 14, ...N.dryOpen, grove: 45 });
    }

    // 2. Climate-appropriate conspicuous roadside & building-perimeter clusters (7.5–22 m from road)
    if (arid) {
      if (!hasShrub('prickly_pear')) shrubs.push({ plant: 'prickly_pear', perHa: 24 * ROADSIDE_SHARE, road: ROADSIDE_BAND, slope: b(0, 0.45) });
      for (const [plant, perHa] of [
        ['purslane_plant', 22],
        ['dandelion_plant', 16],
        ['shepherds_purse_plant', 14],
        ['chamomile_plant', 14],
        ['burdock_plant', 10],
      ] as const) {
        if (!hasGround(plant)) ground.push({ plant, perHa: perHa * ROADSIDE_SHARE, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 36 });
      }
    } else {
      if (!hasShrub('berry_bush')) shrubs.push({ plant: 'berry_bush', perHa: 30 * ROADSIDE_SHARE, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 45 });
      if (!hasShrub('rose_bush')) shrubs.push({ plant: 'rose_bush', perHa: 16 * ROADSIDE_SHARE, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 50 });
      const vergeGreens: readonly [string, number][] = [
        ['dandelion_plant', 20],
        ['shepherds_purse_plant', 16],
        ['chamomile_plant', 16],
        ['mint_plant', moist ? 20 : 12],
        ['burdock_plant', 12],
        ['morel_plant', 12],
        ['chili_plant', 10],
        ['coriander_plant', 12],
      ];
      for (const [plant, perHa] of vergeGreens) {
        if (!hasGround(plant)) ground.push({ plant, perHa: perHa * ROADSIDE_SHARE, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 36 });
      }
      if (wooded || moist) {
        for (const [plant, perHa] of [
          ['porcini_plant', 20],
          ['chanterelle_plant', 22],
          ['fly_agaric_plant', 10],
          ['nettle_plant', 12],
        ] as const) {
          if (!hasGround(plant)) ground.push({ plant, perHa: perHa * ROADSIDE_SHARE, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 36 });
        }
      }
    }
    return { ...table, shrubs, ground };
  }

  const profile: RoadLife | undefined = (ROAD_LIFE as Readonly<Partial<Record<string, RoadLife>>>)[profileId];
  const allowed = new Set(LOCAL[region]);
  const extra: FloraRule[] = [];
  for (const food of profile?.foods ?? []) {
    const id = ROAD_FOODS[food].forageId;
    if (id === null) continue;
    allowed.add(id);
    const rule = FOOD_PLANTS[id];
    if (rule) extra.push(rule);
  }
  if (profile) {
    if (profile.crops.includes('appleNo') || profile.crops.includes('appleAlp')) extra.push({ plant: 'apple_tree', perHa: 6, ...N.field });
    if (profile.crops.includes('potatoNo')) extra.push({ plant: 'potato_plant', perHa: 9, ...N.field });
    if (profile.crops.some(crop => crop === 'riceH' || crop === 'riceI' || crop === 'riceG')) {
      allowed.add('wild_rice'); // Inventory id predates the cultivated-rice correction.
      extra.push({ plant: 'rice_stand', perHa: 220, ...N.field, moisture: b(0.5, 1), water: b(0, 2), waterKinds: FRESH });
    }
  }

  const additions = ROWS.filter(row => row.regions.includes(region)).map(row => ({
    plant: row.plant, perHa: row.perHa, grove: row.grove, ...row.niche,
  }));
  for (const rule of additions) allowed.add(plantDef(rule.plant).bears!.forage);
  additions.sort((a, b) => a.perHa - b.perHa);
  function layer(base: readonly FloraRule[], name: 'tree' | 'shrub' | 'ground'): FloraRule[] {
    const rules = base.filter(rule => {
      const item = plantDef(rule.plant).bears?.forage;
      return !item || allowed.has(item);
    });
    for (const rule of extra) {
      if (plantDef(rule.plant).layer === name && !rules.some(r => r.plant === rule.plant)) rules.push(rule);
    }
    // Add conspicuous roadside shoulder (7.5–22 m) clusters strictly from species already belonging to this region
    const roadsideExtra: FloraRule[] = [];
    const seen = new Set<string>();
    for (const rule of rules) {
      if (seen.has(rule.plant)) continue;
      if (name === 'shrub' && ROADSIDE_SHRUB_OK.has(rule.plant)) {
        seen.add(rule.plant);
        roadsideExtra.push({ plant: rule.plant, perHa: 10, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 45 });
      } else if (name === 'ground' && ROADSIDE_GROUND_OK.has(rule.plant)) {
        seen.add(rule.plant);
        roadsideExtra.push({ plant: rule.plant, perHa: 6, road: ROADSIDE_BAND, slope: b(0, 0.45), grove: 36 });
      }
    }
    return roadsideExtra.length ? [...rules, ...roadsideExtra] : rules;
  }
  return { ...table, trees: layer(table.trees, 'tree'), shrubs: layer(table.shrubs, 'shrub'),
    ground: layer([...additions, ...table.ground], 'ground') };
}
/** the regions a forage plant's rows name (empty: no row; a plant may have a row for each kind of spot it grows in) */
export function forageRegionsOf(plant: string): readonly string[] {
  return [...new Set(ROWS.filter((r) => r.plant === plant).flatMap((r) => r.regions))];
}
