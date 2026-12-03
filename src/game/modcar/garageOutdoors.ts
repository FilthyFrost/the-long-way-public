/**
 * The starting workshop's yard (docs/MODCAR.md §9, §17): the concrete apron before the door, the gravel drive out
 * through the gate to where the road begins, the meadow round the barn with its grass and flowers, the old tree
 * behind it and the bushes, the fence round it all. The country beyond is the world's own (the road begins at the
 * gate: core/world WorldOptions.start, deadEnd), which takes this yard as a plot of its land (`YARD_PLOT`): within
 * it the land lies as the yard's height field has it, a hand below the slab and the yard, rolling a little out in
 * the meadow; outside the plot the world's land takes over.
 *
 * World frame as the garage's: x towards the gate and the road (it runs on along +x from ROAD_START_X), y up, z right.
 */
import * as THREE from 'three';
import { fbm2 } from '../../core/math/noise';
import { smoothstep } from '../../core/math/util';
import { BIOMES, regionById, type RegionDef } from '../../core/world/biomes';
import {
  APRON,
  DRIVE,
  FOOT,
  PLOT,
  ROAD_START_X,
  STRIP,
  YARD_PLOT,
  YARD_SEED as SEED,
  boxDist,
  boxSigned,
  groundHeight,
  onPlot,
  roadDist,
  stripHeight,
  stripInside,
  surfaceKind,
  visibleHeight,
  yardLot,
} from '../../core/modcar/yardLayout';
import { roadStripMaterial } from '../render/terrainMaterials';
import { flowerMaterial, foliageMaterial, grassMaterial, surfaceMaterial } from '../render/materials';
import { castShadows } from '../render/shadow';
import { coverUniforms, paletteUniforms } from '../render/style';
import { PaintBuilder } from '../scene/paintBuilder';
import { buildPlants } from '../scene/vegetation';
import { GRASS_FADE, GRASS_KEEP_FAR, buildFlower, buildGrassTuft } from '../scene/worldBuild';

export { ROAD_START_X, APRON, DRIVE, PLOT, onPlot, groundHeight, YARD_PLOT, roadDist, visibleHeight, surfaceKind };

/** Outdoor starter-garage yard dressing archetypes matching any 0 km random starting biome (E5). */
export type YardBiomeKind =
  | 'snow'
  | 'desert'
  | 'red_canyon'
  | 'volcanic'
  | 'coast'
  | 'wetland'
  | 'forest'
  | 'autumn'
  | 'grassland';

const YARD_BIOME_SET = new Set<YardBiomeKind>([
  'snow',
  'desert',
  'red_canyon',
  'volcanic',
  'coast',
  'wetland',
  'forest',
  'autumn',
  'grassland',
]);

export interface Outdoors {
  readonly root: THREE.Group;
  /** Currently active outdoor yard biome archetype (auto-synced to 0 km biome unless explicitly pinned). */
  readonly biome: YardBiomeKind;
  /** Explicitly switch the outdoor yard dressing to match `biome` (biome id, `RegionDef`, or `YardBiomeKind`). */
  setBiome(biome: string | RegionDef | YardBiomeKind): void;
  /** Inspect palette slot 0 (or notified 0 km region) and rebuild yard dressing if the biome changed. */
  syncBiome(): boolean;
  dispose(): void;
}

interface YardProfile {
  readonly kind: YardBiomeKind;
  /** Grass tuft probability multiplier (0..1) and height scale */
  readonly grassKeep: number;
  readonly grassScale: number;
  /** Wildflower spawn probability inside drifts (0 = none) */
  readonly flowerChance: number;
  /** Foliage material flags */
  readonly snowCap: number;
  readonly evergreen: boolean;
  readonly sway: number;
  /** Fence timber colour and snow cap */
  readonly fenceColor: number;
  readonly fenceSnowCap: number;
  /** Tree placements around the barn & yard perimeter (never blocking drive/apron) */
  readonly trees: readonly { kind: string; x: number; z: number; s: number }[];
  /** Back/side bush/scrub count and plant key */
  readonly shrubKind: string;
  readonly shrubCount: number;
  readonly shrubScale: readonly [number, number];
}

const YARD_PROFILES: Record<YardBiomeKind, YardProfile> = {
  snow: {
    kind: 'snow',
    grassKeep: 0.18,
    grassScale: 0.62,
    flowerChance: 0,
    snowCap: 0.85,
    evergreen: true,
    sway: 0.75,
    fenceColor: 0x6b5848,
    fenceSnowCap: 0.85,
    trees: [
      { kind: 'conifer2', x: -14.5, z: 8.8, s: 1.45 },
      { kind: 'conifer', x: -16.2, z: -7.2, s: 1.25 },
      { kind: 'conifer2', x: 5.2, z: 16.8, s: 1.3 },
      { kind: 'conifer', x: -4.4, z: 17.4, s: 1.1 },
      { kind: 'conifer', x: -11.5, z: -16.8, s: 1.15 },
    ],
    shrubKind: 'bush',
    shrubCount: 8,
    shrubScale: [0.65, 1.0],
  },
  desert: {
    kind: 'desert',
    grassKeep: 0.22,
    grassScale: 0.68,
    flowerChance: 0,
    snowCap: 0,
    evergreen: false,
    sway: 0.45,
    fenceColor: 0xa99274,
    fenceSnowCap: 0,
    trees: [
      { kind: 'cactus', x: -13.8, z: 8.5, s: 1.35 },
      { kind: 'cactus', x: -16.0, z: -7.4, s: 1.15 },
      { kind: 'cactus', x: 6.2, z: 16.5, s: 1.25 },
      { kind: 'cactus', x: -4.2, z: 17.5, s: 0.95 },
      { kind: 'cactus', x: 8.5, z: -16.5, s: 1.1 },
    ],
    shrubKind: 'bush',
    shrubCount: 9,
    shrubScale: [0.55, 0.95],
  },
  red_canyon: {
    kind: 'red_canyon',
    grassKeep: 0.16,
    grassScale: 0.62,
    flowerChance: 0,
    snowCap: 0,
    evergreen: false,
    sway: 0.4,
    fenceColor: 0x8e6b54,
    fenceSnowCap: 0,
    trees: [
      { kind: 'cactus', x: -14.2, z: 8.8, s: 1.25 },
      { kind: 'cactus', x: -15.8, z: -8.0, s: 1.05 },
      { kind: 'cactus', x: 5.6, z: 16.8, s: 1.15 },
      { kind: 'cactus', x: -6.5, z: -16.8, s: 1.0 },
    ],
    shrubKind: 'bush',
    shrubCount: 7,
    shrubScale: [0.5, 0.85],
  },
  volcanic: {
    kind: 'volcanic',
    grassKeep: 0.08,
    grassScale: 0.55,
    flowerChance: 0,
    snowCap: 0,
    evergreen: false,
    sway: 0.35,
    fenceColor: 0x4e4844,
    fenceSnowCap: 0,
    trees: [
      { kind: 'bush', x: -14.8, z: 9.2, s: 0.85 },
      { kind: 'bush', x: -16.2, z: -7.5, s: 0.75 },
    ],
    shrubKind: 'bush',
    shrubCount: 4,
    shrubScale: [0.45, 0.75],
  },
  coast: {
    kind: 'coast',
    grassKeep: 0.52,
    grassScale: 0.88,
    flowerChance: 0.025,
    snowCap: 0,
    evergreen: true,
    sway: 1.15,
    fenceColor: 0x9a968e,
    fenceSnowCap: 0,
    trees: [
      { kind: 'conifer', x: -14.2, z: 8.8, s: 1.25 },
      { kind: 'broadleaf', x: -16.0, z: -7.2, s: 1.05 },
      { kind: 'conifer', x: 5.5, z: 16.8, s: 1.15 },
    ],
    shrubKind: 'bush',
    shrubCount: 15,
    shrubScale: [0.7, 1.15],
  },
  wetland: {
    kind: 'wetland',
    grassKeep: 1.0,
    grassScale: 1.25,
    flowerChance: 0.04,
    snowCap: 0,
    evergreen: false,
    sway: 1.05,
    fenceColor: 0x6c6550,
    fenceSnowCap: 0,
    trees: [
      { kind: 'broadleaf3', x: -14.2, z: 8.6, s: 1.45 },
      { kind: 'broadleaf2', x: -16.0, z: -7.0, s: 1.25 },
      { kind: 'broadleaf', x: 5.0, z: 16.8, s: 1.2 },
      { kind: 'broadleaf2', x: -4.5, z: 17.2, s: 1.1 },
    ],
    shrubKind: 'bush',
    shrubCount: 22,
    shrubScale: [0.85, 1.45],
  },
  forest: {
    kind: 'forest',
    grassKeep: 0.85,
    grassScale: 0.98,
    flowerChance: 0.03,
    snowCap: 0,
    evergreen: true,
    sway: 0.95,
    fenceColor: 0x7a5e44,
    fenceSnowCap: 0,
    trees: [
      { kind: 'conifer2', x: -14.0, z: 8.5, s: 1.55 },
      { kind: 'broadleaf3', x: -16.2, z: -7.0, s: 1.35 },
      { kind: 'conifer', x: 5.0, z: 16.6, s: 1.35 },
      { kind: 'broadleaf2', x: -4.2, z: 17.0, s: 1.2 },
      { kind: 'conifer2', x: -11.0, z: -16.5, s: 1.3 },
      { kind: 'conifer', x: 7.5, z: -16.8, s: 1.2 },
    ],
    shrubKind: 'bush',
    shrubCount: 22,
    shrubScale: [0.85, 1.45],
  },
  autumn: {
    kind: 'autumn',
    grassKeep: 0.78,
    grassScale: 0.95,
    flowerChance: 0.035,
    snowCap: 0,
    evergreen: false,
    sway: 1.0,
    fenceColor: 0x826045,
    fenceSnowCap: 0,
    trees: [
      { kind: 'broadleaf3', x: -14.0, z: 8.5, s: 1.58 },
      { kind: 'broadleaf', x: -16.0, z: -7.0, s: 1.24 },
      { kind: 'broadleaf2', x: 5.0, z: 16.5, s: 1.3 },
      { kind: 'broadleaf3', x: -4.0, z: 17.0, s: 1.15 },
      { kind: 'broadleaf', x: -9.5, z: -16.5, s: 1.15 },
    ],
    shrubKind: 'bush',
    shrubCount: 18,
    shrubScale: [0.8, 1.35],
  },
  grassland: {
    kind: 'grassland',
    grassKeep: 1.0,
    grassScale: 1.0,
    flowerChance: 0.06,
    snowCap: 0,
    evergreen: false,
    sway: 1.0,
    fenceColor: 0x8a6a4c,
    fenceSnowCap: 0,
    trees: [
      { kind: 'broadleaf3', x: -14.0, z: 8.5, s: 1.55 },
      { kind: 'broadleaf', x: -16.0, z: -7.0, s: 1.2 },
      { kind: 'broadleaf2', x: 5.0, z: 16.5, s: 1.25 },
      { kind: 'broadleaf', x: -4.0, z: 17.0, s: 1.05 },
    ],
    shrubKind: 'bush',
    shrubCount: 18,
    shrubScale: [0.8, 1.4],
  },
};

/** Classify any biome id, `RegionDef`, or `YardBiomeKind` into one of the 9 starter-yard dressing archetypes (E5). */
export function classifyYardBiome(input?: string | RegionDef | YardBiomeKind | null): YardBiomeKind {
  if (!input) return 'grassland';
  if (typeof input === 'string') {
    const low = input.toLowerCase();
    if (YARD_BIOME_SET.has(low as YardBiomeKind)) return low as YardBiomeKind;
    if (/volcan|lava|basalt|caldera|ash|obsidian|cinder/.test(low)) return 'volcanic';
    if (/snow|alpine|glacier|tundra|ice|arctic|frozen|taiga_snow|frost/.test(low)) return 'snow';
    if (/red_canyon|canyon|badland|mesa|redrock|butte/.test(low)) return 'red_canyon';
    if (/desert|dune|arid|sahara|sonoran|steppe_dry|salt|pan/.test(low)) return 'desert';
    if (/wetland|marsh|swamp|bog|fen|reed|bayou/.test(low)) return 'wetland';
    if (/coast|beach|shore|lakes|sea|fjord|cliff|island/.test(low)) return 'coast';
    if (/maple|autumn|fall|birch_gold/.test(low)) return 'autumn';
    if (/forest|bamboo|karst|wood|pine|taiga|rainforest|jungle/.test(low)) return 'forest';
    // Look up registered region definition if it's a known biome id
    const found = BIOMES.find((b) => b.id === input) ?? (input !== 'plains' ? regionById(input) : undefined);
    if (found && found.id === input) return classifyYardBiome(found);
    return 'grassland';
  }
  const r = input;
  const idLow = (r.id ?? '').toLowerCase();
  const label = r.label ?? '';
  const famPal = (r.family?.palette ?? '').toLowerCase();
  const famLand = (r.family?.land ?? '').toLowerCase();
  const famFlora = (r.family?.flora ?? '').toLowerCase();
  const earth = r.earth;
  const eSnow = earth?.snow ?? 0;
  const eDry = earth?.dryness ?? 0;
  const eGrass = earth?.grass ?? 1;
  const eStrata = earth?.strata ?? 0;
  const eCrown = earth?.crownVariety ?? 0;
  const eAutumn = earth?.palette?.autumn ?? 0;
  const eSoilL = earth?.palette?.soil?.L ?? 1;
  let gRedness = false;
  let gLuma = 1;
  if (earth?.ground) {
    const hex = earth.ground[1];
    const gr = ((hex >> 16) & 255) / 255;
    const gg = ((hex >> 8) & 255) / 255;
    const gb = (hex & 255) / 255;
    gLuma = gr * 0.2126 + gg * 0.7152 + gb * 0.0722;
    gRedness = gr > gg * 1.28 && gr - gb > 0.18;
  }
  if (
    /volcan|lava|basalt|caldera|ash|cinder/.test(idLow) ||
    /volcan|lava|basalt/.test(famPal) ||
    /焰|火山|熔岩|玄武|黑曜/.test(label) ||
    (earth !== undefined && eSnow < 0.25 && ((eSoilL < 0.43 && eGrass < 0.35) || (gLuma < 0.24 && eGrass < 0.25)))
  ) {
    return 'volcanic';
  }
  if (
    r.kin === 'alpine' ||
    r.climate === 'cold' ||
    (r.water?.frozen ?? 0) >= 0.55 ||
    eSnow >= 0.35 ||
    famPal === 'snow' ||
    /snow|alpine|tundra|glacier/.test(idLow)
  ) {
    return 'snow';
  }
  if (
    idLow === 'wetland' ||
    famFlora === 'wetland' ||
    /wetland|marsh|swamp|bog|reed/.test(idLow) ||
    /wetland|marsh/.test(famFlora) ||
    /湿|沼|泽/.test(label)
  ) {
    return 'wetland';
  }
  const isArid = r.kin === 'desert' || r.climate === 'dry' || eDry >= 0.52;
  if (isArid || idLow === 'red_canyon' || /redrock|canyon|badland|mesa/.test(idLow)) {
    if (idLow === 'red_canyon' || /redrock|canyon|badland|mesa/.test(idLow) || famPal === 'redrock' || eStrata >= 0.38 || gRedness) {
      return 'red_canyon';
    }
    return 'desert';
  }
  if (famPal === 'redrock' && (!earth || eDry >= 0.32 || eGrass < 0.5)) return 'red_canyon';
  if (r.sea || r.water?.shore || idLow === 'lakes' || famLand === 'lakeland' || /coast|shore|beach|sea|lakes/.test(idLow)) return 'coast';
  if (
    idLow === 'maple' ||
    eCrown >= 0.32 ||
    eAutumn >= 0.28 ||
    /autumn|maple/.test(idLow) ||
    /autumn|maple/.test(famPal) ||
    /秋|枫/.test(label)
  ) {
    return 'autumn';
  }
  if (
    idLow === 'forest' ||
    idLow === 'bamboo_sea' ||
    idLow === 'karst_peaks' ||
    famPal === 'deepgreen' ||
    famPal === 'jade' ||
    famFlora === 'broadleaf' ||
    famFlora === 'conifer' ||
    famFlora === 'subtropical' ||
    famFlora === 'bamboo' ||
    /forest|bamboo|wood|taiga|jungle/.test(idLow) ||
    /forest|wood|conifer/.test(famFlora)
  ) {
    return 'forest';
  }
  return 'grassland';
}

/** Classify the active 0 km biome from live GPU palette slot 0 & cover slot 0 uniforms (fallback when `notifyStartBiome` wasn't called). */
export function classifySlot0Biome(): YardBiomeKind | null {
  const misc = paletteUniforms.uBiomeMisc.value;
  const misc2 = paletteUniforms.uBiomeMisc2.value;
  const gPal = paletteUniforms.uGroundPal.value;
  const rPal = paletteUniforms.uRockLitPal.value;
  const fPal = paletteUniforms.uForestPal.value;
  const cMisc = coverUniforms.uCoverMisc.value;
  const initialized =
    gPal[3] + gPal[4] + gPal[5] + rPal[0] + rPal[1] + rPal[2] + misc[0] + misc[1] + misc[2] > 1e-4;
  if (!initialized) return null;
  const snow = misc[0];
  const dryness = misc[1];
  const grass = misc[2];
  const strata = misc[3];
  const crownVariety = misc2[1];
  const wet = cMisc[0];
  const reeds = cMisc[1];
  const snowLine = cMisc[2];
  const gR = gPal[3];
  const gG = gPal[4];
  const gB = gPal[5];
  const gLuma = gR * 0.2126 + gG * 0.7152 + gB * 0.0722;
  const fLuma = fPal[4] * 0.2126 + fPal[5] * 0.7152 + fPal[6] * 0.0722;
  const cData = coverUniforms.tCover.value?.image?.data as Float32Array | undefined;
  const basalt = cData && cData.length >= 32 ? cData[31] : 0;
  const flowerCov = cData && cData.length >= 28 ? cData[27] : 0;

  if (basalt >= 0.35 || (gLuma < 0.055 && snow < 0.25 && wet < 0.2)) return 'volcanic';
  if (snow >= 0.35 || (snowLine > 0 && snowLine < 90)) return 'snow';
  if (dryness >= 0.5 && (strata >= 0.38 || (gR - gB > 0.12 && gR > gG * 1.32))) return 'red_canyon';
  if (dryness >= 0.55 || (grass <= 0.28 && wet < 0.15 && snow < 0.2)) return 'desert';
  if (wet >= 0.3 || reeds >= 0.22) return 'wetland';
  if (crownVariety >= 0.32) return 'autumn';
  if (dryness >= 0.18 && dryness < 0.55 && grass < 0.65 && gR > 0.24 && gB > 0.12) return 'coast';
  if (fLuma > 0.001 && fLuma < 0.1 && grass >= 0.55 && flowerCov < 0.35 && dryness < 0.35) return 'forest';
  return 'grassland';
}

function slot0Fingerprint(): string {
  const m = paletteUniforms.uBiomeMisc.value;
  const m2 = paletteUniforms.uBiomeMisc2.value;
  const g = paletteUniforms.uGroundPal.value;
  const c = coverUniforms.uCoverMisc.value;
  const cd = coverUniforms.tCover.value?.image?.data as Float32Array | undefined;
  const b = cd && cd.length >= 32 ? cd[31] : 0;
  return `${Math.round(m[0] * 100)}:${Math.round(m[1] * 100)}:${Math.round(m[2] * 100)}:${Math.round(m[3] * 100)}:${Math.round(m2[1] * 100)}:${Math.round(g[3] * 100)}:${Math.round(g[4] * 100)}:${Math.round(c[0] * 100)}:${Math.round(c[1] * 100)}:${Math.round(b * 100)}`;
}

let notifiedStartBiome: YardBiomeKind | null = null;
const liveOutdoors = new Set<{ applyNotified(kind: YardBiomeKind): void }>();

/**
 * Notify active starter-garage yards of the live world's exact 0 km biome (called by `NdBuildings` as soon
 * as `ctx.world` is created so random-biome starts match immediately without editing `garage.ts`).
 */
export function notifyStartBiome(biome: string | RegionDef | YardBiomeKind | null): void {
  if (!biome) {
    notifiedStartBiome = null;
    return;
  }
  const kind = classifyYardBiome(biome);
  notifiedStartBiome = kind;
  for (const inst of liveOutdoors) inst.applyNotified(kind);
}

/**
 * A strip of the road-strip material over a grid: the yard (its lot field says concrete slabs, gravel or ground),
 * lateral offset across and distance along as the road's own strip has them.
 */
function stripGeometry(
  xs: number[],
  zs: number[],
  attr: (x: number, z: number) => { lat: number; along: number; lot: number },
): THREE.BufferGeometry {
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  const bw = new Float32Array(nx * nz * 4);
  const gd = new Float32Array(nx * nz * 4);
  const rd = new Float32Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = xs[i];
      const z = zs[j];
      const a = attr(x, z);
      pos[k * 3] = x;
      pos[k * 3 + 1] = stripHeight(x, z);
      pos[k * 3 + 2] = z;
      bw[k * 4] = 1;
      gd[k * 4] = Math.min(roadDist(x, z), 2000);
      gd[k * 4 + 1] = 0;
      gd[k * 4 + 2] = 0;
      gd[k * 4 + 3] = -40;
      rd[k * 4] = a.lat;
      rd[k * 4 + 1] = a.along;
      rd[k * 4 + 2] = 0;
      rd[k * 4 + 3] = a.lot;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + nx + 1, a, a + nx + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBiomeW', new THREE.BufferAttribute(bw, 4));
  g.setAttribute('aGround', new THREE.BufferAttribute(gd, 4));
  g.setAttribute('aRoad', new THREE.BufferAttribute(rd, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function range(a: number, b: number, step: number): number[] {
  const out: number[] = [];
  for (let v = a; v < b - 1e-6; v += step) out.push(v);
  out.push(b);
  return out;
}

/** a small deterministic generator (the same meadow every time) */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** is (x, z) bare of the yard's grass: the building (with wall/windowsill margin), the yard's concrete and gravel, off the plot */
function bare(x: number, z: number): boolean {
  if (x > FOOT.x0 - 0.55 && x < FOOT.x1 + 0.55 && z > FOOT.z0 - 0.55 && z < FOOT.z1 + 0.55) return true;
  if (!onPlot(x, z) || x > ROAD_START_X - 0.6) return true;
  if (Math.abs(yardLot(x, z)) > 0.45) return true;
  return false;
}

/** an instanced mesh of `template` with per-instance root and info (the world's grass and flowers) */
function instancedTufts(template: THREE.BufferGeometry, mat: THREE.Material, roots: number[], info: number[], centre: THREE.Vector3, radius: number): THREE.Mesh {
  const geo = new THREE.InstancedBufferGeometry();
  for (const [name, attr] of Object.entries(template.attributes)) geo.setAttribute(name, (attr as THREE.BufferAttribute).clone());
  geo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(roots), 4));
  geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(info), 4));
  geo.instanceCount = roots.length / 4;
  geo.boundingSphere = new THREE.Sphere(centre, radius);
  return new THREE.Mesh(geo, mat);
}

/**
 * Ground grass & wildflowers around the garage, scaled by the active 0 km biome profile (E5).
 */
function meadow(
  root: THREE.Group,
  profile: YardProfile,
  tuft: THREE.BufferGeometry,
  flower: THREE.BufferGeometry,
  mats: THREE.Material[],
  ownedGeos: THREE.BufferGeometry[],
  added: THREE.Object3D[],
): void {
  const rnd = mulberry(SEED + 99);
  const cell = 0.36;
  const R = 40;
  const quarters: { roots: number[]; info: number[]; fr: number[]; fi: number[] }[] = [0, 1, 2, 3].map(() => ({ roots: [], info: [], fr: [], fi: [] }));
  const cx0 = 2;
  for (let gz = -R; gz < R; gz += cell) {
    for (let gx = -R; gx < R; gx += cell) {
      const x = cx0 + gx + rnd() * cell;
      const z = gz + rnd() * cell;
      const d = Math.hypot(x - cx0, z);
      if (d > R) continue;
      if (bare(x, z)) continue;
      const toWall = Math.hypot(Math.max(Math.abs(x) - 7.3, 0), Math.max(Math.abs(z) - 5.3, 0));
      const keep = rnd();
      if (keep > profile.grassKeep) continue;
      if (d > 15 && keep > GRASS_KEEP_FAR * 0.85 * profile.grassKeep * (1 - smoothstep(15, R, d) * 0.6)) continue;
      const r3 = rnd();
      const yard = Math.abs(yardLot(x, z));
      const size =
        (0.75 + 0.7 * r3 * r3) *
        profile.grassScale *
        (1 + 0.32 * (1 - smoothstep(0.55, 1.8, toWall))) *
        (1 - 0.5 * smoothstep(0.1, 0.45, yard)) *
        (roadDist(x, z) < 6 ? 0.7 : 1);
      const q = quarters[(x > cx0 ? 1 : 0) + (z > 0 ? 2 : 0)];
      const y = visibleHeight(x, z) - 0.04;
      q.roots.push(x, y, z, size);
      const comb = fbm2(x / 60, z / 60, SEED + 0x3c0, 1) * 2.4;
      q.info.push(0, 0, Math.min(keep, 0.999), comb + (r3 - 0.5) * 1.4);
      if (profile.flowerChance > 0) {
        const drift = fbm2(x / 46, z / 46, SEED + 0x5ee, 2);
        if (drift > 0.15 && rnd() < profile.flowerChance && toWall > 0.6) {
          q.fr.push(x + 0.05, y, z - 0.04, 0.8 + 0.5 * rnd());
          q.fi.push(Math.floor(rnd() * 3) % 3, keep * 0.3, rnd() * 6.283, 0);
        }
      }
    }
  }
  const gm = grassMaterial(GRASS_FADE, GRASS_KEEP_FAR);
  mats.push(gm);
  let fm: THREE.Material | null = null;
  for (const [i, q] of quarters.entries()) {
    const c = new THREE.Vector3(cx0 + (i & 1 ? 1 : -1) * R * 0.5, 0, (i & 2 ? 1 : -1) * R * 0.5);
    if (q.roots.length) {
      const m = instancedTufts(tuft, gm, q.roots, q.info, c, R * 0.75);
      m.name = 'garage:grass';
      ownedGeos.push(m.geometry);
      root.add(m);
      added.push(m);
    }
    if (q.fr.length) {
      if (!fm) {
        fm = flowerMaterial(GRASS_FADE, GRASS_KEEP_FAR);
        mats.push(fm);
      }
      const m = instancedTufts(flower, fm, q.fr, q.fi, c, R * 0.75);
      m.name = 'garage:flowers';
      ownedGeos.push(m.geometry);
      root.add(m);
      added.push(m);
    }
  }
}

/** Biome-matched trees, conifers, cacti, and scrub bushes around the starter yard (E5). */
function trees(
  root: THREE.Group,
  profile: YardProfile,
  plantGeos: Record<string, THREE.BufferGeometry>,
  mats: THREE.Material[],
  added: THREE.Object3D[],
  onShadowTick?: () => void,
): void {
  const mat = foliageMaterial({ sway: profile.sway, snowCap: profile.snowCap, evergreen: profile.evergreen });
  mats.push(mat);
  const rnd = mulberry(SEED + 7 + profile.kind.length * 19);
  const list: Record<string, { x: number; z: number; s: number; rot: number }[]> = {};
  const put = (kind: string, x: number, z: number, s: number): void => {
    if (!plantGeos[kind] || bare(x, z) || (Math.abs(x - 2) < 9.5 && Math.abs(z) < 8)) return;
    (list[kind] ??= []).push({ x, z, s, rot: rnd() * 6.283 });
  };
  for (const t of profile.trees) put(t.kind, t.x, t.z, t.s);
  const [sMin, sMax] = profile.shrubScale;
  for (let k = 0; k < profile.shrubCount; k++) {
    put(profile.shrubKind, -10 - rnd() * 14, -20 + rnd() * 40, sMin + rnd() * (sMax - sMin));
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const tilt = profile.kind === 'coast' ? 0.14 : 0;
  let hooked = false;
  for (const [kind, items] of Object.entries(list)) {
    if (!items.length) continue;
    const mesh = new THREE.InstancedMesh(plantGeos[kind], mat, items.length);
    items.forEach((t, i) => {
      e.set((rnd() - 0.5) * 0.06, t.rot, (rnd() - 0.5) * 0.06 + tilt);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(t.x, groundHeight(t.x, t.z) - 0.05, t.z), q, new THREE.Vector3(t.s, t.s * (0.92 + rnd() * 0.16), t.s));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 3), 3);
    mesh.computeBoundingSphere();
    mesh.name = `garage:trees:${kind}`;
    castShadows(mesh);
    if (!hooked && onShadowTick) {
      mesh.onBeforeRender = onShadowTick;
      hooked = true;
    }
    root.add(mesh);
    added.push(mesh);
  }
}

/** Whether `(x, z)` is clear of the workshop barn, concrete apron, and gravel drive (safe for yard dressing props). */
function propClear(x: number, z: number): boolean {
  if (bare(x, z)) return false;
  if (x > -8.5 && x < 20 && Math.abs(z) < 6.4) return false;
  return true;
}

/**
 * Biome-specific cel-shaded yard ground dressing (snowdrifts, desert/redrock boulders, volcanic basalt outcrops,
 * coastal driftwood & pebbles, wetland cattail reeds, forest boulders/logs, autumn leaf mounds) in 1 draw call (E5).
 */
function biomeProps(
  root: THREE.Group,
  profile: YardProfile,
  mats: THREE.Material[],
  ownedGeos: THREE.BufferGeometry[],
  added: THREE.Object3D[],
): void {
  const b = new PaintBuilder();
  const rnd = mulberry(SEED + 211 + profile.kind.charCodeAt(0) * 13);
  const rockCluster = (cx: number, cz: number, count: number, rMin: number, rMax: number, cols: readonly number[], flatTop = false): void => {
    if (!propClear(cx, cz)) return;
    for (let i = 0; i < count; i++) {
      const a = rnd() * 6.283;
      const dist = i === 0 ? 0 : (0.5 + rnd() * 0.9) * rMax;
      const x = cx + Math.cos(a) * dist;
      const z = cz + Math.sin(a) * dist;
      if (!propClear(x, z)) continue;
      const y = visibleHeight(x, z);
      const sx = rMin + rnd() * (rMax - rMin);
      const sy = sx * (flatTop ? 0.55 + rnd() * 0.35 : 0.65 + rnd() * 0.5);
      const sz = sx * (0.75 + rnd() * 0.45);
      const col = cols[Math.floor(rnd() * cols.length)];
      if (flatTop) {
        b.box(x, y + sy * 0.35 - 0.12, z, sx * 1.4, sy, sz * 1.4, col, { ry: rnd() * 6.283, rx: (rnd() - 0.5) * 0.14, rz: (rnd() - 0.5) * 0.14 });
      } else {
        b.mound(x, y - 0.08, z, sx, sy, sz, col);
      }
    }
  };

  switch (profile.kind) {
    case 'snow': {
      // Sculpted snowdrifts along the fence line and behind the workshop + frost-covered boulders
      const drifts: [number, number, number, number, number][] = [
        [-12.2, -12.8, 3.6, 0.72, 1.8],
        [-12.0, 12.6, 3.8, 0.78, 1.9],
        [-12.4, 2.5, 2.4, 0.65, 4.0],
        [4.5, -13.1, 4.2, 0.68, 1.7],
        [10.8, 13.8, 3.9, 0.62, 1.7],
        [-4.5, 13.9, 3.4, 0.6, 1.6],
        [16.2, -9.5, 2.2, 0.55, 2.8],
        [16.2, 9.8, 2.2, 0.58, 2.9],
      ];
      for (const [x, z, rx, ry, rz] of drifts) {
        if (!propClear(x, z)) continue;
        b.mound(x, visibleHeight(x, z) - 0.06, z, rx, ry, rz, rnd() < 0.5 ? 0xeaf1f8 : 0xdbe6f2);
      }
      rockCluster(-10.5, -9.5, 3, 0.55, 1.05, [0x7c848c, 0x677078, 0xcfdbe6]);
      rockCluster(11.5, -11.2, 3, 0.5, 0.9, [0x7c848c, 0x8e969e]);
      rockCluster(9.2, 11.8, 2, 0.6, 1.0, [0x6e767e, 0xd8e4f0]);
      break;
    }
    case 'desert': {
      // Wind-blown sand banks along the fence + warm ochre sandstone boulders + bleached log
      const sand: [number, number, number, number, number][] = [
        [-12.1, -11.5, 3.6, 0.52, 1.7],
        [-12.2, 11.8, 3.5, 0.48, 1.9],
        [6.5, -13.2, 4.1, 0.46, 1.6],
        [12.0, 13.8, 3.6, 0.44, 1.5],
      ];
      for (const [x, z, rx, ry, rz] of sand) {
        if (!propClear(x, z)) continue;
        b.mound(x, visibleHeight(x, z) - 0.05, z, rx, ry, rz, rnd() < 0.5 ? 0xd7be8c : 0xcab07b);
      }
      rockCluster(-10.2, -9.6, 4, 0.55, 1.2, [0xb89668, 0xa17f54, 0xc7a778]);
      rockCluster(12.2, -10.8, 4, 0.48, 1.05, [0xb89668, 0x9b7a50]);
      rockCluster(9.5, 11.6, 3, 0.6, 1.15, [0xc2a172, 0x9e7d54]);
      rockCluster(-9.5, 12.2, 3, 0.5, 0.95, [0xb49264, 0x8e6f48]);
      // Sun-bleached fallen desert log
      if (propClear(13.5, 9.2)) {
        const ly = visibleHeight(13.5, 9.2);
        b.cyl(13.5, ly + 0.14, 9.2, 0.16, 2.4, 0xb8a88e, { segments: 7, rz: Math.PI / 2, ry: 0.42 });
      }
      break;
    }
    case 'red_canyon': {
      // Stepped terracotta/redrock outcrops & crimson dust banks
      const redRocks = [0xb65d41, 0x9c4d35, 0xc97b55, 0x87402c];
      rockCluster(-10.8, -10.2, 4, 0.65, 1.45, redRocks, true);
      rockCluster(12.4, -11.4, 4, 0.55, 1.25, redRocks, true);
      rockCluster(9.6, 12.0, 4, 0.65, 1.35, redRocks, true);
      rockCluster(-10.2, 11.6, 3, 0.6, 1.2, redRocks, true);
      for (const [x, z] of [[-12.0, 0.5], [4.0, -13.0], [3.5, 13.8]] as const) {
        if (propClear(x, z)) b.mound(x, visibleHeight(x, z) - 0.05, z, 3.2, 0.42, 1.5, 0xb56445);
      }
      break;
    }
    case 'volcanic': {
      // Jagged dark basalt rock clusters, hexagonal lava columns & dark cinder/ash mounds
      const basalt = [0x36383c, 0x484b50, 0x28292c, 0x55524e];
      const sites: [number, number, number][] = [
        [-10.6, -10.0, 1.25],
        [11.8, -11.2, 1.1],
        [9.8, 11.8, 1.2],
        [-10.4, 11.8, 1.15],
        [15.4, -8.8, 0.85],
        [15.6, 9.5, 0.9],
      ];
      for (const [cx, cz, sc] of sites) {
        if (!propClear(cx, cz)) continue;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * 6.283 + rnd() * 0.7;
          const x = cx + Math.cos(a) * (0.4 + rnd() * 0.9) * sc;
          const z = cz + Math.sin(a) * (0.4 + rnd() * 0.9) * sc;
          if (!propClear(x, z)) continue;
          const y = visibleHeight(x, z);
          const colH = (0.65 + rnd() * 1.15) * sc;
          const colR = (0.28 + rnd() * 0.24) * sc;
          b.cyl(x, y + colH * 0.4 - 0.15, z, colR, colH, basalt[i % basalt.length], { segments: 6, rx: (rnd() - 0.5) * 0.22, rz: (rnd() - 0.5) * 0.22 });
        }
      }
      for (const [x, z] of [[-12.1, -4.5], [-12.1, 6.2], [5.0, -13.2], [5.5, 13.8]] as const) {
        if (propClear(x, z)) b.mound(x, visibleHeight(x, z) - 0.05, z, 3.0, 0.45, 1.5, 0x3b3a3a);
      }
      break;
    }
    case 'coast': {
      // Rounded beach granite boulders, pebble clusters & salt-bleached driftwood logs
      const shoreCols = [0x95999b, 0x7c8287, 0xb3b0a6, 0x898c8a];
      rockCluster(-10.5, -10.4, 5, 0.35, 0.95, shoreCols);
      rockCluster(12.2, -10.8, 5, 0.3, 0.85, shoreCols);
      rockCluster(9.8, 11.6, 5, 0.35, 0.9, shoreCols);
      for (const [lx, lz, ry] of [[-10.2, 10.6, 0.35], [14.2, -9.2, -0.55], [4.8, 12.6, 0.18]] as const) {
        if (!propClear(lx, lz)) continue;
        const y = visibleHeight(lx, lz);
        b.cyl(lx, y + 0.14, lz, 0.16, 2.6, 0xb7ab97, { segments: 7, rz: Math.PI / 2, ry });
      }
      break;
    }
    case 'wetland': {
      // Tall marsh reed / cattail clusters & mossy damp rocks along fence/ditch
      const reedSpots: [number, number][] = [
        [-11.8, -11.8], [-11.5, -5.2], [-11.6, 6.8], [-11.2, 12.4],
        [4.2, -12.6], [11.5, -12.2], [14.8, -8.5],
        [3.8, 13.2], [10.6, 13.0], [14.5, 9.6],
      ];
      for (const [cx, cz] of reedSpots) {
        if (!propClear(cx, cz)) continue;
        for (let i = 0; i < 9; i++) {
          const x = cx + (rnd() - 0.5) * 1.8;
          const z = cz + (rnd() - 0.5) * 1.8;
          if (!propClear(x, z)) continue;
          const y = visibleHeight(x, z);
          const rh = 0.95 + rnd() * 0.75;
          b.cyl(x, y + rh * 0.5 - 0.08, z, 0.032, rh, i % 2 === 0 ? 0x6f8d4e : 0x55743c, { segments: 4, radiusTop: 0.01, rx: (rnd() - 0.5) * 0.24, rz: (rnd() - 0.5) * 0.24 });
          if (i % 3 === 0) b.cyl(x, y + rh * 0.82, z, 0.048, 0.18, 0x5e412c, { segments: 5 });
        }
      }
      rockCluster(-10.2, 10.5, 3, 0.45, 0.85, [0x6b7c5b, 0x7d8078]);
      rockCluster(11.8, -10.5, 3, 0.45, 0.8, [0x6b7c5b, 0x767a72]);
      break;
    }
    case 'forest': {
      // Moss-covered forest boulders, fallen mossy log & tree stumps
      rockCluster(-10.8, -10.2, 4, 0.5, 1.05, [0x767c72, 0x688253, 0x5c6858]);
      rockCluster(10.5, 11.8, 4, 0.45, 0.95, [0x767c72, 0x688253]);
      if (propClear(-11.0, 11.4)) {
        const y = visibleHeight(-11.0, 11.4);
        b.cyl(-11.0, y + 0.2, 11.4, 0.24, 3.0, 0x6a553e, { segments: 7, rz: Math.PI / 2, ry: 0.28 });
        b.mound(-10.8, y + 0.34, 11.4, 0.9, 0.18, 0.32, 0x688253);
      }
      for (const [sx, sz] of [[13.2, -10.6], [13.8, 10.4]] as const) {
        if (!propClear(sx, sz)) continue;
        const y = visibleHeight(sx, sz);
        b.cyl(sx, y + 0.22, sz, 0.34, 0.65, 0x6d563f, { segments: 8, radiusTop: 0.28 });
        b.cyl(sx, y + 0.55, sz, 0.27, 0.02, 0xb2946d, { segments: 8 });
      }
      break;
    }
    case 'autumn': {
      // Warm orange/gold fallen-leaf drifts banked along fence and tree roots + fieldstones
      const leafCols = [0xc66b32, 0xd79a3a, 0xa8482c, 0xcf8236];
      const drifts: [number, number, number, number][] = [
        [-12.0, 8.2, 2.8, 0.32],
        [-12.2, -8.5, 2.6, 0.3],
        [4.8, 13.4, 3.2, 0.28],
        [10.2, -12.6, 2.9, 0.28],
        [-5.2, -13.0, 3.0, 0.3],
        [15.4, 9.5, 2.4, 0.26],
      ];
      for (const [x, z, r, h] of drifts) {
        if (!propClear(x, z)) continue;
        b.mound(x, visibleHeight(x, z) - 0.04, z, r, h, r * 0.65, leafCols[Math.floor(rnd() * leafCols.length)]);
      }
      rockCluster(-10.4, -10.8, 3, 0.45, 0.85, [0x8a867c, 0x767268]);
      break;
    }
    case 'grassland':
    default: {
      // Subtle classic meadow fieldstones tucked by the fence corners
      rockCluster(-11.4, -11.8, 2, 0.42, 0.72, [0x8c8a82, 0x7d7b74]);
      rockCluster(12.6, 12.6, 2, 0.4, 0.68, [0x8c8a82, 0x7d7b74]);
      break;
    }
  }

  const geo = b.build();
  if ((geo.getAttribute('position')?.count ?? 0) === 0) {
    geo.dispose();
    return;
  }
  const mat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: profile.fenceSnowCap });
  mats.push(mat);
  ownedGeos.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `garage:props:${profile.kind}`;
  castShadows(mesh);
  root.add(mesh);
  added.push(mesh);
}

/** the fence round the yard: posts and two rails, open where the drive goes out to the road (biome-toned & deep-rooted) */
function fence(
  root: THREE.Group,
  profile: YardProfile,
  mats: THREE.Material[],
  ownedGeos: THREE.BufferGeometry[],
  added: THREE.Object3D[],
): void {
  const b = new PaintBuilder();
  const col = profile.fenceColor;
  const rnd = mulberry(SEED + 31);
  const run = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 2.4));
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const x = x0 + (x1 - x0) * u;
      const z = z0 + (z1 - z0) * u;
      const h = visibleHeight(x, z);
      b.bar(x, h - 0.32, z, x + (rnd() - 0.5) * 0.06, h + 1.15, z, 0.1, col);
      if (i < n) {
        const xn = x0 + ((x1 - x0) * (i + 1)) / n;
        const zn = z0 + ((z1 - z0) * (i + 1)) / n;
        const hn = visibleHeight(xn, zn);
        for (const ry of [0.45, 0.95]) b.bar(x, h + ry, z, xn, hn + ry + (rnd() - 0.5) * 0.06, zn, 0.06, col);
      }
    }
  };
  const gx = 18.5;
  run(-13, -14, gx, -14);
  run(-13, 15, gx, 15);
  run(-13, -14, -13, 15);
  run(gx, -14, gx, -4.2);
  run(gx, 4.2, gx, 15);
  const mat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: profile.fenceSnowCap });
  mats.push(mat);
  const geo = b.build();
  ownedGeos.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'garage:fence';
  castShadows(mesh);
  root.add(mesh);
  added.push(mesh);
}

/**
 * The yard, under `parent` (the garage's root: it goes where the garage goes, a rebase of the origin too).
 * Dynamically adapts outdoor trees, bushes, ground props, grass, flowers, and fence finish to the actual 0 km biome (E5).
 */
export function buildOutdoors(parent: THREE.Object3D, biome?: string | RegionDef | YardBiomeKind): Outdoors {
  const root = new THREE.Group();
  root.name = 'garage:outdoors';
  const stripMat = roadStripMaterial();
  // the apron's slabs and the drive's gravel are the strip's 'lots'; the drive runs into the road's start
  const xs = [...range(STRIP.x0, STRIP.x1, 0.5)];
  const zs = [...range(STRIP.z0, STRIP.z1, 0.5)];
  const yardGeo = stripGeometry(xs, zs, (x, z) => ({ lat: 40 + Math.abs(z), along: x, lot: yardLot(x, z) }));
  const yard = new THREE.Mesh(yardGeo, stripMat);
  yard.name = 'garage:yard';
  root.add(yard);

  // Reusable templates owned for the lifetime of this Outdoors instance (never double-disposed on biome swaps)
  const plantGeos = buildPlants() as unknown as Record<string, THREE.BufferGeometry>;
  const tuftGeo = buildGrassTuft();
  const flowerGeo = buildFlower();

  let dynamicObjs: THREE.Object3D[] = [];
  let dynamicGeos: THREE.BufferGeometry[] = [];
  let dynamicMats: THREE.Material[] = [];
  let pinned = biome !== undefined;
  let activeKind: YardBiomeKind = biome !== undefined
    ? classifyYardBiome(biome)
    : (notifiedStartBiome ?? classifySlot0Biome() ?? 'grassland');
  let lastSlotSig = biome !== undefined ? '' : slot0Fingerprint();
  let disposed = false;

  const clearDynamic = (): void => {
    for (const obj of dynamicObjs) obj.removeFromParent();
    for (const g of dynamicGeos) g.dispose();
    for (const m of dynamicMats) m.dispose();
    dynamicObjs = [];
    dynamicGeos = [];
    dynamicMats = [];
  };

  const rebuild = (kind: YardBiomeKind): void => {
    if (disposed) return;
    // Preserve garage.ts indoor portal culling state if rebuilt while player is indoors
    const wasCulled = !yard.visible;
    clearDynamic();
    activeKind = kind;
    const profile = YARD_PROFILES[kind] ?? YARD_PROFILES.grassland;
    meadow(root, profile, tuftGeo, flowerGeo, dynamicMats, dynamicGeos, dynamicObjs);
    trees(root, profile, plantGeos, dynamicMats, dynamicObjs, onRenderSync);
    biomeProps(root, profile, dynamicMats, dynamicGeos, dynamicObjs);
    fence(root, profile, dynamicMats, dynamicGeos, dynamicObjs);
    if (wasCulled) {
      for (const child of dynamicObjs) {
        if (child.name.startsWith('garage:trees:')) {
          child.visible = true;
          child.layers.disable(0);
        } else {
          child.visible = false;
        }
      }
    }
  };

  const syncBiome = (): boolean => {
    if (disposed || pinned) return false;
    if (notifiedStartBiome && notifiedStartBiome !== activeKind) {
      rebuild(notifiedStartBiome);
      lastSlotSig = slot0Fingerprint();
      return true;
    }
    const sig = slot0Fingerprint();
    if (sig === lastSlotSig) return false;
    lastSlotSig = sig;
    const detected = classifySlot0Biome();
    if (detected && detected !== activeKind) {
      rebuild(detected);
      return true;
    }
    return false;
  };

  const onRenderSync = (): void => {
    syncBiome();
  };

  yard.onBeforeRender = onRenderSync;
  rebuild(activeKind);
  parent.add(root);

  const listener = {
    applyNotified: (kind: YardBiomeKind): void => {
      if (disposed || pinned) return;
      if (kind !== activeKind) rebuild(kind);
    },
  };
  liveOutdoors.add(listener);

  return {
    root,
    get biome(): YardBiomeKind {
      return activeKind;
    },
    setBiome(next: string | RegionDef | YardBiomeKind): void {
      pinned = true;
      const kind = classifyYardBiome(next);
      if (kind !== activeKind) rebuild(kind);
    },
    syncBiome,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      liveOutdoors.delete(listener);
      clearDynamic();
      root.removeFromParent();
      yardGeo.dispose();
      stripMat.dispose();
      tuftGeo.dispose();
      flowerGeo.dispose();
      for (const g of Object.values(plantGeos)) g.dispose();
    },
  };
}
