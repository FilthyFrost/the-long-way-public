import * as THREE from 'three';
import type { RenderCore } from '../render/core';

/**
 * The land's leaves drawn in a few calls (docs/V3/nodes/P3-terrain-batch.md). Every leaf of the terrain's quadtree
 * is the same grid (worldBuild.ts buildTerrain: 33 × 33 points and their skirts over one shared index), so the leaves
 * drawn with one material share batches of fixed slots: a leaf takes a free slot, its points are written into it and
 * it is drawn there by its own translation. A batch is one call (WEBGL_multi_draw) where every leaf was one; each
 * leaf is still culled by its own bounds.
 *
 * A slot is never given back to the batch's buffers (BatchedMesh would only append), only hidden and handed to the
 * next leaf, which is the same size: a batch's buffers never grow past its slots, and a leaf costs what it did, its
 * points copied in and sent to the GPU once.
 */
export interface TerrainSlot {
  readonly page: TerrainPage;
  readonly i: number;
  /** where the leaf's origin lies in the world (the render origin moves under it: rebase) */
  readonly wx: number;
  readonly wy: number;
  readonly wz: number;
  /** local tight AABB bounds (computed once from leaf geometry for exact indoor portal culling) */
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
  /** authoritative streaming visibility (independent of indoor portal filtering) */
  baseVisible: boolean;
}

export interface TerrainPage {
  readonly mesh: THREE.BatchedMesh;
  readonly material: THREE.Material;
  readonly size: number;
  /** each slot's geometry and instance in the batch (−1: not made yet) */
  readonly geo: Int32Array;
  readonly inst: Int32Array;
  made: number;
  readonly free: number[];
  readonly slots: (TerrainSlot | null)[];
  used: number;
  /** kept when empty: the shared material's pages are wanted again as soon as one drives on */
  readonly keep: boolean;
}

export class TerrainBatch {
  readonly pages: TerrainPage[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly tmpBox = new THREE.Box3();
  private portalBoxFilter: ((box: THREE.Box3) => boolean) | null = null;

  /**
   * @param verts points in a leaf (all leaves have as many)
   * @param indices indices in a leaf
   * @param perPage slots in a batch of the shared material; a batch of a material of its own (the far ring's) has `ownPage`
   */
  constructor(
    private readonly core: Pick<RenderCore, 'origin'>,
    private readonly parent: THREE.Object3D,
    private readonly name: string,
    private readonly verts: number,
    private readonly indices: number,
    private readonly perPage = 64,
    private readonly ownPage = 16,
  ) {}

  /**
   * A leaf into a slot of a batch drawn with `material`. The geometry's points are copied: the caller may dispose
   * of it at once. `keep`: the material is shared and lasts (its batches stay when empty).
   */
  add(geometry: THREE.BufferGeometry, material: THREE.Material, wx: number, wy: number, wz: number, keep: boolean, visible = true): TerrainSlot {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    const minX = bb ? bb.min.x : -64;
    const minY = bb ? bb.min.y : -16;
    const minZ = bb ? bb.min.z : -64;
    const maxX = bb ? bb.max.x : 64;
    const maxY = bb ? bb.max.y : 16;
    const maxZ = bb ? bb.max.z : 64;
    let page: TerrainPage | undefined;
    for (const p of this.pages) {
      if (p.material === material && (p.free.length > 0 || p.made < p.size)) {
        page = p;
        break;
      }
    }
    if (!page) page = this.newPage(material, keep);
    const mesh = page.mesh;
    const drawVis = visible && this.passesPortal(wx + minX, wy + minY, wz + minZ, wx + maxX, wy + maxY, wz + maxZ);
    let i: number;
    if (page.free.length > 0) {
      i = page.free.pop()!;
      mesh.setGeometryAt(page.geo[i], geometry);
      mesh.setVisibleAt(page.inst[i], drawVis);
    } else {
      i = page.made++;
      page.geo[i] = mesh.addGeometry(geometry, this.verts, this.indices);
      page.inst[i] = mesh.addInstance(page.geo[i]);
      if (!drawVis) mesh.setVisibleAt(page.inst[i], false);
    }
    const slot: TerrainSlot = { page, i, wx, wy, wz, minX, minY, minZ, maxX, maxY, maxZ, baseVisible: visible };
    page.slots[i] = slot;
    page.used++;
    this.place(slot);
    return slot;
  }

  private passesPortal(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    if (!this.portalBoxFilter) return true;
    const o = this.core.origin;
    this.tmpBox.min.set(x0 - o.x, y0 - o.y, z0 - o.z);
    this.tmpBox.max.set(x1 - o.x, y1 - o.y, z1 - o.z);
    return this.portalBoxFilter(this.tmpBox);
  }

  /** Conservatively filter BatchedMesh leaf instances against indoor portal openings using exact AABBs (null restores all). */
  setPortalBoxFilter(fn: ((box: THREE.Box3) => boolean) | null): void {
    if (this.portalBoxFilter === null && fn === null) return;
    this.portalBoxFilter = fn;
    const o = this.core.origin;
    for (const p of this.pages) {
      let anyVis = false;
      for (let i = 0; i < p.made; i++) {
        const s = p.slots[i];
        if (!s) continue;
        let vis = s.baseVisible;
        if (vis && fn) {
          this.tmpBox.min.set(s.wx + s.minX - o.x, s.wy + s.minY - o.y, s.wz + s.minZ - o.z);
          this.tmpBox.max.set(s.wx + s.maxX - o.x, s.wy + s.maxY - o.y, s.wz + s.maxZ - o.z);
          vis = fn(this.tmpBox);
        }
        p.mesh.setVisibleAt(p.inst[i], vis);
        if (vis) anyVis = true;
      }
      if (fn) {
        if (anyVis) p.mesh.layers.enable(0);
        else p.mesh.layers.disable(0);
      } else {
        p.mesh.layers.enable(0);
      }
    }
  }

  /** Toggle visibility of an already-allocated leaf slot (used for atomic 4-child staging commits). */
  setVisible(slot: TerrainSlot, visible: boolean): void {
    const p = slot.page;
    if (p.slots[slot.i] !== slot) return;
    slot.baseVisible = visible;
    const drawVis = visible && this.passesPortal(
      slot.wx + slot.minX,
      slot.wy + slot.minY,
      slot.wz + slot.minZ,
      slot.wx + slot.maxX,
      slot.wy + slot.maxY,
      slot.wz + slot.maxZ,
    );
    p.mesh.setVisibleAt(p.inst[slot.i], drawVis);
  }

  /** a leaf out of its batch; a batch of a material of its own goes with its last leaf */
  remove(slot: TerrainSlot): void {
    const p = slot.page;
    if (p.slots[slot.i] !== slot) return;
    p.mesh.setVisibleAt(p.inst[slot.i], false);
    p.slots[slot.i] = null;
    p.free.push(slot.i);
    p.used--;
    if (p.used === 0 && !p.keep) {
      this.parent.remove(p.mesh);
      p.mesh.dispose();
      this.pages.splice(this.pages.indexOf(p), 1);
    }
  }

  /** every leaf set again where the world puts it, the render origin having moved */
  rebase(): void {
    for (const p of this.pages) for (const s of p.slots) if (s) this.place(s);
  }

  /** leaves held, and batches */
  get leaves(): number {
    let n = 0;
    for (const p of this.pages) n += p.used;
    return n;
  }

  private place(s: TerrainSlot): void {
    const o = this.core.origin;
    this.m.makeTranslation(s.wx - o.x, s.wy - o.y, s.wz - o.z);
    s.page.mesh.setMatrixAt(s.page.inst[s.i], this.m);
  }

  private newPage(material: THREE.Material, keep: boolean): TerrainPage {
    const size = keep ? this.perPage : this.ownPage;
    const mesh = new THREE.BatchedMesh(size, size * this.verts, size * this.indices, material);
    mesh.name = this.name;
    // (each leaf is culled by its own bounds; the batch's own sphere is not kept up as leaves come and go)
    mesh.frustumCulled = false;
    mesh.perObjectFrustumCulled = true;
    mesh.sortObjects = true;
    this.parent.add(mesh);
    const page: TerrainPage = {
      mesh,
      material,
      size,
      geo: new Int32Array(size).fill(-1),
      inst: new Int32Array(size).fill(-1),
      made: 0,
      free: [],
      slots: new Array<TerrainSlot | null>(size).fill(null),
      used: 0,
      keep,
    };
    this.pages.push(page);
    return page;
  }
}
