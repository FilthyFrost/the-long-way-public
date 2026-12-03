/**
 * The three sample forage plants of the garden's look (gardenSlots.ts), planned with the world's plant toolkit as
 * the garden's crops are (nd-garden/crops.ts): wood as tubes round curves, foliage as clumps of the atlas's painted
 * leaf sprays, flowers as petals in the plant's second colour — and painted by the crowns' material
 * (scene/flora/material.ts). Sized a little over life, not three times it:
 *
 *   dandelion   a low rosette of toothed leaves 0.4 m across, three or four stalks a hand high; its pickable
 *               pieces are its yellow heads (drawn one by one: gardenSamples.ts)
 *   chili       the garden's own chili bush grown wild, 0.6 m high, a twig to each pod's calyx; its pods are the
 *               item's own model, hung at CHILI_PODS
 *   bramble     six canes arching out of one root to a metre and a half across, leaf masses along them and a
 *               heart of leaves; its berries the item's own model under each cane's tip
 *
 * DOM-free and deterministic (the atlas's picture is the material's business, not the plan's).
 */
import * as THREE from 'three';
import { T_HERB, T_ROSETTE, T_ROUND } from '../../../../scene/flora/atlas';
import { draw, LIMB, smooth, TWIG, V3, writeBloom, type Clump, type Plan, type Tube } from '../../../../scene/flora/kit';
import { BRAMBLE_CANES, CHILI_PODS, DANDELION_HEADS } from './gardenSlots';

/** an airy clump without a core, nothing hanging from it: the garden's (crops.ts ball) */
const ball = (c: V3, r: number, sy: number, out: V3, o: Partial<Clump> = {}): Clump => ({ c, r, sy, stretch: 1, along: null, shelf: 0.15, curtain: 0, out, open: 0, ...o, bare: true, droop: 0 });

const openIn = (W: number, H: number) => {
  const centre = new V3(0, H * 0.55, 0);
  return (at: V3, n: V3): number => Math.min(1, Math.max(0, (0.35 + 0.65 * smooth(Math.hypot(at.x / W, (at.y - centre.y) / (H * 0.6), at.z / W), 0.25, 0.95)) * (0.55 + 0.45 * smooth(n.y, -0.6, 0.6))));
};

export interface GardenPlant {
  geometry: THREE.BufferGeometry;
  /** its leaves' colour and its second colour (its wood's, its flowers') */
  leaf: number;
  second: number;
  /** it is in flower: its flowers are drawn (the crowns' material draws a plant's only if it bears: aLook.y + 2) */
  blooms?: boolean;
}

function dandelion(): GardenPlant {
  const tubes: Tube[] = [];
  const clumps: Clump[] = [];
  // its rosette: a heart and six leaves' worth of masses round it — its leaves long and half upright, as they grow
  // where the grass about them is tall
  clumps.push(ball(new V3(0, 0.1, 0), 0.07, 0.8, new V3(0, 1, 0), { shelf: 0.45 }));
  for (let k = 0; k < 6; k++) {
    const a = 0.3 + k * 1.0472;
    const r = 0.09 + 0.015 * (k % 2);
    clumps.push(ball(new V3(Math.cos(a) * r, 0.085 + 0.03 * (k % 2), Math.sin(a) * r), 0.075, 0.66, new V3(Math.cos(a), 0, Math.sin(a)), { flat: 0.35, shelf: 0.5 }));
  }
  // its stalks, bare and hollow, each up to where its head sits
  for (const h of DANDELION_HEADS) {
    const mid = new V3(h.x * 0.35 + 0.012 * Math.cos(h.yaw + 1.3), h.y * 0.55, h.z * 0.35 + 0.012 * Math.sin(h.yaw + 1.3));
    tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(h.x * 0.1, 0.0, h.z * 0.1), mid, new V3(h.x, h.y - 0.01, h.z)]), r0: 0.0075, r1: 0.0055, cls: TWIG });
  }
  const H = 0.22;
  const plan: Plan = { tubes, clumps, tile: T_ROSETTE, spray: 0.135, cards: 22, rRef: 0.075, openAt: () => 0.85, crownY: H * 0.5, least: [4, 2] };
  return { geometry: draw(plan, 0, 700, 11).geometry, leaf: 0x548a3e, second: 0x86b04a };
}

/** a dandelion's head by itself (the piece that is picked): a flat ring of ray florets and a fuller heart, about its own middle */
function dandelionHead(): GardenPlant {
  const plan: Plan = {
    tubes: [],
    clumps: [],
    tile: T_ROUND,
    spray: 1,
    cards: 0,
    rRef: 1,
    openAt: () => 0.9,
    crownY: 0,
    extra: (out, _level, rnd) => {
      writeBloom(out, new V3(0, 0, 0), new V3(0.12, 1, 0.08), 0.062, 13, 0.14, rnd);
      writeBloom(out, new V3(0, 0.008, 0), new V3(0.12, 1, 0.08), 0.04, 9, 0.5, rnd);
    },
    extraTris: () => 44,
    least: [0, 0],
  };
  return { geometry: draw(plan, 0, 80, 12).geometry, leaf: 0x548a3e, second: 0xf4c81c, blooms: true };
}

function chili(): GardenPlant {
  const tubes: Tube[] = [];
  const clumps: Clump[] = [];
  const H = 0.6;
  const W = 0.23;
  const fork = new V3(0, 0.2, 0);
  tubes.push({ curve: new THREE.CatmullRomCurve3([new V3(0, -0.03, 0), new V3(0.008, 0.1, 0), fork]), r0: 0.0125, r1: 0.008, cls: TWIG });
  const top = new V3(0.008, 0.44, -0.008);
  clumps.push(ball(top, 0.07, 0.78, new V3(0, 1, 0)));
  tubes.push({ curve: new THREE.CatmullRomCurve3([fork.clone(), new V3(0.005, 0.33, -0.004), top.clone()]), r0: 0.008, r1: 0.0045, cls: TWIG });
  for (let i = 0; i < 4; i++) {
    const a = 0.35 + i * (Math.PI / 2);
    const ring = 0.084 + 0.008 * (i % 2);
    const c = new V3(Math.cos(a) * ring, 0.3 + 0.06 * (i % 2), Math.sin(a) * ring);
    clumps.push(ball(c, 0.066, 0.78, new V3(Math.cos(a), 0, Math.sin(a))));
    tubes.push({ curve: new THREE.CatmullRomCurve3([fork.clone(), fork.clone().lerp(c, 0.55).add(new V3(0, 0.027, 0)), c.clone()]), r0: 0.0072, r1: 0.004, cls: TWIG });
  }
  // a twig to each pod's calyx, arched out over it
  for (const p of CHILI_PODS) {
    const cx = Math.cos(p.yaw);
    const cz = Math.sin(p.yaw);
    tubes.push({ curve: new THREE.CatmullRomCurve3([fork.clone(), new V3(cx * 0.07, p.y + 0.14, cz * 0.07), new V3(cx * 0.118, p.y + 0.108, cz * 0.118)]), r0: 0.0072, r1: 0.0042, cls: TWIG });
  }
  const plan: Plan = { tubes, clumps, tile: T_HERB, spray: W * 0.39, cards: 36, rRef: W * 0.35, openAt: openIn(W, H), crownY: H * 0.55, least: [4, 2] };
  return { geometry: draw(plan, 0, 950, 21).geometry, leaf: 0x358230, second: 0x3f642a };
}

function bramble(): GardenPlant {
  const tubes: Tube[] = [];
  const clumps: Clump[] = [];
  const H = 0.95;
  const W = 0.72;
  // its heart: where the canes come up, three leaf masses standing on their cores
  for (let k = 0; k < 3; k++) {
    const a = 0.9 + k * 2.094;
    clumps.push({ c: new V3(Math.cos(a) * 0.12, 0.36 + 0.08 * (k % 2), Math.sin(a) * 0.12), r: 0.16, sy: 0.8, stretch: 1, along: null, shelf: 0.12, curtain: 0, out: new V3(Math.cos(a), 0, Math.sin(a)), open: 0 });
  }
  for (const cane of BRAMBLE_CANES) {
    const cx = Math.cos(cane.a);
    const cz = Math.sin(cane.a);
    const pts = [new V3(cx * 0.03, -0.06, cz * 0.03), new V3(cx * cane.reach * 0.3, cane.top * 0.78, cz * cane.reach * 0.3), new V3(cx * cane.reach * 0.68, cane.top, cz * cane.reach * 0.68), new V3(cx * cane.reach, cane.tipY, cz * cane.reach)];
    const curve = new THREE.CatmullRomCurve3(pts);
    tubes.push({ curve, r0: 0.024, r1: 0.009, cls: LIMB });
    // its leaves along it: three small masses, each lying along the cane and a little to one side of it, so that the
    // cane's arch shows between them (… and its last hand of cane bare: the berries hang there in the open)
    for (const [t, r, side] of [[0.36, 0.14, 1], [0.6, 0.13, -1], [0.8, 0.1, 1]] as const) {
      const at = curve.getPoint(t).add(new V3(-cz * side * r * 0.45, r * 0.3, cx * side * r * 0.45));
      clumps.push(ball(at, r, 0.62, new V3(cx, 0, cz), { stretch: 1.3, along: curve.getTangent(t), shelf: 0.3 }));
    }
  }
  const plan: Plan = { tubes, clumps, tile: T_ROUND, spray: 0.15, cards: 24, rRef: 0.14, openAt: openIn(W, H), crownY: H * 0.5, least: [5, 2] };
  return { geometry: draw(plan, 0, 1600, 31).geometry, leaf: 0x3f7f38, second: 0x7a4a3c };
}

let made: { dandelion: GardenPlant; head: GardenPlant; chili: GardenPlant; wild_berry: GardenPlant } | null = null;

/** the samples' geometries, made once */
export function gardenPlants(): { dandelion: GardenPlant; head: GardenPlant; chili: GardenPlant; wild_berry: GardenPlant } {
  return (made ??= { dandelion: dandelion(), head: dandelionHead(), chili: chili(), wild_berry: bramble() });
}
