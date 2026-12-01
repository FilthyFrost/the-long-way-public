/**
 * ModCar's own drawing of the places by the road (docs/MODCAR.md §20): the things standing at them — pumps,
 * canopies, counters, shelves, cupboards, beds, tool chests, drums, crates … — as our models (tools/blender/places,
 * the same pipeline and look as the parts, the items and the machines), in place of the old game's drawing
 * (game/scene/siteBuild.ts): WorldView.skipObject leaves out what is drawn here. Each place's models are merged
 * into one mesh per material (render/carMerge.ts: every thing keeps its own two colours and its wear in its
 * vertices), so a filling station costs a handful of draw calls; they are there within reach and dropped beyond.
 *
 * Model frame (tools/blender/places): front towards +X, the width (a site object's w) along Y, the depth (d) along
 * X, standing on z = 0 — so in the site object's own frame (x along w, z across d, its front at −z) a model turns
 * a quarter round Y and is scaled to the object's exact size.
 */
import * as THREE from 'three';
import { hash2 } from '../../core/math/rng';
import type { Site, SiteObject } from '../../core/world/sites';
import type { World } from '../../core/world/terrain';
import { mergeCarParts, type MergePart } from '../render/carMerge';
import type { RenderCore } from '../render/core';
import { cloneModel, placeGlb, type Model } from './assets';
import { buildingKit, coatOf, KIT_PIECES, kitSeed, SIGN_INK } from './buildingKit';
import type { Doors } from './doors';
import { applyMaterials, CarMaterials } from './materials';

/** the places' models within this of a place (m); dropped beyond FAR */
const NEAR = 420;
const FAR = 560;
const CHECK_EVERY = 0.6;

/** the models there are (public/models/modcar/places/<name>.glb): the ones that load are drawn here */
export const PLACE_MODELS = [
  'canopy',
  'canopy_s',
  'pump',
  'signpole',
  'signpole_m',
  'signpole_s',
  'lid',
  'icebox',
  'counter',
  'shelf',
  'shelf_shop',
  'shelf_mid',
  'shelf_garage',
  'shelf_garage_s',
  'drum',
  'tyres',
  'tyres_low',
  'toolbox',
  'toolbox_top',
  'cupboard',
  'cupboard_s',
  'wardrobe',
  'bed',
  'ktable',
  'table',
  'bench',
  'bench_plain',
  'woodpile',
  'woodpile_s',
  'line',
  'patch',
  'mailbox',
  'trough',
  'fence',
  'fence_b',
  'fence_post',
  'lift',
  'workbench_old',
  'workbench_old_s',
  'rack_dry',
  'rack_dry_t',
  'barrel',
  'crate',
  'shelter',
  'firering',
  'log',
  'tent',
  'bag',
  'tacklebox',
  'boat',
  'stand',
  'scope',
  'rail',
  'rail_post',
  'pipes',
  'pipes_s',
  'jetty_deck',
  'jetty_deck_b',
  'jetty_end',
  'icehole',
  'silo',
  'tank',
  'caravan',
  'trolley',
  'board',
  'desk',
  'cabinet',
] as const;

/**
 * How a site's object is drawn: one model, or a module repeated along its length (a variant every third one, the
 * last one another, a cap at the far end), scaled to the object's size — its height kept where the model has its own
 * (a jetty's deck stands on posts down into whatever water there is), lifted or lowered by `dy`.
 */
export interface PlaceModel {
  name: string;
  repeat: number;
  alt?: string;
  last?: string;
  end?: string;
  keepH?: boolean;
  dy?: number;
}

/** the model a site's object is drawn with (null: none of ours) */
export function placeModelOf(o: SiteObject, site: Site): PlaceModel | null {
  switch (o.kind) {
    case 'canopy':
      return { name: o.w >= 10.2 ? 'canopy' : 'canopy_s', repeat: 0 };
    case 'shelf':
      // a workshop's tall steel ones, a shop's island and its wall shelves, a kiosk's
      if (o.h >= 1.95) return { name: o.w >= 2.3 ? 'shelf_garage' : 'shelf_garage_s', repeat: 0 };
      if (o.h <= 1.6) return { name: 'shelf_mid', repeat: 0 };
      return { name: site.kind === 'shop' ? 'shelf_shop' : 'shelf', repeat: 0 };
    case 'tyres':
      return { name: o.h > 0.74 ? 'tyres' : 'tyres_low', repeat: 0 };
    case 'cupboard':
      return { name: o.w >= 1.7 ? 'cupboard' : 'cupboard_s', repeat: 0 };
    case 'toolbox':
      // (a tool chest standing on a bench is the low one)
      return { name: o.h < 0.46 ? 'toolbox_top' : 'toolbox', repeat: 0 };
    case 'signpole':
      return { name: o.h >= 7.3 ? 'signpole' : o.h >= 5.8 ? 'signpole_m' : 'signpole_s', repeat: 0 };
    case 'woodpile':
      return { name: o.w < 2.3 ? 'woodpile_s' : 'woodpile', repeat: 0 };
    case 'pipes':
      return { name: o.w < 7.5 ? 'pipes_s' : 'pipes', repeat: 0 };
    case 'rack':
      // (the racks by the water and at the hide are for drying nets and game)
      return { name: o.h > 2.1 ? 'rack_dry_t' : 'rack_dry', repeat: 0 };
    case 'bench':
      return { name: (Math.round(o.x * 3) ^ Math.round(o.z * 3)) & 1 ? 'bench' : 'bench_plain', repeat: 0 };
    case 'workbench':
      // (a roadside garage's or v9 outdoor workshop's bench is the workshop's working one: ModGame.makeRoadWorkshop)
      return site.kind === 'garage' || site.hasWorkshop ? null : { name: o.w >= 2.4 ? 'workbench_old' : 'workbench_old_s', repeat: 0 };
    case 'fence':
      return { name: 'fence', repeat: 2.0, alt: 'fence_b', end: 'fence_post' };
    case 'rail':
      return { name: 'rail', repeat: 2.0, end: 'rail_post' };
    case 'jetty':
      // (the deck's top where the site has it: the modules' is 0.25 m over their origin)
      return { name: 'jetty_deck', repeat: 2.0, alt: 'jetty_deck_b', last: 'jetty_end', keepH: true, dy: -0.25 };
    case 'pump':
    case 'lid':
    case 'icebox':
    case 'counter':
    case 'drum':
    case 'wardrobe':
    case 'bed':
    case 'ktable':
    case 'table':
    case 'line':
    case 'patch':
    case 'mailbox':
    case 'trough':
    case 'lift':
    case 'barrel':
    case 'crate':
    case 'shelter':
    case 'firering':
    case 'log':
    case 'tent':
    case 'bag':
    case 'tacklebox':
    case 'boat':
    case 'stand':
    case 'scope':
    case 'silo':
    case 'tank':
    case 'caravan':
    case 'trolley':
    case 'board':
    case 'desk':
    case 'cabinet':
    case 'icehole':
      return { name: o.kind, repeat: 0 };
    default:
      return null;
  }
}

/** colours (sRGB) the things of a place come in: muted, warm, a little faded — the palette of specs/art/STYLE.md */
const PAINTS: Record<string, readonly [number, number][]> = {
  // a filling station's brand: its pumps, its canopy's fascia, its sign
  brand: [
    [0xc8323a, 0xf4efe2],
    [0x2e4a6b, 0xf0c23c],
    [0x3e8e87, 0xf4efe2],
    [0xe07b39, 0x2f3236],
    [0x557a46, 0xf0c23c],
  ],
  // furniture painted at home
  home: [
    [0xede3c8, 0x8a6a48],
    [0xa9d3b5, 0xede3c8],
    [0x7fb3d5, 0xf4efe2],
    [0xd4a53b, 0x5a3a2b],
    [0xb9915f, 0xede3c8],
    [0xe8a3a8, 0xf4efe2],
  ],
  // what a workshop paints its things
  works: [
    [0xb5402c, 0x2f3236],
    [0x2e4a6b, 0x6f7a82],
    [0x557a46, 0x2f3236],
    [0xd4a53b, 0x2f3236],
  ],
  // oil drums and barrels
  drum: [
    [0x2e4a6b, 0x6f7a82],
    [0xc8323a, 0x6f7a82],
    [0x557a46, 0x6f7a82],
    [0xd4a53b, 0x6f7a82],
    [0x3e8e87, 0x6f7a82],
  ],
  // a camper's canvas
  camp: [
    [0xe07b39, 0x2f3236],
    [0x557a46, 0xede3c8],
    [0x2e4a6b, 0xf0c23c],
    [0xc8323a, 0xede3c8],
    [0xd4a53b, 0x5a3a2b],
  ],
  plain: [[0xb9915f, 0x6f7a82]],
};

const PALETTE_OF: Partial<Record<string, keyof typeof PAINTS>> = {
  pump: 'brand',
  canopy: 'brand',
  canopy_s: 'brand',
  signpole: 'brand',
  signpole_m: 'brand',
  signpole_s: 'brand',
  icebox: 'brand',
  board: 'brand',
  cupboard: 'home',
  cupboard_s: 'home',
  wardrobe: 'home',
  bed: 'home',
  ktable: 'home',
  table: 'home',
  bench: 'home',
  bench_plain: 'home',
  mailbox: 'home',
  desk: 'home',
  caravan: 'home',
  boat: 'home',
  tent: 'camp',
  bag: 'camp',
  tacklebox: 'camp',
  toolbox: 'works',
  toolbox_top: 'works',
  lift: 'works',
  shelf_garage: 'works',
  shelf_garage_s: 'works',
  workbench_old: 'works',
  workbench_old_s: 'works',
  cabinet: 'works',
  trolley: 'works',
  drum: 'drum',
  barrel: 'drum',
  tank: 'drum',
  silo: 'drum',
};

/** how worn a place's things are: dust over everything, rust on what is left out in the weather */
function wearOf(name: string, outside: boolean, k: number): { dirt: number; rust: number; wear: number; crust: number } {
  const metal = /drum|barrel|tank|silo|pump|canopy|signpole|lid|lift|toolbox|trolley|pipes|rail|scope|shelf_garage/.test(name);
  // (indoors only dust: what stands out in the weather is dirtier, and rusts)
  return { dirt: outside ? 0.25 + 0.35 * k : 0.08 + 0.2 * k, rust: metal ? (outside ? 0.25 + 0.35 * k : 0.1 + 0.2 * k) : 0.02, wear: outside ? 0.2 + 0.4 * k : 0.15 + 0.3 * k, crust: outside ? 0.08 * k : 0 };
}

/**
 * A container's moving piece (a cupboard's door, a drawer, a crate's lid: the models' movers, tools/blender/places),
 * drawn on its own: swung or slid open while it is searched, and left open once it has been
 */
interface Mover {
  obj: THREE.Object3D;
  slide: boolean;
  /** the local axis it turns about or slides along (as placed: scaled with the thing) */
  axis: THREE.Vector3;
  /** how far: radians for a hinge, metres for a slide */
  open: number;
  q0: THREE.Quaternion;
  p0: THREE.Vector3;
  t: number;
  target: number;
}

/**
 * A place in a container where the things found in it lie (docs/V3/nodes/M3-loot.md): one of its model's markers,
 * kept in the place's drawing — a board of a set of shelves, the bottom of a cupboard behind its doors, a drawer
 * (the marker in it moves with it), the top of a counter — with the room there as it stands in the world.
 */
export interface ContainerSlot {
  /** the marker: its origin where the things stand (their bases), its +x out of the container's front, +z along the place */
  readonly frame: THREE.Object3D;
  /** in one of the container's moving pieces (a drawer): what lies there rides it */
  readonly moves: boolean;
  /** behind a door, under a lid, in a drawer: seen and reached only with the container open */
  readonly shut: boolean;
  /** open to the back (−x: a counter's keeper's side): what lies there is reached only from behind */
  readonly back: boolean;
  /** room there (m): along it (+z), into it (x), clear above */
  readonly width: number;
  readonly depth: number;
  readonly clear: number;
}

/**
 * The room at each fixed marker of the place models (model metres, as the Blender scripts build them:
 * tools/blender/places/furniture.py, outside.py): along it, into it, clear above, and whether it is behind a door or
 * under a lid. A marker in a drawer has the drawer's own room (its box). A marker not here is no place for things.
 */
const ROOM: Readonly<Record<string, Readonly<Record<string, { w: number; d: number; h: number; shut?: boolean; back?: boolean }>>>> = {
  cupboard: { M_inside: { w: 1.7, d: 0.4, h: 0.34, shut: true }, M_top: { w: 1.7, d: 0.22, h: 0.36 } },
  cupboard_s: { M_inside: { w: 1.5, d: 0.4, h: 0.34, shut: true }, M_top: { w: 1.5, d: 0.22, h: 0.36 } },
  wardrobe: { M_inside: { w: 0.58, d: 0.5, h: 0.43, shut: true } },
  counter: { M_top: { w: 1.85, d: 0.5, h: 0.45 }, M_inside: { w: 1.0, d: 0.35, h: 0.38, back: true } },
  shelf: { M_inside: { w: 2.1, d: 0.42, h: 0.52 } },
  shelf_shop: { M_inside: { w: 2.3, d: 0.42, h: 0.5 } },
  shelf_mid: { M_inside: { w: 2.5, d: 0.24, h: 0.6 } },
  shelf_garage: { M_inside: { w: 2.3, d: 0.42, h: 0.55 } },
  shelf_garage_s: { M_inside: { w: 2.1, d: 0.42, h: 0.55 } },
  toolbox: { M_inside: { w: 0.7, d: 0.36, h: 0.1, shut: true } },
  toolbox_top: { M_inside: { w: 0.7, d: 0.36, h: 0.1, shut: true } },
  crate: { M_inside: { w: 0.8, d: 0.6, h: 0.5, shut: true } },
  barrel: { M_inside: { w: 0.5, d: 0.5, h: 0.8, shut: true } },
  desk: { M_top: { w: 0.9, d: 0.45, h: 0.45 } },
  icebox: { M_inside: { w: 0.78, d: 0.52, h: 0.34, shut: true } },
  tacklebox: { M_inside: { w: 0.45, d: 0.25, h: 0.12, shut: true } },
};

/** the gloss of a place's painted things against a car's (plaster, painted wood, old enamel) */
export const PLACE_GLOSS = 0.22;

/** how long a door or a drawer takes to open (s) */
const OPEN_S = 0.45;

/**
 * A pump's nozzle and hose (the model's free movers, NOZZLE and HOSE): on the hook, or out in the filler of the
 * vehicle being filled with the hose drawn to it (a sagging tube from where the hose leaves the pump).
 * In the place's root frame (it is not turned: directions are the world's).
 */
interface PumpRig {
  nozzle: THREE.Object3D | null;
  hose: THREE.Object3D | null;
  /** the nozzle on its hook, and its tip there from its origin */
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  tip0: THREE.Vector3;
  /** where the hose leaves the pump */
  base: THREE.Vector3;
  /** the lowest the hose may hang (the ground at the pump, a hand above it) */
  floor: number;
  /** how far out (0 on the hook … 1 in the filler), and the pose it goes to */
  t: number;
  pOut: THREE.Vector3;
  qOut: THREE.Quaternion;
  tube: THREE.Mesh | null;
  look: import('../render/carMaterials').CarLook | null;
}
/** how long the nozzle takes from its hook to the filler and back (s) */
const NOZZLE_S = 0.35;

/** a place drawn: its root (at its anchor), its merged models, its containers' moving pieces */
interface Drawn {
  site: Site;
  root: THREE.Group;
  merged: THREE.Group | null;
  look: import('../render/carMaterials').CarLook | null;
  movers: Map<string, Mover[]>;
  /** where each container's things lie (its model's markers, as places with their room) */
  slots: Map<string, ContainerSlot[]>;
  /** the moving pieces' own looks (their dirt laid out in the place's frame like the merged ones') */
  moverLooks: import('../render/carMaterials').CarLook[];
  /** its pumps' nozzles and hoses, by object */
  pumps: Map<number, PumpRig>;
}

const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const QTURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const S = new THREE.Vector3();
const P = new THREE.Vector3();
const MO = new THREE.Matrix4();

export class SiteArt {
  readonly group = new THREE.Group();
  private readonly models = new Map<string, Model | null>();
  /** the building kit's pieces (kit/<name>): the buildings are ours once every one of them is in */
  private readonly kit = new Map<string, Model | null>();
  private kitAll = false;
  /** the buildings' doors (doors.ts): hung as a place is drawn, taken down as it is dropped */
  doors: Doors | null = null;
  private readonly drawn = new Map<string, Drawn>();
  private readonly mats = new CarMaterials();
  private readonly sites: Site[] = [];
  private checkT = 0;
  ready: Promise<void>;

  constructor(
    private readonly core: RenderCore,
    /** is this container open? (places.ts: it is drawn so) */
    private readonly searched: (id: string) => boolean = () => false,
  ) {
    this.group.name = 'siteArt';
    this.core.scene.add(this.group);
    this.ready = Promise.all([
      ...PLACE_MODELS.map((n) =>
        placeGlb(n).then((m) => {
          this.models.set(n, m);
        }),
      ),
      ...KIT_PIECES.map((n) =>
        placeGlb(`kit/${n}`).then((m) => {
          this.kit.set(n, m);
        }),
      ),
    ]).then(() => {
      this.kitAll = KIT_PIECES.every((n) => !!this.kit.get(n));
    });
  }

  /** a kit piece's model (the doors' leaves), null while it is not there */
  kitModel(name: string): Model | null {
    return this.kit.get(name.replace(/^kit\//, '')) ?? null;
  }

  /** is this object drawn here (its models loaded)? (WorldView.skipObject leaves it out then) */
  draws(o: SiteObject, site: Site): boolean {
    if (o.kind === 'building') return this.kitAll && !!o.b;
    const m = placeModelOf(o, site);
    return !!m && [m.name, m.alt, m.last, m.end].every((n) => !n || !!this.models.get(n));
  }

  /** how many of the models loaded (the probes') */
  get loaded(): number {
    let n = 0;
    for (const m of this.models.values()) if (m) n++;
    return n;
  }

  /** the pump whose nozzle is out (places.ts) and the filler it is in (render space: its mouth and the way out of it); null, every nozzle on its hook */
  private nozzleTo: { site: string; obj: number; mouth: THREE.Vector3; out: THREE.Vector3 } | null = null;

  pumpNozzle(to: { site: string; obj: number; mouth: THREE.Vector3; out: THREE.Vector3 } | null): void {
    this.nozzleTo = to;
  }

  /** each pump's nozzle on its way to the filler or back, and its hose after it */
  private stepPumps(d: Drawn, dt: number): void {
    const to = this.nozzleTo;
    for (const [i, rig] of d.pumps) {
      const nz = rig.nozzle;
      if (!nz) continue;
      const here = !!to && to.site === d.site.id && to.obj === i;
      if (here) {
        // the tip in the mouth, the spout pointing in (a hair back out, so it sits in it rather than through it)
        d.root.updateMatrixWorld(true);
        const m = d.root.worldToLocal(PV.copy(to.mouth));
        const into = PD.copy(to.out).normalize().negate();
        PQ.setFromUnitVectors(PT.copy(rig.tip0).normalize(), into);
        rig.qOut.copy(PQ).multiply(rig.q0);
        rig.pOut.copy(m).sub(PT.copy(rig.tip0).applyQuaternion(PQ)).addScaledVector(into, -0.02);
      }
      const want = here ? 1 : 0;
      if (rig.t === want && !here) continue;
      // (in the filler it stays there: a step back each frame it was already in made it flicker)
      if (rig.t !== want) rig.t = want > rig.t ? Math.min(1, rig.t + dt / NOZZLE_S) : Math.max(0, rig.t - dt / NOZZLE_S);
      const e = rig.t * rig.t * (3 - 2 * rig.t);
      nz.position.lerpVectors(rig.p0, rig.pOut, e);
      nz.quaternion.slerpQuaternions(rig.q0, rig.qOut, e);
      // the hose: on its hook as modelled; out, a tube from the pump to the nozzle, sagging
      const out = rig.t > 0.001;
      if (rig.hose) rig.hose.visible = !out;
      if (!out) {
        if (rig.tube) rig.tube.visible = false;
        continue;
      }
      if (!rig.tube) {
        rig.tube = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ name: 'rubber' }));
        rig.tube.name = 'pump:hose';
        d.root.add(rig.tube);
        if (rig.look) applyMaterials(rig.tube, rig.look);
      }
      rig.tube.visible = true;
      const a = rig.base;
      const b = nz.position;
      const span = a.distanceTo(b);
      const sag = 0.12 + 0.25 * span;
      const p1 = new THREE.Vector3().lerpVectors(a, b, 0.3);
      const p2 = new THREE.Vector3().lerpVectors(a, b, 0.7);
      p1.y = Math.max(rig.floor, p1.y - sag);
      p2.y = Math.max(rig.floor, p2.y - sag * 0.8);
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a.clone(), p1, p2, b.clone()]), 24, 0.013, 6, false);
      // (the attributes the car materials read: no baked shadow, no grime mask)
      const n = geo.getAttribute('position').count;
      geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      geo.setAttribute('aMaskUv', new THREE.Float32BufferAttribute(new Float32Array(n * 2).fill(-1), 2));
      rig.tube.geometry.dispose();
      rig.tube.geometry = geo;
    }
  }

  /** where each pump's nozzle is, the probes': out (0 … 1) and its tip (render space) */
  pumpTelemetry(): { site: string; obj: number; out: number; tip: [number, number, number] }[] {
    const list: { site: string; obj: number; out: number; tip: [number, number, number] }[] = [];
    for (const d of this.drawn.values()) {
      for (const [i, rig] of d.pumps) {
        const nz = rig.nozzle;
        if (!nz) continue;
        d.root.updateMatrixWorld(true);
        const tip = PT.copy(rig.tip0).applyQuaternion(nz.quaternion.clone().multiply(rig.q0.clone().invert())).add(nz.position);
        d.root.localToWorld(tip);
        list.push({ site: d.site.id, obj: i, out: rig.t, tip: [tip.x, tip.y, tip.z] });
      }
    }
    return list;
  }

  /** a container's doors, drawers or lid opening (it is being searched) */
  open(id: string): void {
    this.setOpen(id, true);
  }

  /** a container's doors, drawers and lid swung or slid open, or shut (docs/V3/nodes/M3-loot.md) */
  setOpen(id: string, open: boolean): void {
    for (const d of this.drawn.values()) for (const m of d.movers.get(id) ?? []) m.target = open ? 1 : 0;
  }

  /** has the container doors, drawers or a lid drawn here? (null: its place is not drawn) */
  movesOf(id: string, site: string): boolean | null {
    const d = this.drawn.get(site);
    return d ? (d.movers.get(id)?.length ?? 0) > 0 : null;
  }

  /**
   * Where a container's things lie: its model's markers as places, drawn with its place (null: its place is not
   * drawn yet; empty: drawn, with no place for things — a bag, or no model of ours)
   */
  slotsOf(id: string, site: string): readonly ContainerSlot[] | null {
    const d = this.drawn.get(site);
    if (!d) return null;
    return d.slots.get(id) ?? [];
  }

  /** every frame: the places within reach drawn, the ones far behind dropped */
  update(dt: number, world: World | null, x: number, z: number): void {
    // (the floating origin: every root at its place)
    for (const d of this.drawn.values()) {
      for (const list of d.movers.values()) {
        for (const m of list) {
          if (m.t === m.target) continue;
          m.t = m.target > m.t ? Math.min(m.target, m.t + dt / OPEN_S) : Math.max(m.target, m.t - dt / OPEN_S);
          pose(m);
        }
      }
      this.core.place(d.root, d.site.x, d.site.y, d.site.z);
      if (d.pumps.size) this.stepPumps(d, dt);
      // (the dirt's height and patterns are in the place's own frame)
      if (d.look || d.moverLooks.length) {
        d.root.updateMatrixWorld();
        d.look?.setCarFrame(d.root.matrixWorld);
        for (const l of d.moverLooks) l.setCarFrame(d.root.matrixWorld);
      }
    }
    if (!world || (this.checkT -= dt) > 0) return;
    this.checkT = CHECK_EVERY;
    const s = world.spine.sAtX(x);
    this.sites.length = 0;
    world.sites.between(s - FAR - 200, s + FAR + 200, this.sites);
    for (const site of this.sites) {
      if (this.drawn.has(site.id)) continue;
      if (Math.hypot(site.x - x, site.z - z) - site.reach > NEAR) continue;
      this.draw(site);
    }
    for (const [id, d] of [...this.drawn]) {
      if (Math.hypot(d.site.x - x, d.site.z - z) - d.site.reach > FAR) this.drop(id, d);
    }
  }

  /** a place's things as our models, merged */
  private draw(site: Site): void {
    const root = new THREE.Group();
    root.name = `siteart:${site.id}`;
    this.group.add(root);
    this.core.place(root, site.x, site.y, site.z);
    const parts: MergePart[] = [];
    const holders: THREE.Object3D[] = [];
    // (the containers' moving pieces stay out of the merge: they open)
    const containerOf = new Map(site.containers.filter((c) => c.obj >= 0).map((c) => [c.obj, c.id]));
    const moving = new Set<THREE.Object3D>();
    const pending: { id: string; obj: THREE.Object3D; look: { paint: number; paint2: number; dirt: number; rust: number; wear: number; crust: number } }[] = [];
    // (a pump's nozzle and hose stay out of it too: the nozzle goes into the filler)
    const free: { obj: number; piece: THREE.Object3D; look: { paint: number; paint2: number; dirt: number; rust: number; wear: number; crust: number } }[] = [];
    const hoseAt = new Map<number, THREE.Object3D>();
    const markers: { id: string; obj: THREE.Object3D; model: string; mover: THREE.Object3D | null }[] = [];
    for (let i = 0; i < site.objects.length; i++) {
      const o = site.objects[i];
      if (o.kind === 'building' && o.b && this.kitAll) {
        this.building(site, o, i, root, holders, parts);
        continue;
      }
      const pm = placeModelOf(o, site);
      const model = pm ? this.models.get(pm.name) : null;
      if (!pm || !model) continue;
      const k = (hash2(site.seed, i, 0x5a17) & 0xffff) / 65536;
      const list = PAINTS[PALETTE_OF[pm.name] ?? 'plain'];
      // (a filling station's things are all its brand's colours; the rest, each its own)
      const pick = PALETTE_OF[pm.name] === 'brand' ? list[(site.seed >>> 3) % list.length] : list[Math.floor(k * list.length) % list.length];
      const outside = !site.objects.some((b) => b.kind === 'building' && inside(b, o));
      const wear = wearOf(pm.name, outside, k);
      // the object's frame: at its place (relative to the anchor), turned and leaning as the site has it
      E.set(o.roll, -o.yaw, o.pitch, 'YZX');
      Q.setFromEuler(E);
      const n = pm.repeat > 0 ? Math.max(1, Math.round(o.w / pm.repeat)) : 1;
      const along = pm.repeat > 0 ? o.w / n : o.w;
      const put = (m: Model, off: number, len: number | null): void => {
        const holder = cloneModel(m);
        const size = nominalOf(m);
        // (its width along the object's length: a quarter turn; its exact size — a cap keeps its own width)
        S.set(size.x > 1e-3 ? o.d / size.x : 1, pm.keepH || size.y <= 1e-3 ? 1 : o.h / size.y, len !== null && size.z > 1e-3 ? len / size.z : 1);
        // (model axes: x depth, y up, z width; turned a quarter: its z along the object's x)
        P.set(off, pm.dy ?? 0, 0).applyQuaternion(Q).add(new THREE.Vector3(o.x - site.x, o.y - site.y, o.z - site.z));
        MO.compose(P, Q.clone().multiply(QTURN), S);
        holder.applyMatrix4(MO);
        root.add(holder);
        holders.push(holder);
        parts.push({ object: holder, paint: pick[0], paint2: pick[1], dirt: wear.dirt, rust: wear.rust, wear: wear.wear, crust: wear.crust });
        if (pm.name === 'pump') {
          holder.traverse((x) => {
            if (x.userData?.move !== 'free') return;
            moving.add(x);
            free.push({ obj: i, piece: x, look: { paint: pick[0], paint2: pick[1], ...wear } });
          });
          const hb = holder.getObjectByName('M_hose');
          if (hb) hoseAt.set(i, hb);
        }
        const cid = containerOf.get(i);
        if (cid) {
          holder.traverse((x) => {
            const mv = x.userData?.move;
            if (mv !== 'hinge' && mv !== 'slide' && mv !== 'lift') return;
            moving.add(x);
            pending.push({ id: cid, obj: x, look: { paint: pick[0], paint2: pick[1], ...wear } });
          });
          // (where its things lie: the markers, each with its room; one in a drawer goes with the drawer)
          holder.traverse((x) => {
            if (!/^M_(inside|top)/.test(x.name)) return;
            let mover: THREE.Object3D | null = null;
            for (let p = x.parent; p && p !== holder; p = p.parent) if (p.userData?.move === 'slide') mover = p;
            markers.push({ id: cid, obj: x, model: m === model ? pm.name : '', mover });
          });
        }
      };
      for (let j = 0; j < n; j++) {
        // (a variant every third module, picked from the place's seed; the last one its own)
        const alt = pm.alt && (hash2(site.seed, i * 31 + j, 0xa17) & 3) === 0 ? this.models.get(pm.alt) : null;
        const last = pm.last && n > 1 && j === n - 1 ? this.models.get(pm.last) : null;
        put(last ?? alt ?? model, pm.repeat > 0 ? -o.w / 2 + along * (j + 0.5) : 0, along);
      }
      const cap = pm.end ? this.models.get(pm.end) : null;
      if (cap) put(cap, o.w / 2, null);
    }
    let merged: THREE.Group | null = null;
    let look: Drawn['look'] = null;
    const movers = new Map<string, Mover[]>();
    const slots = new Map<string, ContainerSlot[]>();
    const moverLooks: Drawn['moverLooks'] = [];
    const pumps = new Map<number, PumpRig>();
    if (parts.length) {
      root.updateMatrixWorld(true);
      // (where each pump's hose leaves it, before the pieces are merged away)
      const bases = new Map<number, THREE.Vector3>();
      for (const [i, hb] of hoseAt) bases.set(i, root.worldToLocal(hb.getWorldPosition(new THREE.Vector3())));
      merged = mergeCarParts(parts, root, { skip: (o) => moving.has(o) });
      // the moving pieces drawn on their own, at their place (closed, or open if it was searched)
      for (const p of pending) {
        root.attach(p.obj);
        const ud = p.obj.userData as { move: string; axis?: string; open?: number };
        // (a barrel's lid that lifts off: pushed aside over its front instead, not left hanging over it)
        const lift = ud.move === 'lift';
        const slide = ud.move === 'slide' || lift;
        const axis = lift ? new THREE.Vector3(1, 0.04, 0).normalize() : new THREE.Vector3(ud.axis === 'x' ? 1 : 0, ud.axis === 'y' || !ud.axis ? 1 : 0, ud.axis === 'z' ? 1 : 0);
        const m: Mover = { obj: p.obj, slide, axis, open: lift ? 0.34 : slide ? (ud.open ?? 0.3) : ((ud.open ?? 90) * Math.PI) / 180, q0: p.obj.quaternion.clone(), p0: p.obj.position.clone(), t: 0, target: 0 };
        if (this.searched(p.id)) m.t = m.target = 1;
        pose(m);
        const owner = `site:${site.id}:${p.id}`;
        const ml = this.mats.look(owner, { ...p.look, matte: PLACE_GLOSS });
        if (!moverLooks.includes(ml)) moverLooks.push(ml);
        applyMaterials(p.obj, ml);
        let list = movers.get(p.id);
        if (!list) movers.set(p.id, (list = []));
        list.push(m);
      }
      for (const f of free) {
        root.attach(f.piece);
        const owner = `site:${site.id}:pump${f.obj}`;
        const ml = this.mats.look(owner, { ...f.look, matte: PLACE_GLOSS });
        if (!moverLooks.includes(ml)) moverLooks.push(ml);
        applyMaterials(f.piece, ml);
        let rig = pumps.get(f.obj);
        if (!rig) {
          const o = site.objects[f.obj];
          rig = { nozzle: null, hose: null, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), tip0: new THREE.Vector3(), base: bases.get(f.obj) ?? new THREE.Vector3(o.x - site.x, o.y - site.y + 1.2, o.z - site.z), floor: o.y - site.y + 0.06, t: 0, pOut: new THREE.Vector3(), qOut: new THREE.Quaternion(), tube: null, look: ml };
          pumps.set(f.obj, rig);
        }
        if (f.piece.name === 'NOZZLE') {
          rig.nozzle = f.piece;
          rig.p0.copy(f.piece.position);
          rig.q0.copy(f.piece.quaternion);
          // (its tip: the spout's end, the model's M_nozzle)
          const tip = f.piece.getObjectByName('M_nozzle');
          root.updateMatrixWorld(true);
          if (tip) rig.tip0.copy(root.worldToLocal(tip.getWorldPosition(new THREE.Vector3()))).sub(rig.p0);
          rig.pOut.copy(rig.p0);
          rig.qOut.copy(rig.q0);
        } else if (f.piece.name === 'HOSE') rig.hose = f.piece;
      }
      // (the containers' places for things, kept as the holders go: a fixed one in the place's root, one in a drawer in it)
      this.keepSlots(markers, root, slots);
      for (const h of holders) h.removeFromParent();
      // (plaster, painted wood and old enamel: not a car's clear coat)
      look = this.mats.look(`site:${site.id}`, { paint: 0xffffff, paint2: 0xffffff, matte: PLACE_GLOSS });
      applyMaterials(merged, look, true);
      root.add(merged);
      root.updateMatrixWorld(true);
      look.setCarFrame(root.matrixWorld);
    }
    root.updateMatrixWorld(true);
    for (const l of moverLooks) l.setCarFrame(root.matrixWorld);
    this.drawn.set(site.id, { site, root, merged, look, movers, slots, moverLooks, pumps });
    // (its doors hung in the doorways the walls leave)
    this.doors?.come(site);
  }

  /**
   * The containers' markers as places for their things (ContainerSlot): the room at a fixed one from ROOM (its
   * model's), at one in a drawer the drawer's own box; both scaled as the model is to its object. A fixed marker is
   * moved into the place's root (its holder goes once merged); one in a drawer stays in it.
   */
  private keepSlots(markers: readonly { id: string; obj: THREE.Object3D; model: string; mover: THREE.Object3D | null }[], root: THREE.Group, out: Map<string, ContainerSlot[]>): void {
    if (!markers.length) return;
    root.updateMatrixWorld(true);
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const bb = new THREE.Box3();
    const one = new THREE.Box3();
    const inv = new THREE.Matrix4();
    const rel = new THREE.Matrix4();
    const localYs = new WeakMap<ContainerSlot, number>();
    for (const mk of markers) {
      const localY = mk.obj.position.y;
      mk.obj.matrixWorld.decompose(pos, q, s);
      let room: { w: number; d: number; h: number; shut: boolean; back: boolean } | null = null;
      if (mk.mover) {
        // (the drawer's box in its own frame, a hand's breadth in from its sides; clear up to its top from its floor)
        bb.makeEmpty();
        inv.copy(mk.mover.matrixWorld).invert();
        mk.mover.traverse((o) => {
          const g = (o as THREE.Mesh).geometry;
          if (!g) return;
          if (!g.boundingBox) g.computeBoundingBox();
          rel.multiplyMatrices(inv, o.matrixWorld);
          bb.union(one.copy(g.boundingBox!).applyMatrix4(rel));
        });
        if (!bb.isEmpty()) {
          // (the marker's height in the drawer's frame: its floor)
          const floorY = one.min.copy(mk.obj.getWorldPosition(one.max)).applyMatrix4(inv).y;
          room = { w: bb.max.z - bb.min.z - 0.06, d: bb.max.x - bb.min.x - 0.06, h: bb.max.y - floorY - 0.02, shut: true, back: false };
        }
      } else {
        const table = ROOM[mk.model];
        const r = table?.[mk.obj.name] ?? table?.[mk.obj.name.replace(/_\d+$/, '')];
        if (r) room = { w: r.w, d: r.d, h: r.h, shut: !!r.shut, back: !!r.back };
      }
      if (!room || room.w <= 0 || room.d <= 0 || room.h <= 0) continue;
      // (a fixed marker into the root, where it stands now)
      let opposite: THREE.Object3D | null = null;
      if (!mk.mover && mk.model === 'shelf_mid' && mk.obj.parent && mk.obj.name.startsWith('M_inside')) {
        // Double-sided shop island shelf: synthesize the mirrored -X shelf slot on the back side so both aisles stock neatly.
        opposite = new THREE.Object3D();
        opposite.name = `${mk.obj.name}_opp`;
        opposite.position.set(-mk.obj.position.x, mk.obj.position.y, mk.obj.position.z);
        opposite.rotation.set(0, Math.PI, 0);
        mk.obj.parent.add(opposite);
        opposite.updateMatrixWorld(true);
      }
      if (!mk.mover) root.attach(mk.obj);
      // (model axes: x into it, y up, z along it; the scale the model was put at)
      const slot: ContainerSlot = { frame: mk.obj, moves: !!mk.mover, shut: room.shut, back: room.back, width: room.w * s.z, depth: room.d * s.x, clear: room.h * s.y };
      localYs.set(slot, localY * s.y);
      let list = out.get(mk.id);
      if (!list) out.set(mk.id, (list = []));
      list.push(slot);
      if (opposite) {
        root.attach(opposite);
        const oppSlot: ContainerSlot = { frame: opposite, moves: false, shut: room.shut, back: room.back, width: room.w * s.z, depth: room.d * s.x, clear: room.h * s.y };
        localYs.set(oppSlot, localY * s.y);
        list.push(oppSlot);
      }
    }
    // (in each container: fixed before drawers, front before keeper-side back, behind-door interior before open top,
    // and eye-level shelves first so stocked bottles/goods sit naturally at chest-to-eye height before filling lower/upper decks)
    for (const list of out.values()) {
      list.sort(
        (a, b) =>
          Number(a.moves) - Number(b.moves) ||
          Number(a.back) - Number(b.back) ||
          Number(!a.shut) - Number(!b.shut) ||
          Math.abs((localYs.get(a) ?? 0) - 0.95) - Math.abs((localYs.get(b) ?? 0) - 0.95),
      );
    }
  }

  /** a building as the kit's pieces (buildingKit.ts), in the place's frame: its walls its colours, its sign the place's */
  private building(site: Site, o: SiteObject, i: number, root: THREE.Group, holders: THREE.Object3D[], parts: MergePart[]): void {
    const coat = coatOf(o);
    const k = (hash2(site.seed, i, 0x5a17) & 0xffff) / 65536;
    const wear = { dirt: 0.2 + 0.3 * k, rust: 0.25 + 0.3 * k, wear: 0.25 + 0.3 * k, crust: 0.05 * k };
    E.set(o.roll, -o.yaw, o.pitch, 'YZX');
    Q.setFromEuler(E);
    MO.compose(P.set(o.x - site.x, o.y - site.y, o.z - site.z), Q, S.set(1, 1, 1));
    for (const pc of buildingKit(o, kitSeed(site.seed, i)).pieces) {
      const m = this.kit.get(pc.name);
      if (!m) continue;
      const holder = cloneModel(m);
      holder.matrixAutoUpdate = false;
      holder.matrix.copy(MO).multiply(pc.m);
      root.add(holder);
      holders.push(holder);
      parts.push({ object: holder, paint: pc.sign ? coat.accent : coat.wall, paint2: pc.sign ? SIGN_INK : coat.trim, ...wear });
    }
  }

  private drop(id: string, d: Drawn): void {
    this.doors?.go(d.site);
    d.root.removeFromParent();
    d.merged?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    this.mats.drop(`site:${id}`);
    for (const cid of d.movers.keys()) this.mats.drop(`site:${id}:${cid}`);
    for (const [i, rig] of d.pumps) {
      rig.tube?.geometry.dispose();
      this.mats.drop(`site:${id}:pump${i}`);
    }
    this.drawn.delete(id);
  }

  /** the places drawn now (the probes'): and of the containers' moving pieces, how many and how many open */
  telemetry(): { drawn: number; loaded: number; movers: number; open: number } {
    let movers = 0;
    let open = 0;
    for (const d of this.drawn.values()) {
      for (const list of d.movers.values()) {
        movers += list.length;
        open += list.filter((m) => m.t > 0.99).length;
      }
    }
    return { drawn: this.drawn.size, loaded: this.loaded, movers, open };
  }

  /** how open a container's pieces are (0 … 1; −1: it has none drawn) */
  openOf(id: string): number {
    for (const d of this.drawn.values()) {
      const list = d.movers.get(id);
      if (list?.length) return Math.min(...list.map((m) => m.t));
    }
    return -1;
  }
}

const PQ = new THREE.Quaternion();
const PV = new THREE.Vector3();
const PD = new THREE.Vector3();
const PT = new THREE.Vector3();

/** a moving piece where it is now: turned about its hinge or slid out along its runners, eased */
function pose(m: Mover): void {
  const e = m.t * m.t * (3 - 2 * m.t);
  if (m.slide) {
    PV.copy(m.axis).multiply(m.obj.scale).applyQuaternion(m.q0).multiplyScalar(m.open * e);
    m.obj.position.copy(m.p0).add(PV);
  } else m.obj.quaternion.copy(m.q0).multiply(PQ.setFromAxisAngle(m.axis, m.open * e));
}

/**
 * The size a model was made to (x its depth, y its height, z its width): what its PART says (tools/blender/places:
 * some reach out of their box on purpose — a bed's headboard, a stand's stairs), else its bounds
 */
function nominalOf(m: Model): THREE.Vector3 {
  const s = m.scene.getObjectByName('PART')?.userData?.size as number[] | undefined;
  if (s && s.length === 3) return new THREE.Vector3(s[1], s[2], s[0]);
  return m.box.getSize(new THREE.Vector3());
}

/** is the object inside the building (its footprint)? */
function inside(b: SiteObject, o: SiteObject): boolean {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const u = (o.x - b.x) * c + (o.z - b.z) * s;
  const v = -(o.x - b.x) * s + (o.z - b.z) * c;
  return Math.abs(u) < b.w / 2 && Math.abs(v) < b.d / 2;
}

