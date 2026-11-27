import * as THREE from 'three';

export const OUTLINE_PARTS_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('outlineparts') === '1';
type Stamp = { attribute: THREE.BufferAttribute; version: number; array: ArrayLike<number>; count: number };
type Census = { position: Stamp; ids: Stamp; index: Stamp | null; cursor: number; failed: boolean; boxes: Map<number, THREE.Box3> };
const stamp = (a: THREE.BufferAttribute): Stamp => ({ attribute: a, version: a.version, array: a.array, count: a.count });
const matches = (s: Stamp, a: THREE.BufferAttribute): boolean => s.attribute === a && s.version === a.version && s.array === a.array && s.count === a.count;
const ordinary = (a: unknown, size: number): a is THREE.BufferAttribute => a instanceof THREE.BufferAttribute && a.itemSize === size && !a.normalized && !(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute;
const smallId = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 4095;

/** Conservative bounds for the original interpolated aPartId discard shader.
 * A triangle is partitioned only when ALL three IDs are the same small integer.
 * Mixed IDs can interpolate to a target absent from their vertices: never filter
 * vertices individually. Unsupported/ambiguous inputs retain whole-mesh bounds. */
export class OutlinePartBounds {
  private readonly records = new WeakMap<THREE.BufferGeometry, Census>();
  scannedVertices = 0;
  fallback = false;
  empty = false;

  get(geometry: THREE.BufferGeometry, id: number, budget: number): THREE.Box3 | null {
    this.scannedVertices = 0; this.fallback = false; this.empty = false;
    const position = geometry.getAttribute('position'), ids = geometry.getAttribute('aPartId'), index = geometry.index;
    // Each outline proxy uses ONE material; Three ignores groups in that path.
    // Scan the entire index stream (a superset of drawRange), whose triangle
    // partition must start at the same alignment as the actual draw call.
    if (!smallId(id) || !ordinary(position, 3) || !(position.array instanceof Float32Array) || !ordinary(ids, 1) ||
      !(ids.array instanceof Float32Array) || ids.count !== position.count || !position.count ||
      !Number.isSafeInteger(geometry.drawRange.start) || geometry.drawRange.start < 0 || geometry.drawRange.start % 3 !== 0 ||
      (index && (!ordinary(index, 1) || !(index.array instanceof Uint16Array || index.array instanceof Uint32Array)))) {
      this.fallback = true; return null;
    }
    const count = index ? index.count : position.count;
    const restart = index?.array instanceof Uint16Array ? 65535 : 4294967295;
    if (count % 3 !== 0) { this.fallback = true; return null; }
    let record = this.records.get(geometry);
    if (!record || !matches(record.position, position) || !matches(record.ids, ids) ||
      (index ? !record.index || !matches(record.index, index) : record.index !== null)) {
      record = { position: stamp(position), ids: stamp(ids), index: index ? stamp(index) : null, cursor: 0, failed: false, boxes: new Map() };
      this.records.set(geometry, record);
    }
    if (record.failed) { this.fallback = true; return null; }
    const end = Math.min(count, record.cursor + Math.max(0, Math.floor(budget / 3)) * 3);
    for (; record.cursor < end; record.cursor += 3) {
      const at = record.cursor;
      const a = index ? index.getX(at) : at, b = index ? index.getX(at + 1) : at + 1, c = index ? index.getX(at + 2) : at + 2;
      this.scannedVertices += 3;
      if ((index && (a === restart || b === restart || c === restart)) || a >= position.count || b >= position.count || c >= position.count) { record.failed = true; break; }
      const tag = ids.getX(a);
      if (!smallId(tag) || ids.getX(b) !== tag || ids.getX(c) !== tag) { record.failed = true; break; }
      let box = record.boxes.get(tag);
      if (!box) { box = new THREE.Box3(); record.boxes.set(tag, box); }
      for (let corner = 0; corner < 3; corner++) {
        const vertex = corner === 0 ? a : corner === 1 ? b : c;
        const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { record.failed = true; break; }
        box.min.x = Math.min(box.min.x, x); box.min.y = Math.min(box.min.y, y); box.min.z = Math.min(box.min.z, z);
        box.max.x = Math.max(box.max.x, x); box.max.y = Math.max(box.max.y, y); box.max.z = Math.max(box.max.z, z);
      }
      if (record.failed) break;
    }
    if (record.failed) { record.boxes.clear(); this.fallback = true; return null; }
    // No partial bounds escape: every triangle must be validated first.
    if (record.cursor < count) return null;
    const box = record.boxes.get(id);
    // Only after the entire constant-ID census: absent ID proves this material
    // bucket's original mask is zero. Its draw remains unchanged; omit bounds.
    if (!box) this.empty = true;
    return box ?? null;
  }
}
