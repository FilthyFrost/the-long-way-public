/**
 * Pure layout constants and height/surface math for the starting workshop's yard (`YARD_PLOT`).
 * Separated from `src/game/modcar/garageOutdoors.ts` so `src/core/` and Web Workers can build
 * identical `World` instances without importing Three.js or DOM modules.
 */
import { fbm2 } from '../math/noise';
import { smoothstep } from '../math/util';
import type { Plot } from '../world/terrain';

/** where the world's road begins (s = 0, at the gate's drive, level with the yard; it runs on along +x) */
export const ROAD_START_X = 26;
export const YARD_SEED = 20261116;

/** the yard: the concrete apron before the door and the gravel drive out to the road */
export const APRON = { x0: 7.25, x1: 15.5, z0: -6.5, z1: 8.0 };
export const DRIVE = { x0: 15.0, x1: ROAD_START_X - 0.4, z0: -2.4, z1: 1.9 };
/** the building's footprint with its slab (the meadow stays below it) */
export const FOOT = { x0: -7.3, x1: 7.3, z0: -5.3, z1: 5.3 };
/** the plot the yard is of the world's land: the barn, the yard and the meadow round them (the fence and a little over) */
export const PLOT = { x0: -27, x1: ROAD_START_X, z0: -23, z1: 23 };
/** the strip of road-strip material over the yard: from the front of the garage to where the road begins */
export const STRIP = { x0: FOOT.x1 - 0.06, x1: ROAD_START_X, z0: -10, z1: 10.5 };

export function boxDist(x: number, z: number, b: { x0: number; x1: number; z0: number; z1: number }): number {
  const dx = Math.max(b.x0 - x, 0, x - b.x1);
  const dz = Math.max(b.z0 - z, 0, z - b.z1);
  return Math.hypot(dx, dz);
}

/** the same, negative inside the box (how far in from its nearest edge) */
export function boxSigned(x: number, z: number, b: { x0: number; x1: number; z0: number; z1: number }): number {
  const out = boxDist(x, z, b);
  return out > 0 ? out : -Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z);
}

/** how far (m) from where the road begins (for the paint: the verge's colours by the distance to a road) */
export function roadDist(x: number, z: number): number {
  return Math.hypot(Math.max(0, ROAD_START_X - x), z);
}

/** is (x, z) on the yard's plot (where the garage's own ground is what the wheels and the feet stand on) */
export function onPlot(x: number, z: number): boolean {
  return x >= PLOT.x0 && x <= PLOT.x1 && z >= PLOT.z0 && z <= PLOT.z1;
}

/**
 * The meadow's height at (x, z): a hand below the slab and the yard, rolling by a hand or two further out (and
 * level by the road's start, where the drive meets it).
 */
export function groundHeight(x: number, z: number): number {
  const yard = Math.min(boxDist(x, z, APRON), boxDist(x, z, DRIVE), boxDist(x, z, FOOT));
  return 0.55 * fbm2(x / 46, z / 46, YARD_SEED, 3) * smoothstep(4, 30, yard) * (1 - smoothstep(-14, -4, x - ROAD_START_X) * (1 - smoothstep(8, 16, Math.abs(z)))) - 0.08 - 0.1 * smoothstep(0.5, 6, yard);
}

/** how much of a yard point is the apron's concrete (−) or the drive's gravel (+), 0 = meadow */
export function yardLot(x: number, z: number): number {
  const ragged = 0.6 * fbm2(x / 3, z / 3, YARD_SEED + 31, 2);
  // (ragged at its edges, whole within them)
  const inApron = 1 - smoothstep(-0.3, 0.9, boxSigned(x, z, APRON) + ragged * 0.6);
  // the drive is two wheel tracks with grass up the middle (where the car's centre line runs, z = -0.25), gravel
  // all over where it meets the road (none of it ragged there: the road's edge is a straight one)
  const middle = (1 - smoothstep(0.25, 0.5, Math.abs(z + 0.25))) * (1 - smoothstep(ROAD_START_X - 4, ROAD_START_X - 2, x));
  const nearRoad = smoothstep(ROAD_START_X - 3, ROAD_START_X - 0.6, x);
  const inDrive = (1 - smoothstep(-0.5, 1.4, boxDist(x, z, DRIVE) + ragged * (1 - nearRoad))) * (1 - middle * smoothstep(15.8, 16.8, x));
  if (inApron >= inDrive) return -inApron;
  return inDrive;
}

/** the strip's surface: the yard level with the garage floor, the rest follows the meadow */
export function stripHeight(x: number, z: number): number {
  const lot = Math.abs(yardLot(x, z));
  return groundHeight(x, z) * (1 - lot);
}

/** what a wheel or a foot stands on at (x, z) on the plot: the slab, the yard, or the meadow */
export function visibleHeight(x: number, z: number): number {
  if (x >= FOOT.x0 && x <= FOOT.x1 && z >= FOOT.z0 && z <= FOOT.z1) return 0;
  if (x >= STRIP.x0 && x <= STRIP.x1 && z >= STRIP.z0 && z <= STRIP.z1) return stripHeight(x, z);
  return groundHeight(x, z);
}

/** the ground's kind at (x, z) on the plot: 0 concrete, 1 gravel, 3 grass (Surface ids of core/world/ground) */
export function surfaceKind(x: number, z: number): number {
  if (x >= FOOT.x0 && x <= FOOT.x1 && z >= FOOT.z0 && z <= FOOT.z1) return 0;
  const lot = yardLot(x, z);
  if (lot < -0.5) return 0;
  if (lot > 0.5) return 1;
  return 3;
}

/** 0 at the strip's edge (and outside it) … 1 a metre and a half in */
export function stripInside(x: number, z: number): number {
  const d = Math.min(x - STRIP.x0, STRIP.x1 - x, z - STRIP.z0, STRIP.z1 - z);
  return smoothstep(0.2, 1.5, d);
}

/**
 * The yard as a plot of the world's land (core/world WorldOptions.plots): the meadow's height, let down a little
 * under the yard's strip (its concrete and gravel are drawn over the land: nothing to fight with)
 */
export const YARD_PLOT: Plot = {
  ...PLOT,
  skirt: 26,
  spec: { kind: 'yard' },
  height: (x, z) => groundHeight(x, z) - 0.35 * stripInside(x, z),
};
