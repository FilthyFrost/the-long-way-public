/**
 * The look of ModCar models in the game. The GLBs carry materials only by name (docs/MODCAR.md §6);
 * each name becomes one of the car materials of src/game/render/carMaterials.ts (the anime-industrial
 * car shading, specs/art/CAR_LOOK.md).
 *
 * A vehicle holds one CarLook per owner — the frame's body, each fitted part, each hinged panel — so
 * every part keeps its own paint, dirt and rust in uniforms that change without touching the meshes
 * (the road's dust settles a little every frame, the sponge takes it off, a spray can repaints one
 * door). The programs behind them are the same for all owners: more owners cost materials, not shaders.
 */
import * as THREE from 'three';
import { CarLook, carMaterialName, type CarLights, type CarMaterialName } from '../render/carMaterials';
import { LAYER_SHADOW_FAR, LAYER_SHADOW_NEAR } from '../render/shadow';

/** what an owner looks like: paint and second paint (sRGB hex), and its wear 0…1 */
export interface LookOf {
  paint: number;
  paint2: number;
  dirt?: number;
  rust?: number;
  /** faded paint */
  wear?: number;
  /** caked grime and scale (the scraper's) */
  crust?: number;
  /** not a car's paint: its gloss this share of a car's (CarLookOptions.matte) */
  matte?: number;
  /** the vehicle's own colours for its living space's lining and floor covering (CarLookOptions.bases) */
  bases?: Partial<Record<CarMaterialName, number>>;
  /** whether grime highlight (uGrimeShow / H) applies to this owner (default true) */
  cleanable?: boolean;
  /** polish/wax specular sheen boost on paint/paint_b (default 0) */
  sheen?: number;
}

interface Owned {
  look: CarLook;
  paint: number;
  paint2: number;
}

/** the looks of one vehicle (or of the things lying about) */
export class CarMaterials {
  private readonly owned = new Map<string, Owned>();
  private readonly byPrefix = new Map<string, Set<Owned>>();
  private readonly lights: CarLights = {};
  private lightsKey = '';
  /** the light inside the vehicle's cabin (setCabinLamp) */
  private readonly cabinLamp = new THREE.Color(0, 0, 0);
  private readonly frame = new THREE.Matrix4();
  private framed = false;
  private lit = '';
  /** the vehicle's shape for the reflections: its painted height and its cabin (measured, see setShape) */
  private shape: { bodyHeight: number; cabin: THREE.Box3 | null; boot?: THREE.Box3 | null } | null = null;

  /** the look of an owner, made on first use and brought in line with `of` */
  look(owner: string, of: LookOf): CarLook {
    let o = this.owned.get(owner);
    if (!o) {
      const look = new CarLook({ paint: of.paint, paint2: of.paint2, dirt: of.dirt ?? 0, rust: of.rust ?? 0, wear: of.wear ?? 0, crust: of.crust ?? 0, ...(of.matte !== undefined ? { matte: of.matte } : {}), ...(of.bases ? { bases: of.bases } : {}) });
      look.setLights(this.lights);
      look.setCabinLamp(this.cabinLamp);
      if (this.framed) look.setCarFrame(this.frame);
      if (this.shape) {
        look.setBodyHeight(this.shape.bodyHeight);
        look.setCabin(this.shape.cabin);
        look.setBoot(this.shape.boot ?? null);
      }
      look.setShowHere(this.showHere);
      look.setCleanable(of.cleanable !== false);
      look.setSheen(of.sheen ?? 0);
      o = { look, paint: of.paint, paint2: of.paint2 };
      this.owned.set(owner, o);
      for (let i = owner.indexOf('+'); i >= 0; i = owner.indexOf('+', i + 1)) {
        const prefix = owner.slice(0, i);
        let set = this.byPrefix.get(prefix);
        if (!set) this.byPrefix.set(prefix, (set = new Set()));
        set.add(o);
      }
      return look;
    }
    this.set(owner, of);
    return o.look;
  }

  has(owner: string): boolean {
    return this.owned.has(owner);
  }

  /** an owner's look as it is (undefined: none yet) */
  lookOf(owner: string): CarLook | undefined {
    return this.owned.get(owner)?.look;
  }

  /** an owner's paint or wear changed (the spray can, the sponge, the dust of the road) */
  set(owner: string, of: LookOf): void {
    const o = this.owned.get(owner);
    if (!o) return;
    if (o.paint !== of.paint) {
      o.look.setPaint(of.paint);
      o.paint = of.paint;
    }
    if (o.paint2 !== of.paint2) {
      o.look.setPaint2(of.paint2);
      o.paint2 = of.paint2;
    }
    o.look.setWear({ dirt: of.dirt ?? 0, rust: of.rust ?? 0, wear: of.wear ?? 0, crust: of.crust ?? 0 });
    o.look.setCleanable(of.cleanable !== false);
    o.look.setSheen(of.sheen ?? 0);
  }

  /** the owner is gone (a part taken off, a loose thing picked up): its materials go with it */
  drop(owner: string): void {
    const o = this.owned.get(owner);
    if (!o) return;
    o.look.dispose();
    this.owned.delete(owner);
    for (let i = owner.indexOf('+'); i >= 0; i = owner.indexOf('+', i + 1)) {
      const prefix = owner.slice(0, i);
      const set = this.byPrefix.get(prefix);
      if (set) {
        set.delete(o);
        if (set.size === 0) this.byPrefix.delete(prefix);
      }
    }
    if (this.lit === owner) this.lit = '';
  }

  /** every owner whose name starts with `prefix` (all of them for '') */
  owners(prefix = ''): string[] {
    return [...this.owned.keys()].filter((k) => k.startsWith(prefix));
  }

  /** visit every owner whose name starts with `prefix` (zero-alloc for per-frame lighting propagation) */
  forEachPrefix(prefix: string, fn: (look: CarLook) => void): void {
    for (const [k, o] of this.owned) {
      if (k.startsWith(prefix)) fn(o.look);
    }
  }

  /**
   * The light inside the vehicle's cabin (linear RGB; black: none): a lamp switched on in a motorhome lights its
   * inside, and no other vehicle's (docs/V3/nodes/M2-rv.md). Every owner's look, and those made later.
   */
  setCabinLamp(c: THREE.Color): void {
    if (c.equals(this.cabinLamp)) return;
    this.cabinLamp.copy(c);
    for (const o of this.owned.values()) o.look.setCabinLamp(c);
  }

  /** the lamps of the vehicle (every owner's lenses: the lamps are parts like any other) */
  setLights(l: CarLights): void {
    const key = JSON.stringify(l);
    if (key === this.lightsKey) return;
    this.lightsKey = key;
    Object.assign(this.lights, l);
    for (const o of this.owned.values()) o.look.setLights(this.lights);
  }

  /**
   * The vehicle's shape (render/carMaterials measureCarShape): the height of its paint, where the
   * mirrored horizon runs along its sides, and its cabin, where metal mirrors the inside — the same for
   * every part's look, a door's or a knob's as much as the body's.
   */
  /** the cabin box in the vehicle's model frame, once it has been measured (null: none, or not yet) */
  get cabin(): THREE.Box3 | null {
    return this.shape?.cabin ?? null;
  }

  /** the boot's box in the vehicle's model frame (null: none, or not yet) */
  get boot(): THREE.Box3 | null {
    return this.shape?.boot ?? null;
  }

  setShape(shape: { bodyHeight: number; cabin: THREE.Box3 | null; boot?: THREE.Box3 | null }): void {
    this.shape = shape;
    for (const o of this.owned.values()) {
      o.look.setBodyHeight(shape.bodyHeight);
      o.look.setCabin(shape.cabin);
      o.look.setBoot(shape.boot ?? null);
    }
  }

  /** the dirt left lit on every look of this vehicle (it is the one looked at with a cleaning tool: docs/V3/plan/hands.md §五) */
  private showHere = false;
  setShowHere(on: boolean): void {
    if (on === this.showHere) return;
    this.showHere = on;
    for (const o of this.owned.values()) o.look.setShowHere(on);
  }

  /** the frame the dirt is measured in (the vehicle's model space: origin on the ground) */
  setCarFrame(matrixWorld: THREE.Matrix4): void {
    this.frame.copy(matrixWorld);
    this.framed = true;
    for (const o of this.owned.values()) o.look.setCarFrame(matrixWorld);
  }

  /** the frame of one owner and its own (`owner+…`) looks: a thing lying about is its own ground */
  setFrameOf(owner: string, matrixWorld: THREE.Matrix4): void {
    this.owned.get(owner)?.look.setCarFrame(matrixWorld);
    const sub = this.byPrefix.get(owner);
    if (sub) for (const o of sub) o.look.setCarFrame(matrixWorld);
  }

  /** light up one owner's meshes and its own (`owner+…`: the tyre on a rim, the turbo on an engine); '' = none */
  highlight(owner: string): void {
    if (owner === this.lit) return;
    const each = (name: string, on: boolean): void => {
      this.owned.get(name)?.look.setHighlight(on ? -1 : null);
      const sub = this.byPrefix.get(name);
      if (sub) for (const o of sub) o.look.setHighlight(on ? -1 : null);
    };
    if (this.lit) each(this.lit, false);
    this.lit = owner;
    if (owner) each(owner, true);
  }

  /** how many looks and materials (telemetry) */
  get counts(): { looks: number; materials: number } {
    let materials = 0;
    for (const o of this.owned.values()) materials += o.look.materials.length;
    return { looks: this.owned.size, materials };
  }

  dispose(): void {
    for (const o of this.owned.values()) o.look.dispose();
    this.owned.clear();
    this.byPrefix.clear();
  }
}

/**
 * Swap every mesh material of a model for the look's, by the GLB names (kept in userData.mat, so the
 * same model can be given another look later). Opaque meshes cast shadows; glass and lenses are drawn
 * after the rest and let the light through.
 */
export function applyMaterials(root: THREE.Object3D, look: CarLook, merged = false): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // (a mesh with a look of its own — a fish a system made in three.js, assets.ts registerItemModels — keeps it)
    if (mesh.userData.ownLook) return;
    if (!mesh.userData.mat) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mesh.userData.mat = list.map((mt) => mt.name || 'steel');
    }
    const g = mesh.geometry;
    // a merged group (render/carMerge) carries each part's paint, wear and id in its vertices
    const names = (mesh.userData.mat as string[]).map((n) => carMaterialName(n) ?? 'plastic_int');
    const out = names.map((name) => {
      const paint = name === 'paint' || name === 'paint_b';
      return look.material(name, { ao: g.hasAttribute('color'), vpaint: merged && paint, vwear: merged, vpart: merged, vmask: !merged && g.hasAttribute('aMaskUv') });
    });
    // a window is drawn twice over the same faces (two groups of the whole of it): see-through, and its opaque
    // twin where the crust is thick, which hides the cabin behind it, its lines and all
    if (names.length === 1 && (names[0] === 'glass' || names[0] === 'glass_dark')) {
      if (!g.userData.crustGroups) {
        const n = g.index ? g.index.count : g.getAttribute('position').count;
        g.clearGroups();
        g.addGroup(0, n, 0);
        g.addGroup(0, n, 1);
        g.userData.crustGroups = true;
      }
      const cut = look.material(names[0], { ao: g.hasAttribute('color'), vpaint: false, vwear: merged, vpart: merged, vmask: !merged && g.hasAttribute('aMaskUv'), crustCut: true });
      mesh.material = [out[0], cut];
    } else mesh.material = Array.isArray(mesh.material) ? out : out[0];
    const see = out.some((m) => m.transparent);
    mesh.renderOrder = see ? 9 : 0;
    if (see) {
      mesh.layers.disable(LAYER_SHADOW_FAR);
      mesh.layers.disable(LAYER_SHADOW_NEAR);
    } else {
      // The two shadow maps (docs/V3/perf-budget.json: every caster is a draw call in each). The near map (a few
      // metres round the player: the pillars across the dash) takes all but the small bits — a knob, a key, a
      // switch, a lever would cost a draw each for nothing one sees (the steering wheel still throws its own); the far one (~90 m, a texel ~10 cm) the merged body and
      // what is big enough to show there — a door, the bonnet, a wheel. (A seat or the dash inside throws its
      // shadow inside the body, which already throws one.)
      if (!g.boundingSphere) g.computeBoundingSphere();
      const r = g.boundingSphere?.radius ?? 1;
      if (r > 0.15 || merged) mesh.layers.enable(LAYER_SHADOW_NEAR);
      else mesh.layers.disable(LAYER_SHADOW_NEAR);
      if (merged || r > 0.35) mesh.layers.enable(LAYER_SHADOW_FAR);
      else mesh.layers.disable(LAYER_SHADOW_FAR);
    }
  });
}

/** the GLB material names a mesh had */
export function matNames(mesh: THREE.Mesh): string[] {
  return (mesh.userData.mat as string[] | undefined) ?? (Array.isArray(mesh.material) ? mesh.material.map((m) => m.name) : [mesh.material.name]);
}
