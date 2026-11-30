/**
 * 11 bespoke 3D golden crops + dedicated Stage-0 baby sprout + Stage-2/3 crop-specific 3D flower clusters.
 *
 * Every single one of the 11 golden plant ingredients has airy non-occluding foliage (`bare: true`, `droop: 0`,
 * compact canopy footprint for both clay pots and 3-bed planters) and unmistakable oversized protruding fruits:
 *   apple      — compact airy wooden mini-tree (r <= 0.125) with 3 bright red apples on the outer perimeter
 *   lemon      — compact airy dark-emerald mini-citrus (r <= 0.12) with 3 bright golden-yellow lemons outside
 *   tomato     — slender bamboo-staked airy vine (r <= 0.095) with 3 glossy red tomatoes staggered outside at r = 0.135
 *   chili      — sparse dark-green upright shrub with 3 plump crimson chilies perched on upper-outer branch tips
 *   potato     — V-framed airy stalks angled upward/back above 3 enlarged golden tubers proud of the rim (r <= 0.072)
 *   watermelon — compact airy low runners (r <= 0.20, open center) framing 1 huge glossy striped melon at y = +0.045
 *   onion      — upright hollow scallion shoots in a V-frame behind 3 enlarged amber-copper bulbs proud of the rim
 *   garlic     — V-framed sword leaves + curling central scape behind 3 plump snowy-white garlic bulbs proud of the rim
 *   cabbage    — darker blue-green cupped outer wrapper leaves (#3b6e52) cradling 1 huge pale-ivory/chartreuse heart (#e4f2c4)
 *   lettuce    — dark emerald outer rosette (#3e7a34) with 2 unobstructed warm pale-chartreuse hearts (#e6f0a2) along X
 *   rice       — compact emerald paddy blades below y <= 0.24 m + 3 real harvestable drooping golden grain panicles at top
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
  /** optional docked-on-plant high-contrast fruit albedo (never leaks to loose/held items) */
  fruitPaint?: { readonly paint: number; readonly paint2: number };
}

type Habit = 'tree' | 'citrus' | 'cane' | 'bush' | 'mound' | 'trail' | 'onion' | 'garlic' | 'cabbage' | 'lettuce' | 'rice';

interface BloomStyle {
  petalHex: number;
  centerHex: number;
  scale: number;
  /** keep bloom visible even at stage 4 (false for rice — Stage 4 uses the 3 real harvestable golden panicles) */
  keepRipe?: boolean;
  /** panicle style for rice Stage 2-3 flowering grain ears */
  panicle?: boolean;
}

interface HabitDef {
  habit: Habit;
  fruit: number;
  ripe?: number;
  leaf: number;
  second: number;
  fruitPaint?: { readonly paint: number; readonly paint2: number };
  bloom: BloomStyle;
}

const HABIT: Readonly<Record<CropId, HabitDef>> = {
  apple: {
    habit: 'tree',
    fruit: 0.78,
    leaf: 0x5c9638,
    second: 0x6b4a35,
    fruitPaint: { paint: 0xe22c24, paint2: 0x5ca844 },
    bloom: { petalHex: 0xffd6e0, centerHex: 0xf5d44a, scale: 0.92 },
  },
  lemon: {
    habit: 'citrus',
    fruit: 0.76,
    leaf: 0x358238,
    second: 0x5c422c,
    fruitPaint: { paint: 0xfae02e, paint2: 0x8ea632 },
    bloom: { petalHex: 0xfffdf5, centerHex: 0xf7cf38, scale: 0.88 },
  },
  tomato: {
    habit: 'cane',
    fruit: 0.74,
    leaf: 0x4e9236,
    second: 0x48702e,
    fruitPaint: { paint: 0xe63624, paint2: 0x3b7a2c },
    bloom: { petalHex: 0xffe033, centerHex: 0xc97b12, scale: 0.82 },
  },
  chili: {
    habit: 'bush',
    fruit: 0.76,
    leaf: 0x358230,
    second: 0x3f642a,
    fruitPaint: { paint: 0xe81e18, paint2: 0x387028 },
    bloom: { petalHex: 0xfbf9f0, centerHex: 0xe6c84a, scale: 0.72 },
  },
  potato: {
    habit: 'mound',
    fruit: 0.84,
    ripe: 0.72,
    leaf: 0x5a8e3a,
    second: 0x4c6b30,
    fruitPaint: { paint: 0xe0b974, paint2: 0x7a562c },
    bloom: { petalHex: 0xe6dcff, centerHex: 0xf2c938, scale: 0.85 },
  },
  watermelon: {
    habit: 'trail',
    fruit: 0.96,
    leaf: 0x4b8232,
    second: 0x62803c,
    fruitPaint: { paint: 0x4ca83e, paint2: 0x164a22 },
    bloom: { petalHex: 0xffd028, centerHex: 0xd97d14, scale: 1.05 },
  },
  onion: {
    habit: 'onion',
    fruit: 0.78,
    ripe: 0.78,
    leaf: 0x529a44,
    second: 0x7eb862,
    fruitPaint: { paint: 0xe29238, paint2: 0xf6ebd2 },
    bloom: { petalHex: 0xf4f2e8, centerHex: 0xc6db8c, scale: 0.78 },
  },
  garlic: {
    habit: 'garlic',
    fruit: 0.86,
    ripe: 0.78,
    leaf: 0x5c9c48,
    second: 0x7aa856,
    fruitPaint: { paint: 0xf8f5ee, paint2: 0xd4c4a8 },
    bloom: { petalHex: 0xeadcf2, centerHex: 0xb896cc, scale: 0.85 },
  },
  cabbage: {
    habit: 'cabbage',
    fruit: 1.25,
    leaf: 0x3b6e52,
    second: 0x2b543e,
    fruitPaint: { paint: 0xe4f2c4, paint2: 0x3b6e52 },
    bloom: { petalHex: 0xd4eba8, centerHex: 0x9cc874, scale: 0.9 },
  },
  lettuce: {
    habit: 'lettuce',
    fruit: 1.05,
    leaf: 0x3e7a34,
    second: 0x2c5c24,
    fruitPaint: { paint: 0xe6f0a2, paint2: 0xf4f8c6 },
    bloom: { petalHex: 0xe6f0a2, centerHex: 0xb0d864, scale: 0.88 },
  },
  rice: {
    habit: 'rice',
    fruit: 1.0,
    leaf: 0x569a34,
    second: 0x9eb244,
    bloom: { petalHex: 0xd8d678, centerHex: 0xb8b24c, scale: 0.85, keepRipe: false, panicle: true },
  },
};

export const CROP_LOOK: Readonly<Record<CropId, CropLook>> = Object.fromEntries(
  (Object.keys(HABIT) as CropId[]).map((id) => [
    id,
    { leaf: HABIT[id].leaf, second: HABIT[id].second, bright: true, ...(HABIT[id].fruitPaint ? { fruitPaint: HABIT[id].fruitPaint } : {}) },
  ]),
) as Record<CropId, CropLook>;

export interface CropDrawn {
  /** how big the plant is once it is ripe against its full size */
  ripe: number;
  geometry: THREE.BufferGeometry;
  /** where its fruits hang when it is ripe (the pot's frame, over the soil), and how big each is drawn */
  fruits: THREE.Vector3[];
  fruitScale: number;
  /** where Stage 2-3 flowers (or pre-ripe rice ears) sit in the pot's frame */
  blooms: THREE.Vector3[];
  bloomStyle: BloomStyle;
  /** a cane it climbs (tomato): height from soil, null none */
  cane: number | null;
}

/** Airy coreless clump helper: always `bare: true` (zero polyhedral cores) and `droop: 0` (zero leaf curtains over fruits). */
const ball = (c: V3, r: number, sy: number, out: V3, o: Partial<Clump> = {}): Clump => ({
  c,
  r,
  sy,
  stretch: 1,
  along: null,
  shelf: 0.15,
  curtain: 0,
  out,
  open: 0,
  ...o,
  bare: true,
  droop: 0,
});

/** a crop's plan at its full size, plus its Stage-2 bloom positions and Stage-4 fruit positions */
export function planCrop(crop: CropId, seed = 1): { plan: Plan; fruits: V3[]; blooms: V3[]; fruitScale: number; cane: number | null } {
  const random = mulberry(seed);
  const tubes: Tube[] = [];
  const clumps: Clump[] = [];
  const fruits: V3[] = [];
  const blooms: V3[] = [];
  const bears = CROP_INFO[crop].bears;
  const habit = HABIT[crop].habit;
  let H = 0.5;
  let W = 0.17;
  let tile = T_ROUND;
  let cane: number | null = null;
  let sprayOverride: number | null = null;
  let cardsOverride: number | null = null;
  let rRefOverride: number | null = null;
  const turn = random() * TAU;

  if (habit === 'tree' || habit === 'citrus') {
    // Lush-yet-airy bonsai mini-tree (6 bare/droop=0 rounded green crown clusters tucked <= 0.122 m) with 3 plump fruits nestled against the outer crown
    const citrus = habit === 'citrus';
    H = citrus ? 0.52 : 0.56;
    W = citrus ? 0.175 : 0.18;
    sprayOverride = W * 0.4;
    cardsOverride = 38;
    rRefOverride = W * 0.36;
    const fork = new V3(0, H * (citrus ? 0.35 : 0.37), 0);
    tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.03, 0), new V3(0.006, H * 0.18, 0), fork]), r0: 0.015, r1: 0.01, cls: LIMB });

    const count = 6;
    for (let i = 0; i < count; i++) {
      const top = i === 0;
      const a = top ? turn : turn + (i - 1) * (TAU / (count - 1)) + 0.14 * (random() - 0.5);
      const ring = top ? 0.012 : citrus ? 0.066 + 0.008 * random() : 0.068 + 0.008 * random();
      const tier = (i % 2) * 0.55 + 0.45 * random();
      const cy = top ? H * (citrus ? 0.8 : 0.82) : H * (citrus ? 0.52 + 0.18 * tier : 0.54 + 0.18 * tier);
      const c = new V3(Math.cos(a) * ring, cy, Math.sin(a) * ring);
      const cr = top ? (citrus ? 0.054 : 0.056) : citrus ? 0.05 + 0.004 * random() : 0.052 + 0.004 * random();
      clumps.push(ball(c, cr, citrus ? 0.78 : 0.78, new V3(Math.cos(a), 0, Math.sin(a))));
      tubes.push({
        curve: new THREE.CatmullRomCurve3([fork.clone(), fork.clone().lerp(c, 0.55).add(new V3(0, 0.025, 0)), c.clone()]),
        r0: 0.007,
        r1: 0.0035,
        cls: TWIG,
      });
      if (i < 4) blooms.push(new V3(Math.cos(a) * (ring + cr * 0.88), cy + 0.018, Math.sin(a) * (ring + cr * 0.88)));
    }

    // 3 plump bright fruits nestled directly against the outer edge of the rounded green crown (r 0.118..0.130) anchored to arched twigs
    const fruitCount = bears;
    for (let i = 0; i < fruitCount; i++) {
      const a = turn + 0.55 + i * (TAU / fruitCount);
      const fr = citrus ? 0.118 + 0.008 * random() : 0.122 + 0.008 * random();
      const fy = citrus ? 0.25 + i * 0.045 : 0.27 + i * 0.045;
      const fp = new V3(Math.cos(a) * fr, fy, Math.sin(a) * fr);
      fruits.push(fp);
      // Sturdy arched fruiting twig running from fork right into the fruit's stem dimple (zero floating gap)
      const elbow = new V3(fp.x * 0.62, fy + (citrus ? 0.115 : 0.15), fp.z * 0.62);
      const attach = new V3(fp.x, fy + (citrus ? 0.082 : 0.112), fp.z);
      tubes.push({
        curve: new THREE.CatmullRomCurve3([fork.clone(), elbow, attach]),
        r0: 0.006,
        r1: 0.0034,
        cls: TWIG,
      });
    }
  } else if (habit === 'cane') {
    // Tomato: lush-yet-airy bamboo-staked green vine (6 leaf clusters tucked inside r <= 0.10 m) with 3 glossy red tomatoes snugly attached at r = 0.108..0.114 m
    H = 0.66;
    W = 0.16;
    tile = T_HERB;
    cane = H + 0.04;
    sprayOverride = W * 0.39;
    cardsOverride = 36;
    rRefOverride = W * 0.34;
    const pts: V3[] = [];
    for (let k = 0; k <= 6; k++) pts.push(new V3(0.014 * Math.sin(k * 1.9) + 0.008, H * (k / 6), 0.014 * Math.cos(k * 1.7)));
    const stemCurve = new THREE.CatmullRomCurve3(pts);
    tubes.push({ curve: stemCurve, r0: 0.0085, r1: 0.0045, cls: TWIG });

    // 6 crisp bright-green airy leaf clusters spiraling up the vine inside r <= 0.10 m
    const ys = [0.16, 0.25, 0.34, 0.43, 0.52, 0.61];
    for (let i = 0; i < ys.length; i++) {
      const a = turn + i * 2.15;
      const y = ys[i];
      const cr = 0.046 - 0.005 * (i / 5);
      const ring = 0.042 + 0.006 * (i % 2);
      const c = new V3(Math.cos(a) * ring, y, Math.sin(a) * ring);
      clumps.push(ball(c, cr, 0.78, new V3(Math.cos(a), 0, Math.sin(a))));
      const stemBase = stemCurve.getPoint(Math.min(0.98, Math.max(0.04, (y - 0.025) / H)));
      tubes.push({
        curve: new THREE.CatmullRomCurve3([stemBase, stemBase.clone().lerp(c, 0.55).add(new V3(0, 0.012, 0)), c.clone()]),
        r0: 0.0048,
        r1: 0.0026,
        cls: TWIG,
      });
      if (i % 2 === 0 || i === ys.length - 1) {
        blooms.push(new V3(Math.cos(a + 0.8) * 0.095, y + 0.015, Math.sin(a + 0.8) * 0.095));
      }
    }

    // 3 glossy red tomatoes nestled snugly on the outer leafy surface (r = 0.108..0.114), pedicel branch curving right into each calyx
    const fruitYs = [0.18, 0.32, 0.46];
    for (let i = 0; i < bears; i++) {
      const a = turn + 0.75 + i * (TAU / bears);
      const fy = fruitYs[i] ?? 0.18 + i * 0.14;
      const fr = 0.108 + (i % 2) * 0.006;
      const fp = new V3(Math.cos(a) * fr, fy, Math.sin(a) * fr);
      fruits.push(fp);
      const stemAnchor = stemCurve.getPoint(Math.min(0.96, Math.max(0.08, (fy + 0.14) / H)));
      const arch = new V3(fp.x * 0.62, fy + 0.15, fp.z * 0.62);
      const calyx = new V3(fp.x, fy + 0.112, fp.z);
      tubes.push({
        curve: new THREE.CatmullRomCurve3([stemAnchor, arch, calyx]),
        r0: 0.0055,
        r1: 0.0036,
        cls: TWIG,
      });
    }
  } else if (habit === 'bush') {
    // Chili: lively bushy dark-green shrub (5 airy leaf clusters <= 0.114 m) with 3 plump crimson chilies hanging outward & downward from leafy branch tips
    H = 0.46;
    W = 0.17;
    tile = T_HERB;
    sprayOverride = W * 0.39;
    cardsOverride = 36;
    rRefOverride = W * 0.35;
    const fork = new V3(0, 0.15, 0);
    tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.025, 0), new V3(0.006, 0.08, 0), fork]), r0: 0.0095, r1: 0.006, cls: TWIG });

    // 5 lively dark-green leaf clusters (1 upper-center crown tuft + 4 fuller surrounding bush clusters) framing the hanging chilies
    const topClump = new V3(0.006, 0.33, -0.006);
    clumps.push(ball(topClump, 0.052, 0.78, new V3(0, 1, 0)));
    tubes.push({
      curve: new THREE.CatmullRomCurve3([fork.clone(), new V3(0.004, 0.25, -0.003), topClump.clone()]),
      r0: 0.006,
      r1: 0.0034,
      cls: TWIG,
    });
    for (let i = 0; i < 4; i++) {
      const a = turn + i * (TAU / 4);
      const ring = 0.062 + 0.006 * (i % 2);
      const cy = 0.22 + 0.045 * ((i % 2) + 0.3 * random());
      const c = new V3(Math.cos(a) * ring, cy, Math.sin(a) * ring);
      clumps.push(ball(c, 0.049, 0.78, new V3(Math.cos(a), 0, Math.sin(a))));
      tubes.push({
        curve: new THREE.CatmullRomCurve3([fork.clone(), fork.clone().lerp(c, 0.55).add(new V3(0, 0.02, 0)), c.clone()]),
        r0: 0.0055,
        r1: 0.003,
        cls: TWIG,
      });
      if (i < 3) blooms.push(new V3(Math.cos(a) * 0.1, cy + 0.055, Math.sin(a) * 0.1));
    }

    // 3 plump crimson chilies hanging naturally outward & downward (~48-52 deg below horizontal) with green calyxes tucked directly into outer leafy branch tips
    for (let i = 0; i < bears; i++) {
      const a = turn + Math.PI / 4 + i * (TAU / bears);
      const fr = 0.114 + 0.008 * random();
      const fy = 0.23 + i * 0.036;
      const fp = new V3(Math.cos(a) * fr, fy, Math.sin(a) * fr);
      fruits.push(fp);
      const elbow = new V3(Math.cos(a) * 0.052, fy + 0.105, Math.sin(a) * 0.052);
      const calyx = new V3(Math.cos(a) * (fr - 0.046), fy + 0.082, Math.sin(a) * (fr - 0.046));
      tubes.push({
        curve: new THREE.CatmullRomCurve3([fork.clone(), elbow, calyx]),
        r0: 0.0055,
        r1: 0.0032,
        cls: TWIG,
      });
    }
  } else if (habit === 'mound') {
    // Potato: sparse green stalks angled upward/back in a V-frame; 3 enlarged golden tubers lifted proud (y = 0.032, r <= 0.072)
    H = 0.38;
    W = 0.16;
    tile = T_HERB;
    const vAngles = [-2.35, -1.85, -1.25, -0.75];
    for (let i = 0; i < vAngles.length; i++) {
      const a = vAngles[i] + 0.1 * (random() - 0.5);
      const ring = 0.062 + 0.025 * (i === 0 || i === 3 ? 1 : 0.45);
      const cy = 0.22 + (i === 1 || i === 2 ? 0.085 : 0.03) + 0.02 * random();
      const c = new V3(Math.cos(a) * ring, cy, Math.sin(a) * ring - 0.018);
      clumps.push(ball(c, 0.046, 0.68, new V3(Math.cos(a), 0.25, Math.sin(a))));
      tubes.push({
        curve: new THREE.CatmullRomCurve3([new V3(0, -0.015, -0.015), new V3(c.x * 0.45, cy * 0.58, c.z * 0.5), c.clone()]),
        r0: 0.006,
        r1: 0.003,
        cls: TWIG,
      });
      blooms.push(new V3(c.x * 1.05, cy + 0.055, c.z * 1.05));
    }
    for (let i = 0; i < bears; i++) {
      const a = Math.PI * 0.5 + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.068, 0.032, Math.sin(a) * 0.068));
    }
  } else if (habit === 'onion') {
    // Onion: sparse upright hollow tubular shoots angled slightly upward/back in a V-frame; 3 enlarged copper bulbs proud of rim
    H = 0.42;
    W = 0.14;
    tile = T_HERB;
    const vAngles = [-2.55, -2.1, -1.68, -1.32, -0.95, -0.52];
    for (let i = 0; i < vAngles.length; i++) {
      const a = vAngles[i] + 0.08 * (random() - 0.5);
      const spread = 0.045 + 0.045 * (0.4 + 0.6 * random());
      const h = H * (0.72 + 0.28 * random());
      const base = new V3(Math.cos(a) * 0.012, -0.01, -0.016 + Math.sin(a) * 0.01);
      const mid = new V3(Math.cos(a) * spread * 0.55, h * 0.58, -0.018 + Math.sin(a) * spread * 0.55);
      const tip = new V3(Math.cos(a) * spread, h, -0.02 + Math.sin(a) * spread);
      tubes.push({ curve: new THREE.CatmullRomCurve3([base, mid, tip]), r0: 0.007, r1: 0.0022, cls: TWIG });
      if (i % 2 === 0) clumps.push(ball(new V3(mid.x, Math.max(0.22, mid.y), mid.z), 0.026, 1.8, new V3(Math.cos(a), 0.4, Math.sin(a))));
    }
    blooms.push(new V3(0.015, H * 1.02, -0.035), new V3(-0.022, H * 0.92, -0.028));
    for (let i = 0; i < bears; i++) {
      const a = Math.PI * 0.5 + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.068, 0.028, Math.sin(a) * 0.068));
    }
  } else if (habit === 'garlic') {
    // Garlic: V-framed arching sword leaves + curling central garlic scape; 3 enlarged snowy-white bulbs proud of rim
    H = 0.44;
    W = 0.16;
    tile = T_HERB;
    const vAngles = [-2.45, -1.9, -1.2, -0.65];
    for (let i = 0; i < vAngles.length; i++) {
      const a = vAngles[i] + 0.08 * (random() - 0.5);
      const mid = new V3(Math.cos(a) * 0.065, 0.24 + 0.03 * (i % 2), -0.018 + Math.sin(a) * 0.065);
      const tip = new V3(Math.cos(a) * 0.125, 0.28 + 0.03 * (i % 2), -0.022 + Math.sin(a) * 0.125);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.01, -0.015), mid, tip]), r0: 0.0055, r1: 0.002, cls: TWIG });
      clumps.push(ball(mid, 0.036, 0.65, new V3(Math.cos(a), 0.35, Math.sin(a)), { flat: 0.55 }));
    }
    // Tall central curling garlic scape
    const scapeTop = new V3(0.022, H * 0.98, -0.032);
    tubes.push({
      curve: new THREE.CatmullRomCurve3([
        new V3(0, -0.01, -0.015),
        new V3(0, H * 0.54, -0.024),
        new V3(-0.026, H * 0.8, -0.038),
        scapeTop,
      ]),
      r0: 0.006,
      r1: 0.0028,
      cls: TWIG,
    });
    blooms.push(scapeTop.clone());
    for (let i = 0; i < bears; i++) {
      const a = Math.PI * 0.5 + i * (TAU / bears);
      fruits.push(new V3(Math.cos(a) * 0.066, 0.034, Math.sin(a) * 0.066));
    }
  } else if (habit === 'cabbage') {
    // Cabbage (bears: 1): 5 darker blue-green outer wrapper leaves framing 1 huge crisp pale-ivory/chartreuse heart at y = +0.032
    H = 0.16;
    W = 0.18;
    tile = T_ROSETTE;
    for (let i = 0; i < 5; i++) {
      const a = turn + i * (TAU / 5) + 0.1 * random();
      const c = new V3(Math.cos(a) * 0.116, 0.048 + 0.016 * random(), Math.sin(a) * 0.116);
      clumps.push(ball(c, 0.044, 0.38, new V3(Math.cos(a), 0.4, Math.sin(a)), { flat: 0.72, shelf: 0.55 }));
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.01, 0), c.clone().multiplyScalar(0.55), c.clone()]), r0: 0.0055, r1: 0.0028, cls: TWIG });
    }
    blooms.push(new V3(0, 0.072, 0));
    // Exactly 1 cabbage fruit matching CROP_INFO.cabbage.bears = 1 (fixes soft-lock)
    fruits.push(new V3(0, 0.032, 0));
  } else if (habit === 'lettuce') {
    // Lettuce (bears: 2): 3 overhead inner cover clumps DELETED; 5 dark emerald outer rosette clumps framing 2 pale-chartreuse hearts along X
    H = 0.19;
    W = 0.17;
    tile = T_HERB;
    for (let i = 0; i < 5; i++) {
      const a = turn + i * (TAU / 5);
      const c = new V3(Math.cos(a) * 0.116, 0.052 + 0.02 * random(), Math.sin(a) * 0.116);
      clumps.push(ball(c, 0.042, 0.52, new V3(Math.cos(a), 0.5, Math.sin(a)), { flat: 0.55, shelf: 0.45, open: 0.35 }));
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.01, 0), c.clone().multiplyScalar(0.55), c.clone()]), r0: 0.004, r1: 0.002, cls: TWIG });
    }
    blooms.push(new V3(-0.068, 0.07, 0), new V3(0.068, 0.07, 0));
    for (let i = 0; i < bears; i++) {
      const off = (i - (bears - 1) / 2) * 0.136;
      fruits.push(new V3(off, 0.032, 0));
    }
  } else if (habit === 'rice') {
    // Rice (bears: 3): green grass blades strictly compressed below y <= 0.24 m; 3 real harvestable golden panicles at y = 0.34..0.48 m
    H = 0.48;
    W = 0.16;
    tile = T_HERB;
    // 6 compact arching green paddy blades strictly below y <= 0.24 m
    for (let i = 0; i < 6; i++) {
      const a = turn + i * (TAU / 6) + 0.12 * random();
      const bh = 0.17 + 0.05 * random();
      const mid = new V3(Math.cos(a) * 0.068, bh, Math.sin(a) * 0.068);
      const tip = new V3(Math.cos(a) * 0.135, bh * 0.72, Math.sin(a) * 0.135);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(Math.cos(a) * 0.012, -0.015, Math.sin(a) * 0.012), mid, tip]), r0: 0.005, r1: 0.002, cls: TWIG });
      if (i % 2 === 0) {
        clumps.push(ball(new V3(Math.cos(a) * 0.055, 0.115 + 0.02 * random(), Math.sin(a) * 0.055), 0.034, 1.05, new V3(Math.cos(a), 0.3, Math.sin(a))));
      }
    }
    // 3 tall slender grain culms fanning outward to the 3 real harvestable golden panicles (y = 0.34..0.48 m, r = 0.08..0.11 m)
    const panYs = [0.34, 0.41, 0.48];
    const panRs = [0.085, 0.098, 0.108];
    for (let i = 0; i < bears; i++) {
      const a = turn + 0.35 + i * (TAU / bears);
      const fr = panRs[i] ?? 0.095;
      const fy = panYs[i] ?? 0.34 + i * 0.07;
      const fp = new V3(Math.cos(a) * fr, fy, Math.sin(a) * fr);
      const mid = new V3(Math.cos(a) * fr * 0.45, fy * 0.65, Math.sin(a) * fr * 0.45);
      tubes.push({
        curve: new THREE.CatmullRomCurve3([new V3(Math.cos(a) * 0.012, -0.015, Math.sin(a) * 0.012), mid, fp.clone()]),
        r0: 0.0052,
        r1: 0.0024,
        cls: TWIG,
      });
      blooms.push(fp.clone());
      fruits.push(fp);
    }
  } else {
    // trail (watermelon): compact airy low runners (r <= 0.20, leaving center wide open) + huge glossy striped melon at y = +0.045
    H = 0.18;
    W = 0.19;
    tile = T_ROSETTE;
    for (let i = 0; i < 4; i++) {
      const a = turn + i * (TAU / 4) + 0.2 * (random() - 0.5);
      const mid = new V3(Math.cos(a) * 0.132, 0.045, Math.sin(a) * 0.132);
      const tip = new V3(Math.cos(a) * 0.182, -0.025, Math.sin(a) * 0.182);
      tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, 0.005, 0), mid, tip]), r0: 0.0055, r1: 0.0028, cls: TWIG });
      clumps.push(ball(new V3(Math.cos(a) * 0.132, 0.048, Math.sin(a) * 0.132), 0.036, 0.38, new V3(Math.cos(a), 0, Math.sin(a)), { flat: 0.75, shelf: 0.55 }));
      blooms.push(new V3(Math.cos(a) * 0.142, 0.075, Math.sin(a) * 0.142));
    }
    fruits.push(new V3(0.0, 0.045, 0.0));
  }

  const centre = new V3(0, H * 0.55, 0);
  const openAt = (at: V3, n: V3): number =>
    Math.min(1, Math.max(0, (0.35 + 0.65 * smooth(Math.hypot(at.x / W, (at.y - centre.y) / (H * 0.6), at.z / W), 0.25, 0.95)) * (0.55 + 0.45 * smooth(n.y, -0.6, 0.6))));
  // Airy foliage plan: 4 potted woody/vine crops (apple, lemon, tomato, chili) use fuller airy green canopies while ground/root/rosette crops keep compact W * 0.25 sprays
  const plan: Plan = {
    tubes,
    clumps,
    tile,
    spray: sprayOverride ?? W * 0.25,
    cards: cardsOverride ?? 22,
    rRef: rRefOverride ?? W * 0.45,
    openAt,
    crownY: H * 0.55,
    least: [4, 2],
  };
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

/** Stage 2-3 crop-specific 3D flower cluster (or pre-ripe flowering grain ears for rice) */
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
