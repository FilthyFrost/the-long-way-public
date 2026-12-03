/**
 * What is drawn of the forage points (node W3 + v10 D1/E4):
 *   1. `mesh`: the base instanced batch (19 ground plant families + glints over every bearing point).
 *   2. `sampleMesh` (child of `mesh`): E4 high-detail botanical canopy/base overlays for the 3 sample species
 *      (`wild_berry` arching thorny bramble canes & trifoliate leaves, `wild_apple` drooping lower orchard boughs,
 *      `porcini` mossy woodland litter bed) — cleanly extensible to all 43 species after user sign-off.
 *   3. `fruitMesh` (child of `mesh`): D1/E4 individual removable fruit/harvestable meshes for ALL 43 species,
 *      matching exact `remainingFruits` live so picking 1 fruit immediately shrinks/removes that specific fruit!
 *
 * All three instanced meshes share ONE cel-shaded `forageMaterial()` shader, follow `mesh.position` against
 * the floating origin automatically, cast no shadows, and allocate NOTHING once capacities settle.
 * Toggle `setE4Visuals(false)` for legacy pre-E4 comparison screenshots (Wave 4D).
 */
import * as THREE from 'three';
import type { ForagePoint } from '../../../../../core/v3/forage/field';
import { FORAGE_KINDS } from '../../../../../core/v3/forage/kinds';
import { PLANTS } from '../../../../../core/world/plants';
import type { GameContext } from '../../../kernel/context';
import type { PickedTable } from '../picked';
import type { ForageShow } from '../system';
import {
  buildForageAtlas,
  buildForageFruitAtlas,
  buildForageSampleAtlas,
  E4_SAMPLE_SPECIES,
  evalFruitSlot,
  FAMILY_INDEX,
  FLOATS,
  fruitShapeOfKind,
  replacesGroundBase,
  sampleBaseOfKind,
  type ForageAtlas,
  type FruitSlotPose,
} from './families';
import type { GardenSamples } from './gardenSamples';
import { FORAGE_LOOK, gardenScale, isGardenSample } from './gardenSlots';
import { FADE_FAR, forageMaterial, SHRINK_S } from './material';

/** a ground plant this near where one stands is in the batch (m): the growing-in ends at FADE_FAR, the rest is room to walk in before the batch is written again */
const PLANT_M = FADE_FAR + 15;
/** individual removable fruit meshes & E4 sample canopies match `PLANT_M` so `material.ts` smoothly fades them across `FADE_NEAR..FADE_FAR` (52..65 m) with zero pop-in */
export const FRUIT_DRAW_M = PLANT_M;
/** a glint is in the batch this far beyond the hint distance (m) */
const GLINT_MARGIN_M = 10;
/** the small plants are drawn a little larger than they stand (things to find are drawn to be found); a patch a metre across is not */
const SIZE = 1.35;
const SIZE_FROM = 0.4;
const SIZE_TO = 0.75;
/** the least a plant measures as drawn (m): across, and up */
const LEAST_ACROSS = 0.1;
const LEAST_UP = 0.06;
/** how high over a plant's top, or over where the mark aims at a bush or a tree, its glint stands (m) */
const GLINT_LIFT = 0.16;
/** the family number of an instance that is nothing but a glint */
const ONLY_GLINT = -2;
const LONG_AGO = -1e6;
const NEVER = 1e6;
/** picked base points / sample overlays / individual fruits still shrinking at once */
const DYING = 8;
const DYING_FRUITS = 24;
/** Float64Array indices for `writeScratch` (unboxed typed-array scratch prevents V8 map generalization to Tagged HeapNumbers) */
const WS_DX = 0;
const WS_DZ = 1;
const WS_PLANT_Y = 2;
const WS_ACROSS = 3;
const WS_UP = 4;
const WS_BORN = 5;
const WS_BORN_REL = 6;
const WS_E4_BORN_REL = 7;
const WS_CS = 8;
const WS_SN = 9;

/**
 * Pre-indexed flat tables for `PLANTS` (9 distinct object shapes > V8's 4-map IC limit) and `FORAGE_KINDS`.
 * Eliminates megamorphic `JSLoadNamed` HeapNumber boxing (up to 80 B/plant after visiting multiple biomes)
 * and removes per-plant hash/Set lookups from `ForageView.write()`.
 */
const PLANT_COUNT = PLANTS.length;
const PLANT_LAYER = new Uint8Array(PLANT_COUNT); // 0 = ground, 1 = shrub, 2 = tree
const PLANT_FAM = new Int16Array(PLANT_COUNT);
const PLANT_FLOATS = new Uint8Array(PLANT_COUNT);
const PLANT_CROWN = new Float64Array(PLANT_COUNT);
const PLANT_HEIGHT = new Float64Array(PLANT_COUNT);
const PLANT_GROUND_K = new Float64Array(PLANT_COUNT);
for (let i = 0; i < PLANT_COUNT; i++) {
  const pl = PLANTS[i];
  const isGround = pl.layer === 'ground';
  PLANT_LAYER[i] = isGround ? 0 : pl.layer === 'shrub' ? 1 : 2;
  PLANT_FAM[i] = isGround ? (FAMILY_INDEX[pl.model] ?? ONLY_GLINT) : ONLY_GLINT;
  PLANT_FLOATS[i] = isGround && FLOATS.has(pl.model) ? 1 : 0;
  PLANT_CROWN[i] = pl.crown;
  PLANT_HEIGHT[i] = pl.height;
  PLANT_GROUND_K[i] = isGround
    ? pl.crown <= SIZE_FROM
      ? SIZE
      : pl.crown >= SIZE_TO
        ? 1
        : SIZE - ((SIZE - 1) * (pl.crown - SIZE_FROM)) / (SIZE_TO - SIZE_FROM)
    : 1;
}

const KIND_COUNT = FORAGE_KINDS.length;
const KIND_GLOW = new Uint8Array(KIND_COUNT);
const KIND_REPLACES = new Uint8Array(KIND_COUNT);
const KIND_SAMPLE_FAM = new Int16Array(KIND_COUNT);
const KIND_FRUIT_FAM = new Int16Array(KIND_COUNT);
const KIND_IS_MUSHROOM = new Uint8Array(KIND_COUNT);
for (let i = 0; i < KIND_COUNT; i++) {
  const kd = FORAGE_KINDS[i];
  KIND_GLOW[i] = kd.look.glow ? 1 : 0;
  KIND_REPLACES[i] = replacesGroundBase(kd.id) ? 1 : 0;
  KIND_SAMPLE_FAM[i] = sampleBaseOfKind(kd.id);
  KIND_FRUIT_FAM[i] = fruitShapeOfKind(kd.id);
  KIND_IS_MUSHROOM[i] = kd.cat === 'mushroom' ? 1 : 0;
  // (the garden's look, where it is on — it is the address's, the same from the game's start to its end: a sample
  // kind's old shapes are not drawn — its ground plant hidden where its pieces show, no overlay, and for its pieces a
  // shape there is none of; gardenSamples.ts draws it instead)
  if (isGardenSample(kd.id)) {
    KIND_REPLACES[i] = 1;
    KIND_SAMPLE_FAM[i] = -1;
    KIND_FRUIT_FAM[i] = ONLY_GLINT;
  }
}

/** how far over the water's surface the mark aims at a plant of the water (system.ts aimAt) */
export const AIM_OVER_WATER = 0.05;

/** n numbers from one list into another (no view of either is made: this runs while the game does) */
function copy(from: Float32Array, at: number, to: Float32Array, into: number, n: number): void {
  for (let i = 0; i < n; i++) to[into + i] = from[at + i];
}

/** zero-alloc helper computing a plant's rendered horizontal/vertical scale into `q.plantAcross` / `q.plantUp` (reads `q.size`, zero float params) */
export function fillPlantScale(
  plant: { readonly layer: 'ground' | 'shrub' | 'tree'; readonly crown: number; readonly height: number },
  q: FruitSlotPose,
): void {
  const size = q.size;
  if (plant.layer === 'ground') {
    const k =
      plant.crown <= SIZE_FROM
        ? SIZE
        : plant.crown >= SIZE_TO
          ? 1
          : SIZE - ((SIZE - 1) * (plant.crown - SIZE_FROM)) / (SIZE_TO - SIZE_FROM);
    q.plantAcross = Math.max(LEAST_ACROSS, plant.crown * size * k);
    q.plantUp = Math.max(LEAST_UP, plant.height * size * k);
  } else {
    q.plantAcross = Math.max(LEAST_ACROSS, plant.crown * size);
    q.plantUp = Math.max(LEAST_UP, plant.height * size);
  }
}

/** what the view needs of the renderer (render/core.ts RenderCore has it) */
export interface ForageStage {
  readonly scene: THREE.Scene;
  readonly origin: { x: number; y: number; z: number };
}

export class ForageView implements ForageShow {
  readonly atlas: ForageAtlas;
  readonly sampleAtlas: ForageAtlas;
  readonly fruitAtlas: ForageAtlas;
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly sampleMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly fruitMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly material: THREE.ShaderMaterial;
  /** the material's two uniforms the view writes every frame: where one stands, and (hint distance, mark, seconds since the batch was written) */
  private readonly eye: THREE.Vector3;
  private readonly state: THREE.Vector4;

  /** E4 visual redesign toggle (true = E4 high-detail 3 sample plants + D1 individual removable fruits; false = legacy comparison mode) */
  e4Visuals = true;

  // ---- base batch (`mesh`)
  private capacity = 0;
  private matrix!: Float32Array;
  private tintA!: Float32Array;
  private tintB!: Float32Array;
  private data!: Float32Array;
  private more!: Float32Array;
  private tintAAttr!: THREE.InstancedBufferAttribute;
  private tintBAttr!: THREE.InstancedBufferAttribute;
  private dataAttr!: THREE.InstancedBufferAttribute;
  private moreAttr!: THREE.InstancedBufferAttribute;
  /** each instance's point (its key) and when it appeared, on the view's clock */
  private keys!: Float64Array;
  private born!: Float32Array;
  private lastKeys!: Float64Array;
  private lastBorn!: Float32Array;
  private lastCount = 0;
  private count = 0;

  // ---- E4 sample canopy/base batch (`sampleMesh`)
  private sampleCapacity = 0;
  private sampleMatrix!: Float32Array;
  private sampleTintA!: Float32Array;
  private sampleTintB!: Float32Array;
  private sampleData!: Float32Array;
  private sampleMore!: Float32Array;
  private sampleTintAAttr!: THREE.InstancedBufferAttribute;
  private sampleTintBAttr!: THREE.InstancedBufferAttribute;
  private sampleDataAttr!: THREE.InstancedBufferAttribute;
  private sampleMoreAttr!: THREE.InstancedBufferAttribute;
  private sampleKeys!: Float64Array;
  private sampleCount = 0;

  // ---- D1/E4 individual removable fruit batch (`fruitMesh`)
  private fruitCapacity = 0;
  private fruitMatrix!: Float32Array;
  private fruitTintA!: Float32Array;
  private fruitTintB!: Float32Array;
  private fruitData!: Float32Array;
  private fruitMore!: Float32Array;
  private fruitTintAAttr!: THREE.InstancedBufferAttribute;
  private fruitTintBAttr!: THREE.InstancedBufferAttribute;
  private fruitDataAttr!: THREE.InstancedBufferAttribute;
  private fruitMoreAttr!: THREE.InstancedBufferAttribute;
  private fruitKeys!: Float64Array;
  private fruitSlots!: Int16Array;
  private fruitCount = 0;

  /** the view's own clock (s), and how long ago the batch was written */
  private clock = 0;
  private since = 0;
  /** where the instances are written about (world), and where one stands (unboxed Float64Array[3] prevents HeapNumber boxing) */
  private readonly anchor = new Float64Array(3);
  private readonly here = new Float64Array(3);
  private hintM = 18;
  private mark = false;
  /** each plant's two colours, linear: six numbers a plant, by its index in PLANTS */
  private readonly tints: Float32Array;
  /** each forage kind's two fruit colours, linear: six numbers a kind, by its index in FORAGE_KINDS */
  private readonly fruitTints: Float32Array;

  /** dying ring buffers for smooth shrink-out animations */
  private readonly dying = new Float32Array(DYING * 28);
  private readonly dyingAt = new Float32Array(DYING).fill(LONG_AGO);
  private readonly dyingKey = new Float64Array(DYING).fill(-1);
  private readonly dyingBase = new Float64Array(DYING * 3);

  private readonly dyingSamples = new Float32Array(DYING * 28);
  private readonly dyingSamplesAt = new Float32Array(DYING).fill(LONG_AGO);
  private readonly dyingSamplesKey = new Float64Array(DYING).fill(-1);
  private readonly dyingSamplesBase = new Float64Array(DYING * 3);

  private readonly dyingFruits = new Float32Array(DYING_FRUITS * 28);
  private readonly dyingFruitsAt = new Float32Array(DYING_FRUITS).fill(LONG_AGO);
  private readonly dyingFruitsKey = new Float64Array(DYING_FRUITS).fill(-1);
  private readonly dyingFruitsSlot = new Int16Array(DYING_FRUITS).fill(-1);
  private readonly dyingFruitsBase = new Float64Array(DYING_FRUITS * 3);

  /** zero-alloc reusable in/out struct for fruit slot evaluation */
  private readonly slotScratch: FruitSlotPose = {
    kindId: '',
    layer: 'ground',
    on: true,
    plantAcross: 1,
    plantUp: 1,
    size: 1,
    total: 1,
    slot: 0,
    x: 0,
    y: 0,
    z: 0,
    cy: 0,
    yaw: 0,
    across: 0,
    up: 0,
  };
  /** zero-alloc unboxed Float64Array per-point scratch shared by `write()` helpers (never generalizes to Tagged HeapNumbers) */
  private readonly writeScratch = new Float64Array(10);
  /** zero-alloc scratch [remaining, pickedCount, pickedMask] filled by `PickedTable.stateOf` */
  private readonly pickScratch = new Int32Array(3);
  /** zero-alloc fallback per-point `[remaining, pickedCount, pickedMask]` triples when `show()` is called without pre-populated `pickState` */
  private pickStateScratch = new Int32Array(64 * 3);

  /** last `show()` references (no copy) so toggling `setE4Visuals()` refreshes immediately */
  private lastPoints: readonly ForagePoint[] | null = null;
  private lastN = 0;
  private lastAimY: Float32Array | null = null;
  private lastPicked: PickedTable | undefined = undefined;
  private lastPickState: Int32Array | undefined = undefined;

  /** the garden's look (gardenSamples.ts): fetched and made when it is on; null while the plants are drawn as they were */
  private garden: GardenSamples | null = null;
  /** its picture is to be made again: it has just come, the models its pieces are drawn with have, or a piece was picked */
  private gardenWaits = false;

  constructor(private readonly stage: ForageStage) {
    this.atlas = buildForageAtlas();
    this.sampleAtlas = buildForageSampleAtlas();
    this.fruitAtlas = buildForageFruitAtlas();
    this.material = forageMaterial();
    this.eye = this.material.uniforms.uEye.value as THREE.Vector3;
    this.state = this.material.uniforms.uState.value as THREE.Vector4;

    this.mesh = new THREE.InstancedMesh(this.atlas.geometry, this.material, 1);
    this.mesh.name = 'forage:plants';
    // (instances lie anywhere within 150 m of the anchor, and most of the geometry is put outside the view by the shader)
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;

    this.sampleMesh = new THREE.InstancedMesh(this.sampleAtlas.geometry, this.material, 1);
    this.sampleMesh.name = 'forage:samples';
    this.sampleMesh.frustumCulled = false;
    this.sampleMesh.count = 0;

    this.fruitMesh = new THREE.InstancedMesh(this.fruitAtlas.geometry, this.material, 1);
    this.fruitMesh.name = 'forage:fruits';
    this.fruitMesh.frustumCulled = false;
    this.fruitMesh.count = 0;

    // (the garden's look, where it is on: its drawing fetched now, and its picture made when it is here — off,
    // nothing of it is loaded)
    if (FORAGE_LOOK.garden) {
      void import('./gardenSamples').then((m) => {
        this.garden = new m.GardenSamples(this.stage.scene);
        this.gardenWaits = true;
      });
    }

    this.grow(256);
    this.growSamples(64);
    this.growFruits(256);

    const c = new THREE.Color();
    this.tints = new Float32Array(PLANTS.length * 6);
    PLANTS.forEach((p, i) => {
      // (a plant without colours of its own would take its region's: none of the forage plants is without)
      c.setHex(p.tint ? p.tint[0] : 0x6fa456);
      this.tints.set([c.r, c.g, c.b], i * 6);
      c.setHex(p.tint ? p.tint[1] : 0xc2334a);
      this.tints.set([c.r, c.g, c.b], i * 6 + 3);
    });

    this.fruitTints = new Float32Array(FORAGE_KINDS.length * 6);
    FORAGE_KINDS.forEach((k, i) => {
      c.setHex(k.look.colours[0]);
      this.fruitTints.set([c.r, c.g, c.b], i * 6);
      c.setHex(k.look.colours[1]);
      this.fruitTints.set([c.r, c.g, c.b], i * 6 + 3);
    });

    // Attach E4 sample & individual fruit batches under `this.mesh` so `scene.children` stays cleanly `[view.mesh]`
    // and all three instanced batches follow the floating-origin anchor automatically.
    this.mesh.add(this.sampleMesh);
    this.mesh.add(this.fruitMesh);
    stage.scene.add(this.mesh);
  }

  /** E4 sample species list (3 approved sample plants before mass-producing remaining 40) */
  sampleSpecies(): readonly string[] {
    return E4_SAMPLE_SPECIES;
  }

  /** Toggle between E4 redesigned visuals (true, default) and legacy pre-E4 look (false) for Wave 4D comparison shots */
  setE4Visuals(on: boolean): void {
    if (this.e4Visuals === on) return;
    this.e4Visuals = on;
    this.sampleMesh.visible = on;
    this.fruitMesh.visible = on;
    if (!on) {
      this.sampleCount = 0;
      this.fruitCount = 0;
      this.sampleMesh.count = 0;
      this.fruitMesh.count = 0;
      this.dyingSamplesAt.fill(LONG_AGO);
      this.dyingFruitsAt.fill(LONG_AGO);
    }
    if (this.lastPoints && this.lastAimY) {
      const ps =
        this.lastPicked || !this.lastPickState || this.lastPickState.length < this.lastN * 3
          ? this.resolvePickState(this.lastPoints, this.lastN, this.lastPicked)
          : this.lastPickState;
      this.write(this.lastPoints, this.lastN, this.lastAimY, ps, false);
    }
  }

  /** Convenience alias for Wave 4D comparison screenshots: `'e4'` or `'legacy'` */
  setVisualMode(mode: 'e4' | 'legacy'): void {
    this.setE4Visuals(mode === 'e4');
  }

  /** Number of currently live (non-dying) removable fruit meshes rendered for `key` */
  fruitCountRendered(key: number): number {
    let n = 0;
    for (let i = 0; i < this.fruitCount; i++) {
      if (this.fruitKeys[i] === key && this.fruitData[i * 4 + 3] > 1e5) n++;
    }
    return n;
  }

  /** room for this many base instances */
  private grow(n: number): void {
    this.capacity = n;
    const g = this.atlas.geometry;
    const inst = (size: number): { array: Float32Array; attr: THREE.InstancedBufferAttribute } => {
      const array = new Float32Array(n * size);
      const attr = new THREE.InstancedBufferAttribute(array, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      return { array, attr };
    };
    const m = inst(16);
    this.matrix = m.array;
    this.mesh.instanceMatrix = m.attr;
    const a = inst(3);
    this.tintA = a.array;
    this.tintAAttr = a.attr;
    g.setAttribute('iTintA', a.attr);
    const b = inst(3);
    this.tintB = b.array;
    this.tintBAttr = b.attr;
    g.setAttribute('iTintB', b.attr);
    const d = inst(4);
    this.data = d.array;
    this.dataAttr = d.attr;
    g.setAttribute('iData', d.attr);
    const o = inst(2);
    this.more = o.array;
    this.moreAttr = o.attr;
    g.setAttribute('iMore', o.attr);
    const prevLastKeys = this.lastKeys;
    const prevLastBorn = this.lastBorn;
    const prevLastCount = this.lastCount;
    this.keys = new Float64Array(n);
    this.born = new Float32Array(n);
    this.lastKeys = new Float64Array(n);
    this.lastBorn = new Float32Array(n);
    if (prevLastCount > 0 && prevLastKeys && prevLastBorn) {
      const keep = prevLastCount < n ? prevLastCount : n;
      for (let i = 0; i < keep; i++) {
        this.lastKeys[i] = prevLastKeys[i];
        this.lastBorn[i] = prevLastBorn[i];
      }
      this.lastCount = keep;
    } else {
      this.lastCount = 0;
    }
    this.count = 0;
  }

  /** room for this many E4 sample canopy/base instances */
  private growSamples(n: number): void {
    this.sampleCapacity = n;
    const g = this.sampleAtlas.geometry;
    const inst = (size: number): { array: Float32Array; attr: THREE.InstancedBufferAttribute } => {
      const array = new Float32Array(n * size);
      const attr = new THREE.InstancedBufferAttribute(array, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      return { array, attr };
    };
    const m = inst(16);
    this.sampleMatrix = m.array;
    this.sampleMesh.instanceMatrix = m.attr;
    const a = inst(3);
    this.sampleTintA = a.array;
    this.sampleTintAAttr = a.attr;
    g.setAttribute('iTintA', a.attr);
    const b = inst(3);
    this.sampleTintB = b.array;
    this.sampleTintBAttr = b.attr;
    g.setAttribute('iTintB', b.attr);
    const d = inst(4);
    this.sampleData = d.array;
    this.sampleDataAttr = d.attr;
    g.setAttribute('iData', d.attr);
    const o = inst(2);
    this.sampleMore = o.array;
    this.sampleMoreAttr = o.attr;
    g.setAttribute('iMore', o.attr);
    this.sampleKeys = new Float64Array(n);
    this.sampleCount = 0;
  }

  /** room for this many individual removable fruit instances */
  private growFruits(n: number): void {
    this.fruitCapacity = n;
    const g = this.fruitAtlas.geometry;
    const inst = (size: number): { array: Float32Array; attr: THREE.InstancedBufferAttribute } => {
      const array = new Float32Array(n * size);
      const attr = new THREE.InstancedBufferAttribute(array, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      return { array, attr };
    };
    const m = inst(16);
    this.fruitMatrix = m.array;
    this.fruitMesh.instanceMatrix = m.attr;
    const a = inst(3);
    this.fruitTintA = a.array;
    this.fruitTintAAttr = a.attr;
    g.setAttribute('iTintA', a.attr);
    const b = inst(3);
    this.fruitTintB = b.array;
    this.fruitTintBAttr = b.attr;
    g.setAttribute('iTintB', b.attr);
    const d = inst(4);
    this.fruitData = d.array;
    this.fruitDataAttr = d.attr;
    g.setAttribute('iData', d.attr);
    const o = inst(2);
    this.fruitMore = o.array;
    this.fruitMoreAttr = o.attr;
    g.setAttribute('iMore', o.attr);
    this.fruitKeys = new Float64Array(n);
    this.fruitSlots = new Int16Array(n);
    this.fruitCount = 0;
  }

  /** write when `p` appeared into `writeScratch[WS_BORN / WS_BORN_REL]` (object-passing avoids boxing 42-bit `p.key`) */
  private fillBorn(p: ForagePoint, hint: number): void {
    const ws = this.writeScratch;
    const n = this.lastCount;
    let born = this.clock;
    if (n > 0) {
      const key = p.key;
      const keys = this.lastKeys;
      // (the points come in much the same order from one time to the next: looked for from where it was)
      let i = hint < n ? hint : hint % n;
      for (let k = 0; k < n; k++) {
        if (keys[i] === key) {
          born = this.lastBorn[i];
          break;
        }
        if (++i === n) i = 0;
      }
    }
    ws[WS_BORN] = born;
    const rel = born - this.clock;
    ws[WS_BORN_REL] = rel > LONG_AGO ? rel : LONG_AGO;
  }

  /** isolated tiny loop so TurboFan always inlines `PickedTable.stateOf` + `hashOf` with zero float64 boxing */
  private fillPickStateFromTable(
    points: readonly ForagePoint[],
    n: number,
    picked: PickedTable,
    out: Int32Array,
  ): void {
    const scratch = this.pickScratch;
    for (let i = 0; i < n; i++) {
      const po = i * 3;
      out[po] = picked.stateOf(points[i], scratch);
      out[po + 1] = scratch[1];
      out[po + 2] = scratch[2];
    }
  }

  /** resolve per-point `[remaining, pickedCount, pickedMask]` scratch when `show()` is called without pre-populated `pickState` */
  private resolvePickState(points: readonly ForagePoint[], n: number, picked: PickedTable | undefined): Int32Array {
    let out = this.pickStateScratch;
    if (n * 3 > out.length) {
      out = this.pickStateScratch = new Int32Array(Math.max(n * 2, 64) * 3);
    }
    if (picked && picked.size > 0) {
      this.fillPickStateFromTable(points, n, picked, out);
    } else {
      for (let i = 0; i < n; i++) {
        const p = points[i];
        const po = i * 3;
        out[po] = p.fruits > 1 ? p.fruits | 0 : 1;
        out[po + 1] = 0;
        out[po + 2] = 0;
      }
    }
    return out;
  }

  /**
   * The points that show now, the first `n` of `points`, with the height the mark aims at each (`aimY`),
   * where one stands, optionally the `PickedTable` so rendered fruit meshes match remaining count live,
   * and optionally pre-populated `[remaining, pickedCount, pickedMask]` triples from `Forage.sift()`.
   */
  show(
    points: readonly ForagePoint[],
    n: number,
    aimY: Float32Array,
    at: { readonly x: number; readonly y: number; readonly z: number },
    picked?: PickedTable,
    pickState?: Int32Array,
  ): void {
    this.here[0] = at.x;
    this.here[1] = at.y;
    this.here[2] = at.z;
    this.lastPoints = points;
    this.lastN = n;
    this.lastAimY = aimY;
    this.lastPicked = picked;
    this.lastPickState = pickState;
    const ps = pickState && pickState.length >= n * 3 ? pickState : this.resolvePickState(points, n, picked);
    this.write(points, n, aimY, ps, false);
    if (this.garden) this.writeGarden(points, n, aimY, ps);
  }

  /**
   * (the garden's look) Its picture of the points that show: each sample kind's plant in range, and each of its pieces
   * still to be picked, where the aim tests them (families.ts evalFruitSlot).
   */
  private writeGarden(points: readonly ForagePoint[], n: number, aimY: Float32Array, pickState: Int32Array): void {
    const g = this.garden!;
    const hx = this.here[0];
    const hy = this.here[1];
    const hz = this.here[2];
    const o = this.stage.origin;
    g.begin(hx - o.x, hy - o.y, hz - o.z);
    if (this.e4Visuals) {
      const far2 = FRUIT_DRAW_M * FRUIT_DRAW_M;
      const slotQ = this.slotScratch;
      for (let i = 0; i < n; i++) {
        const rem = pickState[i * 3];
        if (rem <= 0) continue;
        const p = points[i];
        const kindId = FORAGE_KINDS[p.kind].id;
        if (!isGardenSample(kindId)) continue;
        const dx = p.x - hx;
        const dz = p.z - hz;
        if (dx * dx + dz * dz > far2) continue;
        const layer = PLANT_LAYER[p.plant];
        const y = (layer === 0 && PLANT_FLOATS[p.plant] !== 0 ? aimY[i] - AIM_OVER_WATER + 0.01 : p.y) - hy;
        g.plant(kindId, dx, y, dz, p.yaw, gardenScale(p.size));
        const total = p.fruits > 1 ? p.fruits | 0 : 1;
        const pickedN = pickState[i * 3 + 1];
        const mask = pickState[i * 3 + 2];
        const cs = Math.cos(p.yaw);
        const sn = Math.sin(p.yaw);
        slotQ.kindId = kindId;
        slotQ.layer = layer === 0 ? 'ground' : layer === 1 ? 'shrub' : 'tree';
        slotQ.on = p.on;
        slotQ.plantAcross = 1;
        slotQ.plantUp = 1;
        slotQ.size = p.size;
        slotQ.total = total;
        for (let s = 0; s < total; s++) {
          if (mask > 0) {
            if (s < 30 && (mask & (1 << s)) !== 0) continue;
          } else if (pickedN > 0 && s >= total - pickedN) continue;
          slotQ.slot = s;
          evalFruitSlot(slotQ);
          g.piece(kindId, dx + slotQ.x * cs + slotQ.z * sn, y + slotQ.y, dz - slotQ.x * sn + slotQ.z * cs, p.yaw, slotQ.yaw, slotQ.across);
        }
      }
    }
    g.end();
    this.gardenWaits = !g.ready;
  }

  /** (the garden's look) its picture made again from what the view was last told */
  private rewriteGarden(): void {
    if (!this.garden || !this.lastPoints || !this.lastAimY) return;
    const ps =
      this.lastPicked || !this.lastPickState || this.lastPickState.length < this.lastN * 3
        ? this.resolvePickState(this.lastPoints, this.lastN, this.lastPicked)
        : this.lastPickState;
    this.writeGarden(this.lastPoints, this.lastN, this.lastAimY, ps);
  }

  private write(
    points: readonly ForagePoint[],
    n: number,
    aimY: Float32Array,
    pickState: Int32Array,
    retry: boolean,
  ): void {
    // the batch as it was, to carry over when each point appeared (skip swap on capacity-growth retry)
    if (!retry) {
      const lk = this.lastKeys;
      const lb = this.lastBorn;
      this.lastKeys = this.keys;
      this.lastBorn = this.born;
      this.keys = lk;
      this.born = lb;
      this.lastCount = this.count;
    }
    const hx = this.here[0];
    const hy = this.here[1];
    const hz = this.here[2];
    const a = this.anchor;
    a[0] = hx;
    a[1] = hy;
    a[2] = hz;
    const o = this.stage.origin;
    this.mesh.position.set(hx - o.x, hy - o.y, hz - o.z);
    const glintM = (this.mark ? 1e9 : this.hintM) + GLINT_MARGIN_M;
    const glintM2 = glintM * glintM;
    const plantM2 = PLANT_M * PLANT_M;
    const fruitM2 = FRUIT_DRAW_M * FRUIT_DRAW_M;
    const e4 = this.e4Visuals;
    const ws = this.writeScratch;

    let c = 0;
    let sc = 0;
    let fc = 0;

    for (let i = 0; i < n; i++) {
      const po = i * 3;
      const rem = pickState[po];
      if (rem <= 0) continue;
      const pickedN = pickState[po + 1];
      const mask = pickState[po + 2];

      const p = points[i];
      const pi = p.plant;
      const ki = p.kind;
      const total = p.fruits > 1 ? p.fruits | 0 : 1;

      const isGround = PLANT_LAYER[pi] === 0;
      const dx = p.x - hx;
      const dz = p.z - hz;
      const d2 = dx * dx + dz * dz;
      const wantFruit = e4 && d2 <= fruitM2;
      const wantBase = isGround ? d2 <= plantM2 || d2 <= glintM2 : d2 <= glintM2;
      if (!wantBase && !wantFruit) continue;
      // Only hide legacy ground geometry when E4 individual meshes are actually in draw range
      const hideGroundBase = wantFruit && isGround && KIND_REPLACES[ki] !== 0;
      const fam = isGround ? (hideGroundBase ? ONLY_GLINT : PLANT_FAM[pi]) : ONLY_GLINT;

      if (wantBase && c >= this.capacity - DYING) {
        this.grow(this.capacity * 2);
        this.write(points, n, aimY, pickState, true);
        return;
      }

      ws[WS_DX] = dx;
      ws[WS_DZ] = dz;
      if (wantBase) {
        this.fillBorn(p, c);
      } else {
        ws[WS_BORN] = LONG_AGO;
        ws[WS_BORN_REL] = LONG_AGO;
      }
      // Trees & shrubs already fade smoothly via `uFade` (52..65 m); never reset their E4 canopy/fruit growth when crossing `glintM`
      ws[WS_E4_BORN_REL] = isGround ? ws[WS_BORN_REL] : LONG_AGO;
      const glow = KIND_GLOW[ki];

      // Compute plant dimensions (needed for base, sample, and fruit layout)
      let plantY = p.y;
      if (isGround) {
        const k = PLANT_GROUND_K[pi];
        ws[WS_ACROSS] = Math.max(LEAST_ACROSS, PLANT_CROWN[pi] * p.size * k);
        ws[WS_UP] = Math.max(LEAST_UP, PLANT_HEIGHT[pi] * p.size * k);
        if (PLANT_FLOATS[pi] !== 0) plantY = aimY[i] - AIM_OVER_WATER + 0.01;
      } else {
        ws[WS_ACROSS] = Math.max(LEAST_ACROSS, PLANT_CROWN[pi] * p.size);
        ws[WS_UP] = Math.max(LEAST_UP, PLANT_HEIGHT[pi] * p.size);
      }
      ws[WS_PLANT_Y] = plantY;
      ws[WS_CS] = Math.cos(p.yaw);
      ws[WS_SN] = Math.sin(p.yaw);

      // 1. Base plant / glint instance
      if (wantBase) {
        this.emitBase(p, aimY, i, c, fam, glow, isGround);
        c++;
      }

      // 2. E4 high-detail botanical canopy/base overlay + 3. D1/E4 individual removable fruit meshes
      if (wantFruit) {
        const kindId = FORAGE_KINDS[ki].id;
        const sampleFam = KIND_SAMPLE_FAM[ki];
        if (sampleFam >= 0) {
          if (sc >= this.sampleCapacity - DYING) {
            this.growSamples(this.sampleCapacity * 2);
            this.write(points, n, aimY, pickState, true);
            return;
          }
          this.emitSample(p, sc, sampleFam, glow, kindId);
          sc++;
        }

        const nextFc = this.emitFruits(
          p,
          kindId,
          KIND_IS_MUSHROOM[ki] !== 0,
          total,
          pickedN,
          mask,
          KIND_FRUIT_FAM[ki],
          glow,
          fc,
        );
        if (nextFc < 0) {
          this.growFruits(this.fruitCapacity * 2);
          this.write(points, n, aimY, pickState, true);
          return;
        }
        fc = nextFc;
      }
    }

    this.count = c;
    this.sampleCount = sc;
    this.fruitCount = fc;
    this.appendDying(e4);
    this.since = 0;
    this.state.z = 0;
    this.markBuffersDirty(e4);
  }

  /** write one base plant / glint instance at index `c` (reads floats from `writeScratch`, zero float params) */
  private emitBase(
    p: ForagePoint,
    aimY: Float32Array,
    i: number,
    c: number,
    fam: number,
    glow: number,
    isGround: boolean,
  ): void {
    const ws = this.writeScratch;
    this.keys[c] = p.key;
    this.born[c] = ws[WS_BORN];
    let across = LEAST_ACROSS;
    let up = LEAST_UP;
    let y = p.y;
    let lift: number;
    if (fam === ONLY_GLINT) {
      y = isGround ? ws[WS_PLANT_Y] : aimY[i];
      lift = isGround ? ws[WS_UP] + GLINT_LIFT : GLINT_LIFT + (PLANT_LAYER[p.plant] === 2 && !p.on ? 0.2 : 0);
    } else {
      across = ws[WS_ACROSS];
      up = ws[WS_UP];
      y = ws[WS_PLANT_Y];
      lift = up + GLINT_LIFT;
    }
    const cs = ws[WS_CS];
    const sn = ws[WS_SN];
    const m = this.matrix;
    const mo = c * 16;
    m[mo] = cs * across;
    m[mo + 1] = 0;
    m[mo + 2] = -sn * across;
    m[mo + 3] = 0;
    m[mo + 4] = 0;
    m[mo + 5] = up;
    m[mo + 6] = 0;
    m[mo + 7] = 0;
    m[mo + 8] = sn * across;
    m[mo + 9] = 0;
    m[mo + 10] = cs * across;
    m[mo + 11] = 0;
    m[mo + 12] = ws[WS_DX];
    m[mo + 13] = y - this.anchor[1];
    m[mo + 14] = ws[WS_DZ];
    m[mo + 15] = 1;
    const t = this.tints;
    const o = p.plant * 6;
    this.tintA[c * 3] = t[o];
    this.tintA[c * 3 + 1] = t[o + 1];
    this.tintA[c * 3 + 2] = t[o + 2];
    this.tintB[c * 3] = t[o + 3];
    this.tintB[c * 3 + 1] = t[o + 4];
    this.tintB[c * 3 + 2] = t[o + 5];
    this.data[c * 4] = fam;
    this.data[c * 4 + 1] = glow;
    this.data[c * 4 + 2] = ws[WS_BORN_REL];
    this.data[c * 4 + 3] = NEVER;
    this.more[c * 2] = lift;
    this.more[c * 2 + 1] = p.vary;
  }

  /** write one E4 sample canopy/base overlay instance at index `sc` (reads floats from `writeScratch`, zero float params) */
  private emitSample(p: ForagePoint, sc: number, sampleFam: number, glow: number, kindId: string): void {
    const ws = this.writeScratch;
    let sAcross = ws[WS_ACROSS];
    let sUp = ws[WS_UP];
    if (kindId === 'wild_apple') {
      const sz = Math.max(0.75, Math.min(1.25, p.size));
      sAcross = sz;
      sUp = sz;
    }
    const cs = ws[WS_CS];
    const sn = ws[WS_SN];
    const sm = this.sampleMatrix;
    const smo = sc * 16;
    sm[smo] = cs * sAcross;
    sm[smo + 1] = 0;
    sm[smo + 2] = -sn * sAcross;
    sm[smo + 3] = 0;
    sm[smo + 4] = 0;
    sm[smo + 5] = sUp;
    sm[smo + 6] = 0;
    sm[smo + 7] = 0;
    sm[smo + 8] = sn * sAcross;
    sm[smo + 9] = 0;
    sm[smo + 10] = cs * sAcross;
    sm[smo + 11] = 0;
    sm[smo + 12] = ws[WS_DX];
    sm[smo + 13] = ws[WS_PLANT_Y] - this.anchor[1];
    sm[smo + 14] = ws[WS_DZ];
    sm[smo + 15] = 1;
    const t = this.tints;
    const o = p.plant * 6;
    this.sampleTintA[sc * 3] = t[o];
    this.sampleTintA[sc * 3 + 1] = t[o + 1];
    this.sampleTintA[sc * 3 + 2] = t[o + 2];
    this.sampleTintB[sc * 3] = t[o + 3];
    this.sampleTintB[sc * 3 + 1] = t[o + 4];
    this.sampleTintB[sc * 3 + 2] = t[o + 5];
    this.sampleData[sc * 4] = sampleFam;
    this.sampleData[sc * 4 + 1] = glow;
    this.sampleData[sc * 4 + 2] = ws[WS_E4_BORN_REL];
    this.sampleData[sc * 4 + 3] = NEVER;
    this.sampleMore[sc * 2] = 0;
    this.sampleMore[sc * 2 + 1] = p.vary;
    this.sampleKeys[sc] = p.key;
  }

  /**
   * Write D1/E4 individual removable fruit instances for `p` starting at `fc`.
   * Returns updated `fc`, or `-1` when `fruitCapacity` must grow and retry (zero float params).
   */
  private emitFruits(
    p: ForagePoint,
    kindId: string,
    usePlantTint: boolean,
    total: number,
    pickedN: number,
    mask: number,
    fruitFam: number,
    glow: number,
    fc: number,
  ): number {
    const ws = this.writeScratch;
    const cs = ws[WS_CS];
    const sn = ws[WS_SN];
    const dx = ws[WS_DX];
    const dz = ws[WS_DZ];
    const plantY = ws[WS_PLANT_Y];
    const ay = this.anchor[1];
    const e4BornRel = ws[WS_E4_BORN_REL];
    // Mushrooms use plant.tint so fly_agaric preserves exact red/white shader polka-dot palette
    const fSrc = usePlantTint ? this.tints : this.fruitTints;
    const fo = (usePlantTint ? p.plant : p.kind) * 6;
    const fLimit = this.fruitCapacity - DYING_FRUITS;

    const slotQ = this.slotScratch;
    slotQ.kindId = kindId;
    const plLayer = PLANT_LAYER[p.plant];
    slotQ.layer = plLayer === 0 ? 'ground' : plLayer === 1 ? 'shrub' : 'tree';
    slotQ.on = p.on;
    slotQ.plantAcross = ws[WS_ACROSS];
    slotQ.plantUp = ws[WS_UP];
    slotQ.size = p.size;
    slotQ.total = total;

    for (let s = 0; s < total; s++) {
      if (mask > 0) {
        if (s < 30 && (mask & (1 << s)) !== 0) continue;
      } else if (pickedN > 0 && s >= total - pickedN) {
        continue;
      }
      if (fc >= fLimit) return -1;
      slotQ.slot = s;
      evalFruitSlot(slotQ);
      const fx = dx + slotQ.x * cs + slotQ.z * sn;
      const fy = plantY + slotQ.y - ay;
      const fz = dz - slotQ.x * sn + slotQ.z * cs;
      const fyaw = p.yaw + slotQ.yaw;
      const fcs = Math.cos(fyaw);
      const fsn = Math.sin(fyaw);
      const fm = this.fruitMatrix;
      const fmo = fc * 16;
      fm[fmo] = fcs * slotQ.across;
      fm[fmo + 1] = 0;
      fm[fmo + 2] = -fsn * slotQ.across;
      fm[fmo + 3] = 0;
      fm[fmo + 4] = 0;
      fm[fmo + 5] = slotQ.up;
      fm[fmo + 6] = 0;
      fm[fmo + 7] = 0;
      fm[fmo + 8] = fsn * slotQ.across;
      fm[fmo + 9] = 0;
      fm[fmo + 10] = fcs * slotQ.across;
      fm[fmo + 11] = 0;
      fm[fmo + 12] = fx;
      fm[fmo + 13] = fy;
      fm[fmo + 14] = fz;
      fm[fmo + 15] = 1;
      this.fruitTintA[fc * 3] = fSrc[fo];
      this.fruitTintA[fc * 3 + 1] = fSrc[fo + 1];
      this.fruitTintA[fc * 3 + 2] = fSrc[fo + 2];
      this.fruitTintB[fc * 3] = fSrc[fo + 3];
      this.fruitTintB[fc * 3 + 1] = fSrc[fo + 4];
      this.fruitTintB[fc * 3 + 2] = fSrc[fo + 5];
      this.fruitData[fc * 4] = fruitFam;
      this.fruitData[fc * 4 + 1] = glow;
      this.fruitData[fc * 4 + 2] = e4BornRel;
      this.fruitData[fc * 4 + 3] = NEVER;
      this.fruitMore[fc * 2] = 0;
      this.fruitMore[fc * 2 + 1] = (p.vary + s * 0.23) % 1;
      this.fruitKeys[fc] = p.key;
      this.fruitSlots[fc] = s;
      fc++;
    }
    return fc;
  }

  /** append still-shrinking picked base points, sample overlays, and individual fruits (moved to the new anchor) */
  private appendDying(e4: boolean): void {
    const ax = this.anchor[0];
    const ay = this.anchor[1];
    const az = this.anchor[2];
    let c = this.count;
    for (let k = 0; k < DYING; k++) {
      const age = this.clock - this.dyingAt[k];
      if (age > SHRINK_S + 0.1) continue;
      const d = this.dying;
      const o = k * 28;
      copy(d, o, this.matrix, c * 16, 16);
      this.matrix[c * 16 + 12] = d[o + 12] + (this.dyingBase[k * 3] - ax);
      this.matrix[c * 16 + 13] = d[o + 13] + (this.dyingBase[k * 3 + 1] - ay);
      this.matrix[c * 16 + 14] = d[o + 14] + (this.dyingBase[k * 3 + 2] - az);
      copy(d, o + 16, this.tintA, c * 3, 3);
      copy(d, o + 19, this.tintB, c * 3, 3);
      copy(d, o + 22, this.data, c * 4, 4);
      this.data[c * 4 + 2] = LONG_AGO;
      this.data[c * 4 + 3] = -age;
      copy(d, o + 26, this.more, c * 2, 2);
      this.keys[c] = this.dyingKey[k];
      this.born[c] = LONG_AGO;
      c++;
    }
    this.count = c;

    if (!e4) return;
    let sc = this.sampleCount;
    for (let k = 0; k < DYING; k++) {
      const age = this.clock - this.dyingSamplesAt[k];
      if (age > SHRINK_S + 0.1) continue;
      if (sc >= this.sampleCapacity) break;
      const d = this.dyingSamples;
      const o = k * 28;
      copy(d, o, this.sampleMatrix, sc * 16, 16);
      this.sampleMatrix[sc * 16 + 12] = d[o + 12] + (this.dyingSamplesBase[k * 3] - ax);
      this.sampleMatrix[sc * 16 + 13] = d[o + 13] + (this.dyingSamplesBase[k * 3 + 1] - ay);
      this.sampleMatrix[sc * 16 + 14] = d[o + 14] + (this.dyingSamplesBase[k * 3 + 2] - az);
      copy(d, o + 16, this.sampleTintA, sc * 3, 3);
      copy(d, o + 19, this.sampleTintB, sc * 3, 3);
      copy(d, o + 22, this.sampleData, sc * 4, 4);
      this.sampleData[sc * 4 + 2] = LONG_AGO;
      this.sampleData[sc * 4 + 3] = -age;
      copy(d, o + 26, this.sampleMore, sc * 2, 2);
      this.sampleKeys[sc] = this.dyingSamplesKey[k];
      sc++;
    }
    this.sampleCount = sc;

    let fc = this.fruitCount;
    for (let k = 0; k < DYING_FRUITS; k++) {
      const age = this.clock - this.dyingFruitsAt[k];
      if (age > SHRINK_S + 0.1) continue;
      if (fc >= this.fruitCapacity) break;
      const d = this.dyingFruits;
      const o = k * 28;
      copy(d, o, this.fruitMatrix, fc * 16, 16);
      this.fruitMatrix[fc * 16 + 12] = d[o + 12] + (this.dyingFruitsBase[k * 3] - ax);
      this.fruitMatrix[fc * 16 + 13] = d[o + 13] + (this.dyingFruitsBase[k * 3 + 1] - ay);
      this.fruitMatrix[fc * 16 + 14] = d[o + 14] + (this.dyingFruitsBase[k * 3 + 2] - az);
      copy(d, o + 16, this.fruitTintA, fc * 3, 3);
      copy(d, o + 19, this.fruitTintB, fc * 3, 3);
      copy(d, o + 22, this.fruitData, fc * 4, 4);
      this.fruitData[fc * 4 + 2] = LONG_AGO;
      this.fruitData[fc * 4 + 3] = -age;
      copy(d, o + 26, this.fruitMore, fc * 2, 2);
      this.fruitKeys[fc] = this.dyingFruitsKey[k];
      this.fruitSlots[fc] = this.dyingFruitsSlot[k];
      fc++;
    }
    this.fruitCount = fc;
  }

  /** push updated instance counts and dirty flags to GPU attributes without repeated `getAttribute()` lookups */
  private markBuffersDirty(e4: boolean): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.tintAAttr.needsUpdate = true;
    this.tintBAttr.needsUpdate = true;
    this.dataAttr.needsUpdate = true;
    this.moreAttr.needsUpdate = true;

    this.sampleMesh.visible = e4;
    this.sampleMesh.count = this.sampleCount;
    if (this.sampleCount > 0) {
      this.sampleMesh.instanceMatrix.needsUpdate = true;
      this.sampleTintAAttr.needsUpdate = true;
      this.sampleTintBAttr.needsUpdate = true;
      this.sampleDataAttr.needsUpdate = true;
      this.sampleMoreAttr.needsUpdate = true;
    }

    this.fruitMesh.visible = e4;
    this.fruitMesh.count = this.fruitCount;
    if (this.fruitCount > 0) {
      this.fruitMesh.instanceMatrix.needsUpdate = true;
      this.fruitTintAAttr.needsUpdate = true;
      this.fruitTintBAttr.needsUpdate = true;
      this.fruitDataAttr.needsUpdate = true;
      this.fruitMoreAttr.needsUpdate = true;
    }
  }

  /**
   * Choose the unpicked fruit slot on `point` closest to the player's aim ray `(eye, dir)` (zero-alloc).
   * Handles both exact `pickedMask` and count-only restored `pickedCount`, plus aquatic water-surface `baseY`.
   * Returns `-1` when no unpicked slot remains.
   */
  nearestFruitSlot(
    point: ForagePoint,
    pickedMask: number,
    eye: { readonly x: number; readonly y: number; readonly z: number },
    dir: { readonly x: number; readonly y: number; readonly z: number },
    pickedCount = 0,
    baseY = point.y,
  ): number {
    const total = point.fruits > 1 ? point.fruits | 0 : 1;
    const plant = PLANTS[point.plant];
    const kindId = FORAGE_KINDS[point.kind].id;
    const slotQ = this.slotScratch;
    slotQ.kindId = kindId;
    slotQ.layer = plant.layer;
    slotQ.on = point.on;
    slotQ.size = point.size;
    fillPlantScale(plant, slotQ);
    slotQ.total = total;
    const cs = Math.cos(point.yaw);
    const sn = Math.sin(point.yaw);
    let best = -1;
    let bestScore = Infinity;
    for (let s = 0; s < total; s++) {
      if (pickedMask > 0) {
        if (s < 30 && (pickedMask & (1 << s)) !== 0) continue;
      } else if (pickedCount > 0 && s >= total - pickedCount) {
        continue;
      }
      slotQ.slot = s;
      evalFruitSlot(slotQ);
      const wx = point.x + slotQ.x * cs + slotQ.z * sn;
      const wy = baseY + slotQ.y + slotQ.cy;
      const wz = point.z - slotQ.x * sn + slotQ.z * cs;
      const rx = wx - eye.x;
      const ry = wy - eye.y;
      const rz = wz - eye.z;
      const along = Math.max(0, rx * dir.x + ry * dir.y + rz * dir.z);
      const px = rx - dir.x * along;
      const py = ry - dir.y * along;
      const pz = rz - dir.z * along;
      const score = px * px + py * py + pz * pz + along * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  /** record one shrinking fruit instance into the `dyingFruits` ring buffer */
  private killFruitInstance(at: number, pickTime: number, clockOffset: number): void {
    this.fruitData[at * 4 + 3] = pickTime;
    let k = 0;
    for (let i = 1; i < DYING_FRUITS; i++) if (this.dyingFruitsAt[i] < this.dyingFruitsAt[k]) k = i;
    const d = this.dyingFruits;
    const o = k * 28;
    copy(this.fruitMatrix, at * 16, d, o, 16);
    this.dyingFruitsBase[k * 3] = this.anchor[0];
    this.dyingFruitsBase[k * 3 + 1] = this.anchor[1];
    this.dyingFruitsBase[k * 3 + 2] = this.anchor[2];
    copy(this.fruitTintA, at * 3, d, o + 16, 3);
    copy(this.fruitTintB, at * 3, d, o + 19, 3);
    copy(this.fruitData, at * 4, d, o + 22, 4);
    copy(this.fruitMore, at * 2, d, o + 26, 2);
    this.dyingFruitsAt[k] = this.clock - clockOffset;
    this.dyingFruitsKey[k] = this.fruitKeys[at];
    this.dyingFruitsSlot[k] = this.fruitSlots[at];
  }

  /**
   * A fruit (or the final fruit) of `point` was picked:
   * - When `remaining > 0`: ONLY the specific plucked fruit mesh shrinks/disappears immediately; remaining fruits & glint stay!
   * - When `remaining <= 0` (depleted, or legacy 1-arg call): last fruit(s), glint, and base/sample shrink away cleanly.
   */
  picked(point: ForagePoint, remaining = 0, slotIndex = -1, speed = 1): void {
    const shrinkBoost = speed > 1 ? SHRINK_S * (1 - 1 / speed) : 0;
    const pickTime = this.since - shrinkBoost;
    // (the garden's look: a sample's piece is gone with its next picture — made again at the next frame's update)
    if (this.garden && isGardenSample(FORAGE_KINDS[point.kind].id)) this.gardenWaits = true;

    // 1. Immediately shrink/remove the specific picked fruit mesh (or all remaining fruits if depleted)
    if (this.e4Visuals && this.fruitCount > 0) {
      let touchedFruit = false;
      if (remaining > 0) {
        let hit = -1;
        for (let i = 0; i < this.fruitCount; i++) {
          if (this.fruitKeys[i] !== point.key || this.fruitData[i * 4 + 3] < 1e5) continue;
          if (slotIndex < 0 || this.fruitSlots[i] === slotIndex) {
            hit = i;
            break;
          }
        }
        if (hit >= 0) {
          this.killFruitInstance(hit, pickTime, shrinkBoost);
          touchedFruit = true;
        }
      } else {
        for (let i = 0; i < this.fruitCount; i++) {
          if (this.fruitKeys[i] !== point.key || this.fruitData[i * 4 + 3] < 1e5) continue;
          this.killFruitInstance(i, pickTime, shrinkBoost);
          touchedFruit = true;
        }
      }
      if (touchedFruit) this.fruitDataAttr.needsUpdate = true;
    }

    // Partial pick: keep base plant, sample canopy, and glint alive!
    if (remaining > 0) return;

    // 2. Depleted: shrink sample canopy/base overlay cleanly
    if (this.e4Visuals && this.sampleCount > 0) {
      for (let i = 0; i < this.sampleCount; i++) {
        if (this.sampleKeys[i] !== point.key || this.sampleData[i * 4 + 3] < 1e5) continue;
        this.sampleData[i * 4 + 3] = pickTime;
        this.sampleDataAttr.needsUpdate = true;
        let k = 0;
        for (let j = 1; j < DYING; j++) if (this.dyingSamplesAt[j] < this.dyingSamplesAt[k]) k = j;
        const d = this.dyingSamples;
        const o = k * 28;
        copy(this.sampleMatrix, i * 16, d, o, 16);
        this.dyingSamplesBase[k * 3] = this.anchor[0];
        this.dyingSamplesBase[k * 3 + 1] = this.anchor[1];
        this.dyingSamplesBase[k * 3 + 2] = this.anchor[2];
        copy(this.sampleTintA, i * 3, d, o + 16, 3);
        copy(this.sampleTintB, i * 3, d, o + 19, 3);
        copy(this.sampleData, i * 4, d, o + 22, 4);
        copy(this.sampleMore, i * 2, d, o + 26, 2);
        this.dyingSamplesAt[k] = this.clock - shrinkBoost;
        this.dyingSamplesKey[k] = point.key;
        break;
      }
    }

    // 3. Depleted: base plant shrinks away & glint vanishes at once
    let at = -1;
    for (let i = 0; i < this.count; i++) {
      if (this.keys[i] === point.key && this.data[i * 4 + 3] > 1e5) {
        at = i;
        break;
      }
    }
    if (at < 0) return;
    this.data[at * 4 + 3] = pickTime;
    this.dataAttr.needsUpdate = true;
    let k = 0;
    for (let i = 1; i < DYING; i++) if (this.dyingAt[i] < this.dyingAt[k]) k = i;
    const d = this.dying;
    const o = k * 28;
    copy(this.matrix, at * 16, d, o, 16);
    this.dyingBase[k * 3] = this.anchor[0];
    this.dyingBase[k * 3 + 1] = this.anchor[1];
    this.dyingBase[k * 3 + 2] = this.anchor[2];
    copy(this.tintA, at * 3, d, o + 16, 3);
    copy(this.tintB, at * 3, d, o + 19, 3);
    copy(this.data, at * 4, d, o + 22, 4);
    copy(this.more, at * 2, d, o + 26, 2);
    this.dyingAt[k] = this.clock - shrinkBoost;
    this.dyingKey[k] = point.key;
  }

  /** once a frame, the floating origin final */
  update(dt: number, _ctx: GameContext, x: number, y: number, z: number, hintM: number, mark: boolean): void {
    this.clock += dt;
    this.since += dt;
    this.here[0] = x;
    this.here[1] = y;
    this.here[2] = z;
    this.hintM = hintM;
    this.mark = mark;
    const o = this.stage.origin;
    this.mesh.position.set(this.anchor[0] - o.x, this.anchor[1] - o.y, this.anchor[2] - o.z);
    this.eye.set(x - o.x, y + 1.2 - o.y, z - o.z);
    this.state.set(hintM, mark ? 1 : 0, this.since, 0);
    if (this.garden !== null) this.tickGarden();
  }

  /** (the garden's look) a frame of it: it follows the batch's anchor, and makes its picture again when that is due (kept out of update(): that must stay small enough to be inlined) */
  private tickGarden(): void {
    const g = this.garden!;
    const o = this.stage.origin;
    g.place(this.anchor[0] - o.x, this.anchor[1] - o.y, this.anchor[2] - o.z);
    if (this.gardenWaits && (g.ready || this.since > 0.25)) {
      this.gardenWaits = false;
      this.rewriteGarden();
    }
  }

  clear(): void {
    this.count = 0;
    this.lastCount = 0;
    this.sampleCount = 0;
    this.fruitCount = 0;
    this.mesh.count = 0;
    this.sampleMesh.count = 0;
    this.fruitMesh.count = 0;
    this.dyingAt.fill(LONG_AGO);
    this.dyingSamplesAt.fill(LONG_AGO);
    this.dyingFruitsAt.fill(LONG_AGO);
    this.lastPoints = null;
    this.lastN = 0;
    this.lastAimY = null;
    this.lastPicked = undefined;
    this.lastPickState = undefined;
    this.garden?.clear();
  }

  dispose(): void {
    this.garden?.dispose();
    this.mesh.removeFromParent();
    this.atlas.geometry.dispose();
    this.sampleAtlas.geometry.dispose();
    this.fruitAtlas.geometry.dispose();
    this.material.dispose();
  }

  /** what the batches cost to draw now: draw calls, instances, triangles handed to the renderer, and drawn triangles */
  stats(): {
    calls: number;
    instances: number;
    triangles: number;
    drawn: number;
    sampleInstances: number;
    fruitInstances: number;
    e4Visuals: boolean;
  } {
    let drawn = 0;
    for (let i = 0; i < this.count; i++) {
      const fam = this.data[i * 4];
      drawn += 2 + (fam >= 0 ? (this.atlas.triangles[fam] ?? 0) : 0);
    }
    let sampleDrawn = 0;
    for (let i = 0; i < this.sampleCount; i++) {
      const fam = this.sampleData[i * 4];
      sampleDrawn += fam >= 0 ? (this.sampleAtlas.triangles[fam] ?? 0) : 0;
    }
    let fruitDrawn = 0;
    for (let i = 0; i < this.fruitCount; i++) {
      const fam = this.fruitData[i * 4];
      fruitDrawn += fam >= 0 ? (this.fruitAtlas.triangles[fam] ?? 0) : 0;
    }
    const calls =
      (this.count > 0 ? 1 : 0) +
      (this.e4Visuals && this.sampleCount > 0 ? 1 : 0) +
      (this.e4Visuals && this.fruitCount > 0 ? 1 : 0);
    const triangles =
      this.count * this.atlas.total +
      (this.e4Visuals ? this.sampleCount * this.sampleAtlas.total + this.fruitCount * this.fruitAtlas.total : 0);
    return {
      calls,
      instances: this.count,
      triangles,
      drawn: drawn + (this.e4Visuals ? sampleDrawn + fruitDrawn : 0),
      sampleInstances: this.e4Visuals ? this.sampleCount : 0,
      fruitInstances: this.e4Visuals ? this.fruitCount : 0,
      e4Visuals: this.e4Visuals,
    };
  }
}
