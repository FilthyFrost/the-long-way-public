/**
 * 11 bespoke 3D golden crops + dedicated Stage-0 baby sprout + Stage-2/3 crop-specific 3D flower clusters.
 *
 * Every single one of the 11 golden plant ingredients has its own unmistakable 3D silhouette:
 *   apple      — branching wooden sapling with round crown & pink-white blossoms
 *   lemon      — glossy dark emerald citrus tree with crisp snow-white blossoms
 *   tomato     — climbing vine up a bamboo cane with yellow star blossoms
 *   chili      — dense pepper shrub with dainty white hanging flowers
 *   potato     — bushy leaf mound with pale lavender-white flowers over surface tubers
 *   watermelon — wide trailing vine spilling over the pot rim with golden squash flowers
 *   onion      — upright hollow tubular scallion shoots + white umbel bud
 *   garlic     — flat arching sword leaves + tall curling garlic scape flower bud
 *   cabbage    — wide blue-green cupped outer rosette leaves cradling a tight central head
 *   lettuce    — bright lime-green frilled loose upright leaf rosette
 *   rice       — arching emerald paddy blades + drooping golden grain panicles
 */
import * as THREE from 'three';
import { CROP_INFO, type CropId } from '../../../../core/v3/nd/items';
import { T_HERB, T_ROUND, T_ROSETTE } from '../../../scene/flora/atlas';
import { draw, LIMB, smooth, TAU, TWIG, V3, type Clump, type Plan, type Tube } from '../../../scene/flora/kit';
import { mulberry } from '../../../scene/vegetation';
import { surfaceMaterial } from '../../../render/materials';

export interface CropLook {
  /** leaf, bark (the crowns' material: aLook.z, .w), whether it is drawn bright */
  leaf: number;
  second: number;
  bright: boolean;
}

type Habit = 'tree' | 'citrus' | 'cane' | 'bush' | 'mound' | 'trail' | 'onion' | 'garlic' | 'cabbage' | 'lettuce' | 'rice';

interface BloomStyle {
  petalHex: number;
  centerHex: number;
  scale: number;
  /** keep bloom visible even at stage 4 (rice golden grain panicles) */
  keepRipe?: boolean;
  /** panicle style for rice grain ears */
  panicle?: boolean;
}

const HABIT: Readonly<Record<CropId, { habit: Habit; fruit: number; ripe?: number; leaf: number; second: number; bloom: BloomStyle }>> = {
  apple: { habit: 'tree', fruit: 0.56, leaf: 0x6ea342, second: 0x6b4a35, bloom: { petalHex: 0xffd6e0, centerHex: 0xf5d44a, scale: 1.0 } },
  lemon: { habit: 'citrus', fruit: 0.46, leaf: 0x357838, second: 0x5c422c, bloom: { petalHex: 0xfffdf5, centerHex: 0xf7cf38, scale: 0.95 } },
  tomato: { habit: 'cane', fruit: 0.48, leaf: 0x5c943e, second: 0x5d7a3a, bloom: { petalHex: 0xffe033, centerHex: 0xc97b12, scale: 0.85 } },
  chili: { habit: 'bush', fruit: 0.42, leaf: 0x458538, second: 0x506e32, bloom: { petalHex: 0xfbf9f0, centerHex: 0xe6c84a, scale: 0.72 } },
  potato: { habit: 'mound', fruit: 0.56, ripe: 0.66, leaf: 0x689a42, second: 0x587638, bloom: { petalHex: 0xe6dcff, centerHex: 0xf2c938, scale: 0.9 } },
  watermelon: { habit: 'trail', fruit: 0.92, leaf: 0x588a38, second: 0x6a8a42, bloom: { petalHex: 0xffd028, centerHex: 0xd97d14, scale: 1.15 } },
  onion: { habit: 'onion', fruit: 0.52, ripe: 0.78, leaf: 0x5da44e, second: 0x8cc26e, bloom: { petalHex: 0xf4f2e8, centerHex: 0xc6db8c, scale: 0.8 } },
  garlic: { habit: 'garlic', fruit: 0.54, ripe: 0.78, leaf: 0x6ba854, second: 0x88b862, bloom: { petalHex: 0xeadcf2, centerHex: 0xb896cc, scale: 0.92 } },
  cabbage: { habit: 'cabbage', fruit: 1.18, leaf: 0x5f9972, second: 0x4c7e5c, bloom: { petalHex: 0xbce6a4, centerHex: 0x8bc972, scale: 1.0 } },
  lettuce: { habit: 'lettuce', fruit: 0.96, leaf: 0x8bd14f, second: 0x70b43c, bloom: { petalHex: 0xd2f598, centerHex: 0xa4db62, scale: 0.95 } },
  rice: { habit: 'rice', fruit: 0.34, leaf: 0x68a83c, second: 0xa4ba48, bloom: { petalHex: 0xeec142, centerHex: 0xc99220, scale: 1.15, keepRipe: true, panicle: true } },
};

export const CROP_LOOK: Readonly<Record<CropId, CropLook>> = Object.fromEntries(
  (Object.keys(HABIT) as CropId[]).map((id) => [id, { leaf: HABIT[id].leaf, second: HABIT[id].second, bright: true }]),
) as Record<CropId, CropLook>;

export interface CropDrawn {
  /** how big the plant is once it is ripe against its full size */
  ripe: number;
  geometry: THREE.BufferGeometry;
  /** where its fruits hang when it is ripe (the pot's frame, over the soil), and how big each is drawn */
  fruits: THREE.Vector3[];
  fruitScale: number;
  /** where Stage 2-3 flowers (or rice grain ears) sit in the pot's frame */
  blooms: THREE.Vector3[];
  bloomStyle: BloomStyle;
  /** a cane it climbs (tomato): height from soil, null none */
  cane: number | null;
}

const ball = (c: V3, r: number, sy: number, out: V3, o: Partial<Clump> = {}): Clump => ({ c, r, sy, stretch: 1, along: null, shelf: 0.15, curtain: 0, out, open: 0, ...o });

/** a crop's plan at its full size, plus its Stage-2 bloom positions and Stage-4 fruit positions */
function planCrop(crop: CropId, seed: number): { plan: Plan; fruits: V3[]; blooms: V3[]; fruitScale: number; cane: number | null } {
  const random = mulberry(seed);
  const tubes: Tube[] = [];
  const clumps: Clump[] = [];
  const fruits: V3[] = [];
  const blooms: V3[] = [];
  const bears = CROP_INFO[crop].bears;
  const habit = HABIT[crop].habit;
  let H = 0.5;
  let W = 0.25;
  let tile = T_ROUND;
  let cane: number | null = null;
  const turn = random() * TAU;

  if (habit === 'tree' || habit === 'citrus') {
    const citrus = habit === 'citrus';
    H = citrus ? 0.56 : 0.64;
    W = citrus ? 0.24 : 0.27;
    const fork = new V3(0, H * (citrus ? 0.36 : 0.42), 0);
    tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.04, 0), new V3(0.008, H * 0.18, 0), fork]), r0: 0.016, r1: 0.011, cls: LIMB });
    const count = citrus ? 6 : 5;
    for (let i = 0; i < count; i++) {
      const a = turn + i * 2.39996;
      const top = i === 0;
      const ring = top ? 0 : W * (citrus ? 0.44 + 0.18 * random() : 0.5 + 0.2 * random());
      const c = new V3(Math.cos(a) * ring, top ? H * 0.88 : H * (0.58 + 0.14 * random()), Math.sin(a) * ring);
      clumps.push(ball(c, W * (top ? 0.5 : 0.42) * (0.88 + 0.24 * random()), citrus ? 0.9 : 0.8, new V3(Math.cos(a), 0, Math.sin(a))));
      if (i > 0) tubes.push({ curve: new THREE.CatmullRomCurve3([fork.clone(), fork.clone().lerp(c, 0.55).add(new V3(0, 0.028, 0)), c.clone().multiplyScalar(0.9)]), r0: 0.008, r1: 0.004, cls: TWIG });
      const bPos = c.clone().add(new V3(Math.cos(a) * W * 0.45, 0.02, Math.sin(a) * W * 0.45));
      blooms.push(bPos);
      if (i > 0 && fruits.length < bears) fruits.push(c.clone().add(new V3(Math.cos(a) * W * 0.48, -W * 0.14, Math.sin(a) * W * 0.48)));
    }
  } else if (habit === 'cane') {
    H = 0.72;
    W = 0.2;
    tile = T_HERB;
    cane = H + 0.04;
    const pts: V3[] = [];
    for (let k = 0; k <= 6; k++) pts.push(new V3(0.018 * Math.sin(k * 1.9) + 0.012, H * (k / 6), 0.018 * Math.cos(k * 1.7)));
    tubes.push({ curve: new THREE.CatmullRomCurve3(pts), r0: 0.008, r1: 0.004, cls: TWIG });
    for (let i = 0; i < 7; i++) {
      const a = turn + i * 2.2;
      const y = H * (0.18 + 0.8 * (i / 6));
      const c = new V3(Math.cos(a) * W * 0.55, y, Math.sin(a) * W * 0.55);
      clumps.push(ball(c, W * (0.42 - 0.12 * (i / 6)) * (0.85 + 0.3 * random()), 0.75, new V3(Math.cos(a), 0, Math.sin(a)), { droop: 0.3 }));
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0.012, y - 0.03, 0), c.clone().multiplyScalar(0.7).add(new V3(0, 0.02, 0)), c.clone()]), r0: 0.004, r1: 0.002, cls: TWIG });
      if (i >= 1) blooms.push(new V3(Math.cos(a + 0.7) * W * 0.5, y + 0.01, Math.sin(a + 0.7) * W * 0.5));
      if (i >= 1 && fruits.length < bears) fruits.push(new V3(Math.cos(a + 0.9) * W * 0.4, y - 0.06, Math.sin(a + 0.9) * W * 0.4));
    }
  } else if (habit === 'bush') {
    H = 0.46;
    W = 0.23;
    tile = T_HERB;
    const fork = new V3(0, H * 0.34, 0);
    tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.03, 0), new V3(0.008, H * 0.18, 0), fork]), r0: 0.009, r1: 0.006, cls: TWIG });
    for (let i = 0; i < 5; i++) {
      const a = turn + i * 2.39996;
      const top = i === 0;
      const ring = top ? 0 : W * (0.5 + 0.2 * random());
      const c = new V3(Math.cos(a) * ring, top ? H * 0.84 : H * (0.56 + 0.12 * random()), Math.sin(a) * ring);
      clumps.push(ball(c, W * (top ? 0.5 : 0.44) * (0.85 + 0.3 * random()), 0.78, new V3(Math.cos(a), 0, Math.sin(a)), { droop: 0.2 }));
      if (i > 0) tubes.push({ curve: new THREE.CatmullRomCurve3([fork.clone(), fork.clone().lerp(c, 0.5).add(new V3(0, 0.02, 0)), c.clone().multiplyScalar(0.9)]), r0: 0.005, r1: 0.003, cls: TWIG });
      blooms.push(c.clone().add(new V3(Math.cos(a) * W * 0.36, 0.01, Math.sin(a) * W * 0.36)));
      if (i > 0 && fruits.length < bears) fruits.push(c.clone().add(new V3(Math.cos(a) * W * 0.3, -W * 0.42, Math.sin(a) * W * 0.3)));
    }
  } else if (habit === 'mound') {
    H = 0.4;
    W = 0.26;
    tile = T_HERB;
    for (let i = 0; i < 6; i++) {
      const a = turn + i * 2.39996;
      const top = i === 0;
      const ring = top ? 0 : W * (0.45 + 0.25 * random());
      const c = new V3(Math.cos(a) * ring, top ? H * 0.72 : H * (0.35 + 0.2 * random()), Math.sin(a) * ring);
      clumps.push(ball(c, W * 0.5 * (0.8 + 0.35 * random()), 0.7, new V3(Math.cos(a), 0, Math.sin(a))));
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.02, 0), c.clone().multiplyScalar(0.5), c.clone()]), r0: 0.007, r1: 0.004, cls: TWIG });
    }
    for (let k = 0; k < 5; k++) {
      const a = turn + k * 1.25;
      blooms.push(new V3(Math.cos(a) * W * 0.42, H * (0.84 + 0.14 * random()), Math.sin(a) * W * 0.42));
    }
    for (let i = 0; i < bears; i++) {
      const a = turn + 0.6 + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.112, -0.004, Math.sin(a) * 0.112));
    }
  } else if (habit === 'onion') {
    // Bespoke upright hollow tubular scallion shoots radiating neatly upward
    H = 0.42;
    W = 0.14;
    tile = T_HERB;
    for (let i = 0; i < 9; i++) {
      const a = turn + i * (TAU / 9) + 0.12 * random();
      const spread = 0.02 + 0.065 * (0.4 + 0.6 * random());
      const h = H * (0.68 + 0.34 * random());
      const mid = new V3(Math.cos(a) * spread * 0.55, h * 0.55, Math.sin(a) * spread * 0.55);
      const tip = new V3(Math.cos(a) * spread, h, Math.sin(a) * spread);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(Math.cos(a) * 0.012, -0.015, Math.sin(a) * 0.012), mid, tip]), r0: 0.008, r1: 0.0025, cls: TWIG });
      if (i % 2 === 0) clumps.push(ball(mid.clone(), 0.032, 2.2, new V3(Math.cos(a), 0.4, Math.sin(a))));
    }
    blooms.push(new V3(0.01, H * 1.04, -0.01), new V3(-0.02, H * 0.92, 0.02));
    for (let i = 0; i < bears; i++) {
      const a = turn + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.088, 0.002, Math.sin(a) * 0.088));
    }
  } else if (habit === 'garlic') {
    // Bespoke flat arching sword leaves + tall curling central garlic scape with umbel bud
    H = 0.46;
    W = 0.21;
    tile = T_HERB;
    for (let i = 0; i < 7; i++) {
      const a = turn + i * (TAU / 7);
      const mid = new V3(Math.cos(a) * W * 0.5, H * 0.48, Math.sin(a) * W * 0.5);
      const tip = new V3(Math.cos(a) * W * 0.95, H * 0.34, Math.sin(a) * W * 0.95);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.01, 0), mid, tip]), r0: 0.006, r1: 0.002, cls: TWIG });
      clumps.push(ball(mid, 0.048, 0.72, new V3(Math.cos(a), 0.2, Math.sin(a)), { flat: 0.65, droop: 0.4 }));
    }
    // Tall central curling garlic scape
    const scapeTop = new V3(Math.cos(turn) * 0.03, H * 0.96, Math.sin(turn) * 0.03);
    tubes.push({
      curve: new THREE.CatmullRomCurve3([
        new V3(0, -0.01, 0),
        new V3(0, H * 0.52, 0),
        new V3(-Math.cos(turn) * 0.03, H * 0.78, -Math.sin(turn) * 0.03),
        scapeTop,
      ]),
      r0: 0.0065,
      r1: 0.003,
      cls: TWIG,
    });
    blooms.push(scapeTop.clone());
    for (let i = 0; i < bears; i++) {
      const a = turn + 0.4 + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.095, 0.002, Math.sin(a) * 0.095));
    }
  } else if (habit === 'cabbage') {
    // Broad cupped blue-green outer rosette cradling one tight heavy head
    H = 0.21;
    W = 0.28;
    tile = T_ROSETTE;
    for (let i = 0; i < 8; i++) {
      const a = turn + i * (TAU / 8) + 0.12 * random();
      const c = new V3(Math.cos(a) * W * 0.66, H * (0.28 + 0.18 * random()), Math.sin(a) * W * 0.66);
      clumps.push(ball(c, W * 0.4, 0.42, new V3(Math.cos(a), 0.4, Math.sin(a)), { flat: 0.72, shelf: 0.55 }));
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.01, 0), c.clone().multiplyScalar(0.55), c.clone()]), r0: 0.006, r1: 0.003, cls: TWIG });
    }
    blooms.push(new V3(0, H * 0.45, 0));
    fruits.push(new V3(0, 0.012, 0));
  } else if (habit === 'lettuce') {
    // Bright lime-green upright ruffled loose leaf rosette (unmistakably lighter & taller than cabbage)
    H = 0.28;
    W = 0.23;
    tile = T_HERB;
    for (let i = 0; i < 9; i++) {
      const a = turn + i * 2.39996;
      const ring = i < 3 ? W * 0.22 : W * 0.56;
      const y = i < 3 ? H * 0.68 : H * (0.42 + 0.2 * random());
      const c = new V3(Math.cos(a) * ring, y, Math.sin(a) * ring);
      clumps.push(ball(c, W * 0.36 * (0.85 + 0.3 * random()), 0.92, new V3(Math.cos(a), 0.55, Math.sin(a)), { open: 0.35 }));
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.01, 0), c.clone().multiplyScalar(0.5), c.clone()]), r0: 0.004, r1: 0.002, cls: TWIG });
    }
    blooms.push(new V3(-0.04, H * 0.72, 0), new V3(0.04, H * 0.72, 0));
    for (let i = 0; i < bears; i++) {
      const off = (i - (bears - 1) / 2) * 0.11;
      fruits.push(new V3(Math.cos(turn) * off, 0.012, Math.sin(turn) * off));
    }
  } else if (habit === 'rice') {
    // Arching slender emerald paddy blades + tall gracefully nodding golden stalks
    H = 0.64;
    W = 0.22;
    tile = T_HERB;
    for (let i = 0; i < 11; i++) {
      const a = turn + i * (TAU / 11) + 0.15 * random();
      const tall = i < 6;
      const h = tall ? H * (0.82 + 0.2 * random()) : H * (0.5 + 0.2 * random());
      const rMid = W * (tall ? 0.35 : 0.55);
      const rTip = W * (tall ? 0.82 : 0.92);
      const mid = new V3(Math.cos(a) * rMid, h * 0.78, Math.sin(a) * rMid);
      const tip = new V3(Math.cos(a) * rTip, tall ? h * 0.68 : h * 0.42, Math.sin(a) * rTip);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(Math.cos(a) * 0.015, -0.02, Math.sin(a) * 0.015), mid, tip]), r0: 0.0055, r1: 0.002, cls: TWIG });
      if (!tall) clumps.push(ball(mid.clone().multiplyScalar(0.75), 0.046, 1.35, new V3(Math.cos(a), 0.3, Math.sin(a)), { droop: 0.5 }));
      if (tall) blooms.push(tip.clone());
    }
    for (let i = 0; i < bears; i++) {
      const a = turn + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.092, 0.025, Math.sin(a) * 0.092));
    }
  } else {
    // trail (watermelon): wide runners trailing over the pot rim, golden flowers, big melon centered
    H = 0.22;
    W = 0.34;
    tile = T_ROSETTE;
    for (let i = 0; i < 5; i++) {
      const a = turn + i * (TAU / 5) + 0.3 * random();
      const tip = new V3(Math.cos(a) * W * 0.95, -0.06 - 0.06 * random(), Math.sin(a) * W * 0.95);
      const mid = new V3(Math.cos(a) * W * 0.72, H * 0.5, Math.sin(a) * W * 0.72);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, 0, 0), mid, tip]), r0: 0.006, r1: 0.003, cls: TWIG });
      clumps.push(ball(mid.clone().add(new V3(0, 0.03, 0)), W * 0.34, 0.45, new V3(Math.cos(a), 0, Math.sin(a)), { flat: 0.7, shelf: 0.6 }));
      clumps.push(ball(tip.clone().lerp(mid, 0.35), W * 0.24, 0.4, new V3(Math.cos(a), 0, Math.sin(a)), { flat: 0.8, shelf: 0.6 }));
      blooms.push(mid.clone().add(new V3(0, 0.055, 0)));
    }
    fruits.push(new V3(0.0, 0.004, 0.0));
  }

  const centre = new V3(0, H * 0.55, 0);
  const openAt = (at: V3, n: V3): number => Math.min(1, Math.max(0, (0.3 + 0.7 * smooth(Math.hypot(at.x / W, (at.y - centre.y) / (H * 0.6), at.z / W), 0.3, 0.95)) * (0.55 + 0.45 * smooth(n.y, -0.6, 0.6))));
  const plan: Plan = { tubes, clumps, tile, spray: W * 0.42, cards: 40, rRef: W * 0.5, openAt, crownY: H * 0.55, least: [5, 2] };
  return { plan, fruits, blooms, fruitScale: HABIT[crop].fruit, cane };
}

/** a crop drawn near, within the budget of a shrub */
export function drawCrop(crop: CropId, seed: number): CropDrawn {
  const { plan, fruits, blooms, fruitScale, cane } = planCrop(crop, seed);
  const d = draw(plan, 0, 950, seed);
  return { geometry: d.geometry, fruits, blooms, bloomStyle: HABIT[crop].bloom, fruitScale, cane, ripe: HABIT[crop].ripe ?? 1 };
}

// ------------------------------------------------------------------ shared Stage-0 3D sprout & Stage-2/3 3D blooms

let sproutStemGeo: THREE.BufferGeometry | null = null;
let sproutLeafGeo: THREE.BufferGeometry | null = null;
let sproutStemMat: THREE.Material | null = null;
let sproutLeafMat: THREE.Material | null = null;

/** Stage-0 baby sprout (tender stem + two curved oval cotyledon leaves); uses shared geometries & materials */
export function buildSproutGroup(): THREE.Group {
  sproutStemGeo ??= new THREE.CylinderGeometry(0.004, 0.006, 0.058, 7).translate(0, 0.029, 0);
  if (!sproutLeafGeo) {
    const g = new THREE.SphereGeometry(0.022, 8, 6);
    g.scale(1.35, 0.24, 0.72);
    g.translate(0.024, 0, 0);
    sproutLeafGeo = g;
  }
  sproutStemMat ??= surfaceMaterial({ color: 0x8ad14b, spec: 0.08, cabinLift: true });
  sproutLeafMat ??= surfaceMaterial({ color: 0x67bd3e, spec: 0.12, cabinLift: true });

  const grp = new THREE.Group();
  grp.name = 'nd-garden:sprout';
  const stem = new THREE.Mesh(sproutStemGeo, sproutStemMat);
  grp.add(stem);
  const l1 = new THREE.Mesh(sproutLeafGeo, sproutLeafMat);
  l1.position.set(0, 0.055, 0);
  l1.rotation.set(0.12, 0.1, 0.28);
  grp.add(l1);
  const l2 = new THREE.Mesh(sproutLeafGeo, sproutLeafMat);
  l2.position.set(0, 0.055, 0);
  l2.rotation.set(-0.12, Math.PI + 0.1, 0.28);
  grp.add(l2);
  return grp;
}

let petalGeo: THREE.BufferGeometry | null = null;
let centerGeo: THREE.BufferGeometry | null = null;
let grainGeo: THREE.BufferGeometry | null = null;
const bloomMatCache = new Map<number, THREE.Material>();

function bloomMat(hex: number): THREE.Material {
  let m = bloomMatCache.get(hex);
  if (!m) {
    m = surfaceMaterial({ color: hex, spec: 0.1, cabinLift: true });
    bloomMatCache.set(hex, m);
  }
  return m;
}

/** Stage 2-3 crop-specific 3D flower cluster (or nodding golden grain panicles for rice) */
export function buildBloomGroup(blooms: readonly THREE.Vector3[], style: BloomStyle): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'nd-garden:bloom';
  const pMat = bloomMat(style.petalHex);
  const cMat = bloomMat(style.centerHex);

  if (style.panicle) {
    grainGeo ??= new THREE.SphereGeometry(0.011, 6, 5).scale(0.65, 1.45, 0.65);
    for (let i = 0; i < blooms.length; i++) {
      const b = blooms[i];
      const ear = new THREE.Group();
      ear.position.copy(b);
      const yaw = Math.atan2(b.x, b.z);
      ear.rotation.set(0.65, yaw, 0);
      for (let k = 0; k < 5; k++) {
        const grain = new THREE.Mesh(grainGeo, k % 2 === 0 ? pMat : cMat);
        grain.position.set((k % 2 ? 1 : -1) * 0.008, -k * 0.018, k * 0.008);
        grain.rotation.z = k % 2 ? -0.35 : 0.35;
        grain.scale.setScalar(style.scale * (1 - k * 0.08));
        ear.add(grain);
      }
      grp.add(ear);
    }
    return grp;
  }

  if (!petalGeo) {
    const g = new THREE.SphereGeometry(0.012, 6, 5);
    g.scale(1.15, 0.32, 0.72);
    g.translate(0.013, 0, 0);
    petalGeo = g;
  }
  centerGeo ??= new THREE.SphereGeometry(0.0075, 6, 5);

  for (let i = 0; i < blooms.length; i++) {
    const b = blooms[i];
    const fl = new THREE.Group();
    fl.position.copy(b);
    fl.scale.setScalar(style.scale);
    fl.rotation.set(0.25 * Math.sin(i * 2.1), i * 1.3, 0.25 * Math.cos(i * 1.7));
    const ctr = new THREE.Mesh(centerGeo, cMat);
    fl.add(ctr);
    for (let p = 0; p < 5; p++) {
      const pet = new THREE.Mesh(petalGeo, pMat);
      pet.rotation.y = (p * TAU) / 5;
      pet.rotation.z = 0.22;
      fl.add(pet);
    }
    grp.add(fl);
  }
  return grp;
}
