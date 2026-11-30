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
