/**
 * The models of the ground plants one picks (node W3), one a family (src/core/world/plants.ts PlantDef.model:
 * cap_mushroom, cluster_mushroom, shelf_mushroom, truffle_mound, low_berry, tall_herb, rosette, grass_tuft,
 * water_plant, shoot, root_tuft, crust, kelp, shell_bed, crab, rock_nodule, hive, vine, flower_clump), built
 * by hand from a few simple solids in the painted style of the game's plants (specs/art/STYLE.md §5: shapes
 * that read as a silhouette, tone painted into the vertices, no texture), 50 to 150 triangles each.
 *
 * All of them lie in ONE geometry, so that every forage plant of the world is one instanced draw call: each
 * vertex says which family it is of, and the shader keeps, for an instance, only the vertices of its family
 * (material.ts). The last two triangles are the glint: a small square every instance keeps (its corners at
 * −1 … 1), turned to the camera and drawn as a star.
 *
 * A family is modelled in a box of its own: one unit to the edge of its clump on the ground, one unit tall.
 * The instance stretches that to the plant's own crown and height (PlantDef, times the plant's size), so one
 * model serves a porcini and a morel, a dandelion and a snow lotus. Plants of the water are modelled from the
 * water's surface up (their leaves float at height 0).
 *
 * Every vertex says how to paint it:
 *   color   a tone, white × how light (0.7 deep in the clump … 1.15 on top); on a part of a fixed colour, that colour
 *   aInfo.x which of the plant's two colours: 0 the main one … 1 the second; −1: the fixed colour in `color`
 *   aInfo.y how much it moves with the wind: 0 rooted … 1 a tip
 *   aInfo.z its family's number (FAMILY_INDEX); −1: the glint
 *
 * To add a family: a function below that fills the atlas, and its name in FAMILIES at the same place.
 */
import * as THREE from 'three';
import { GARDEN_PIECE, gardenScale, gardenSlotsOf, isGardenSample } from './gardenSlots';

/** the families, in the order of their numbers */
export const FAMILIES = [
  'cap_mushroom',
  'cluster_mushroom',
  'shelf_mushroom',
  'truffle_mound',
  'low_berry',
  'tall_herb',
  'rosette',
  'grass_tuft',
  'water_plant',
  'shoot',
  'root_tuft',
  'crust',
  'kelp',
  'shell_bed',
  'crab',
  'rock_nodule',
  'hive',
  'vine',
  'flower_clump',
] as const;

export type Family = (typeof FAMILIES)[number];

/** a family's number by its name */
export const FAMILY_INDEX: Readonly<Record<string, number>> = Object.fromEntries(FAMILIES.map((f, i) => [f, i]));

/** the families that float: modelled from the water's surface up */
export const FLOATS: ReadonlySet<string> = new Set(['water_plant']);

type Tone = number | ((p: THREE.Vector3, n: THREE.Vector3) => number);
type Vary = number | ((p: THREE.Vector3) => number);

interface Paint {
  /** which of the two colours (0 … 1), or a fixed colour */
  tint?: Vary;
  fixed?: number;
  tone?: Tone;
  sway?: Vary;
  /** shade as one soft mass about this point (the clump's way: specs/art/STYLE.md §5), not by the faces' own normals */
  round?: THREE.Vector3;
}

const v = new THREE.Vector3();
const nn = new THREE.Vector3();
const fixedColour = new THREE.Color();

/** a little number 0 … 1 from a whole one: the models are the same on every machine and every run */
function rnd(k: number): number {
  const s = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** a place, a turn about each axis, a size along each */
function at(x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
}

class Atlas {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly info: number[] = [];
  readonly idx: number[] = [];
  /** the family being built */
  fam = 0;
  /** triangles of each family, in order */
  readonly tris: number[] = [];

  private get vertices(): number {
    return this.pos.length / 3;
  }

  /** a solid of three's own making, set in place and painted */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, paint: Paint): void {
    geo.applyMatrix4(m);
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const base = this.vertices;
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i));
      nn.set(n.getX(i), n.getY(i), n.getZ(i)).normalize();
      if (paint.round) nn.copy(v).sub(paint.round).normalize();
      // (a vertex no face gives a normal to — the pole of a cap whose rim was pulled about — looks up)
      if (nn.lengthSq() < 0.5) nn.set(0, 1, 0);
      this.vertex(v, nn, paint);
    }
    const ix = geo.getIndex();
    if (ix) for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    this.tris[this.fam] = (this.tris[this.fam] ?? 0) + (ix ? ix.count : p.count) / 3;
    geo.dispose();
  }

  private vertex(p: THREE.Vector3, n: THREE.Vector3, paint: Paint): void {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    const tone = typeof paint.tone === 'function' ? paint.tone(p, n) : (paint.tone ?? 1);
    if (paint.fixed !== undefined) {
      fixedColour.setHex(paint.fixed);
      this.col.push(fixedColour.r * tone, fixedColour.g * tone, fixedColour.b * tone);
      this.info.push(-1);
    } else {
      this.col.push(tone, tone, tone);
      this.info.push(typeof paint.tint === 'function' ? paint.tint(p) : (paint.tint ?? 0));
    }
    this.info.push(typeof paint.sway === 'function' ? paint.sway(p) : (paint.sway ?? 0), this.fam);
  }

  /** a flat piece through points in order (a fan from the first): a leaf, a blade, a petal; it faces `up` */
  fan(points: readonly THREE.Vector3[], up: THREE.Vector3, paint: Paint): void {
    const base = this.vertices;
    for (const p of points) this.vertex(p, up, paint);
    for (let i = 1; i + 1 < points.length; i++) this.idx.push(base, base + i, base + i + 1);
    this.tris[this.fam] = (this.tris[this.fam] ?? 0) + points.length - 2;
  }

  /** a ribbon through pairs of points (left, right, left, right …) */
  strip(points: readonly THREE.Vector3[], up: THREE.Vector3, paint: Paint): void {
    const base = this.vertices;
    for (const p of points) this.vertex(p, up, paint);
    for (let i = 0; i + 3 < points.length; i += 2) this.idx.push(base + i, base + i + 1, base + i + 2, base + i + 1, base + i + 3, base + i + 2);
    this.tris[this.fam] = (this.tris[this.fam] ?? 0) + points.length - 2;
  }

  /** the glint's square: every instance keeps it */
  glint(): void {
    this.fam = -1;
    const base = this.vertices;
    const up = new THREE.Vector3(0, 1, 0);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.vertex(v.set(x, y, 0), up, { tone: 1 });
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const BARK = 0x5a4a3c;
const CUT_WOOD = 0x9a8262;
const DARK = 0x231a14;

/** a tone that rises with height between two heights */
const rise = (lo: number, hi: number, y0 = 0, y1 = 1): Tone => (p) => lo + (hi - lo) * THREE.MathUtils.clamp((p.y - y0) / (y1 - y0), 0, 1);
/** how much a part sways: none at the foot, all of `k` at height 1 */
const sways = (k: number): Vary => (p) => k * THREE.MathUtils.clamp(p.y, 0, 1.2);

/**
 * A leaf from `from` to `to`, `wide` across at its middle, its middle lifted by `arch`; four triangles with a
 * fold along the rib. Painted deeper at its foot and lighter at its tip (the tone it is given is its middle's):
 * a flat leaf would otherwise be one colour from end to end.
 */
function leaf(a: Atlas, from: THREE.Vector3, to: THREE.Vector3, wide: number, arch: number, given: Paint): void {
  const len = Math.max(1e-6, to.distanceTo(from));
  const tone = given.tone;
  const paint: Paint = { ...given, tone: (p, n) => (typeof tone === 'function' ? tone(p, n) : (tone ?? 1)) * (0.76 + 0.42 * Math.min(1, p.distanceTo(from) / len)) };
  const d = to.clone().sub(from);
  const side = new THREE.Vector3().crossVectors(UP, d).normalize().multiplyScalar(wide / 2);
  const mid = from.clone().addScaledVector(d, 0.5);
  mid.y += arch;
  const l = mid.clone().add(side);
  const r = mid.clone().sub(side);
  l.y -= arch * 0.35;
  r.y -= arch * 0.35;
  const up = new THREE.Vector3().crossVectors(d, side).normalize();
  if (up.y < 0) up.negate();
  a.fan([from, r, mid, l], up, paint);
  a.fan([to, l, mid, r], up, paint);
}

/** a thin stalk from `from` to `to` (two crossed blades: it shows from every side) */
function stalk(a: Atlas, from: THREE.Vector3, to: THREE.Vector3, wide: number, paint: Paint): void {
  const d = to.clone().sub(from).normalize();
  const sx = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? V(1, 0, 0) : UP).normalize().multiplyScalar(wide / 2);
  const sz = new THREE.Vector3().crossVectors(d, sx).normalize().multiplyScalar(wide / 2);
  a.fan([from.clone().sub(sx), from.clone().add(sx), to], sz.clone().normalize(), paint);
  a.fan([from.clone().sub(sz), from.clone().add(sz), to], sx.clone().normalize(), paint);
}

/** one plump chunky mushroom with a thick swollen stem and broad domed cap */
function capMushroom(a: Atlas, x: number, z: number, s: number, lean: number, fine: boolean): void {
  const m = at(x, 0, z, s, s, s, lean, x * 7 + z * 3, lean * 0.6);
  const seg = fine ? 7 : 6;
  a.add(new THREE.CylinderGeometry(0.16, 0.24, 0.62, fine ? 7 : 5, 1, true), at(0, 0.31, 0).premultiply(m), { tint: 1, tone: rise(0.84, 1.06, 0, 0.62 * s) });
  const centre = V(0, 0.54, 0).applyMatrix4(m);
  a.add(new THREE.SphereGeometry(0.54, seg, fine ? 3 : 2, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.57, 0, 1, 0.88, 1).premultiply(m), { tint: 0, tone: (p) => 0.86 + 0.32 * THREE.MathUtils.clamp((p.y - centre.y) / (0.48 * s), 0, 1), round: centre });
  // pale gill underside
  a.add(new THREE.CircleGeometry(0.54, seg), at(0, 0.57, 0, 1, 1, 1, Math.PI / 2).premultiply(m), { tint: 1, tone: 0.78 });
}

function buildCapMushroom(a: Atlas): void {
  capMushroom(a, -0.10, 0.04, 1.0, 0.06, true);
  capMushroom(a, 0.48, -0.28, 0.78, -0.15, false);
  capMushroom(a, -0.36, 0.44, 0.64, 0.18, false);
  capMushroom(a, 0.26, 0.48, 0.52, -0.12, false);
}

/** a lush chunky bouquet of thick-rimmed golden chanterelle trumpets */
function buildClusterMushroom(a: Atlas): void {
  const spots: [number, number, number][] = [[0, 0, 1], [0.42, 0.16, 0.84], [-0.38, 0.28, 0.90], [0.1, -0.44, 0.78], [-0.46, -0.24, 0.70], [0.54, -0.32, 0.64], [-0.08, 0.56, 0.72], [0.62, 0.32, 0.56]];
  spots.forEach(([x, z, s], i) => {
    const m = at(x, 0, z, s, s, s, (rnd(i) - 0.5) * 0.36, i * 1.7, (rnd(i + 9) - 0.5) * 0.36);
    // chunky golden stem flaring wide into a thick trumpet cap
    a.add(new THREE.CylinderGeometry(0.32, 0.095, 0.80, 6, 1, true), at(0, 0.40, 0).premultiply(m), { tint: (p) => (1 - THREE.MathUtils.clamp(p.y / (0.55 * s), 0, 1)) * 0.65, tone: rise(0.84, 1.12, 0, 0.80 * s) });
    const hollow = V(0, 0.74, 0).applyMatrix4(m);
    a.add(new THREE.ConeGeometry(0.32, 0.14, 6, 1, true), at(0, 0.74, 0, 1, 1, 1, Math.PI).premultiply(m), { tint: 0, tone: (p) => 0.86 + 0.30 * THREE.MathUtils.clamp(p.distanceTo(hollow) / (0.32 * s), 0, 1) });
  });
}

/** brackets on an old stump */
function buildShelfMushroom(a: Atlas): void {
  a.add(new THREE.CylinderGeometry(0.4, 0.5, 0.86, 8, 1, true), at(0, 0.43, 0, 1, 1, 1, 0, 0.3, 0.05), { fixed: BARK, tone: rise(0.8, 1.05) });
  a.add(new THREE.CircleGeometry(0.4, 8), at(0.02, 0.86, 0, 1, 1, 1, -Math.PI / 2, 0.3, 0.05), { fixed: CUT_WOOD, tone: 1 });
  const shelves: [number, number, number][] = [[0.3, 0.24, 1], [2.2, 0.44, 0.84], [4.0, 0.3, 0.7], [1.2, 0.66, 0.74], [3.2, 0.72, 0.6], [5.2, 0.6, 0.66]];
  for (const [ang, y, s] of shelves) {
    // a half disc standing out of the bark: the main colour on top, the second at the rim and beneath
    const m = at(Math.cos(ang) * 0.4, y, Math.sin(ang) * 0.4, s, s, s, 0, -ang + Math.PI / 2, 0);
    const centre = V(0, -0.04, 0).applyMatrix4(m);
    a.add(new THREE.CylinderGeometry(0.5, 0.42, 0.1, 7, 1, false, -Math.PI / 2, Math.PI), m, { tint: (p) => (p.y < centre.y + 0.02 ? 1 : THREE.MathUtils.clamp((Math.hypot(p.x - centre.x, p.z - centre.z) - 0.3 * s) / (0.2 * s), 0, 1) * 0.8), tone: (p, n) => (n.y > 0.5 ? 1.12 : n.y < -0.5 ? 0.72 : 0.95) });
  }
}

/** a low mound of turned earth with the dark knobs showing */
function buildTruffleMound(a: Atlas): void {
  const dome = new THREE.SphereGeometry(1, 9, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  a.add(dome, at(0, 0, 0, 1, 0.62, 1), { tint: 0, tone: (p) => 0.86 + 0.26 * p.y + 0.1 * (rnd(Math.round(p.x * 31 + p.z * 17)) - 0.5) });
  a.add(new THREE.IcosahedronGeometry(0.24, 0), at(0.18, 0.5, 0.1, 1, 0.8, 1, 0.4, 0.7), { tint: 1, tone: rise(0.9, 1.25, 0.35, 0.75) });
  a.add(new THREE.IcosahedronGeometry(0.17, 0), at(-0.3, 0.42, -0.22, 1, 0.85, 1, 1.1, 0.2), { tint: 1, tone: rise(0.9, 1.25, 0.3, 0.6) });
  // crumbs thrown out by whatever dug here
  for (let i = 0; i < 5; i++) {
    const ang = i * 1.31 + 0.4;
    a.add(new THREE.TetrahedronGeometry(0.09 + 0.05 * rnd(i), 0), at(Math.cos(ang) * (0.78 + 0.16 * rnd(i + 3)), 0.07, Math.sin(ang) * (0.78 + 0.16 * rnd(i + 5)), 1, 1, 1, i, i * 2), { tint: 0.15, tone: 0.9 + 0.2 * rnd(i + 7) });
  }
}

/** a lush leafy mound with large plump berries held high above it */
function buildLowBerry(a: Atlas): void {
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + 0.2;
    const len = i % 2 ? 0.78 : 1.02;
    leaf(a, V(0, 0.10, 0), V(Math.cos(ang) * len, 0.22 + 0.12 * rnd(i), Math.sin(ang) * len), 0.56, 0.28, { tint: 0, tone: 0.88 + 0.22 * rnd(i + 2), sway: 0.3 });
  }
  const berries: [number, number, number][] = [[0.04, 0.86, 0.02], [0.42, 0.68, 0.24], [-0.38, 0.72, 0.30], [0.14, 0.64, -0.46], [-0.40, 0.62, -0.28], [0.52, 0.54, -0.18], [-0.14, 0.76, -0.06]];
  berries.forEach(([x, y, z], i) => {
    stalk(a, V(x * 0.3, 0.12, z * 0.3), V(x, y, z), 0.045, { tint: 0, tone: 0.74, sway: sways(0.5) });
    a.add(new THREE.IcosahedronGeometry(0.19, 0), at(x, y + 0.06, z, 1, 1, 1, i, i * 2), { tint: 1, tone: rise(0.88, 1.24, y - 0.12, y + 0.22), sway: 0.5, round: V(x, y + 0.06, z) });
  });
}

/** lush upright leafy herb/chili bush with oversized vivid fruits or flower spikes */
function buildTallHerb(a: Atlas): void {
  const stems: [number, number, number, number][] = [[0, 0, 1.02, 0], [0.36, 0.2, 0.88, 0.22], [-0.32, 0.26, 0.94, -0.2], [0.06, -0.38, 0.78, 0.28]];
  stems.forEach(([x, z, h, lean], k) => {
    const top = V(x + lean * 0.45, h, z + lean * 0.3);
    const foot = V(x * 0.45, 0, z * 0.45);
    stalk(a, foot, top, 0.065, { tint: 0, tone: 0.72, sway: sways(1) });
    const pairs = k === 0 ? 3 : 2;
    for (let i = 0; i < pairs; i++) {
      const t = 0.22 + (0.58 * i) / pairs;
      const c = foot.clone().lerp(top, t);
      const ang = k * 1.9 + i * 1.57;
      const reach = 0.52 * (1 - t * 0.38);
      for (const s of [1, -1]) {
        leaf(a, c, V(c.x + Math.cos(ang) * reach * s, c.y + 0.12, c.z + Math.sin(ang) * reach * s), 0.30, 0.08, { tint: 0, tone: 0.84 + 0.28 * t + 0.08 * rnd(k * 7 + i), sway: sways(1) });
      }
    }
    const head = V(top.x, top.y - 0.02, top.z);
    a.add(new THREE.IcosahedronGeometry(0.155, 0), at(head.x, head.y, head.z, 1, 1.25, 1, 0, k), { tint: 1, tone: rise(0.92, 1.24, h - 0.18, h + 0.12), sway: sways(1), round: head });
    const bud = V(top.x - 0.15, top.y - 0.18, top.z + 0.10);
    a.add(new THREE.OctahedronGeometry(0.115, 0), at(bud.x, bud.y, bud.z, 1, 1.25, 1), { tint: 1, tone: 1.02, sway: sways(1), round: bud });
  });
}

/** fuller broad rosette of lush greens with bright oversized blooms towering above */
function buildRosette(a: Atlas): void {
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const len = i % 2 ? 0.76 : 1.02;
    leaf(a, V(0, 0.06, 0), V(Math.cos(ang) * len, 0.22 + 0.12 * rnd(i), Math.sin(ang) * len), 0.42, 0.28, { tint: 0, tone: 0.86 + 0.24 * rnd(i + 4), sway: 0.28 });
  }
  const heads: [number, number, number][] = [[0.04, 1.02, 0.02], [0.34, 0.82, -0.20], [-0.26, 0.88, 0.28], [-0.30, 0.74, -0.24], [0.24, 0.76, 0.34]];
  heads.forEach(([x, y, z], i) => {
    stalk(a, V(0, 0.08, 0), V(x, y - 0.08, z), 0.05, { tint: 0, tone: 0.76, sway: sways(0.85) });
    a.add(new THREE.CircleGeometry(0.24, 7), at(x, y - 0.02, z, 1, 1, 1, -Math.PI / 2 + 0.3 + 0.2 * i, i * 2.1, 0), { tint: 1, tone: (p) => 0.96 + 0.24 * rnd(Math.round(p.x * 61 + p.z * 47 + i)), sway: sways(0.85) });
    a.add(new THREE.OctahedronGeometry(0.11, 0), at(x, y - 0.06, z, 1, 0.9, 1, 0, i), { tint: 1, tone: 0.88, sway: sways(0.85) });
  });
}

/** a tuft of narrow blades, pale where they leave the ground */
function buildGrassTuft(a: Atlas): void {
  for (let i = 0; i < 20; i++) {
    const ang = i * 2.39996;
    const out = 0.25 + 0.75 * rnd(i);
    const h = 0.55 + 0.45 * rnd(i + 11);
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const sx = -dz * 0.055;
    const sz = dx * 0.055;
    const foot = V(dx * 0.12, 0, dz * 0.12);
    const mid = V(dx * (0.12 + out * 0.3), h * 0.6, dz * (0.12 + out * 0.3));
    const tip = V(dx * (0.12 + out * 0.85), h * (1 - 0.25 * out), dz * (0.12 + out * 0.85));
    const face = V(dx, 0.5, dz).normalize();
    a.strip([V(foot.x - sx, 0, foot.z - sz), V(foot.x + sx, 0, foot.z + sz), V(mid.x - sx * 0.8, mid.y, mid.z - sz * 0.8), V(mid.x + sx * 0.8, mid.y, mid.z + sz * 0.8)], face, { tint: (p) => 1 - THREE.MathUtils.clamp(p.y / 0.3, 0, 1), tone: rise(0.86, 1.02, 0, 0.6), sway: sways(1) });
    a.fan([V(mid.x - sx * 0.8, mid.y, mid.z - sz * 0.8), V(mid.x + sx * 0.8, mid.y, mid.z + sz * 0.8), tip], face, { tint: 0, tone: rise(1.0, 1.16, 0.4, 1), sway: sways(1) });
  }
}

/** leaves lying on the water, a flower held over them (modelled from the water's surface up) */
function buildWaterPlant(a: Atlas): void {
  const pads: [number, number, number, number][] = [[0, 0, 0.5, 0.3], [0.56, 0.2, 0.38, 1.9], [-0.5, 0.34, 0.42, 3.4], [0.16, -0.58, 0.36, 4.6], [-0.44, -0.4, 0.3, 0.9], [0.62, -0.42, 0.26, 2.7]];
  pads.forEach(([x, z, r, turn], i) => {
    // (a pad with a notch cut into it, lying a finger above the water)
    a.add(new THREE.CircleGeometry(r, 9, 0, Math.PI * 1.82), at(x, 0.03 + 0.012 * i, z, 1, 1, 1, -Math.PI / 2, turn, 0), { tint: 0, tone: 0.88 + 0.24 * rnd(i + 1) });
  });
  // the flower: two rings of petals about a middle
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    leaf(a, V(0.08, 0.1, 0.05), V(0.08 + Math.cos(ang) * 0.3, 0.52, 0.05 + Math.sin(ang) * 0.3), 0.2, 0.06, { tint: 1, tone: 0.95 + 0.2 * rnd(i), sway: 0.2 });
  }
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.5;
    leaf(a, V(0.08, 0.14, 0.05), V(0.08 + Math.cos(ang) * 0.14, 0.78, 0.05 + Math.sin(ang) * 0.14), 0.16, 0.03, { tint: 1, tone: 1.16, sway: 0.2 });
  }
  a.add(new THREE.OctahedronGeometry(0.09, 0), at(0.08, 0.36, 0.05), { fixed: 0xe8c040, tone: 1 });
}

/** shoots breaking out of the ground, in their husks */
function buildShoot(a: Atlas): void {
  const shoots: [number, number, number, number][] = [[0, 0, 1, 0.04], [0.5, 0.2, 0.62, -0.2], [-0.4, 0.34, 0.44, 0.24]];
  shoots.forEach(([x, z, s, lean], k) => {
    // (three bands a shoot: each husk a tone of its own, the tip in the second colour)
    a.add(new THREE.ConeGeometry(0.36, 1, 7, 3, true), at(x, 0.5 * s, z, s, s, s, lean, k * 1.3, lean * 0.5), {
      tint: (p) => THREE.MathUtils.clamp((p.y / s - 0.6) / 0.4, 0, 1),
      tone: (p) => 0.8 + 0.34 * ((Math.floor((p.y / s) * 3 + 0.01) % 2) * 0.5 + 0.25 * (p.y / s)),
    });
  });
  // the earth they pushed up
  for (let i = 0; i < 4; i++) a.add(new THREE.TetrahedronGeometry(0.11, 0), at(Math.cos(i * 1.7) * 0.5, 0.06, Math.sin(i * 1.7) * 0.5 - 0.1, 1, 0.7, 1, i, i), { fixed: 0x5c4a38, tone: 0.9 + 0.2 * rnd(i) });
}

/** broad leaves from a root, a stalk with a head of berries or flowers */
function buildRootTuft(a: Atlas): void {
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + 0.3;
    const len = 0.78 + 0.22 * rnd(i);
    leaf(a, V(0, 0.05, 0), V(Math.cos(ang) * len, 0.3 + 0.2 * rnd(i + 3), Math.sin(ang) * len), 0.56, 0.3, { tint: 0, tone: 0.82 + 0.28 * rnd(i + 5), sway: sways(0.6) });
  }
  for (let i = 0; i < 3; i++) {
    const ang = i * 2.1 + 1;
    leaf(a, V(0, 0.1, 0), V(Math.cos(ang) * 0.4, 0.62, Math.sin(ang) * 0.4), 0.3, 0.12, { tint: 0, tone: 1.08, sway: sways(0.8) });
  }
  stalk(a, V(0, 0.05, 0), V(0.05, 0.92, 0.03), 0.05, { tint: 0, tone: 0.7, sway: sways(1) });
  for (let i = 0; i < 5; i++) {
    const ang = i * 1.2566;
    const r = i === 0 ? 0 : 0.13;
    a.add(new THREE.OctahedronGeometry(0.085, 0), at(0.05 + Math.cos(ang) * r, i === 0 ? 1.0 : 0.92, 0.03 + Math.sin(ang) * r), { tint: 1, tone: i === 0 ? 1.2 : 1.0, sway: sways(1) });
  }
}

/** a low crust on the ground: a patch with lumps or crystals standing on it */
function buildCrust(a: Atlas): void {
  const patch = new THREE.SphereGeometry(1, 11, 2, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = patch.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // (a ragged edge: each spoke of the patch reaches a different way out)
    const ang = Math.atan2(p.getZ(i), p.getX(i));
    const k = 0.72 + 0.28 * rnd(Math.round(((ang + Math.PI) / (Math.PI * 2)) * 11) % 11);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  patch.computeVertexNormals();
  a.add(patch, at(0, 0, 0, 1, 0.4, 1), { tint: 0, tone: (q) => 0.86 + 0.5 * q.y + 0.08 * (rnd(Math.round(q.x * 23 + q.z * 41)) - 0.5) });
  const lumps: [number, number, number][] = [[0.1, 0.05, 0.2], [0.46, -0.2, 0.15], [-0.4, 0.28, 0.16], [-0.2, -0.46, 0.13], [0.5, 0.4, 0.12], [-0.6, -0.1, 0.11], [0.2, 0.58, 0.1]];
  lumps.forEach(([x, z, r], i) => {
    const y = 0.4 * Math.sqrt(Math.max(0, 1 - (x * x + z * z))) * 0.8;
    a.add(new THREE.OctahedronGeometry(r, 0), at(x, y + r * 0.5, z, 1, 1.5, 1, i * 0.7, i * 1.3, i * 0.4), { tint: 1, tone: rise(0.9, 1.25, y, y + r * 1.6) });
  });
}

/** long ribbons thrown up on the sand */
function buildKelp(a: Atlas): void {
  for (let k = 0; k < 6; k++) {
    const ang = k * 1.05 + 0.3 * rnd(k);
    const len = 0.7 + 0.3 * rnd(k + 2);
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const wig = Math.sin(t * 5 + k) * 0.1;
      const w = 0.1 * (1 - t * 0.6);
      const cx = dx * t * len - dz * wig;
      const cz = dz * t * len + dx * wig;
      const y = 0.06 + 0.5 * Math.max(0, Math.sin(t * 6.3 + k * 2)) * (0.3 + 0.7 * rnd(k + i));
      pts.push(V(cx - dz * w, y, cz + dx * w), V(cx + dz * w, y * 0.8, cz - dx * w));
    }
    a.strip(pts, UP, { tint: (p) => THREE.MathUtils.clamp(Math.hypot(p.x, p.z) - 0.35, 0, 0.6) * 1.2, tone: (p) => 0.84 + 0.5 * p.y, sway: 0.15 });
  }
  a.add(new THREE.OctahedronGeometry(0.14, 0), at(0, 0.08, 0, 1, 0.7, 1), { fixed: DARK, tone: 1.4 });
}

/** how tall a shell stands against how wide it is, in the family's box */
const SHELL_UP = 3.2;

/** shells lying half in the sand */
function buildShellBed(a: Atlas): void {
  const shells: [number, number, number, number][] = [[0, 0, 0.3, 0.2], [0.5, 0.16, 0.24, 1.3], [-0.46, 0.3, 0.26, 2.6], [0.2, -0.5, 0.22, 3.9], [-0.3, -0.42, 0.25, 5.0], [0.66, -0.34, 0.2, 0.8]];
  shells.forEach(([x, z, r, turn], i) => {
    const m = at(x, 0, z, r, r, r, 0.5 * (rnd(i) - 0.5), turn, 0.6 * (rnd(i + 4) - 0.5));
    // a ribbed half shell: every other rib a shade lighter, the odd shell in the second colour. (A bed of shells
    // is a few centimetres high in all — PlantDef.height — so in the family's box of one unit the shells stand tall.)
    a.add(new THREE.SphereGeometry(1, 8, 2, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0, 0, 1, SHELL_UP, 0.74).premultiply(m), {
      tint: i % 3 === 2 ? 0.8 : 0.12 * (i % 2),
      tone: (p) => {
        const local = Math.atan2(p.z - z, p.x - x);
        return 0.7 + 0.14 * (Math.abs(Math.round((local / Math.PI) * 8)) % 2 ? 1 : 0) + 0.42 * (p.y / (r * SHELL_UP));
      },
    });
  });
}

/** a crab, claws up */
function buildCrab(a: Atlas): void {
  const body = V(0, 0.44, 0);
  a.add(new THREE.SphereGeometry(0.5, 8, 4), at(0, 0.44, 0, 1, 0.42, 0.74), { tint: 0, tone: rise(0.8, 1.2, 0.3, 0.62), round: body });
  for (const s of [1, -1]) {
    // an arm and a claw, open
    a.add(new THREE.CylinderGeometry(0.07, 0.09, 0.4, 4), at(0.36, 0.5, 0.36 * s, 1, 1, 1, 0.9 * s, 0, -0.9), { tint: 0.5, tone: 1 });
    a.add(new THREE.OctahedronGeometry(0.2, 0), at(0.62, 0.74, 0.52 * s, 1, 0.62, 0.7, 0, 0.3 * s, 0.5), { tint: 0.45, tone: rise(0.9, 1.22, 0.6, 0.9) });
    a.add(new THREE.OctahedronGeometry(0.11, 0), at(0.78, 0.9, 0.5 * s, 1.5, 0.5, 0.6, 0, 0.3 * s, 0.9), { tint: 0.7, tone: 1.15 });
    // three legs a side: up and out, then down to the sand
    for (let i = 0; i < 3; i++) {
      const z0 = (0.3 + 0.03 * i) * s;
      const x0 = -0.1 - 0.16 * i;
      const knee = V(x0 - 0.06, 0.66, z0 + 0.34 * s);
      const foot = V(x0 - 0.14 - 0.06 * i, 0, z0 + 0.62 * s);
      stalk(a, V(x0, 0.42, z0), knee, 0.07, { tint: 0.3, tone: 0.92 });
      stalk(a, knee, foot, 0.06, { tint: 0.3, tone: 0.8 });
    }
    // an eye on its stalk
    a.add(new THREE.OctahedronGeometry(0.05, 0), at(0.42, 0.7, 0.14 * s), { fixed: DARK, tone: 1 });
  }
}

/** a nodule of stone and the chips knocked off it */
function buildRockNodule(a: Atlas): void {
  const rock = (r: number, x: number, y: number, z: number, sy: number, turn: number, geo: THREE.BufferGeometry): void => {
    // (each face one flat colour: a face that looks up is a fresh break, in the lighter colour)
    a.add(geo, at(x, y, z, r, r * sy, r, turn, turn * 2, turn * 0.5), { tint: (p) => (rnd(Math.round(p.x * 37 + p.y * 91 + p.z * 53)) > 0.62 ? 0.85 : 0), tone: (p, n) => 0.82 + 0.3 * Math.max(0, n.y) + 0.08 * rnd(Math.round(p.x * 13 + p.z * 29)) });
  };
  rock(0.6, 0, 0.42, 0, 0.8, 0.4, new THREE.IcosahedronGeometry(1, 0));
  rock(0.32, 0.62, 0.2, 0.3, 0.75, 1.3, new THREE.IcosahedronGeometry(1, 0));
  rock(0.24, -0.56, 0.15, -0.38, 0.7, 2.2, new THREE.OctahedronGeometry(1, 0));
  rock(0.17, 0.2, 0.1, -0.7, 0.7, 3.1, new THREE.OctahedronGeometry(1, 0));
  rock(0.13, -0.3, 0.08, 0.68, 0.7, 0.9, new THREE.TetrahedronGeometry(1, 0));
}

/** a straw hive on a round of wood */
function buildHive(a: Atlas): void {
  a.add(new THREE.CylinderGeometry(0.74, 0.8, 0.2, 9), at(0, 0.1, 0), { fixed: BARK, tone: (p, n) => (n.y > 0.5 ? 1.5 : 0.95) });
  const dome = V(0, 0.2, 0);
  // coils of straw: every ring of the dome a tone of its own
  a.add(new THREE.SphereGeometry(0.66, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.2, 0, 1, 1.2, 1), { tint: 0, tone: (p) => 0.84 + 0.14 * (Math.round(((p.y - 0.2) / 0.79) * 5) % 2) + 0.2 * ((p.y - 0.2) / 0.79), round: dome });
  // the way in, and the honey that has run from it
  a.add(new THREE.CircleGeometry(0.13, 7, 0, Math.PI), at(0.662, 0.26, 0, 1, 1.2, 1, 0, Math.PI / 2, 0), { fixed: DARK, tone: 1 });
  const drips: [number, number, number][] = [[0.66, 0.22, 0.2], [0.62, 0.3, -0.22], [0.74, 0.12, 0.05]];
  drips.forEach(([x, y, z]) => a.add(new THREE.OctahedronGeometry(0.07, 0), at(x, y, z, 1, 1.6, 1), { tint: 1, tone: 1.2 }));
  a.add(new THREE.ConeGeometry(0.1, 0.14, 6), at(0, 1.03, 0), { tint: 0, tone: 1.1 });
}

/** a vine wound up three sticks */
function buildVine(a: Atlas): void {
  const top = V(0, 1, 0);
  for (let i = 0; i < 3; i++) {
    const ang = i * 2.094 + 0.4;
    stalk(a, V(Math.cos(ang) * 0.5, 0, Math.sin(ang) * 0.5), top, 0.06, { fixed: 0x7a6248, tone: 1 });
  }
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const ang = i * 1.9;
    const r = 0.5 * (1 - t) + 0.08;
    const c = V(Math.cos(ang) * r, 0.08 + t * 0.86, Math.sin(ang) * r);
    leaf(a, c, V(c.x + Math.cos(ang) * 0.34, c.y - 0.06, c.z + Math.sin(ang) * 0.34), 0.34, 0.08, { tint: 0, tone: 0.82 + 0.3 * rnd(i) + 0.12 * t, sway: sways(0.8) });
  }
  // what it is dug for shows at its foot; and the little ones in the leaf axils
  a.add(new THREE.IcosahedronGeometry(0.16, 0), at(0.16, 0.06, 0.1, 1.6, 0.7, 1, 0, 0.5), { tint: 1, tone: rise(0.86, 1.2, 0, 0.16) });
  for (let i = 0; i < 3; i++) a.add(new THREE.OctahedronGeometry(0.06, 0), at(Math.cos(i * 2.4) * 0.26, 0.4 + 0.18 * i, Math.sin(i * 2.4) * 0.26), { tint: 1, tone: 1.1, sway: sways(0.8) });
}

/** lush clump of oversized bright chamomile/wildflower blooms */
function buildFlowerClump(a: Atlas): void {
  for (let i = 0; i < 8; i++) {
    const ang = i * 0.785 + 0.2;
    leaf(a, V(0, 0.05, 0), V(Math.cos(ang) * 0.72, 0.28 + 0.12 * rnd(i), Math.sin(ang) * 0.72), 0.34, 0.18, { tint: 0, tone: 0.86 + 0.22 * rnd(i + 2), sway: sways(0.6) });
  }
  const heads: [number, number, number][] = [[0.02, 1.02, 0.04], [0.44, 0.84, 0.14], [-0.40, 0.90, 0.20], [0.16, 0.74, -0.44], [-0.30, 0.70, -0.36], [0.54, 0.64, -0.28], [-0.10, 0.82, 0.50]];
  heads.forEach(([x, y, z], i) => {
    stalk(a, V(x * 0.25, 0.06, z * 0.25), V(x, y - 0.04, z), 0.05, { tint: 0, tone: 0.74, sway: sways(1) });
    const tilt = 0.35 + 0.28 * rnd(i);
    const turn = i * 1.9;
    a.add(new THREE.CircleGeometry(0.25, 8), at(x, y, z, 1, 1, 1, -Math.PI / 2 + tilt, turn, 0), { tint: 1, tone: (p) => 0.98 + 0.22 * rnd(Math.round(p.x * 71 + p.z * 53 + i)), sway: sways(1) });
    a.add(new THREE.OctahedronGeometry(0.095, 0), at(x, y + 0.035, z, 1, 0.72, 1, 0, turn), { fixed: 0xe6a818, tone: 1.05, sway: sways(1) });
  });
}

const BUILDERS: Readonly<Record<Family, (a: Atlas) => void>> = {
  cap_mushroom: buildCapMushroom,
  cluster_mushroom: buildClusterMushroom,
  shelf_mushroom: buildShelfMushroom,
  truffle_mound: buildTruffleMound,
  low_berry: buildLowBerry,
  tall_herb: buildTallHerb,
  rosette: buildRosette,
  grass_tuft: buildGrassTuft,
  water_plant: buildWaterPlant,
  shoot: buildShoot,
  root_tuft: buildRootTuft,
  crust: buildCrust,
  kelp: buildKelp,
  shell_bed: buildShellBed,
  crab: buildCrab,
  rock_nodule: buildRockNodule,
  hive: buildHive,
  vine: buildVine,
  flower_clump: buildFlowerClump,
};

export interface ForageAtlas {
  readonly geometry: THREE.BufferGeometry;
  /** triangles of each family, by its number; and of them all with the glint's two */
  readonly triangles: readonly number[];
  readonly total: number;
  readonly vertices: number;
}

/** every family's model in one geometry, and the glint's square */
export function buildForageAtlas(): ForageAtlas {
  const a = new Atlas();
  FAMILIES.forEach((f, i) => {
    a.fam = i;
    BUILDERS[f](a);
  });
  a.glint();
  return { geometry: a.build(), triangles: a.tris.slice(), total: a.idx.length / 3, vertices: a.pos.length / 3 };
}

// ==================================================================
// E4 High-Readability Botanical Redesign (3 Sample Species First)
// & D1 Individual Removable Fruit/Harvestable Mesh System (All 43)
// ==================================================================

/**
 * The 3 E4 sample species approved for visual sign-off before mass-producing the remaining 40:
 *   1. `wild_berry` (野生黑莓 on `berry_bush`)
 *   2. `wild_apple` (苹果 on `apple_tree`)
 *   3. `porcini`    (牛肝菌 on `porcini_plant`)
 */
export const E4_SAMPLE_SPECIES = ['wild_berry', 'wild_apple', 'porcini'] as const;
export type E4SampleSpecies = (typeof E4_SAMPLE_SPECIES)[number];

/** high-detail botanical canopy/base overlays in `buildForageSampleAtlas()` */
export const E4_SAMPLE_BASES = ['sample_wild_berry', 'sample_wild_apple', 'sample_porcini'] as const;
export type E4SampleBase = (typeof E4_SAMPLE_BASES)[number];
export const E4_SAMPLE_BASE_INDEX: Readonly<Record<string, number>> = Object.fromEntries(E4_SAMPLE_BASES.map((s, i) => [s, i]));

/** individual removable fruit/harvestable shapes in `buildForageFruitAtlas()` */
export const E4_FRUIT_SHAPES = [
  'fruit_blackberry',
  'fruit_apple',
  'fruit_porcini',
  'fruit_berry_generic',
  'fruit_round_generic',
  'fruit_cap_mushroom',
  'fruit_trumpet',
  'fruit_bloom',
  'fruit_sprig',
  'fruit_tuber',
  'fruit_shoot',
  'fruit_shell',
  'fruit_crab',
] as const;
export type E4FruitShape = (typeof E4_FRUIT_SHAPES)[number];
export const E4_FRUIT_INDEX: Readonly<Record<string, number>> = Object.fromEntries(E4_FRUIT_SHAPES.map((s, i) => [s, i]));

/** map species id -> sample base index (−1 when species does not yet have a dedicated E4 canopy/base) */
const SAMPLE_BASE_BY_KIND: Readonly<Record<string, number>> = {
  wild_berry: E4_SAMPLE_BASE_INDEX.sample_wild_berry,
  wild_apple: E4_SAMPLE_BASE_INDEX.sample_wild_apple,
  porcini: E4_SAMPLE_BASE_INDEX.sample_porcini,
};

/** map every one of the 43 active species to its individual removable harvestable mesh shape */
const FRUIT_SHAPE_BY_KIND: Readonly<Record<string, number>> = {
  // E4 high-detail 3 sample species
  wild_berry: E4_FRUIT_INDEX.fruit_blackberry,
  wild_apple: E4_FRUIT_INDEX.fruit_apple,
  porcini: E4_FRUIT_INDEX.fruit_porcini,
  // Mushrooms
  chanterelle: E4_FRUIT_INDEX.fruit_trumpet,
  morel: E4_FRUIT_INDEX.fruit_cap_mushroom,
  fly_agaric: E4_FRUIT_INDEX.fruit_cap_mushroom,
  // Berries & fruit
  wild_grape: E4_FRUIT_INDEX.fruit_berry_generic,
  rose_hip: E4_FRUIT_INDEX.fruit_berry_generic,
  sichuan_pepper: E4_FRUIT_INDEX.fruit_berry_generic,
  persimmon: E4_FRUIT_INDEX.fruit_round_generic,
  cactus_fruit: E4_FRUIT_INDEX.fruit_round_generic,
  saguaro_fruit: E4_FRUIT_INDEX.fruit_round_generic,
  chili: E4_FRUIT_INDEX.fruit_round_generic,
  // Flowers & blooming rosettes
  dandelion: E4_FRUIT_INDEX.fruit_bloom,
  chamomile: E4_FRUIT_INDEX.fruit_bloom,
  shepherds_purse: E4_FRUIT_INDEX.fruit_bloom,
  purslane: E4_FRUIT_INDEX.fruit_bloom,
  lotus_root: E4_FRUIT_INDEX.fruit_bloom,
  // Leafy greens, herbs & shoots
  nettle: E4_FRUIT_INDEX.fruit_sprig,
  watercress: E4_FRUIT_INDEX.fruit_sprig,
  bamboo_shoot: E4_FRUIT_INDEX.fruit_shoot,
  coriander: E4_FRUIT_INDEX.fruit_sprig,
  mint: E4_FRUIT_INDEX.fruit_sprig,
  perilla: E4_FRUIT_INDEX.fruit_sprig,
  tea_leaf: E4_FRUIT_INDEX.fruit_sprig,
  pine_needle: E4_FRUIT_INDEX.fruit_sprig,
  reed: E4_FRUIT_INDEX.fruit_sprig,
  bamboo_cane: E4_FRUIT_INDEX.fruit_sprig,
  fibre_grass: E4_FRUIT_INDEX.fruit_sprig,
  wild_rice: E4_FRUIT_INDEX.fruit_sprig,
  // Roots, nuts, shore & resources
  potato: E4_FRUIT_INDEX.fruit_tuber,
  burdock: E4_FRUIT_INDEX.fruit_tuber,
  agave_heart: E4_FRUIT_INDEX.fruit_tuber,
  walnut: E4_FRUIT_INDEX.fruit_tuber,
  pine_nut: E4_FRUIT_INDEX.fruit_tuber,
  acorn: E4_FRUIT_INDEX.fruit_tuber,
  kelp: E4_FRUIT_INDEX.fruit_tuber,
  clam: E4_FRUIT_INDEX.fruit_shell,
  mussel: E4_FRUIT_INDEX.fruit_shell,
  crab: E4_FRUIT_INDEX.fruit_crab,
  clay: E4_FRUIT_INDEX.fruit_tuber,
  resin: E4_FRUIT_INDEX.fruit_tuber,
  honeycomb: E4_FRUIT_INDEX.fruit_tuber,
};

/**
 * Discrete-unit ground species whose harvestable items ARE the whole visible mushrooms / shoots / shells / crabs:
 * under E4/D1 their individual removable meshes in `fruitMesh` replace the legacy baked multi-unit ground family
 * so the player sees the exact WYSIWYG count (`1..4`) with zero ghost overlap.
 */
const DISCRETE_GROUND_KINDS: ReadonlySet<string> = new Set([
  'porcini',
  'chanterelle',
  'morel',
  'fly_agaric',
  'bamboo_shoot',
  'clam',
  'mussel',
  'crab',
]);

export function sampleBaseOfKind(kindId: string): number {
  return SAMPLE_BASE_BY_KIND[kindId] ?? -1;
}

export function fruitShapeOfKind(kindId: string): number {
  return FRUIT_SHAPE_BY_KIND[kindId] ?? E4_FRUIT_INDEX.fruit_tuber;
}

export function replacesGroundBase(kindId: string): boolean {
  return DISCRETE_GROUND_KINDS.has(kindId);
}

/** true for fruit shapes whose geometry hangs downward from y = 0 (single source of truth for aim & hitboxes) */
export function isHangingFruit(kindId: string): boolean {
  return (
    kindId === 'wild_berry' ||
    kindId === 'wild_apple' ||
    kindId === 'wild_grape' ||
    kindId === 'rose_hip' ||
    kindId === 'sichuan_pepper' ||
    kindId === 'persimmon' ||
    kindId === 'cactus_fruit' ||
    kindId === 'saguaro_fruit' ||
    kindId === 'chili'
  );
}

/** vertical offset (m) from a fruit slot anchor `y` to its visual center for aim-ray targeting */
export function fruitCenterYOffset(kindId: string, up: number): number {
  if (kindId === 'wild_apple') return -0.92 * up;
  if (kindId === 'wild_berry') return -0.66 * up;
  if (isHangingFruit(kindId)) return -0.68 * up;
  return 0.48 * up;
}

// ------------------------------------------------------------------ shared geometry helpers for E4 botanical models

/** a tapered branch segment from `a` to `b` oriented smoothly along (b - a) */
function limbSegment(atlas: Atlas, from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, seg: number, paint: Paint): void {
  const dir = to.clone().sub(from);
  const len = dir.length();
  if (len < 1e-4) return;
  const mid = from.clone().addScaledVector(dir, 0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().divideScalar(len));
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  atlas.add(new THREE.CylinderGeometry(r1, r0, len, seg, 1, false), m, paint);
}

/** a pointed trifoliate (3-leaflet) blackberry leaf spray fanning out along `dir` from `base` */
function blackberryLeafSpray(atlas: Atlas, base: THREE.Vector3, dir: THREE.Vector3, len: number, col: number, toneBase: number, sway: number): void {
  const fwd = dir.clone().normalize();
  const side = new THREE.Vector3().crossVectors(UP, fwd);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  else side.normalize();
  // central terminal leaflet
  const tip = base.clone().addScaledVector(fwd, len);
  tip.y += len * 0.14;
  leaf(atlas, base, tip, len * 0.56, len * 0.16, { fixed: col, tone: toneBase * 1.06, sway });
  // left & right paired leaflets splayed ±54°
  for (const s of [-1, 1]) {
    const lDir = fwd.clone().multiplyScalar(0.58).addScaledVector(side, s * 0.81).normalize();
    const lTip = base.clone().addScaledVector(lDir, len * 0.78);
    lTip.y += len * 0.08;
    leaf(atlas, base, lTip, len * 0.44, len * 0.12, { fixed: col, tone: toneBase * (s > 0 ? 1.0 : 0.92), sway });
  }
}

/** a 5-petaled delicate white-blush bramble blossom facing roughly outward/upward */
function brambleBlossom(atlas: Atlas, centre: THREE.Vector3, sway: number): void {
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.3;
    const tip = centre.clone().add(V(Math.cos(ang) * 0.11, 0.025, Math.sin(ang) * 0.11));
    leaf(atlas, centre, tip, 0.075, 0.02, { fixed: 0xfbf2eb, tone: 1.04 + 0.08 * (i % 2), sway });
  }
  atlas.add(new THREE.OctahedronGeometry(0.032, 0), at(centre.x, centre.y + 0.02, centre.z), { fixed: 0xf0c848, tone: 1.12, sway });
}

// ------------------------------------------------------------------ Sample #1: Blackberry bramble (`wild_berry`)

/** deterministic arching cane anchors for `wild_berry` (angles + outer tip radius/height in plant unit coords) */
const WILD_BERRY_CANES: readonly { ang: number; midR: number; midY: number; tipR: number; tipY: number }[] = [
  { ang: 0.18, midR: 0.54, midY: 0.98, tipR: 0.94, tipY: 0.64 },
  { ang: 1.62, midR: 0.50, midY: 0.92, tipR: 0.88, tipY: 0.58 },
  { ang: 3.12, midR: 0.56, midY: 1.02, tipR: 0.96, tipY: 0.68 },
  { ang: 4.68, midR: 0.48, midY: 0.88, tipR: 0.86, tipY: 0.54 },
  { ang: 2.38, midR: 0.44, midY: 1.06, tipR: 0.78, tipY: 0.76 },
];

/** Sample #1 base: arching thorny blackberry canes, crisp trifoliate serrated leaf fans, and pale bramble blossoms */
function buildSampleWildBerry(a: Atlas): void {
  const canePaint: Paint = { fixed: 0x5e3a2c, tone: rise(0.78, 1.10, 0, 1.1), sway: sways(0.42) };
  WILD_BERRY_CANES.forEach((c, idx) => {
    const cs = Math.cos(c.ang);
    const sn = Math.sin(c.ang);
    const p0 = V(cs * 0.08, 0.06, sn * 0.08);
    const p1 = V(cs * (c.midR * 0.6), c.midY * 0.78, sn * (c.midR * 0.6));
    const p2 = V(cs * c.midR, c.midY, sn * c.midR);
    const p3 = V(cs * c.tipR, c.tipY, sn * c.tipR);
    limbSegment(a, p0, p1, 0.034, 0.026, 5, canePaint);
    limbSegment(a, p1, p2, 0.026, 0.021, 5, canePaint);
    limbSegment(a, p2, p3, 0.021, 0.014, 4, canePaint);
    // crisp trifoliate leaf sprays draping along the outer cane arch (deep emerald -> sunlit green)
    const outDir = V(cs, 0.15, sn).normalize();
    const tanDir = V(-sn, 0.12, cs).normalize();
    blackberryLeafSpray(a, p1, outDir.clone().addScaledVector(tanDir, 0.55), 0.34, 0x3b7b30, 0.92, 0.35);
    blackberryLeafSpray(a, p2, outDir.clone().addScaledVector(tanDir, -0.45), 0.38, 0x4c913a, 1.04, 0.48);
    blackberryLeafSpray(a, p2.clone().lerp(p3, 0.55), outDir.clone().add(V(0, 0.25, 0)), 0.30, 0x5ea644, 1.10, 0.55);
    // delicate pale blossom on secondary arch
    if (idx === 4 || idx === 1 || idx === 3) {
      brambleBlossom(a, p2.clone().add(V(cs * 0.06, 0.08, sn * 0.06)), 0.5);
    }
  });
}

/** Sample #1 individual removable fruit: glossy compound multi-drupelet hanging blackberry cluster + ruby ripening sister berry */
function buildFruitBlackberry(a: Atlas): void {
  // curved green pedicel stem attaching at y = 0 and hanging downward
  limbSegment(a, V(0, 0.06, 0), V(0, -0.26, 0), 0.055, 0.044, 5, { fixed: 0x528836, tone: 1.0, sway: 0.5 });
  // 5-pointed vibrant lime-green star calyx sepals hugging top of berry (high contrast at 8 m)
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    leaf(a, V(0, -0.24, 0), V(Math.cos(ang) * 0.40, -0.38, Math.sin(ang) * 0.40), 0.18, 0.07, { fixed: 0x6ab840, tone: 1.12, sway: 0.5 });
  }
  // 10 packed glossy spherical drupelets forming an iconic aggregate blackberry
  const drupelets: [number, number, number, number, number, number][] = [
    // top ring (4, bright sunlit plum-violet sheen so cel-shading pops crisply against dark green leaves at 8+ m)
    [0.22, -0.45, 0.0, 0.23, 0x6b2878, 1.20],
    [-0.22, -0.45, 0.0, 0.23, 0x582068, 1.14],
    [0.0, -0.45, 0.22, 0.23, 0x642474, 1.18],
    [0.0, -0.45, -0.22, 0.23, 0x4c1b5c, 1.08],
    // middle ring (4, rotated 45 deg, rich ink-blackberry)
    [0.19, -0.70, 0.19, 0.24, 0x441952, 1.08],
    [-0.19, -0.70, 0.19, 0.24, 0x351444, 1.00],
    [0.19, -0.70, -0.19, 0.24, 0x3b164a, 1.04],
    [-0.19, -0.70, -0.19, 0.24, 0x2c1038, 0.94],
    // tapered lower tip (2)
    [0.09, -0.92, 0.06, 0.21, 0x30123d, 0.96],
    [-0.08, -0.96, -0.05, 0.19, 0x250e32, 0.90],
  ];
  const center = V(0, -0.66, 0);
  for (const [x, y, z, r, hex, tone] of drupelets) {
    a.add(new THREE.IcosahedronGeometry(r, 0), at(x, y, z, 1, 1.05, 1, x * 3, z * 4), {
      fixed: hex,
      tone,
      sway: 0.55,
      round: center,
    });
  }
  // forked sister ripening ruby-crimson berry hanging beside the main berry (iconic blackberry spray readability at 8 m)
  limbSegment(a, V(0, -0.10, 0), V(0.45, -0.34, 0.14), 0.038, 0.032, 4, { fixed: 0x568c3a, tone: 1.02, sway: 0.52 });
  const sister = V(0.48, -0.52, 0.15);
  const subDrops: [number, number, number, number][] = [
    [0.11, 0.09, 0.0, 0xb8244a],
    [-0.09, 0.07, 0.09, 0x9c1c3e],
    [0.02, -0.08, -0.09, 0x861838],
    [-0.02, -0.14, 0.05, 0x6e1432],
  ];
  for (const [dx, dy, dz, hex] of subDrops) {
    a.add(new THREE.IcosahedronGeometry(0.155, 0), at(sister.x + dx, sister.y + dy, sister.z + dz), {
      fixed: hex,
      tone: 1.15,
      sway: 0.58,
      round: sister,
    });
  }
}

// ------------------------------------------------------------------ Sample #2: Apple tree lower orchard boughs (`wild_apple`)

/** deterministic drooping lower orchard boughs (metre coordinates about trunk base, scaled by `p.size`) */
const WILD_APPLE_BOUGHS: readonly { ang: number; startY: number; midR: number; midY: number; tipR: number; tipY: number }[] = [
  { ang: 0.32, startY: 2.02, midR: 0.84, midY: 2.16, tipR: 1.36, tipY: 1.84 },
  { ang: 1.86, startY: 2.14, midR: 0.88, midY: 2.26, tipR: 1.44, tipY: 1.94 },
  { ang: 3.44, startY: 1.96, midR: 0.78, midY: 2.08, tipR: 1.26, tipY: 1.76 },
  { ang: 4.96, startY: 2.10, midR: 0.86, midY: 2.22, tipR: 1.40, tipY: 1.88 },
];

/** Sample #2 base: drooping lower fruiting orchard boughs with lush ovate apple-leaf clusters at player reach height */
function buildSampleWildApple(a: Atlas): void {
  const barkPaint: Paint = { fixed: 0x6b513c, tone: rise(0.82, 1.08, 1.5, 2.5), sway: 0.22 };
  WILD_APPLE_BOUGHS.forEach((b, idx) => {
    const cs = Math.cos(b.ang);
    const sn = Math.sin(b.ang);
    const p0 = V(cs * 0.16, b.startY, sn * 0.16);
    const p1 = V(cs * b.midR, b.midY, sn * b.midR);
    const p2 = V(cs * b.tipR, b.tipY, sn * b.tipR);
    limbSegment(a, p0, p1, 0.068, 0.044, 6, barkPaint);
    limbSegment(a, p1, p2, 0.044, 0.022, 5, barkPaint);
    // downward fruiting spur right above the hanging apple
    limbSegment(a, p2, V(p2.x, p2.y - 0.07, p2.z), 0.018, 0.012, 4, barkPaint);
    // sunlit halo of broad ovate orchard leaves arching above & flanking the bough (never blocking the apple below!)
    const out = V(cs, 0.18, sn).normalize();
    const side = V(-sn, 0.06, cs).normalize();
    const leafSpots: [THREE.Vector3, THREE.Vector3, number, number][] = [
      [p1.clone().add(V(0, 0.04, 0)), out.clone().addScaledVector(side, 0.75).add(V(0, 0.35, 0)), 0.44, 0x64a642],
      [p1.clone().add(V(0, 0.04, 0)), out.clone().addScaledVector(side, -0.75).add(V(0, 0.32, 0)), 0.42, 0x5c9c3c],
      [p1.clone().lerp(p2, 0.55), out.clone().add(V(0, 0.55, 0)), 0.40, 0x7ec052],
      [p2.clone().add(V(0, 0.03, 0)), out.clone().addScaledVector(side, 0.65).add(V(0, 0.22, 0)), 0.36, 0x72b64c],
      [p2.clone().add(V(0, 0.03, 0)), out.clone().addScaledVector(side, -0.65).add(V(0, 0.25, 0)), 0.36, 0x68ab44],
      [p2.clone().add(V(0, 0.04, 0)), out.clone().multiplyScalar(0.9).add(V(0, 0.34, 0)), 0.34, 0x86c858],
    ];
    leafSpots.forEach(([orig, dir, len, hex], li) => {
      const tip = orig.clone().addScaledVector(dir.normalize(), len);
      leaf(a, orig, tip, len * 0.62, len * 0.18, { fixed: hex, tone: 0.96 + 0.16 * ((li + idx) % 2), sway: 0.36 });
    });
  });
}

/** Sample #2 individual removable fruit: sculpted dimpled red-blush orchard apple with woody stem & perky crisp green leaf */
function buildFruitApple(a: Atlas): void {
  // curved dark woody stem hanging from y = 0 down into the top apple cavity
  limbSegment(a, V(0, 0.06, 0), V(0.03, -0.34, 0), 0.055, 0.042, 5, { fixed: 0x523620, tone: 0.96, sway: 0.32 });
  // perky crisp orchard leaf angled off the upper stem (instantly readable apple silhouette cue!)
  leaf(a, V(0.02, -0.14, 0), V(0.74, -0.02, 0.24), 0.42, 0.14, { fixed: 0x5ea642, tone: 1.14, sway: 0.48 });
  // sculpted dimpled apple body centered around y = -0.94 (pinched blossom base + top stem dimple + fuller shoulders)
  const geo = new THREE.SphereGeometry(0.72, 12, 7);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const yn = y / 0.72; // -1 bottom .. +1 top
    const rXZ = Math.hypot(x, z);
    const ang = Math.atan2(z, x);
    // fuller upper shoulders, gently tapered lower cheeks, subtle 5-crown apple lobes
    const taper = 1.0 + 0.11 * yn - 0.08 * yn * yn + 0.035 * Math.cos(ang * 5);
    let ny = y * 0.94;
    // indent stem cavity at top pole & calyx dimple at bottom pole
    if (rXZ < 0.38) {
      const pole = (1 - rXZ / 0.38) ** 2;
      if (yn > 0.3) ny -= 0.24 * pole;
      else if (yn < -0.3) ny += 0.18 * pole;
    }
    pos.setXYZ(i, x * taper, ny - 0.94, z * taper);
  }
  geo.computeVertexNormals();
  const bodyCenter = V(0, -0.94, 0);
  // paint rich crimson red with warm golden-honey sunlit cheek on upper +x/+y side
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  const col = new THREE.Color();
  const baseRed = new THREE.Color(0xd82e24);
  const blushGold = new THREE.Color(0xf2ae3e);
  const deepRuby = new THREE.Color(0xa61d1c);
  const base = a.pos.length / 3;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i);
    const vy = p.getY(i);
    const vz = p.getZ(i);
    const rn = V(vx, vy, vz).sub(bodyCenter).normalize();
    const blush = THREE.MathUtils.clamp((vx * 0.7 + (vy + 0.94) * 0.65 + vz * 0.3) * 0.9, 0, 1);
    const shade = THREE.MathUtils.clamp((-vy - 1.05) * 0.9, 0, 1);
    col.copy(baseRed).lerp(blushGold, blush * 0.62).lerp(deepRuby, shade * 0.55);
    const tone = 0.86 + 0.30 * THREE.MathUtils.clamp((vy + 1.55) / 1.25, 0, 1);
    a.pos.push(vx, vy, vz);
    a.nrm.push(rn.x, rn.y, rn.z);
    a.col.push(col.r * tone, col.g * tone, col.b * tone);
    a.info.push(-1, 0.36, a.fam);
  }
  const ix = geo.getIndex();
  if (ix) for (let i = 0; i < ix.count; i++) a.idx.push(base + ix.getX(i));
  else for (let i = 0; i < p.count; i++) a.idx.push(base + i);
  a.tris[a.fam] = (a.tris[a.fam] ?? 0) + (ix ? ix.count : p.count) / 3;
  void n;
  geo.dispose();
  // tiny dark blossom calyx star at the bottom dimple
  a.add(new THREE.OctahedronGeometry(0.09, 0), at(0, -1.52, 0, 1, 0.5, 1), { fixed: 0x3b2818, tone: 0.9, sway: 0.36 });
}

// ------------------------------------------------------------------ Sample #3: Porcini mushroom (`porcini`)

/** Sample #3 base: organic woodland mossy cushion + fallen oak leaves & tiny twigs framing the porcini patch */
function buildSamplePorcini(a: Atlas): void {
  const pillow = new THREE.SphereGeometry(1.05, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  const pp = pillow.getAttribute('position');
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i);
    const z = pp.getZ(i);
    const ang = Math.atan2(z, x);
    const lobe = 0.86 + 0.14 * Math.sin(ang * 3 + 0.6) + 0.07 * Math.cos(ang * 5);
    pp.setX(i, x * lobe);
    pp.setZ(i, z * lobe);
  }
  pillow.computeVertexNormals();
  a.add(pillow, at(0, 0, 0, 1, 0.16, 1), {
    fixed: 0x527d38,
    tone: (p) => 0.80 + 0.30 * THREE.MathUtils.clamp(p.y / 0.16, 0, 1) + 0.08 * (rnd(Math.round(p.x * 29 + p.z * 17)) - 0.5),
    round: V(0, -0.25, 0),
  });
  // fallen woodland leaves fanned casually around the moss border for unmistakable forest-floor readability
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.35 + 0.22 * rnd(i);
    const r0 = 0.62 + 0.14 * rnd(i + 3);
    const len = 0.36 + 0.12 * rnd(i + 7);
    const p0 = V(Math.cos(ang) * r0, 0.05, Math.sin(ang) * r0);
    const p1 = V(Math.cos(ang + 0.18) * (r0 + len), 0.03 + 0.03 * (i % 2), Math.sin(ang + 0.18) * (r0 + len));
    leaf(a, p0, p1, 0.25, 0.04, { fixed: i % 2 === 0 ? 0xa36e36 : 0xb88446, tone: 0.90 + 0.18 * rnd(i + 11) });
  }
  // 3 tiny fallen forest twigs
  for (let i = 0; i < 3; i++) {
    const ang = i * 2.15 + 0.8;
    const p0 = V(Math.cos(ang) * 0.54, 0.06, Math.sin(ang) * 0.54);
    const p1 = V(Math.cos(ang + 0.65) * 1.04, 0.03, Math.sin(ang + 0.65) * 1.04);
    limbSegment(a, p0, p1, 0.025, 0.015, 4, { fixed: 0x5c442d, tone: 0.92 });
  }
}

/** Sample #3 individual removable fruit: iconic bulbous-stipe Boletus edulis (porcini) with spongy pore cushion & chestnut bun cap */
function buildFruitPorcini(a: Atlas): void {
  // 1. Swollen club-shaped boletus stipe (4 stacked tapered rings: wide base -> fat belly -> tapered neck)
  const tiers: [number, number, number, number][] = [
    [0.00, 0.17, 0.27, 0.38],
    [0.17, 0.34, 0.38, 0.33],
    [0.34, 0.48, 0.33, 0.24],
    [0.48, 0.59, 0.24, 0.21],
  ];
  for (const [y0, y1, rBot, rTop] of tiers) {
    const h = y1 - y0;
    a.add(new THREE.CylinderGeometry(rTop, rBot, h, 8, 1, true), at(0, (y0 + y1) * 0.5, 0), {
      fixed: y0 < 0.1 ? 0xd9c39b : 0xf0e4c8,
      tone: rise(0.80, 1.12, 0, 0.60),
      round: V(0, 0.26, 0),
    });
  }
  // 2. Convex warm-butter spongy pore cushion under the cap (signature boletus underside!)
  a.add(new THREE.SphereGeometry(0.56, 10, 3, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), at(0, 0.61, 0, 1, 0.24, 1), {
    fixed: 0xe6d496,
    tone: 0.88,
    round: V(0, 0.66, 0),
  });
  // 3. Pale toasted-cream overhanging cap rim lip
  a.add(new THREE.TorusGeometry(0.54, 0.055, 5, 10), at(0, 0.60, 0, 1, 1, 1, Math.PI / 2), {
    fixed: 0xd8b27c,
    tone: 0.96,
    round: V(0, 0.54, 0),
  });
  // 4. Plump domed baked-chestnut bun cap
  const capCentre = V(0, 0.54, 0);
  a.add(new THREE.SphereGeometry(0.58, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.52), at(0, 0.59, 0, 1, 0.72, 1), {
    fixed: 0x945628,
    tone: (p) => 0.84 + 0.38 * THREE.MathUtils.clamp((p.y - 0.56) / 0.42, 0, 1),
    round: capCentre,
  });
}

// ------------------------------------------------------------------ General removable fruit/harvestable shapes (remaining 40 species)

/** generic hanging/perched berry cluster (rose_hip, wild_grape, sichuan_pepper) — tinted by species colours */
function buildFruitBerryGeneric(a: Atlas): void {
  limbSegment(a, V(0, 0.04, 0), V(0, -0.34, 0), 0.045, 0.035, 4, { tint: 1, tone: 0.82, sway: 0.45 });
  leaf(a, V(0, -0.14, 0), V(0.52, -0.10, 0.14), 0.30, 0.10, { tint: 1, tone: 1.04, sway: 0.48 });
  const c = V(0, -0.58, 0);
  const pts: [number, number, number, number][] = [
    [0.0, -0.46, 0.0, 0.28],
    [0.24, -0.62, 0.12, 0.25],
    [-0.22, -0.60, 0.14, 0.24],
    [0.06, -0.64, -0.24, 0.24],
    [-0.04, -0.82, 0.02, 0.22],
  ];
  for (const [x, y, z, r] of pts) {
    a.add(new THREE.IcosahedronGeometry(r, 0), at(x, y, z), { tint: 0, tone: rise(0.86, 1.20, -0.95, -0.32), sway: 0.5, round: c });
  }
}

/** generic round/elongated fruit (persimmon, cactus_fruit, saguaro_fruit, chili) — tinted by species colours */
function buildFruitRoundGeneric(a: Atlas): void {
  limbSegment(a, V(0, 0.04, 0), V(0, -0.26, 0), 0.05, 0.04, 4, { tint: 1, tone: 0.86, sway: 0.36 });
  leaf(a, V(0, -0.16, 0), V(0.56, -0.14, 0.12), 0.34, 0.10, { tint: 1, tone: 1.08, sway: 0.42 });
  const c = V(0, -0.76, 0);
  a.add(new THREE.SphereGeometry(0.58, 9, 5), at(0, -0.76, 0, 0.94, 1.06, 0.94), {
    tint: 0,
    tone: rise(0.84, 1.22, -1.35, -0.25),
    sway: 0.4,
    round: c,
  });
}

/** individual capped mushroom (fly_agaric — gets automatic shader polka dots!, morel) */
function buildFruitCapMushroom(a: Atlas): void {
  a.add(new THREE.CylinderGeometry(0.17, 0.25, 0.62, 7, 1, true), at(0, 0.31, 0), { tint: 1, tone: rise(0.84, 1.08, 0, 0.62) });
  const centre = V(0, 0.54, 0);
  a.add(new THREE.SphereGeometry(0.56, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.57, 0, 1, 0.84, 1), {
    tint: 0,
    tone: (p) => 0.86 + 0.34 * THREE.MathUtils.clamp((p.y - 0.54) / 0.48, 0, 1),
    round: centre,
  });
  a.add(new THREE.CircleGeometry(0.56, 8), at(0, 0.57, 0, 1, 1, 1, Math.PI / 2), { tint: 1, tone: 0.80 });
}

/** individual flared golden chanterelle trumpet (`chanterelle`) */
function buildFruitTrumpet(a: Atlas): void {
  a.add(new THREE.CylinderGeometry(0.42, 0.13, 0.84, 7, 1, true), at(0, 0.42, 0), {
    tint: (p) => (1 - THREE.MathUtils.clamp(p.y / 0.56, 0, 1)) * 0.6,
    tone: rise(0.84, 1.16, 0, 0.84),
  });
  const hollow = V(0, 0.78, 0);
  a.add(new THREE.ConeGeometry(0.42, 0.18, 7, 1, true), at(0, 0.78, 0, 1, 1, 1, Math.PI), {
    tint: 0,
    tone: (p) => 0.86 + 0.32 * THREE.MathUtils.clamp(p.distanceTo(hollow) / 0.42, 0, 1),
  });
}

/** individual harvestable flower head (dandelion, chamomile, shepherds_purse, purslane, lotus_root) */
function buildFruitBloom(a: Atlas): void {
  stalk(a, V(0, 0, 0), V(0, 0.72, 0), 0.08, { tint: 0, tone: 0.82, sway: sways(0.85) });
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    leaf(a, V(0, 0.72, 0), V(Math.cos(ang) * 0.48, 0.82, Math.sin(ang) * 0.48), 0.24, 0.08, { tint: 1, tone: 1.04 + 0.12 * (i % 2), sway: 0.9 });
  }
  a.add(new THREE.OctahedronGeometry(0.20, 0), at(0, 0.82, 0, 1, 0.75, 1), { fixed: 0xebb424, tone: 1.12, sway: 0.9 });
}

/** individual harvestable leafy sprig / shoot (herbs, greens, bamboo_shoot, tea_leaf, reeds, rice) */
function buildFruitSprig(a: Atlas): void {
  stalk(a, V(0, 0, 0), V(0, 0.92, 0), 0.10, { tint: 0, tone: 0.80, sway: sways(0.9) });
  for (let i = 0; i < 4; i++) {
    const ang = i * 1.57 + 0.35;
    const y0 = 0.24 + i * 0.16;
    leaf(a, V(0, y0, 0), V(Math.cos(ang) * 0.56, y0 + 0.34, Math.sin(ang) * 0.56), 0.34, 0.14, { tint: i === 3 ? 0.65 : 0, tone: 0.94 + 0.08 * i, sway: sways(0.95) });
  }
  a.add(new THREE.OctahedronGeometry(0.18, 0), at(0, 0.95, 0, 0.85, 1.35, 0.85), { tint: 1, tone: 1.14, sway: 1.0 });
}

/** individual chunky nut / acorn / tuber / honeycomb / clay lump */
function buildFruitTuber(a: Atlas): void {
  const c = V(0, 0.42, 0);
  a.add(new THREE.IcosahedronGeometry(0.46, 0), at(0, 0.42, 0, 1.08, 0.86, 0.96), {
    tint: 0,
    tone: rise(0.84, 1.22, 0, 0.86),
    round: c,
  });
  a.add(new THREE.SphereGeometry(0.36, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.45), at(0, 0.64, 0, 1, 0.75, 1), {
    tint: 1,
    tone: 1.06,
    round: V(0, 0.55, 0),
  });
}

/** individual husked bamboo shoot cone (`bamboo_shoot`) */
function buildFruitShoot(a: Atlas): void {
  a.add(new THREE.ConeGeometry(0.40, 1.0, 7, 3, true), at(0, 0.5, 0), {
    tint: (p) => THREE.MathUtils.clamp((p.y - 0.58) / 0.42, 0, 1),
    tone: (p) => 0.82 + 0.34 * ((Math.floor(p.y * 3 + 0.01) % 2) * 0.5 + 0.25 * p.y),
  });
  a.add(new THREE.CircleGeometry(0.40, 7), at(0, 0.01, 0, 1, 1, 1, Math.PI / 2), { fixed: 0x5c4a38, tone: 0.85 });
}

/** individual ribbed clam / mussel half-shell (`clam`, `mussel`) */
function buildFruitShell(a: Atlas): void {
  a.add(new THREE.SphereGeometry(0.56, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.02, 0, 1.0, 1.45, 0.78, 0.14, 0, 0.1), {
    tint: (p) => THREE.MathUtils.clamp(p.y * 0.4, 0, 0.45),
    tone: (p) => {
      const ang = Math.atan2(p.z, p.x);
      return 0.76 + 0.16 * (Math.abs(Math.round((ang / Math.PI) * 8)) % 2 ? 1 : 0) + 0.34 * THREE.MathUtils.clamp(p.y / 0.8, 0, 1);
    },
  });
}

/** individual compact shore crab with carapace, legs, and raised claws (`crab`) */
function buildFruitCrab(a: Atlas): void {
  const body = V(0, 0.44, 0);
  a.add(new THREE.SphereGeometry(0.50, 7, 3), at(0, 0.44, 0, 1.0, 0.44, 0.76), { tint: 0, tone: rise(0.82, 1.22, 0.28, 0.66), round: body });
  for (const s of [1, -1]) {
    a.add(new THREE.OctahedronGeometry(0.20, 0), at(0.56, 0.72, 0.48 * s, 1.1, 0.65, 0.72, 0, 0.3 * s, 0.5), { tint: 0.5, tone: 1.14 });
    for (let i = 0; i < 2; i++) {
      const z0 = (0.30 + 0.08 * i) * s;
      const x0 = -0.10 - 0.22 * i;
      stalk(a, V(x0, 0.40, z0), V(x0 - 0.16, 0.0, z0 + 0.56 * s), 0.08, { tint: 0.3, tone: 0.88 });
    }
    a.add(new THREE.OctahedronGeometry(0.055, 0), at(0.40, 0.70, 0.14 * s), { fixed: DARK, tone: 1 });
  }
}

const SAMPLE_BASE_BUILDERS: Readonly<Record<E4SampleBase, (a: Atlas) => void>> = {
  sample_wild_berry: buildSampleWildBerry,
  sample_wild_apple: buildSampleWildApple,
  sample_porcini: buildSamplePorcini,
};

const FRUIT_SHAPE_BUILDERS: Readonly<Record<E4FruitShape, (a: Atlas) => void>> = {
  fruit_blackberry: buildFruitBlackberry,
  fruit_apple: buildFruitApple,
  fruit_porcini: buildFruitPorcini,
  fruit_berry_generic: buildFruitBerryGeneric,
  fruit_round_generic: buildFruitRoundGeneric,
  fruit_cap_mushroom: buildFruitCapMushroom,
  fruit_trumpet: buildFruitTrumpet,
  fruit_bloom: buildFruitBloom,
  fruit_sprig: buildFruitSprig,
  fruit_tuber: buildFruitTuber,
  fruit_shoot: buildFruitShoot,
  fruit_shell: buildFruitShell,
  fruit_crab: buildFruitCrab,
};

/** Build the dedicated E4 high-detail botanical canopy/base atlas for the 3 sample species (extensible to all 43). */
export function buildForageSampleAtlas(): ForageAtlas {
  const a = new Atlas();
  E4_SAMPLE_BASES.forEach((f, i) => {
    a.fam = i;
    SAMPLE_BASE_BUILDERS[f](a);
  });
  return { geometry: a.build(), triangles: a.tris.slice(), total: a.idx.length / 3, vertices: a.pos.length / 3 };
}

/** Build the dedicated D1/E4 individual removable fruit/harvestable mesh atlas covering all 43 species. */
export function buildForageFruitAtlas(): ForageAtlas {
  const a = new Atlas();
  E4_FRUIT_SHAPES.forEach((f, i) => {
    a.fam = i;
    FRUIT_SHAPE_BUILDERS[f](a);
  });
  return { geometry: a.build(), triangles: a.tris.slice(), total: a.idx.length / 3, vertices: a.pos.length / 3 };
}

// ------------------------------------------------------------------ Deterministic Fruit Slot Layout (Zero-Alloc)

/**
 * Reusable in/out query struct for `evalFruitSlot` — passing floats on a single pre-allocated object
 * avoids V8 cross-module HeapNumber boxing (0 bytes allocated per call).
 */
export interface FruitSlotPose {
  // inputs
  kindId: string;
  layer: 'ground' | 'shrub' | 'tree';
  on: boolean;
  plantAcross: number;
  plantUp: number;
  size: number;
  total: number;
  slot: number;
  // outputs (local pose before plant yaw rotation)
  x: number;
  y: number;
  z: number;
  /** vertical offset (m) from anchor `y` to visual center of this fruit mesh (for zero-alloc aim-ray hit tests) */
  cy: number;
  yaw: number;
  across: number;
  up: number;
}

/** non-overlapping porcini cluster positions on the mossy cushion (`[x, y, z, scale]` in unit plant coords) */
const PORCINI_SLOTS: readonly [number, number, number, number][] = [
  [-0.24, 0.04, -0.14, 1.0],
  [0.44, 0.03, -0.22, 0.80],
  [-0.18, 0.03, 0.52, 0.68],
  [0.42, 0.02, 0.40, 0.58],
];

/** non-overlapping discrete ground species slots (mushrooms, bamboo shoots, shells, crabs) */
const GROUND_SLOTS: readonly [number, number, number, number][] = [
  [-0.24, 0.0, -0.14, 1.0],
  [0.44, 0.0, -0.22, 0.82],
  [-0.20, 0.0, 0.50, 0.72],
  [0.42, 0.0, 0.40, 0.62],
];

/**
 * Compute deterministic local position & scale of fruit slot `q.slot` (`0 .. q.total - 1`) in a plant's
 * unrotated local frame (metres). Strictly zero heap allocations — reads inputs and writes outputs on `q`.
 *
 * Aligns 1:1 with `sample_wild_berry` cane tips, `sample_wild_apple` drooping orchard boughs, `sample_porcini`
 * mossy cushion, and grounded reachable placements for all 40 remaining species across ground / shrub / tree layers.
 */
export function evalFruitSlot(q: FruitSlotPose): FruitSlotPose {
  const kindId = q.kindId;
  const layer = q.layer;
  const across = q.plantAcross;
  const up = q.plantUp;
  const size = q.size;
  const s = q.slot >= 0 ? q.slot : 0;
  const n = q.total > 1 ? q.total : 1;

  // (the garden's look, where it is on: a sample plant's pieces sit where its plan has them — gardenSlots.ts)
  if (isGardenSample(kindId)) {
    const slots = gardenSlotsOf(kindId);
    const g = slots[s % slots.length];
    const sz = gardenScale(size);
    q.x = g.x * sz;
    q.y = g.y * sz;
    q.z = g.z * sz;
    q.yaw = g.yaw;
    q.across = q.up = GARDEN_PIECE[kindId] * sz;
    q.cy = kindId === 'dandelion' ? 0 : -0.04 * sz;
    return q;
  }

  // Sample #1: wild_berry clusters hanging cleanly at the outer tips of `WILD_BERRY_CANES` (sized for 8 m readability)
  if (kindId === 'wild_berry') {
    const cane = WILD_BERRY_CANES[s % WILD_BERRY_CANES.length];
    q.x = Math.cos(cane.ang) * cane.tipR * across;
    q.y = (cane.tipY - 0.02) * up;
    q.z = Math.sin(cane.ang) * cane.tipR * across;
    q.yaw = -cane.ang + 0.3 * s;
    const sc = (0.175 + 0.018 * (s % 2)) * Math.max(0.84, Math.min(1.22, size));
    q.across = sc;
    q.up = sc;
    q.cy = -0.66 * sc;
    return q;
  }

  // Sample #2: wild_apple hanging right beneath the drooping lower orchard boughs of `WILD_APPLE_BOUGHS`
  if (kindId === 'wild_apple') {
    const bough = WILD_APPLE_BOUGHS[s % WILD_APPLE_BOUGHS.length];
    const sz = Math.max(0.75, Math.min(1.25, size));
    q.x = Math.cos(bough.ang) * bough.tipR * sz;
    q.y = (bough.tipY - 0.05) * sz;
    q.z = Math.sin(bough.ang) * bough.tipR * sz;
    q.yaw = bough.ang + 0.6 * s;
    const sc = (0.132 + 0.014 * (s % 2)) * sz;
    q.across = sc;
    q.up = sc;
    q.cy = -0.92 * sc;
    return q;
  }

  // Sample #3: individual sculpted porcini mushrooms standing cleanly separated on the mossy cushion
  if (kindId === 'porcini') {
    const slot = PORCINI_SLOTS[s % PORCINI_SLOTS.length];
    q.x = slot[0] * across;
    q.y = slot[1] * up;
    q.z = slot[2] * across;
    q.yaw = s * 2.15 + 0.4;
    q.across = across * 0.58 * slot[3];
    q.up = up * 0.96 * slot[3];
    q.cy = 0.48 * q.up;
    return q;
  }

  // General ground species
  if (layer === 'ground') {
    if (DISCRETE_GROUND_KINDS.has(kindId)) {
      const slot = GROUND_SLOTS[s % GROUND_SLOTS.length];
      q.x = slot[0] * across;
      q.y = 0;
      q.z = slot[2] * across;
      q.yaw = s * 1.9 + 0.5;
      q.across = across * 0.56 * slot[3];
      q.up = up * 0.92 * slot[3];
      q.cy = 0.48 * q.up;
      return q;
    }
    const ang = (s / n) * Math.PI * 2 + 0.45;
    if (kindId === 'chili') {
      // hanging chili peppers tucked inside the herb stem canopy
      const rad = n === 1 ? 0.14 : 0.28 + 0.12 * (s % 2);
      q.x = Math.cos(ang) * rad * across;
      q.y = (0.58 + 0.14 * ((s + 1) % 2)) * up;
      q.z = Math.sin(ang) * rad * across;
      q.yaw = ang;
      const sc = Math.max(0.11, Math.min(0.20, across * 0.30));
      q.across = sc;
      q.up = sc;
      q.cy = -0.68 * sc;
      return q;
    }
    if (kindId === 'honeycomb') {
      // golden honeycomb tucked right against the hive dome exterior
      const rad = 0.54;
      q.x = Math.cos(ang) * rad * across;
      q.y = (0.34 + 0.18 * (s % 2)) * up;
      q.z = Math.sin(ang) * rad * across;
      q.yaw = ang;
      const sc = Math.max(0.12, Math.min(0.20, across * 0.32));
      q.across = sc;
      q.up = sc;
      q.cy = 0.48 * sc;
      return q;
    }
    if (kindId === 'potato' || kindId === 'burdock' || kindId === 'clay' || kindId === 'kelp' || kindId === 'pine_needle') {
      // grounded tubers / clay lumps / kelp / fallen needles resting directly on the earth (never floating)
      const rad = n === 1 ? 0.16 : 0.38 + 0.18 * (s % 2);
      q.x = Math.cos(ang) * rad * across;
      q.y = 0.01;
      q.z = Math.sin(ang) * rad * across;
      q.yaw = ang + s * 0.7;
      const sc = Math.max(0.13, Math.min(0.24, across * 0.34));
      q.across = sc;
      q.up = sc * (kindId === 'pine_needle' ? 1.0 : 0.85);
      q.cy = 0.48 * q.up;
      return q;
    }
    // upright ground blooms (dandelion, chamomile, lotus_root, ...) and sprigs (nettle, mint, coriander, watercress, ...)
    // rooted cleanly at ground / water surface (y = 0) so stems never hover in mid-air
    const rad = n === 1 ? 0.08 : 0.26 + 0.14 * (s % 2);
    q.x = Math.cos(ang) * rad * across;
    q.y = 0;
    q.z = Math.sin(ang) * rad * across;
    q.yaw = ang;
    q.across = Math.max(0.16, Math.min(0.32, across * 0.44));
    q.up = Math.max(0.26, up * (0.82 + 0.14 * ((s + 1) % 2)));
    q.cy = 0.48 * q.up;
    return q;
  }

  // General bearing shrubs
  if (layer === 'shrub') {
    const ang = (s / n) * Math.PI * 2 + 0.35;
    if (kindId === 'agave_heart') {
      const rad = n === 1 ? 0.05 : 0.14;
      q.x = Math.cos(ang) * rad * across;
      q.y = 0.10 * up;
      q.z = Math.sin(ang) * rad * across;
      q.yaw = ang;
      const sc = 0.22 * Math.max(0.8, Math.min(1.25, size));
      q.across = sc;
      q.up = sc;
      q.cy = 0.48 * sc;
      return q;
    }
    if (kindId === 'tea_leaf' || kindId === 'reed' || kindId === 'wild_rice' || kindId === 'fibre_grass') {
      // upright harvestable shoots/sprigs rooted inside the stand instead of floating off the side
      const rad = n === 1 ? 0.12 : 0.26 + 0.14 * (s % 2);
      q.x = Math.cos(ang) * rad * across;
      q.y = 0.04 * up;
      q.z = Math.sin(ang) * rad * across;
      q.yaw = ang;
      q.across = Math.max(0.18, across * 0.30);
      q.up = Math.max(0.45, up * (0.68 + 0.14 * (s % 2)));
      q.cy = 0.48 * q.up;
      return q;
    }
    // hanging/perched shrub fruits (rose_hip, wild_grape, cactus_fruit) on reachable outer crown perimeter
    const rad = 0.74 + 0.10 * (s % 2);
    q.x = Math.cos(ang) * rad * across;
    q.y = (0.54 + 0.16 * (s % 2)) * up;
    q.z = Math.sin(ang) * rad * across;
    q.yaw = -ang;
    const sc = 0.145 * Math.max(0.8, Math.min(1.25, size));
    q.across = sc;
    q.up = sc;
    q.cy = -0.68 * sc;
    return q;
  }

  // General bearing trees: on trunk/boughs (`on`) or fallen around the trunk foot (`!on`)
  const ang = (s / n) * Math.PI * 2 + 0.55;
  const sz = Math.max(0.75, Math.min(1.25, size));
  if (q.on) {
    if (kindId === 'resin') {
      // amber resin teardrops pressed directly onto spruce bark
      const r = 0.26 * sz;
      q.x = Math.cos(ang) * r;
      q.y = (1.15 + 0.28 * (s % 2)) * sz;
      q.z = Math.sin(ang) * r;
      q.yaw = ang;
      const sc = 0.14 * sz;
      q.across = sc;
      q.up = sc * 1.2;
      q.cy = 0.48 * q.up;
      return q;
    }
    if (kindId === 'bamboo_cane') {
      // harvestable young cane rooted at the bamboo stand base
      const r = (0.36 + 0.18 * (s % 2)) * sz;
      q.x = Math.cos(ang) * r;
      q.y = 0;
      q.z = Math.sin(ang) * r;
      q.yaw = ang;
      q.across = 0.20 * sz;
      q.up = 1.45 * sz;
      q.cy = 0.48 * q.up;
      return q;
    }
    if (kindId === 'saguaro_fruit') {
      // crimson prickly fruit perched closely on saguaro cactus ribs/arms
      const r = (0.36 + 0.16 * (s % 2)) * sz;
      q.x = Math.cos(ang) * r;
      q.y = (1.65 + 0.26 * (s % 2)) * sz;
      q.z = Math.sin(ang) * r;
      q.yaw = ang;
      const sc = 0.14 * sz;
      q.across = sc;
      q.up = sc;
      q.cy = -0.68 * sc;
      return q;
    }
    // hanging tree fruits (persimmon, sichuan_pepper) at reachable head height
    const r = (0.85 + 0.22 * (s % 2)) * sz;
    q.x = Math.cos(ang) * r;
    q.y = (1.62 + 0.20 * (s % 2)) * sz;
    q.z = Math.sin(ang) * r;
    q.yaw = ang;
    const sc = 0.14 * sz;
    q.across = sc;
    q.up = sc;
    q.cy = -0.68 * sc;
  } else {
    // fallen nuts / acorns / pine cones in a natural ring around the tree's foot
    const r = (0.58 + 0.28 * (s % 2)) * sz;
    q.x = Math.cos(ang) * r;
    q.y = 0.02;
    q.z = Math.sin(ang) * r;
    q.yaw = ang + 1.1 * s;
    const sc = 0.145 * sz;
    q.across = sc;
    q.up = sc;
    q.cy = 0.48 * sc;
  }
  return q;
}
