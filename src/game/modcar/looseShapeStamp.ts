import * as THREE from 'three';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
interface AttributeStamp {
  attribute: Attribute;
  array: ArrayLike<number>;
  values: Float64Array;
  count: number;
  itemSize: number;
  normalized: boolean;
  offset: number;
  stride: number;
}
interface MeshStamp {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  position: AttributeStamp | null;
  index: AttributeStamp | null;
  bounds: THREE.Box3 | null;
}

function sameAttribute(stamp: AttributeStamp | null, attribute: Attribute | undefined | null): boolean {
  if (!stamp || !attribute) return !stamp && !attribute;
  const interleaved = attribute instanceof THREE.InterleavedBufferAttribute;
  if (stamp.attribute !== attribute || stamp.array !== attribute.array ||
      stamp.count !== attribute.count || stamp.itemSize !== attribute.itemSize ||
      stamp.normalized !== attribute.normalized ||
      stamp.offset !== (interleaved ? attribute.offset : 0) ||
      stamp.stride !== (interleaved ? attribute.data.stride : attribute.itemSize) ||
      stamp.values.length !== attribute.array.length) return false;
  // Raw array mutations can occur before needsUpdate. Check all source values;
  // no hash collisions, tolerance, frame-age assumption or version-only shortcut.
  const array = attribute.array, values = stamp.values;
  for (let i = 0; i < values.length; i++) if (!Object.is(array[i], values[i])) return false;
  return true;
}

function snapshotAttribute(attribute: Attribute | undefined | null): AttributeStamp | null {
  if (!attribute) return null;
  const interleaved = attribute instanceof THREE.InterleavedBufferAttribute;
  return { attribute, array: attribute.array, values: Float64Array.from(attribute.array),
    count: attribute.count, itemSize: attribute.itemSize, normalized: attribute.normalized,
    offset: interleaved ? attribute.offset : 0,
    stride: interleaved ? attribute.data.stride : attribute.itemSize };
}

/** Exact inputs of LooseThings.hitBoxOf, retained only during the fresh landing window. */
export class LooseShapeStamp {
  readonly stats = { checks: 0, changed: 0, reused: 0 };
  private readonly roots = new WeakMap<THREE.Object3D, MeshStamp[]>();
  private readonly inverse = new THREE.Matrix4();
  private readonly relative = new THREE.Matrix4();

  forget(root: THREE.Object3D): void { this.roots.delete(root); }

  changed(root: THREE.Object3D): boolean {
    this.stats.checks++;
    let records = this.roots.get(root);
    let changed = !records;
    if (!records) this.roots.set(root, records = []);
    root.updateMatrixWorld(true);
    this.inverse.copy(root.matrixWorld).invert();
    let at = 0;
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || object === root) return;
      const geometry = mesh.geometry;
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex();
      // Match the old bounding-box fallback and establish its value before stamping.
      if ((!position || position.count > 40000) && !geometry.boundingBox) geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      this.relative.multiplyMatrices(this.inverse, mesh.matrixWorld);
      const previous = records![at];
      if (!previous || previous.mesh !== mesh || previous.geometry !== geometry ||
          !previous.matrix.equals(this.relative) ||
          !sameAttribute(previous.position, position) || !sameAttribute(previous.index, index) ||
          (bounds ? !previous.bounds?.equals(bounds) : previous.bounds !== null)) {
        changed = true;
        records![at] = { mesh, geometry, matrix: this.relative.clone(),
          position: snapshotAttribute(position), index: snapshotAttribute(index),
          bounds: bounds?.clone() ?? null };
      }
      at++;
    });
    if (records.length !== at) { changed = true; records.length = at; }
    if (changed) this.stats.changed++; else this.stats.reused++;
    return changed;
  }
}
