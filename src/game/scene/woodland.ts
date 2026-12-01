/**
 * Pure Three-free woodland density & flora-kin lookup shared by worldBuildCore (main thread & Web Workers)
 * and palette.ts.
 */
import { fbm2 } from '../../core/math/noise';
import { smoothstep } from '../../core/math/util';
import { BIOMES } from '../../core/world/biomes';

/** the ids the plants and the woods have rules of their own for (`woodland` below, worldBuild.ts buildScatter and its canopy) */
const FLORA_IDS: readonly string[] = ['plains', 'desert', 'alpine', 'forest', 'lakes', 'maple'];
const floraIds: string[] = [];
const floraFor: string[] = [];

/**
 * Whose plants and woods a region has, as an id: its own where the rules know it, else its kin's. (A region
 * added since the first six grows its kin's plants until the flora field of the next node places plants by
 * region.) Kept by registry index, and looked up again when another region stands at that index (tests put
 * regions in and take them out).
 */
export function floraOf(biome: number): string {
  const b = BIOMES[biome] ?? BIOMES[0];
  if (floraFor[biome] !== b.id) {
    floraFor[biome] = b.id;
    floraIds[biome] = FLORA_IDS.includes(b.id) ? b.id : b.kin;
  }
  return floraIds[biome];
}

/** How wooded the land is at (x, z), 0…1. Shared by ground tint and tree placement. */
export function woodland(biome: number, seed: number, x: number, z: number, ad: number, relief: number, withBelt = true): number {
  const id = floraOf(biome);
  if (ad < 11) return 0;
  const edge = smoothstep(14, 40, ad + 14 * fbm2(x / 90, z / 90, seed + 509, 2));
  // a forest belt along the valley sides, beyond where single trees are modelled (STYLE.md §5):
  // from the road it reads as the dark band of woods across the distance
  const belt = withBelt ? smoothstep(450, 750, ad) : 0;
  if (id === 'plains') {
    const n = fbm2(x / 380, z / 380, seed + 501, 3);
    return smoothstep(0.08 - 0.3 * belt, 0.36 - 0.24 * belt, n) * edge;
  }
  if (id === 'alpine') {
    const n = fbm2(x / 300, z / 300, seed + 502, 3);
    // conifers thin out towards the tree line
    return smoothstep(-0.2 - 0.25 * belt, 0.2 - 0.15 * belt, n) * edge * (1 - smoothstep(110, 210, relief));
  }
  if (id === 'forest') {
    // wood nearly everywhere and right up to the road; a glade now and then
    const n = fbm2(x / 420, z / 420, seed + 504, 2);
    return smoothstep(-0.62, -0.3, n) * smoothstep(8, 24, ad + 8 * fbm2(x / 60, z / 60, seed + 510, 2));
  }
  if (id === 'lakes') {
    // open country: copses and shelter belts, the rest meadow down to the water
    const n = fbm2(x / 380, z / 380, seed + 505, 3);
    return smoothstep(0.16 - 0.3 * belt, 0.44 - 0.24 * belt, n) * edge;
  }
  if (id === 'maple') {
    // the hills are wooded more often than not
    const n = fbm2(x / 340, z / 340, seed + 506, 3);
    return smoothstep(-0.06 - 0.3 * belt, 0.22 - 0.24 * belt, n) * edge;
  }
  const n = fbm2(x / 210, z / 210, seed + 503, 2);
  return smoothstep(0.32, 0.5, n) * 0.25 * edge;
}
