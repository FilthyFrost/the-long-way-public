/**
 * World v8 survival & progression piecewise distance curves (v8 Master Plan, FIX-1 & FIX-3).
 *
 * All curves map road distance `sM` (metres) -> factor/probability using piecewise-linear
 * interpolation over kilometres `[km, value]`, clamped at the endpoints.
 * Pure data and maths: no side effects, no circular imports.
 */

export type CurvePts = readonly (readonly [number, number])[];

/** Linear piecewise interpolation on a `[km, value]` curve at road distance `sM` (metres). */
export function v8Curve(pts: CurvePts, sM: number): number {
  const km = sM / 1000;
  if (km <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (km <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return y0 + ((km - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return pts[pts.length - 1][1];
}

/** Food scavenging keep probability (L2/L3/L4/L5): generous early, forces cooking/farming/fishing late. */
export const V8_FOOD_KEEP: CurvePts = [
  [0, 0.39],
  [12, 0.35],
  [30, 0.26],
  [50, 0.16],
  [75, 0.092],
  [105, 0.065],
  [140, 0.048],
  [190, 0.038],
  [300, 0.032],
];

/** Ready-to-eat share of food picks (single-pass; remainder converts to raw cooking ingredients). */
export const V8_READY_SHARE: CurvePts = [
  [0, 0.94],
  [12, 0.90],
  [30, 0.68],
  [50, 0.40],
  [75, 0.22],
  [105, 0.12],
  [140, 0.07],
  [190, 0.05],
  [300, 0.04],
];

/** Packaged drink & water bottle scavenging keep probability. */
export const V8_WATER_KEEP: CurvePts = [
  [0, 0.26],
  [12, 0.21],
  [30, 0.155],
  [50, 0.10],
  [75, 0.062],
  [105, 0.042],
  [140, 0.03],
  [190, 0.023],
  [300, 0.02],
];

/** Probability that large water vessels (`nd_water_can` 15 L, `nd_bucket` 10 L) are found filled rather than empty, and pump reserve scale. */
export const V8_VESSEL_FILL: CurvePts = [
  [0, 0.16],
  [12, 0.12],
  [30, 0.085],
  [50, 0.05],
  [75, 0.028],
  [105, 0.016],
  [140, 0.01],
  [190, 0.007],
  [300, 0.006],
];

/** Buried chest food/drink keep probability (L6). */
export const V8_CHEST_KEEP: CurvePts = [
  [0, 0.0],
  [75, 0.14],
  [140, 0.11],
  [190, 0.08],
  [300, 0.06],
];

/** Wild engine repair kit keep probability (forces Ch.5 crafting blueprint). */
export const V8_ENG_KIT_KEEP: CurvePts = [
  [0, 0.44],
  [30, 0.36],
  [75, 0.24],
  [105, 0.16],
  [140, 0.11],
  [190, 0.08],
  [300, 0.065],
];

/** Wild tyre repair kit keep probability (forces Ch.4 crafting blueprint). */
export const V8_TIRE_KIT_KEEP: CurvePts = [
  [0, 0.85],
  [30, 0.72],
  [75, 0.5],
  [105, 0.36],
  [140, 0.26],
  [190, 0.2],
  [300, 0.16],
];

/** Maximum tread rolled on wreck tyres by distance. */
export const V8_WRECK_TYRE_MAX_TREAD: CurvePts = [
  [0, 0.72],
  [50, 0.64],
  [105, 0.54],
  [140, 0.47],
  [190, 0.42],
  [300, 0.38],
];

/** Probability a wreck tyre is found flat by distance. */
export const V8_WRECK_TYRE_FLAT: CurvePts = [
  [0, 0.28],
  [50, 0.35],
  [105, 0.43],
  [140, 0.5],
  [190, 0.56],
  [300, 0.6],
];

/** Loose roadside tyre keep probability by distance. */
export const V8_LOOSE_TYRE_KEEP: CurvePts = [
  [0, 0.82],
  [50, 0.68],
  [105, 0.5],
  [140, 0.38],
  [190, 0.3],
  [300, 0.25],
];

/** v8 cold-box (fridge / coolbox) multiplier over base food/water keep (replacing v7's 2.22x). */
export const V8_COLD_MULT = 1.35;

/** v8 medicine attenuation multiplier (~70% reduction vs v7). */
export const V8_MED_KEEP = 0.3;

/** v8 buried chest repair-kit multiplier. */
export const V8_CHEST_KIT_MULT = 0.35;

// ==================================================================
// World v9 (Milestone 3 · 0 -> 150 km) calibrated survival curves (§3.1)
// All knots are [km, value] consumed identically by v8Curve(pts, sM).
// ==================================================================

/** v9 food scavenging keep probability. */
export const V9_FOOD_KEEP: CurvePts = [
  [0, 0.44],
  [14, 0.38],
  [24, 0.30],
  [35, 0.22],
  [50, 0.15],
  [60, 0.12],
  [90, 0.075],
  [125, 0.050],
  [150, 0.040],
];

/** v9 ready-to-eat ratio (remainder converts to raw cooking ingredients). */
export const V9_READY_RATIO: CurvePts = [
  [0, 0.95],
  [14, 0.88],
  [24, 0.68],
  [35, 0.45],
  [50, 0.28],
  [60, 0.20],
  [90, 0.10],
  [125, 0.06],
  [150, 0.05],
];
export const V9_READY_SHARE: CurvePts = V9_READY_RATIO;

/** v9 packaged drink & bottled water keep probability. */
export const V9_WATER_KEEP: CurvePts = [
  [0, 0.30],
  [14, 0.24],
  [24, 0.18],
  [35, 0.13],
  [50, 0.085],
  [60, 0.068],
  [90, 0.040],
  [125, 0.028],
  [150, 0.022],
];

/** v9 large water vessel (15 L can, 10 L bucket) initial fill probability. */
export const V9_VESSEL_FILL: CurvePts = [
  [0, 0.20],
  [14, 0.15],
  [24, 0.11],
  [35, 0.07],
  [50, 0.04],
  [60, 0.03],
  [90, 0.015],
  [125, 0.010],
  [150, 0.008],
];

/** v9 tyre repair kit keep probability. */
export const V9_TIRE_KIT_KEEP: CurvePts = [
  [0, 0.58],
  [14, 0.48],
  [24, 0.43],
  [35, 0.38],
  [50, 0.31],
  [60, 0.28],
  [90, 0.20],
  [125, 0.15],
  [150, 0.12],
];

/** v9 engine repair kit keep probability. */
export const V9_ENG_KIT_KEEP: CurvePts = [
  [0, 0.72],
  [14, 0.64],
  [24, 0.57],
  [35, 0.50],
  [50, 0.41],
  [60, 0.36],
  [90, 0.25],
  [125, 0.18],
  [150, 0.14],
];

/** v9 loose roadside tyre keep probability. */
export const V9_LOOSE_TYRE_KEEP: CurvePts = [
  [0, 0.78],
  [14, 0.70],
  [24, 0.62],
  [35, 0.54],
  [50, 0.46],
  [60, 0.42],
  [90, 0.34],
  [125, 0.28],
  [150, 0.25],
];

/** v9 wreck tyre flat probability by distance. */
export const V9_FLAT_RATE: CurvePts = [
  [0, 0.25],
  [14, 0.30],
  [24, 0.34],
  [35, 0.38],
  [50, 0.44],
  [60, 0.47],
  [90, 0.54],
  [125, 0.58],
  [150, 0.60],
];
export const V9_WRECK_TYRE_FLAT: CurvePts = V9_FLAT_RATE;

/** v9 maximum tread rolled on wreck tyres by distance. */
export const V9_WRECK_TREAD_MAX: CurvePts = [
  [0, 0.74],
  [14, 0.68],
  [24, 0.64],
  [35, 0.58],
  [50, 0.52],
  [60, 0.48],
  [90, 0.42],
  [125, 0.38],
  [150, 0.36],
];
export const V9_WRECK_TYRE_MAX_TREAD: CurvePts = V9_WRECK_TREAD_MAX;

/** v9 standard medicine keep probability (0 -> 50 -> 150 km). */
export const V9_MED_KEEP: CurvePts = [
  [0, 0.40],
  [50, 0.25],
  [150, 0.18],
];

/** v9 gas-station pump tank reserve decay (1.0x through 50 km, linearly decaying to 0.48x at 150 km). */
export const V9_FUEL_DECAY: CurvePts = [
  [0, 1.0],
  [50, 1.0],
  [150, 0.48],
];

/** v9 cold-box (fridge / coolbox) multiplier over base food/water keep. */
export const V9_COLD_MULT = 1.40;

// ==================================================================
// World v10 (Compact Pacing · 0 -> 60 km 3-hour arc + endless 60+ km)
// All knots are [km, value] consumed identically by v8Curve(pts, sM).
// ==================================================================

/** v10 food scavenging keep probability (0 -> 60 km 6-chapter arc + endless tail). */
export const V10_FOOD_KEEP: CurvePts = [
  [0, 0.44],
  [8, 0.36],
  [16, 0.28],
  [26, 0.20],
  [36, 0.14],
  [48, 0.10],
  [60, 0.08],
  [90, 0.055],
  [120, 0.045],
];

/** v10 ready-to-eat ratio (scissor-cross inflection at Ch.3 16-26 km; remainder converts to raw cooking ingredients). */
export const V10_READY_RATIO: CurvePts = [
  [0, 0.88],
  [8, 0.75],
  [16, 0.50],
  [26, 0.28],
  [36, 0.16],
  [48, 0.10],
  [60, 0.08],
  [90, 0.06],
  [120, 0.05],
];
export const V10_READY_SHARE: CurvePts = V10_READY_RATIO;

/** v10 packaged drink & bottled water keep probability. */
export const V10_WATER_KEEP: CurvePts = [
  [0, 0.30],
  [8, 0.24],
  [16, 0.17],
  [26, 0.11],
  [36, 0.07],
  [48, 0.045],
  [60, 0.035],
  [90, 0.028],
  [120, 0.024],
];

/** v10 large water vessel (15 L can, 10 L bucket) initial fill probability. */
export const V10_VESSEL_FILL: CurvePts = [
  [0, 0.20],
  [8, 0.15],
  [16, 0.10],
  [26, 0.06],
  [36, 0.035],
  [48, 0.022],
  [60, 0.015],
  [90, 0.010],
  [120, 0.008],
];

/** v10 buried chest food/drink keep probability (peaks at 35 km ahead of Ch.5 metal detector unlock). */
export const V10_CHEST_KEEP: CurvePts = [
  [0, 0.0],
  [35, 0.14],
  [60, 0.11],
  [90, 0.08],
  [120, 0.06],
];

/** v10 tyre repair kit keep probability (4-5 kits at 60% looting across 0-60 km; Ch.3 blueprint). */
export const V10_TIRE_KIT_KEEP: CurvePts = [
  [0, 0.42],
  [8, 0.36],
  [16, 0.28],
  [26, 0.22],
  [36, 0.18],
  [48, 0.15],
  [60, 0.12],
  [90, 0.10],
  [120, 0.09],
];

/** v10 engine repair kit keep probability (2-3 kits across 0-60 km; Ch.4 blueprint). */
export const V10_ENG_KIT_KEEP: CurvePts = [
  [0, 0.50],
  [8, 0.42],
  [16, 0.35],
  [26, 0.28],
  [36, 0.22],
  [48, 0.17],
  [60, 0.14],
  [90, 0.11],
  [120, 0.10],
];

/** v10 battery repair kit (`nd_bat_repair`) wild keep probability (Ch.3 blueprint). */
export const V10_BAT_REPAIR_KEEP: CurvePts = [
  [0, 0.45],
  [16, 0.36],
  [26, 0.26],
  [36, 0.20],
  [60, 0.14],
  [120, 0.10],
];

/** v10 loose roadside tyre keep probability. */
export const V10_LOOSE_TYRE_KEEP: CurvePts = [
  [0, 0.76],
  [8, 0.68],
  [16, 0.58],
  [26, 0.48],
  [36, 0.40],
  [48, 0.34],
  [60, 0.28],
  [90, 0.25],
  [120, 0.22],
];

/** v10 wreck tyre flat probability by distance. */
export const V10_FLAT_RATE: CurvePts = [
  [0, 0.25],
  [8, 0.30],
  [16, 0.35],
  [26, 0.42],
  [36, 0.48],
  [48, 0.54],
  [60, 0.58],
  [90, 0.60],
  [120, 0.62],
];
export const V10_WRECK_TYRE_FLAT: CurvePts = V10_FLAT_RATE;

/** v10 maximum tread rolled on wreck tyres by distance. */
export const V10_WRECK_TREAD_MAX: CurvePts = [
  [0, 0.74],
  [8, 0.68],
  [16, 0.62],
  [26, 0.54],
  [36, 0.48],
  [48, 0.42],
  [60, 0.38],
  [90, 0.36],
  [120, 0.34],
];
export const V10_WRECK_TYRE_MAX_TREAD: CurvePts = V10_WRECK_TREAD_MAX;

/** v10 standard medicine keep probability. */
export const V10_MED_KEEP: CurvePts = [
  [0, 0.40],
  [26, 0.28],
  [60, 0.20],
  [120, 0.16],
];

/** v10 unified gas-station underground petrol reserve decay (16-28 L @ 0-20 km -> 10-18 L @ 60 km). */
export const V10_FUEL_DECAY: CurvePts = [
  [0, 1.0],
  [20, 1.0],
  [60, 0.64],
  [120, 0.55],
];

/** v10 cold-box (fridge / coolbox) multiplier over base food/water keep. */
export const V10_COLD_MULT = 1.40;

/** v10 buried chest repair-kit multiplier. */
export const V10_CHEST_KIT_MULT = V8_CHEST_KIT_MULT;

export interface SurvivalCurves {
  readonly foodKeep: CurvePts;
  readonly readyShare: CurvePts;
  readonly waterKeep: CurvePts;
  readonly vesselFill: CurvePts;
  readonly chestKeep: CurvePts;
  readonly engKitKeep: CurvePts;
  readonly tireKitKeep: CurvePts;
  readonly batRepairKeep: CurvePts;
  readonly wreckTreadMax: CurvePts;
  readonly wreckFlatRate: CurvePts;
  readonly looseTyreKeep: CurvePts;
  readonly coldMult: number;
  readonly medKeep: (sM: number) => number;
  readonly fuelDecay: (sM: number) => number;
  readonly chestKitMult: number;
}

export const BUNDLE_V8: SurvivalCurves = Object.freeze({
  foodKeep: V8_FOOD_KEEP,
  readyShare: V8_READY_SHARE,
  waterKeep: V8_WATER_KEEP,
  vesselFill: V8_VESSEL_FILL,
  chestKeep: V8_CHEST_KEEP,
  engKitKeep: V8_ENG_KIT_KEEP,
  tireKitKeep: V8_TIRE_KIT_KEEP,
  batRepairKeep: V8_ENG_KIT_KEEP,
  wreckTreadMax: V8_WRECK_TYRE_MAX_TREAD,
  wreckFlatRate: V8_WRECK_TYRE_FLAT,
  looseTyreKeep: V8_LOOSE_TYRE_KEEP,
  coldMult: V8_COLD_MULT,
  medKeep: () => V8_MED_KEEP,
  fuelDecay: () => 1,
  chestKitMult: V8_CHEST_KIT_MULT,
});

export const BUNDLE_V9: SurvivalCurves = Object.freeze({
  foodKeep: V9_FOOD_KEEP,
  readyShare: V9_READY_RATIO,
  waterKeep: V9_WATER_KEEP,
  vesselFill: V9_VESSEL_FILL,
  chestKeep: V8_CHEST_KEEP,
  engKitKeep: V9_ENG_KIT_KEEP,
  tireKitKeep: V9_TIRE_KIT_KEEP,
  batRepairKeep: V9_ENG_KIT_KEEP,
  wreckTreadMax: V9_WRECK_TREAD_MAX,
  wreckFlatRate: V9_FLAT_RATE,
  looseTyreKeep: V9_LOOSE_TYRE_KEEP,
  coldMult: V9_COLD_MULT,
  medKeep: (sM: number) => v8Curve(V9_MED_KEEP, sM),
  fuelDecay: (sM: number) => v8Curve(V9_FUEL_DECAY, sM),
  chestKitMult: V8_CHEST_KIT_MULT,
});

export const BUNDLE_V10: SurvivalCurves = Object.freeze({
  foodKeep: V10_FOOD_KEEP,
  readyShare: V10_READY_RATIO,
  waterKeep: V10_WATER_KEEP,
  vesselFill: V10_VESSEL_FILL,
  chestKeep: V10_CHEST_KEEP,
  engKitKeep: V10_ENG_KIT_KEEP,
  tireKitKeep: V10_TIRE_KIT_KEEP,
  batRepairKeep: V10_BAT_REPAIR_KEEP,
  wreckTreadMax: V10_WRECK_TREAD_MAX,
  wreckFlatRate: V10_FLAT_RATE,
  looseTyreKeep: V10_LOOSE_TYRE_KEEP,
  coldMult: V10_COLD_MULT,
  medKeep: (sM: number) => v8Curve(V10_MED_KEEP, sM),
  fuelDecay: (sM: number) => v8Curve(V10_FUEL_DECAY, sM),
  chestKitMult: V10_CHEST_KIT_MULT,
});

/** Select the frozen v8, calibrated v9, or compact-pacing v10 survival curve bundle by world version. */
export function curvesFor(version: number): SurvivalCurves {
  return version >= 10 ? BUNDLE_V10 : version >= 9 ? BUNDLE_V9 : BUNDLE_V8;
}
