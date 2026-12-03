/**
 * The garden's look drawn (gardenSlots.ts, gardenPlans.ts): for each forage point of a sample kind in range, its
 * plant — the toolkit's geometry, the crowns' material, one batch a kind — and each piece still to be picked: a
 * dandelion's heads as a batch of the toolkit's flowers, a chili's pods and a bramble's berries as the item's own
 * model (the model one holds once it is picked), as the garden docks its fruit.
 *
 * The forage view (view.ts) leaves these kinds to it when the look is on, and tells it of every plant and piece it
 * would have drawn; nothing here decides what there is to pick.
 */
import * as THREE from 'three';
import { itemDef } from '../../../../../core/modcar/items';
import { floraMaterial } from '../../../../scene/flora/material';
import { cloneModel, itemGlb, type Model } from '../../../assets';
import { applyMaterials, CarMaterials } from '../../../materials';
import { gardenPlants, type GardenPlant } from './gardenPlans';

interface Batch {
  mesh: THREE.InstancedMesh;
  cap: number;
  n: number;
}

/** the item whose model a kind's piece is, and how it is painted on the plant */
const PIECE: Readonly<Record<string, { item?: string; model?: string; paint: number; paint2: number; matte: number }>> = {
  // (matte: out in the sun a car's gloss puts a white band down a pod — it is red, not porcelain)
  chili: { item: 'ing_chili', paint: 0xe81e18, paint2: 0x387028, matte: 0.25 },
  wild_berry: { model: 'forage_berries', paint: 0x37293f, paint2: 0x6fa456, matte: 0.35 },
};

/** the most pieces drawn as models at once (the nearest plants' first: the view tells of them nearest first) */
const MOST_MODELS = 72;

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const euler = new THREE.Euler();

export class GardenSamples {
  private readonly group = new THREE.Group();
  private readonly batches = new Map<string, Batch>();
  private readonly mats = new CarMaterials();
  private readonly models = new Map<string, Model | null>();
  private readonly pool = new Map<string, THREE.Object3D[]>();
  private readonly used = new Map<string, number>();
  private shown = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'forage:garden';
    scene.add(this.group);
  }

  private batch(key: string, plant: GardenPlant, cap = 96): Batch {
    let b = this.batches.get(key);
    if (b) return b;
    const geo = plant.geometry.clone();
    const fade = new Float32Array(cap * 3);
    const look = new Float32Array(cap * 4);
    const tree = new Float32Array(cap * 4);
    for (let i = 0; i < cap; i++) {
      look.set([0, plant.blooms ? 6 : 4, plant.leaf, plant.second], i * 4);
      tree.set([(i * 0.618) % 1, 0.3, 2, 1], i * 4);
    }
    geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(fade, 3));
    geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4));
    geo.setAttribute('aTree', new THREE.InstancedBufferAttribute(tree, 4));
    const mesh = new THREE.InstancedMesh(geo, floraMaterial(), cap);
    mesh.name = `forage:garden:${key}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.group.add(mesh);
    b = { mesh, cap, n: 0 };
    this.batches.set(key, b);
    return b;
  }

  /** a new picture of what there is: where its anchor stands (the scene's own frame) */
  begin(x: number, y: number, z: number): void {
    this.group.position.set(x, y, z);
    for (const b of this.batches.values()) b.n = 0;
    for (const k of this.used.keys()) this.used.set(k, 0);
    this.shown = 0;
  }

  /** a plant of a sample kind, at (dx, dy, dz) from the anchor, turned by `yaw`, drawn at `scale` */
  plant(kindId: string, dx: number, dy: number, dz: number, yaw: number, scale: number): void {
    const plants = gardenPlants();
    const b = this.batch(kindId, kindId === 'dandelion' ? plants.dandelion : kindId === 'chili' ? plants.chili : plants.wild_berry);
    if (b.n >= b.cap) return;
    q.setFromAxisAngle(up, yaw);
    m4.compose(pos.set(dx, dy, dz), q, scl.setScalar(scale));
    b.mesh.setMatrixAt(b.n++, m4);
  }

  /** a piece still on its plant: at (dx, dy, dz) from the anchor, the plant turned by `yaw`, the piece by `turn` round it, drawn at `scale` */
  piece(kindId: string, dx: number, dy: number, dz: number, yaw: number, turn: number, scale: number): void {
    if (kindId === 'dandelion') {
      const b = this.batch('dandelion:head', gardenPlants().head, 192);
      if (b.n >= b.cap) return;
      q.setFromAxisAngle(up, yaw + turn);
      m4.compose(pos.set(dx, dy, dz), q, scl.setScalar(scale));
      b.mesh.setMatrixAt(b.n++, m4);
      return;
    }
    const spec = PIECE[kindId];
    if (!spec || this.shown >= MOST_MODELS) return;
    const model = this.modelOf(kindId, spec);
    if (!model) return;
    const pool = this.pool.get(kindId) ?? [];
    this.pool.set(kindId, pool);
    const at = this.used.get(kindId) ?? 0;
    let o = pool[at];
    if (!o) {
      o = cloneModel(model);
      applyMaterials(o, this.mats.look(`forage:garden:${kindId}`, { paint: spec.paint, paint2: spec.paint2, matte: spec.matte }));
      this.group.add(o);
      pool[at] = o;
    }
    this.used.set(kindId, at + 1);
    this.shown++;
    o.visible = true;
    o.position.set(dx, dy, dz);
    // (a pod hangs out and down from its calyx — the garden's own pose for the model; a cluster of berries hangs as it is)
    if (kindId === 'chili') o.rotation.copy(euler.set(0, yaw - turn, -Math.PI * 0.28, 'YXZ'));
    else o.rotation.copy(euler.set(0, yaw + turn, 0, 'YXZ'));
    o.scale.setScalar(scale);
  }

  private modelOf(kindId: string, spec: { item?: string; model?: string }): Model | null {
    if (this.models.has(kindId)) return this.models.get(kindId) ?? null;
    this.models.set(kindId, null);
    const name = spec.model ?? itemDef(spec.item!).model;
    void itemGlb(name).then((m) => void this.models.set(kindId, m));
    return null;
  }

  /** are the models the pieces are drawn with all here? (false: tell of the plants again shortly) */
  get ready(): boolean {
    for (const k of Object.keys(PIECE)) if (this.models.get(k) === null) return false;
    return true;
  }

  end(): void {
    for (const b of this.batches.values()) {
      b.mesh.count = b.n;
      b.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const [k, pool] of this.pool) {
      const n = this.used.get(k) ?? 0;
      for (let i = n; i < pool.length; i++) pool[i].visible = false;
    }
  }

  clear(): void {
    this.begin(this.group.position.x, this.group.position.y, this.group.position.z);
    this.end();
  }

  /** the anchor moved with the scene's origin */
  place(x: number, y: number, z: number): void {
    this.group.position.set(x, y, z);
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const b of this.batches.values()) b.mesh.geometry.dispose();
    this.mats.dispose();
  }
}
