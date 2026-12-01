import * as THREE from 'three';
import { OutlinePartBounds, OUTLINE_PARTS_ENABLED } from './outlinePartBounds';

export const OUTLINE_BOUNDS_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('outlinebounds') !== '0';

/** Rectangle enclosing every possible original silhouette sample.
 * It never changes outline geometry, target size, samples, clear, or draw order. */
export class OutlineBounds {
  readonly rect = new THREE.Vector4(0, 0, 1, 1);
  private readonly modelView = new THREE.Matrix4();
  private readonly lo = new Float64Array(4);
  private readonly hi = new Float64Array(4);
  private readonly outLo = new Float64Array(4);
  private readonly outHi = new Float64Array(4);
  private readonly float = new Float32Array(1);
  private readonly bits = new Uint32Array(this.float.buffer);
  private readonly boxes = new WeakMap<THREE.BufferGeometry, { attribute: THREE.BufferAttribute; version: number; array: ArrayLike<number>; count: number; box: THREE.Box3; scanned: number; valid: boolean }>();
  /** A large first-aim mesh must not introduce an unbounded position scan. */
  private scanBudget = 0;
  readonly stats = { frames: 0, bounded: 0, fallbacks: 0, scannedVertices: 0, area: 1 };
  private camera!: THREE.PerspectiveCamera;
  private width = 1; private height = 1;
  private fallback = false; private count = 0;
  private left = Infinity; private bottom = Infinity; private right = -Infinity; private top = -Infinity;

  constructor(private readonly parts: OutlinePartBounds | null = OUTLINE_PARTS_ENABLED ? new OutlinePartBounds() : null) {}

  begin(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    this.camera = camera; this.width = width; this.height = height;
    this.fallback = !(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0);
    this.count = 0; this.left = this.bottom = Infinity; this.right = this.top = -Infinity;
    this.scanBudget = 2048;
    this.rect.set(0, 0, 1, 1);
  }

  private bounds(geometry: THREE.BufferGeometry): THREE.Box3 | null {
    const position = geometry.getAttribute('position');
    // Proxy shaders draw plain positions. Unknown/normalized/integer/instanced
    // attribute layouts use the original full-screen path without assumptions.
    if (!(position instanceof THREE.BufferAttribute) || position.itemSize !== 3 || position.normalized ||
      !(position.array instanceof Float32Array) || (position as THREE.InstancedBufferAttribute).isInstancedBufferAttribute || position.count === 0) return null;
    let record = this.boxes.get(geometry);
    if (!record || record.attribute !== position || record.version !== position.version || record.array !== position.array || record.count !== position.count) {
      record = { attribute: position, version: position.version, array: position.array, count: position.count, box: new THREE.Box3(), scanned: 0, valid: true };
      this.boxes.set(geometry, record);
    }
    if (!record.valid) return null;
    const box = record.box, end = Math.min(position.count, record.scanned + this.scanBudget);
    for (let i = record.scanned; i < end; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      this.scanBudget--; this.stats.scannedVertices++; record.scanned = i + 1;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { record.valid = false; break; }
      box.min.x = Math.min(box.min.x, x); box.min.y = Math.min(box.min.y, y); box.min.z = Math.min(box.min.z, z);
      box.max.x = Math.max(box.max.x, x); box.max.y = Math.max(box.max.y, y); box.max.z = Math.max(box.max.z, z);
    }
    return record.valid && record.scanned === position.count ? box : null;
  }

  private transform(matrix: THREE.Matrix4): boolean {
    // Each uploaded matrix component is binary32. Bound all four multiply-adds
    // for arbitrary finite position within the interval. gamma16 exceeds seven
    // rounded scalar operations, and covers either FMA or non-FMA evaluation.
    const unit = 2 ** -23, gamma = (16 * unit) / (1 - 16 * unit), underflow = 32 * 2 ** -126;
    const e = matrix.elements;
    for (let row = 0; row < 4; row++) {
      let low = 0, high = 0, magnitude = 0;
      for (let column = 0; column < 4; column++) {
        const a = Math.fround(e[column * 4 + row]);
        if (!Number.isFinite(a)) return false;
        const x = a * this.lo[column], y = a * this.hi[column];
        low += Math.min(x, y); high += Math.max(x, y); magnitude += Math.max(Math.abs(x), Math.abs(y));
      }
      const error = magnitude * gamma + underflow;
      this.outLo[row] = low - error; this.outHi[row] = high + error;
      if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(error) || Math.max(Math.abs(low), Math.abs(high)) > 3.4028234663852886e38) return false;
    }
    this.lo.set(this.outLo); this.hi.set(this.outHi); return true;
  }

  include(geometry: THREE.BufferGeometry, matrixWorld: THREE.Matrix4, partId?: number): void {
    if (this.fallback) return;
    let box: THREE.Box3 | null;
    if (partId !== undefined && this.parts) {
      box = this.parts.get(geometry, partId, this.scanBudget);
      this.scanBudget -= this.parts.scannedVertices; this.stats.scannedVertices += this.parts.scannedVertices;
      if (this.parts.empty) return;
      if (this.parts.fallback) box = this.bounds(geometry);
    } else box = this.bounds(geometry);
    if (!box) { this.fallback = true; return; }
    this.lo[0] = box.min.x; this.lo[1] = box.min.y; this.lo[2] = box.min.z; this.lo[3] = 1;
    this.hi[0] = box.max.x; this.hi[1] = box.max.y; this.hi[2] = box.max.z; this.hi[3] = 1;
    // This is exactly Three's modelViewMatrix construction; do not precombine
    // projection, since the GPU performs the two matrix operations separately.
    this.modelView.multiplyMatrices(this.camera.matrixWorldInverse, matrixWorld);
    if (!this.transform(this.modelView) || this.hi[2] >= -this.camera.near || !this.transform(this.camera.projectionMatrix) || this.lo[3] <= 0) { this.fallback = true; return; }
    const minW = this.lo[3], maxW = this.hi[3];
    for (let axis = 0; axis < 2; axis++) {
      const a = this.lo[axis] / minW, b = this.lo[axis] / maxW, c = this.hi[axis] / minW, d = this.hi[axis] / maxW;
      const low = Math.min(a, b, c, d) * .5 + .5, high = Math.max(a, b, c, d) * .5 + .5;
      if (!Number.isFinite(low) || !Number.isFinite(high)) { this.fallback = true; return; }
      if (axis === 0) { this.left = Math.min(this.left, low); this.right = Math.max(this.right, high); }
      else { this.bottom = Math.min(this.bottom, low); this.top = Math.max(this.top, high); }
    }
    this.count++;
  }

  private outward(value: number, up: boolean): number {
    this.float[0] = value; const rounded = this.float[0];
    if ((up && rounded >= value) || (!up && rounded <= value)) return rounded;
    if (rounded === 0) { this.bits[0] = up ? 1 : 0x80000001; return this.float[0]; }
    this.bits[0] += (rounded > 0) === up ? 1 : -1; return this.float[0];
  }

  finish(): THREE.Vector4 {
    this.stats.frames++;
    if (this.fallback || !this.count) { this.stats.fallbacks++; this.stats.area = 1; return this.rect.set(0, 0, 1, 1); }
    // Original mask is LINEAR with no mipmaps. Expand by the ORIGINAL outer
    // sample radius plus 3 physical pixels (bilinear footprint, raster and UV
    // interpolation rounding), then round the uploaded endpoints outwards.
    const radius = 4.6 * Math.max(.5, this.height / 1080) + 3;
    const x0 = Math.max(0, Math.floor(this.left * this.width - radius) / this.width);
    const y0 = Math.max(0, Math.floor(this.bottom * this.height - radius) / this.height);
    const x1 = Math.min(1, Math.ceil(this.right * this.width + radius) / this.width);
    const y1 = Math.min(1, Math.ceil(this.top * this.height + radius) / this.height);
    if (x0 >= x1 || y0 >= y1) { this.stats.fallbacks++; this.stats.area = 1; return this.rect.set(0, 0, 1, 1); }
    this.rect.set(this.outward(x0, false), this.outward(y0, false), this.outward(x1, true), this.outward(y1, true));
    this.stats.area = (this.rect.z - this.rect.x) * (this.rect.w - this.rect.y); this.stats.bounded++;
    return this.rect;
  }
}
