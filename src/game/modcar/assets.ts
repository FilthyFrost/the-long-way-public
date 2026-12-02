/**
 * ModCar models: the GLBs the Blender scripts write (public/models/modcar/frames/<id>.glb and
 * parts/<id>.glb), loaded once and cloned per use. A model that is not there yet is replaced by a
 * simple stand-in of about the right size, so every part can be fitted and seen before its art exists.
 */
import * as THREE from 'three';
import { addFiller } from './fillers';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { frameDef } from '../../core/modcar/frames';
import { LADDER_SPOTS } from '../../core/modcar/ladders';
import { MOTO_RACK_SHAPES } from '../../core/modcar/motoRack';
import { partDef } from '../../core/modcar/parts';
import type { Category, PartDef } from '../../core/modcar/types';
import { surfaceMaterial } from '../render/materials';

const BASE = '/models/modcar/';

export interface Model {
  /** the scene as loaded: clone it with cloneModel before adding it anywhere */
  scene: THREE.Group;
  /** true when the file did not exist and this is a stand-in */
  standIn: boolean;
  /** bounds of the scene in its own frame */
  box: THREE.Box3;
}

const loader = new GLTFLoader();
const cache = new Map<string, Promise<Model>>();

/** model files asked for and arrived (the loading card's bar) */
export const loadStats = { requested: 0, done: 0 };

function fetchGlb(url: string): Promise<THREE.Group | null> {
  loadStats.requested++;
  return new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      url,
      (g) => {
        g.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) rgbColours(mesh.geometry);
        });
        maskUvs(g.scene);
        mergeRigid(g.scene);
        resolve(g.scene);
      },
      undefined,
      () => resolve(null),
    );
  }).finally(() => {
    loadStats.done++;
  });
}

/**
 * The baked AO comes as an RGBA colour attribute; our cel shaders read colour as RGB. Keep three
 * components (and plain floats, so the shaders need no normalisation define).
 */
function rgbColours(g: THREE.BufferGeometry): void {
  const c = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!c || c.itemSize === 3) return;
  const n = c.count;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = c.getX(i);
    out[i * 3 + 1] = c.getY(i);
    out[i * 3 + 2] = c.getZ(i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

/**
 * The grime masks' UVs (tools/blender/lib/modcar.py mask_uv; src/game/modcar/grime.ts): a model object given
 * mask_px has its MASK map as TEXCOORD_1 (uv1), or as TEXCOORD_0 when it had no other; each of its meshes (a
 * glTF mesh of several materials comes as a group of them) gets it as aMaskUv, and mask_px, the side of its
 * square. Read before the rigid pieces are merged (which keep aMaskUv, −1 where a mesh had none).
 */
function maskUvs(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let px = 0;
    for (let n: THREE.Object3D | null = mesh; n && n !== root.parent; n = n.parent) {
      if (typeof n.userData?.mask_px === 'number') {
        px = n.userData.mask_px as number;
        break;
      }
      if (n === root) break;
    }
    if (!px) return;
    const g = mesh.geometry;
    const uv = g.getAttribute('uv1') ?? g.getAttribute('uv');
    if (!uv) return;
    g.setAttribute('aMaskUv', uv);
    mesh.userData.mask_px = px;
  });
}

/**
 * Nodes that move or are looked up by name (docs/MODCAR.md §6): hinged panels and their glass, needles,
 * wipers, the filler cap, mount empties, a hub's carrier (it rides with its wheel). Each is a rigid piece of
 * its own; everything else in a model stands still relative to the model's root.
 */
const RIGID = /^(P_|PG_|N_|WIPER_|FUEL_CAP|M_|LEVER|KEY|BUTTON|COVER|TAPE_DOOR|KNOB_|LID|BEANS|FLAP_|FORK|SWINGARM|STAND|SHOCK_|KNUCKLE_|POPUP_|(?:CORD|SWITCH|LAMP|CAP|NEEDLE|ROTOR_[AB])$)/;
const KEEP = new Set(['position', 'normal', 'uv', 'color', 'aMaskUv']);

/**
 * Merge every rigid piece of a loaded model (the model itself, and each node RIGID names) into one mesh per
 * material name: a part made of forty objects becomes a handful of meshes, and with them a handful of
 * draw calls in each pass (the shadow maps draw everything again). Materials keep their names, so the car
 * materials swap them as before.
 */
export function mergeRigid(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  // (and what its modeller marked as moving: a cupboard's doors, a drawer, a pump's nozzle — tools/blender/places)
  const rigid = (o: THREE.Object3D): boolean => RIGID.test(o.name) || !!o.userData?.move;
  const groups: THREE.Object3D[] = [root];
  root.traverse((o) => {
    if (o !== root && rigid(o)) groups.push(o);
  });
  for (const g of groups) {
    const meshes: THREE.Mesh[] = [];
    const collect = (node: THREE.Object3D): void => {
      for (const c of node.children) {
        if (rigid(c)) continue;
        const mesh = c as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && !mesh.children.length) meshes.push(mesh);
        collect(c);
      }
    };
    collect(g);
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const m of meshes) {
      const name = (m.material as THREE.Material).name;
      let list = buckets.get(name);
      if (!list) buckets.set(name, (list = []));
      list.push(m);
    }
    const toGroup = new THREE.Matrix4().copy(g.matrixWorld).invert();
    for (const [name, list] of buckets) {
      if (list.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      for (const m of list) geos.push(rigidCopy(m, toGroup));
      const merged = mergeGeometries(geos, false);
      for (const x of geos) x.dispose();
      if (!merged) continue;
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, list[0].material);
      mesh.name = `merged:${name}`;
      // (the grime mask's square: the pieces of one rigid piece share it)
      const px = list.find((m) => m.userData.mask_px)?.userData.mask_px;
      if (px) mesh.userData.mask_px = px;
      else merged.deleteAttribute('aMaskUv');
      g.add(mesh);
      for (const m of list) m.removeFromParent();
    }
  }
}

/** a mesh's geometry in a group's frame, with the attributes every merged mesh has (missing ones neutral) */
function rigidCopy(m: THREE.Mesh, toGroup: THREE.Matrix4): THREE.BufferGeometry {
  const g = m.geometry.clone();
  const mat = new THREE.Matrix4().multiplyMatrices(toGroup, m.matrixWorld);
  g.applyMatrix4(mat);
  const n = g.getAttribute('position').count;
  if (!g.index) g.setIndex([...Array(n).keys()]);
  // a mirrored copy comes out inside out: turn its faces back
  if (mat.determinant() < 0) {
    const ix = g.index!;
    for (let i = 0; i < ix.count; i += 3) {
      const t = ix.getX(i + 1);
      ix.setX(i + 1, ix.getX(i + 2));
      ix.setX(i + 2, t);
    }
  }
  if (!g.hasAttribute('normal')) g.computeVertexNormals();
  if (!g.hasAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.hasAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  // (no grime mask on this piece: −1, which the shader reads as none)
  if (!g.hasAttribute('aMaskUv')) g.setAttribute('aMaskUv', new THREE.Float32BufferAttribute(new Float32Array(n * 2).fill(-1), 2));
  for (const k of Object.keys(g.attributes)) if (!KEEP.has(k)) g.deleteAttribute(k);
  // (normalised or not, as the glTF brought it: merge needs one kind)
  for (const k of KEEP) {
    const a = g.getAttribute(k) as THREE.BufferAttribute;
    if (a && (a.normalized || !(a.array instanceof Float32Array))) {
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j);
      g.setAttribute(k, new THREE.Float32BufferAttribute(f, a.itemSize));
    }
  }
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

/** a frame's model (a stand-in body box when the file is missing) */
export function frameModel(frameId: string, standIn: () => THREE.Group): Promise<Model> {
  const key = `frames/${frameId}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchGlb(`${BASE}${key}.glb`).then((scene) => {
      const s = scene ?? standIn();
      return { scene: s, standIn: scene === null, box: new THREE.Box3().setFromObject(s) };
    });
    cache.set(key, p);
  }
  return p;
}

/** a part's model: parts/<model or id>.glb, or a stand-in shaped by its category */
export function partModel(partId: string, variant = ''): Promise<Model> {
  const def = partDef(partId);
  // (a body panel has no file: it takes a frame's shape)
  if (def.panel && !def.model) return panelModel(def);
  const file = variant ? `${def.model ?? `parts/${partId}`}@${variant}` : (def.model ?? `parts/${partId}`);
  let p = cache.get(file);
  if (!p) {
    p = fetchGlb(`${BASE}${file}.glb`).then((scene) => {
      if (!scene && variant) return partModel(partId);
      const s = scene ?? standInPart(def);
      const box = new THREE.Box3().setFromObject(s);
      // (its filler's cap and mouth: the oil cap on an engine, the water cap on a radiator)
      if (scene) addFiller(partId, s);
      return { scene: s, standIn: scene === null, box };
    });
    cache.set(file, p);
  }
  return p;
}

/**
 * The tyres on a rim, in the rim's own frame: a copy of the tyre model at each of the rim's tyre seats
 * (M_tire; a dually also M_tire2), its ring stretched isotropically to this rim when the model was made
 * for another (the sidewall kept). Flat squash lives on the non-rotating wheel node in carView.ts so the
 * rolling tyre stays round without egg-like wobble. Add the group next to the rim's clone.
 */
export function seatTyres(rim: Model, tyre: Model, rimSpec: { radius: number; profile?: number }, sidewall: number, _flat = false): THREE.Group {
  const g = new THREE.Group();
  g.name = 'tyres';
  rim.scene.updateMatrixWorld(true);
  const inv = rim.scene.matrixWorld.clone().invert();
  const seats: THREE.Matrix4[] = [];
  for (const n of ['M_tire', 'M_tire2']) {
    const o = rim.scene.getObjectByName(n);
    if (o) seats.push(inv.clone().multiply(o.matrixWorld));
  }
  if (!seats.length) seats.push(new THREE.Matrix4());
  const made = (tyre.box.max.y - tyre.box.min.y) / 2;
  // (a bigger rim runs its tyre on a lower profile: the radius the simulation rolls on, derive.ts)
  const want = rimSpec.radius + sidewall * (rimSpec.profile ?? 1);
  const k = made > 0 && Math.abs(made - want) > 0.005 ? want / made : 1;
  for (const m of seats) {
    const t = cloneModel(tyre);
    m.decompose(t.position, t.quaternion, t.scale);
    t.scale.x *= k;
    t.scale.y *= k;
    g.add(t);
  }
  return g;
}

/** a copy to add to the scene; materials are shared until the car materials replace them */
export function cloneModel(m: Model): THREE.Group {
  return m.scene.clone(true);
}

/** parts made in a second shape for a motorcycle (side pipes run along a bike, not out to a car's sill) */
const BIKE_SHAPE: ReadonlySet<string> = new Set(['exh_side']);

/**
 * parts made in a shape for each frame they go on (a ladder: as tall as its roof, its hooks over that roof's edge —
 * core/modcar/ladders.ts; a motorcycle rack: its bar long enough to clear the body behind the bumper — motoRack.ts,
 * J9e), by the frames that have one; the plain file is the one lying about
 */
const FRAME_SHAPE: Readonly<Record<string, ReadonlySet<string>>> = {
  ladder: new Set(Object.keys(LADDER_SPOTS).filter((f) => !LADDER_SPOTS[f].builtin)),
  moto_rack: MOTO_RACK_SHAPES,
};

/** the variant of a part's model for a frame: '' (its own), 'moto', or the frame's id */
export function frameVariant(partId: string, frame: { id?: string; balance?: boolean }): string {
  if (frame.id && FRAME_SHAPE[partId]?.has(frame.id)) return frame.id;
  return frame.balance && BIKE_SHAPE.has(partId) ? 'moto' : '';
}

const addons = new Map<string, Promise<Model | null>>();
/** a model that is no part of its own (an add-on of a panel's style: parts/<name>.glb), or null without one */
export function addonModel(name: string): Promise<Model | null> {
  let p = addons.get(name);
  if (!p) {
    p = fetchGlb(`${BASE}parts/${name}.glb`).then((scene) => (scene ? { scene, standIn: false, box: new THREE.Box3().setFromObject(scene) } : null));
    addons.set(name, p);
  }
  return p;
}

const items = new Map<string, Promise<Model | null>>();

/**
 * The kitchen's things drawn bigger than life (the player's ask, 2026-11-26: "the cookware and the food want to be
 * bigger, as they are it is hard to look at"): cooked on the ground and seen from a standing eye a pan of 26 cm was a
 * small thing at one's feet. The vessels, the board, the plates and the seasonings by 1.3, the food by 1.35; the stoves
 * as they are (a camp stove 1.15 times its size no longer stood on the Turtle's worktop; the hotplates stand four along
 * a galley) and the cooler too (a big thing as it is). The scale is put into the model as it comes in — its meshes and
 * the places marked on it (M_food, LID, …) — so everything measured on it is of its new size.
 */
export function itemScale(model: string): number {
  if (model.startsWith('food_')) return 1.35;
  if (/^kit_(pan|pot|kettle|steamer|oven|bowl|grill|board|plate|dish|spice)$/.test(model)) return 1.3;
  return 1;
}

/** a model made bigger in itself: every mesh's geometry and every piece's place under the root, by s */
function bakeScale<T extends THREE.Object3D>(root: T, s: number): T {
  if (s === 1) return root;
  const done = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    if (o !== root) o.position.multiplyScalar(s);
    const m = o as THREE.Mesh;
    if (m.isMesh && !done.has(m.geometry)) {
      done.add(m.geometry);
      m.geometry.scale(s, s, s);
    }
  });
  root.updateMatrixWorld(true);
  return root;
}

/**
 * An item's model (items/<model>.glb, tools/blender/items: food, drinks, clothes, junk, boxes of components),
 * or null while it has none (loose.ts draws a stand-in box). Its paint and paint_b materials take the item's
 * own two colours. A model a system makes itself (registerItemModels: the fish, drawn in three.js) is made here
 * instead of fetched.
 */
let compassDialMat: THREE.Material | null = null;

/** Procedural 512×512 ivory enamel compass face with 360° degree ticks, cardinal N/E/S/W + 中文, intercardinals, and 8-point compass rose */
function compassDialMaterial(): THREE.Material | null {
  if (compassDialMat) return compassDialMat;
  if (typeof document === 'undefined') return null;
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const g = cv.getContext('2d');
  if (!g) return null;
  const c = size / 2;
  const R = size * 0.49;

  // Warm ivory enamel dial background with subtle radial vignette
  const bg = g.createRadialGradient(c, c, R * 0.1, c, c, R);
  bg.addColorStop(0, '#fbf6e8');
  bg.addColorStop(0.82, '#f2e8cf');
  bg.addColorStop(1, '#d9cba8');
  g.fillStyle = bg;
  g.fillRect(0, 0, size, size);

  // Double outer chapter rings
  g.strokeStyle = '#25211c';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(c, c, R * 0.94, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  g.arc(c, c, R * 0.78, 0, Math.PI * 2);
  g.stroke();

  // 360° degree ring ticks: 5° minor, 10° medium, 30° major
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const major = deg % 30 === 0;
    const med = deg % 10 === 0;
    const r0 = R * 0.94;
    const r1 = R * (major ? 0.79 : med ? 0.835 : 0.875);
    g.strokeStyle = deg === 0 ? '#b8241d' : '#25211c';
    g.lineWidth = deg === 0 ? 5 : major ? 3.2 : med ? 2.0 : 1.3;
    g.beginPath();
    g.moveTo(c + Math.cos(rad) * r0, c + Math.sin(rad) * r0);
    g.lineTo(c + Math.cos(rad) * r1, c + Math.sin(rad) * r1);
    g.stroke();
  }

  // Degree numerals every 30° (0..330)
  g.fillStyle = '#332d26';
  g.font = 'bold 20px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let deg = 0; deg < 360; deg += 30) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const rn = R * 0.705;
    g.save();
    g.translate(c + Math.cos(rad) * rn, c + Math.sin(rad) * rn);
    g.rotate((deg * Math.PI) / 180);
    g.fillStyle = deg === 0 ? '#b8241d' : '#332d26';
    g.fillText(deg === 0 ? '0°' : String(deg), 0, 0);
    g.restore();
  }

  // Classic 8-point compass rose star at center
  const drawStar = (pts: number, outer: number, inner: number, rotOff: number, darkCol: string, lightCol: string): void => {
    for (let i = 0; i < pts; i++) {
      const a0 = rotOff + (i * Math.PI * 2) / pts;
      const aL = a0 - Math.PI / pts;
      const aR = a0 + Math.PI / pts;
      g.beginPath();
      g.moveTo(c, c);
      g.lineTo(c + Math.cos(a0) * outer, c + Math.sin(a0) * outer);
      g.lineTo(c + Math.cos(aR) * inner, c + Math.sin(aR) * inner);
      g.closePath();
      g.fillStyle = i === 0 && rotOff === -Math.PI / 2 ? '#b8241d' : darkCol;
      g.fill();
      g.beginPath();
      g.moveTo(c, c);
      g.lineTo(c + Math.cos(a0) * outer, c + Math.sin(a0) * outer);
      g.lineTo(c + Math.cos(aL) * inner, c + Math.sin(aL) * inner);
      g.closePath();
      g.fillStyle = lightCol;
      g.fill();
    }
  };
  drawStar(4, R * 0.30, R * 0.085, -Math.PI / 4, '#6d6250', '#e7dec5');
  drawStar(4, R * 0.40, R * 0.105, -Math.PI / 2, '#1f2833', '#f4ebd4');

  // Bold cardinal letters (N/E/S/W + 北/东/南/西) clockwise from 12 o'clock
  const cardinals: [number, string, string, string][] = [
    [0, 'N', '北', '#b8241d'],
    [90, 'E', '东', '#1b1a18'],
    [180, 'S', '南', '#1b1a18'],
    [270, 'W', '西', '#1b1a18'],
  ];
  for (const [deg, en, zh, col] of cardinals) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const tx = c + Math.cos(rad) * (R * 0.53);
    const ty = c + Math.sin(rad) * (R * 0.53);
    g.fillStyle = col;
    g.font = '900 40px Georgia, "Times New Roman", serif';
    g.fillText(en, tx, ty - 8);
    g.font = 'bold 18px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.fillText(zh, tx, ty + 18);
  }

  // Crisp intercardinal labels (NE, SE, SW, NW)
  const inters: [number, string][] = [
    [45, 'NE'],
    [135, 'SE'],
    [225, 'SW'],
    [315, 'NW'],
  ];
  g.fillStyle = '#474036';
  g.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  for (const [deg, lbl] of inters) {
    const rad = ((deg - 90) * Math.PI) / 180;
    g.fillText(lbl, c + Math.cos(rad) * (R * 0.49), c + Math.sin(rad) * (R * 0.49));
  }

  // Red 12-o'clock index triangle inside the outer ring
  g.fillStyle = '#c82820';
  g.beginPath();
  g.moveTo(c, c - R * 0.935);
  g.lineTo(c - 12, c - R * 0.835);
  g.lineTo(c + 12, c - R * 0.835);
  g.closePath();
  g.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  compassDialMat = surfaceMaterial({ map: tex, mapEmissive: 0.14, spec: 0.05, side: THREE.DoubleSide, cabinLift: true });
  return compassDialMat;
}

let compassRedMat: THREE.Material | null = null;
let compassSilverMat: THREE.Material | null = null;

/** Attach the procedural 360° compass face (with computed planar UVs) and crisp crimson/silver needle onto nd_compass */
function dressCompassDial(scene: THREE.Group): void {
  const mat = compassDialMaterial();
  if (!mat) return;
  const dial = scene.getObjectByName('P_dial');
  if (dial) {
    dial.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // Compute planar top-down UVs directly from geometry vertices (+X = 12 o'clock / N -> v=0, +Z = 3 o'clock / E -> u=1)
      const g = m.geometry;
      const pos = g.getAttribute('position');
      if (pos) {
        let rd = 0.0384;
        for (let i = 0; i < pos.count; i++) rd = Math.max(rd, Math.hypot(pos.getX(i), pos.getZ(i)));
        const uv = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          uv[i * 2] = 0.5 + pos.getZ(i) / (2 * rd);
          uv[i * 2 + 1] = 0.5 - pos.getX(i) / (2 * rd);
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      m.material = mat;
      m.userData.ownLook = true;
    });
  }
  // Vivid opaque crimson enamel for North pointer & lubber triangle, and clean bright silver for South tail
  compassRedMat ??= surfaceMaterial({ color: 0xdc2218, spec: 0.25, cabinLift: true });
  compassSilverMat ??= surfaceMaterial({ color: 0xdde3ec, spec: 0.42, cabinLift: true });
  const needle = scene.getObjectByName('KNOB_needle');
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.ownLook) return;
    const mName = Array.isArray(m.material) ? '' : m.material.name;
    if (mName === 'lens_tail') {
      m.material = compassRedMat!;
      m.userData.ownLook = true;
    } else if (mName === 'chrome' && needle && (m === needle || m.parent === needle)) {
      m.material = compassSilverMat!;
      m.userData.ownLook = true;
    }
  });
}

export function itemGlb(model: string): Promise<Model | null> {
  let p = items.get(model);
  if (!p) {
    const maker = MAKERS.find((m) => m.owns(model));
    p = maker
      ? Promise.resolve(maker.make(model)).then((scene) => (scene ? { scene, standIn: false, box: new THREE.Box3().setFromObject(scene) } : null))
      : fetchGlb(`${BASE}items/${model}.glb`).then((scene) => {
          if (!scene) return null;
          if (model === 'nd_compass') dressCompassDial(scene);
          return { scene: bakeScale(scene, itemScale(model)), standIn: false, box: new THREE.Box3().setFromObject(scene) };
        });
    items.set(model, p);
  }
  return p;
}

/**
 * Item models a system makes itself rather than loads (docs/V3/plan/fishing.md: every fish is made in three.js).
 * `owns` says which model ids are its; `make` builds one (once: every thing drawn with it gets a copy). A mesh
 * whose look is its own (its texture, its colours) says so with `userData.ownLook`: the materials of the vehicles'
 * look are not put on it (materials.ts applyMaterials), and it is not merged with the things lying about (loose.ts).
 */
export function registerItemModels(owns: (model: string) => boolean, make: (model: string) => THREE.Group | null | Promise<THREE.Group | null>): void {
  MAKERS.push({ owns, make });
}

const MAKERS: { owns: (model: string) => boolean; make: (model: string) => THREE.Group | null | Promise<THREE.Group | null> }[] = [];

const machines = new Map<string, Promise<Model | null>>();
const places = new Map<string, Promise<Model | null>>();

/** a model of the places by the road (public/models/modcar/places/<name>.glb, tools/blender/places), null if there is none */
export function placeGlb(name: string): Promise<Model | null> {
  let p = places.get(name);
  if (!p) {
    p = fetchGlb(`${BASE}places/${name}.glb`).then((scene) => (scene ? { scene, standIn: false, box: new THREE.Box3().setFromObject(scene) } : null));
    places.set(name, p);
  }
  return p;
}
/** a workshop machine's model (public/models/modcar/machines/<id>.glb: the generator, the recycler, the bench), null if there is none yet */
export function machineGlb(id: string): Promise<Model | null> {
  let p = machines.get(id);
  if (!p) {
    p = fetchGlb(`${BASE}machines/${id}.glb`).then((scene) => (scene ? { scene, standIn: false, box: new THREE.Box3().setFromObject(scene) } : null));
    machines.set(id, p);
  }
  return p;
}

const tools = new Map<string, Promise<Model | null>>();
/**
 * A tool's own model (tools/<kind>.glb: the jerrycan, bottle, oil can, spray can, sponge), or null while
 * it has none (loose.ts toolModel draws a stand-in). Its body is the `paint` material: the look gives a
 * petrol can red, a diesel one green, a spray can its colour.
 */
export function toolGlb(kind: string): Promise<Model | null> {
  let p = tools.get(kind);
  if (!p) {
    p = fetchGlb(`${BASE}tools/${kind}.glb`).then((scene) => (scene ? { scene, standIn: false, box: new THREE.Box3().setFromObject(scene) } : null));
    tools.set(kind, p);
  }
  return p;
}

/**
 * How a stretch part takes a mount's fit box [length, width, height] (m) from the box it was modelled
 * for (its `fit_nominal`, else its bounds): along an axis it fills, it is scaled; a thing that holds only
 * a piece of its box there (a light bar on the front edge of a roof) keeps its size and moves with that
 * edge. Thin things keep their thickness (a bumper's depth, an armour plate's).
 * Apply as `obj.scale.multiply(scale)` and `obj.position.add(shift)` (shift in the holder's frame, so
 * mirror its z with the part).
 */
export function stretchFit(m: Model, fit: [number, number, number]): { scale: THREE.Vector3; shift: THREE.Vector3 } {
  let nominal: number[] | undefined;
  m.scene.traverse((o) => {
    nominal ??= o.userData.fit_nominal as number[] | undefined;
  });
  const size = m.box.getSize(new THREE.Vector3());
  const centre = m.box.getCenter(new THREE.Vector3());
  // model axes x, y, z against the fit's length, height, width
  const n = nominal ? [nominal[0], nominal[2], nominal[1]] : [size.x, size.y, size.z];
  const f = [fit[0], fit[2], fit[1]];
  const have = [size.x, size.y, size.z];
  const at = [centre.x, centre.y, centre.z];
  const scale = [1, 1, 1];
  const shift = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (n[i] <= 0.01) continue;
    // thin along the length or across: keeps its thickness
    if (i !== 1 && f[i] < 0.3) continue;
    const k = f[i] / n[i];
    // (upwards a part stands on its mount: it is always scaled)
    if (i === 1 || have[i] >= 0.5 * n[i]) scale[i] = k;
    else shift[i] = at[i] * (k - 1);
  }
  return { scale: new THREE.Vector3(...scale), shift: new THREE.Vector3(...shift) };
}

// ------------------------------------------------------------------ body panels

/** the add-on that makes a panel's style read (armour plates riveted on, a fridge's handle, a bonnet's scoop), or null */
export function panelAddOn(style: string, partId: string, cat: Category): string | null {
  if (partId === 'hood_scoop') return 'hood_scoop_overlay';
  if (style === 'armor') return 'door_armor_overlay';
  return style === 'fridge' && cat === 'door' ? 'door_fridge_handle' : null;
}

/**
 * Put a panel's add-on in place over its skin. `box`: the skin's bounds in the hinge's frame, shut; `out`:
 * +1 when the outside is towards +z (a door on the right), else −1.
 */
export function placeAddOn(o: THREE.Object3D, file: string, box: THREE.Box3, cat: Category, out: number): void {
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  if (file === 'hood_scoop_overlay') {
    // standing on the bonnet's crown a little ahead of its middle, the mouth forward
    o.position.set(c.x + size.x * 0.08, box.max.y - 0.012, c.z);
  } else if (file === 'door_fridge_handle') {
    // by the back edge (doors hang on their front edge), at the waist
    o.scale.z = out > 0 ? -1 : 1;
    o.position.set(box.min.x + 0.1, box.min.y + size.y * 0.42, out > 0 ? box.max.z : box.min.z);
  } else if (cat === 'door') {
    // over the lower door, below the window
    o.scale.set((size.x * 0.84) / 1.0, (size.y * 0.4) / 0.5, out > 0 ? -1 : 1);
    o.position.set(c.x, box.min.y + size.y * 0.27, out > 0 ? box.max.z : box.min.z);
  } else {
    // lying on top: the plate's thickness turned upwards, its height across the car
    o.rotation.x = Math.PI / 2;
    o.scale.set((size.x * 0.78) / 1.0, (size.z * 0.78) / 0.5, 1);
    o.position.set(c.x, box.max.y - 0.006, c.z);
  }
}

/** a wire cage in a door's outline (`box`: its bounds in the frame the cage is added to): a grid of steel wires */
export function cageFor(box: THREE.Box3): THREE.Group {
  const g = new THREE.Group();
  g.name = 'cage';
  const mat = new THREE.MeshStandardMaterial();
  mat.name = 'steel';
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const bar = (len: number, axis: 'x' | 'y', x: number, y: number): void => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 6), mat);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    m.position.set(x, y, c.z);
    g.add(m);
  };
  const nx = Math.max(3, Math.round(size.x / 0.12));
  const ny = Math.max(3, Math.round(size.y / 0.12));
  for (let i = 0; i <= nx; i++) bar(size.y, 'y', box.min.x + (size.x * i) / nx, c.y);
  for (let j = 0; j <= ny; j++) bar(size.x, 'x', c.x, box.min.y + (size.y * j) / ny);
  return g;
}

/** a panel's paint by its style, from the paint it would have: armour is bare steel, a fridge door white, a rusty one half rust */
/** a panel's colour by its style, over `base` (the body's, or its own paint); `own`: painted on its own (a spray can: an armour plate, a fridge's door take it too) */
export function panelPaint(style: string, base: number, own = false): number {
  if (style === 'armor' && !own) return 0x5c6168;
  if (style === 'fridge' && !own) return 0xf1efe6;
  return style === 'rusty' ? new THREE.Color(base).lerp(new THREE.Color(0x8a4a26), 0.45).getHex() : base;
}

const matNamesOf = (mesh: THREE.Mesh): string[] => (mesh.userData.mat as string[] | undefined) ?? (Array.isArray(mesh.material) ? mesh.material.map((x) => x.name) : [mesh.material.name]);

const panels = new Map<string, Promise<Model>>();
/**
 * A body panel off its vehicle (a door, a bonnet, a boot lid). Panels have no model of their own — on a
 * vehicle they are the frame's own skin — so this is the same panel of a frame the part is a factory fit
 * of (else the saloon's, the pickup's, the motorhome's): its skin and window glass, shut, with its style's
 * add-on or cage; laid down on its inside (outside up), centred, its lowest point at the origin.
 */
function panelModel(def: PartDef): Promise<Model> {
  let p = panels.get(def.id);
  if (!p) {
    p = (async (): Promise<Model> => {
      const stock = def.tags?.find((t) => t.startsWith('stock:'))?.slice(6);
      for (const frameId of new Set([stock ?? 'sedan', 'sedan', 'pickup', 'rv'])) {
        const scene = await panelOf(def, frameId);
        if (scene) return { scene, standIn: false, box: new THREE.Box3().setFromObject(scene) };
      }
      const s = standInPart(def);
      return { scene: s, standIn: true, box: new THREE.Box3().setFromObject(s) };
    })();
    panels.set(def.id, p);
  }
  return p;
}

async function panelOf(def: PartDef, frameId: string): Promise<THREE.Group | null> {
  const f = frameDef(frameId);
  const mounts = f.mounts.filter((x) => x.cat === def.cat && x.panel);
  // (a door as it hangs on the left: its outside towards −z)
  const mt = mounts.find((x) => x.side < 0) ?? mounts[0];
  if (!mt?.panel) return null;
  const model = await frameModel(frameId, () => standInFrame(f.body, f.kind));
  if (model.standIn) return null;
  model.scene.updateMatrixWorld(true);
  const src = model.scene.getObjectByName(mt.panel);
  if (!src) return null;
  // out of the frame, as it stands on it
  const inner = new THREE.Group();
  for (const o of [src, model.scene.getObjectByName(`PG_${mt.id}`)]) {
    if (!o) continue;
    const c = o.clone(true);
    o.matrixWorld.decompose(c.position, c.quaternion, c.scale);
    inner.add(c);
  }
  const style = def.panel?.style ?? 'stock';
  const skin: THREE.Mesh[] = [];
  const glass: THREE.Mesh[] = [];
  const helpers: THREE.Object3D[] = [];
  inner.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // (what rides on the panel — a mirror's mount — is no part of it)
    if (o !== inner && /^M_/.test(o.name)) helpers.push(o);
    else if (mesh.isMesh) (matNamesOf(mesh).some((n) => n.startsWith('glass')) ? glass : skin).push(mesh);
  });
  for (const h of helpers) h.removeFromParent();
  // the skin's bounds, in the frame's space
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const s of skin) box.expandByObject(s);
  if (box.isEmpty()) return null;
  if (style === 'cage' || style === 'fridge') for (const g of glass) g.removeFromParent();
  if (style === 'cage') {
    for (const s of skin) s.removeFromParent();
    inner.add(cageFor(box));
  }
  const file = panelAddOn(style, def.id, def.cat);
  const addOn = file ? await addonModel(file) : null;
  if (file && addOn) {
    const o = cloneModel(addOn);
    placeAddOn(o, file, box, def.cat, mt.side > 0 ? 1 : -1);
    inner.add(o);
  }
  // laid down outside up: a door on its inside face, a tailgate on its inside, a bonnet as it is
  const size = box.getSize(new THREE.Vector3());
  if (size.z <= size.x && size.z <= size.y) inner.rotation.x = mt.side > 0 ? -Math.PI / 2 : Math.PI / 2;
  else if (size.x <= size.y && size.x <= size.z) inner.rotation.z = box.getCenter(new THREE.Vector3()).x < 0 ? -Math.PI / 2 : Math.PI / 2;
  const g = new THREE.Group();
  g.name = 'PART';
  g.add(inner);
  g.updateMatrixWorld(true);
  const laid = new THREE.Box3().setFromObject(inner);
  const c = laid.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -laid.min.y, -c.z);
  return g;
}

/** load everything a list of parts needs, ahead of time (the garage at the start) */
export function preload(partIds: Iterable<string>): Promise<unknown> {
  return Promise.all([...new Set(partIds)].map((id) => partModel(id)));
}

/** Only models already requested: no new network work or synthetic attribute layouts for icon startup. */
export async function loadedThumbModels(): Promise<THREE.Object3D[]> {
  const pending = [...cache.values(), ...items.values(), ...tools.values(), ...panels.values(), ...addons.values()];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.allSettled(pending).then(results => [...new Set(results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value.scene] : []))]),
      new Promise<THREE.Object3D[]>(resolve => { timer = setTimeout(() => resolve([]), 10000); }),
    ]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

// ------------------------------------------------------------------ stand-ins

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** a stand-in material named like the real ones, so the car materials treat it the same */
function m(name: string, color: number): THREE.MeshStandardMaterial {
  let mt = mats.get(name);
  if (!mt) {
    mt = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
    mt.name = name;
    mats.set(name, mt);
  }
  return mt;
}

function box(x: number, y: number, z: number, mat: THREE.Material, cx = 0, cy = y / 2, cz = 0): THREE.Mesh {
  const g = new THREE.BoxGeometry(x, y, z);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.set(cx, cy, cz);
  return mesh;
}

function cyl(r: number, h: number, mat: THREE.Material, axis: 'x' | 'y' | 'z' = 'y', seg = 20): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return new THREE.Mesh(g, mat);
}

/** a rough shape per category in the part's own frame (+x forward, +y up, +z right) */
export function standInPart(def: PartDef): THREE.Group {
  const g = new THREE.Group();
  g.name = 'PART';
  const steel = m('steel', 0x6e7277);
  const paint = m('paint', 0xb04a3a);
  const rubber = m('rubber', 0x1c1c1e);
  const trim = m('trim', 0x222326);
  const chrome = m('chrome', 0xd9dde2);
  const fabric = m('fabric', 0x6a4a36);
  const cat: Category = def.cat;
  if (cat === 'engine') {
    const e = def.engine!;
    const big = Math.cbrt(def.mass / 115);
    const len = (e.layout === 'v' ? 0.75 : e.layout === 'flat' ? 0.7 : 0.55) * big;
    const wid = (e.layout === 'flat' ? 0.85 : e.layout === 'v' ? 0.7 : 0.45) * big;
    const hgt = (e.layout === 'flat' ? 0.5 : 0.62) * big;
    g.add(box(len, hgt * 0.7, wid, steel));
    g.add(box(len * 0.9, hgt * 0.25, wid * 0.7, paint, 0, hgt * 0.82));
    const filt = cyl(0.12 * big, 0.06, chrome);
    filt.position.set(0, hgt * 1.0, 0);
    g.add(filt);
  } else if (cat === 'gearbox') g.add(box(0.5, 0.28, 0.3, m('alu', 0xa8acb0)));
  else if (cat === 'radiator') g.add(box(0.07, 0.45, 0.62, steel));
  else if (cat === 'battery') g.add(box(0.25, 0.2, 0.17, m('trim', 0x222326)));
  else if (cat === 'fuelTank') {
    const l = def.fuelTank!.litres;
    if (def.id === 'tank_drum') g.add(cyl(0.29, 0.88, m('paint_b', 0x2f5f8f)).translateY(0.44));
    else g.add(box(Math.cbrt(l / 45) * 0.8, 0.25, Math.cbrt(l / 45) * 0.6, steel));
  } else if (cat === 'exhaust') {
    const p = cyl(0.04, 1.4, steel, 'x');
    p.position.set(-0.7, 0, 0);
    g.add(p);
    const muff = cyl(0.09, 0.45, steel, 'x');
    muff.position.set(-1.1, 0, 0);
    g.add(muff);
  } else if (cat === 'turbo') g.add(cyl(0.11, 0.16, steel, 'z'));
  else if (cat === 'rim') {
    const r = def.rim!;
    const disc = cyl(r.radius, r.width, r.tire ? steel : m('rubber', 0x555555), 'z', 28);
    g.add(disc);
    const cap = cyl(r.radius * 0.35, r.width * 1.05, chrome, 'z');
    g.add(cap);
  } else if (cat === 'tire') {
    const t = def.tire!;
    const inner = 0.165;
    const tor = new THREE.Mesh(new THREE.TorusGeometry(inner + t.sidewall / 2, t.sidewall / 2, 10, 32), rubber);
    tor.scale.set(1, 1, t.width / t.sidewall);
    g.add(tor);
  } else if (cat === 'steering') {
    const s = def.steering!;
    if (s.bar) g.add(box(0.05, 0.05, 0.72, chrome));
    else {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(def.id === 'steer_ship' ? 0.3 : 0.19, 0.018, 8, 28), def.id === 'steer_ship' ? m('wood', 0x7a4f2a) : trim);
      ring.rotation.y = Math.PI / 2;
      g.add(ring);
    }
  } else if (cat === 'seat') {
    if (def.id === 'seat_toilet') {
      const cer = m('ceramic', 0xf2f2ee);
      g.add(cyl(0.2, 0.4, cer).translateX(-0.14).translateY(0.2));
      g.add(box(0.18, 0.4, 0.42, cer, -0.39, 0.6));
    } else if (def.id === 'seat_saddle') g.add(box(0.6, 0.1, 0.28, m('leather', 0x3a2418), 0, 0.05));
    else {
      const w = def.id === 'seat_bench' ? 1.25 : def.id === 'seat_armchair' ? 0.8 : 0.5;
      g.add(box(0.5, 0.14, w, fabric, 0, 0.35));
      g.add(box(0.14, 0.6, w, fabric, -0.22, 0.7));
    }
  } else if (cat === 'bumperFront' || cat === 'bumperRear') {
    g.add(box(0.2, 0.18, 1.6, def.bumper!.ram > 0.5 ? steel : chrome));
    if (def.id === 'bf_ram') for (let i = -3; i <= 3; i++) g.add(cyl(0.03, 0.3, steel, 'x').translateZ(i * 0.22).translateX(0.2));
  } else if (cat === 'headlight') g.add(cyl(def.id === 'hl_spot' ? 0.12 : 0.08, 0.08, m('lens_head', 0xf7f3e0), 'x'));
  else if (cat === 'taillight') g.add(box(0.05, 0.1, 0.2, m('lens_tail', 0xb0201a)));
  else if (cat === 'mirror') g.add(box(0.05, 0.12, 0.18, trim, 0, 0.1, -0.12));
  else if (cat === 'roof') g.add(box(1.2, 0.08, 1.0, def.id === 'roof_solar' ? m('glass_dark', 0x1b2a3a) : steel, 0, 0.04));
  else if (cat === 'armor') g.add(box(2.0, 0.6, 0.02, def.id === 'arm_planks' ? m('wood', 0x7a4f2a) : steel, 0, 0));
  else if (cat === 'horn') g.add(cyl(0.05, 0.05, chrome, 'x'));
  else if (cat === 'radio') g.add(box(0.06, 0.06, 0.18, trim));
  else if (cat === 'handbrake' || cat === 'gearLever') g.add(box(0.04, 0.3, 0.04, trim, 0, 0.15));
  else if (cat === 'suspension') {
    // (the left strut: a damper in a coil spring; inboard is +z)
    g.add(cyl(0.025, 0.42, steel).translateY(0.21));
    g.add(cyl(0.065, 0.26, def.id === 'susp_sport' ? m('paint_b', 0xc8332b) : trim).translateY(0.24));
  } else if (cat === 'brakes') {
    // (the left disc behind the hub's face, its caliper behind and above)
    g.add(cyl(0.115, 0.024, steel, 'z').translateZ(0.012));
    g.add(box(0.07, 0.09, 0.05, def.id === 'brakes_sport' ? m('paint_b', 0xc8332b) : trim, -0.08, 0.06, 0.02));
  } else if (cat === 'diff') {
    g.add(cyl(0.13, 0.16, m('steel', 0x55585c), 'z'));
    g.add(cyl(0.04, 0.6, steel, 'z'));
    g.add(cyl(0.05, 0.14, steel, 'x').translateX(0.15));
  }
  else if (cat === 'ignition') g.add(cyl(0.025, 0.03, chrome, 'x'));
  else g.add(box(0.4, 0.4, 0.4, steel));
  return g;
}

/** a stand-in frame: a body box with dark wheel arches, so the mounts can be seen in place */
export function standInFrame(body: { front: number; rear: number; halfWidth: number; bottom: number; top: number }, kind: string): THREE.Group {
  const g = new THREE.Group();
  const paint = m('paint', 0x3e8e87);
  const glass = m('glass', 0xbfd6dc);
  const L = body.front - body.rear;
  const cx = (body.front + body.rear) / 2;
  if (kind === 'moto') {
    const frame = box(1.2, 0.08, 0.08, m('steel', 0x6e7277), 0, 0.55);
    g.add(frame);
    return g;
  }
  const lower = box(L, (body.top - body.bottom) * 0.45, body.halfWidth * 2, paint, cx, body.bottom + (body.top - body.bottom) * 0.22);
  g.add(lower);
  const cab = box(L * 0.5, (body.top - body.bottom) * 0.45, body.halfWidth * 1.8, glass, cx - L * 0.05, body.bottom + (body.top - body.bottom) * 0.7);
  g.add(cab);
  return g;
}
