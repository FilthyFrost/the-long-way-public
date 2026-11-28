import * as THREE from 'three';

/** Same two bounds as r187's computeBoundingSphere(); computeBoundingBox().
 * Internal freshly merged geometry only; source attributes are never changed.
 * A shared extrema pass replaces the sphere's private box plus the second box. */
export function computeMergedBounds(g: THREE.BufferGeometry): boolean {
  const p = g.getAttribute('position');
  if (THREE.REVISION !== '187' || Object.getPrototypeOf(g) !== THREE.BufferGeometry.prototype ||
      g.computeBoundingBox !== THREE.BufferGeometry.prototype.computeBoundingBox ||
      g.computeBoundingSphere !== THREE.BufferGeometry.prototype.computeBoundingSphere ||
      Object.keys(g.morphAttributes).length || !(p instanceof THREE.BufferAttribute) ||
      (Object.getPrototypeOf(p) !== THREE.BufferAttribute.prototype && Object.getPrototypeOf(p) !== THREE.Float32BufferAttribute.prototype) ||
      p.itemSize !== 3 || p.normalized || !(p.array instanceof Float32Array) ||
      p.getX !== THREE.BufferAttribute.prototype.getX || p.getY !== THREE.BufferAttribute.prototype.getY ||
      p.getZ !== THREE.BufferAttribute.prototype.getZ || p.count * 3 !== p.array.length ||
      (g.boundingBox !== null && Object.getPrototypeOf(g.boundingBox) !== THREE.Box3.prototype) ||
      (g.boundingSphere !== null && Object.getPrototypeOf(g.boundingSphere) !== THREE.Sphere.prototype)) {
    g.computeBoundingSphere(); g.computeBoundingBox(); return false;
  }
  const a = p.array;
  let lx = Infinity, ly = Infinity, lz = Infinity;
  let hx = -Infinity, hy = -Infinity, hz = -Infinity;
  for (let i = 0; i < a.length; i += 3) {
    lx = Math.min(lx, a[i]); ly = Math.min(ly, a[i + 1]); lz = Math.min(lz, a[i + 2]);
    hx = Math.max(hx, a[i]); hy = Math.max(hy, a[i + 1]); hz = Math.max(hz, a[i + 2]);
  }
  // Preserve native diagnostics and unusual nonfinite handling. Empty is valid.
  if (a.length && ![lx, ly, lz, hx, hy, hz].every(Number.isFinite)) {
    g.computeBoundingSphere(); g.computeBoundingBox(); return false;
  }
  const box = g.boundingBox ?? (g.boundingBox = new THREE.Box3());
  box.min.set(lx, ly, lz); box.max.set(hx, hy, hz);
  const sphere = g.boundingSphere ?? (g.boundingSphere = new THREE.Sphere());
  box.getCenter(sphere.center);
  const center = sphere.center;
  let radiusSq = 0;
  for (let i = 0; i < a.length; i += 3) {
    const dx = center.x - a[i], dy = center.y - a[i + 1], dz = center.z - a[i + 2];
    radiusSq = Math.max(radiusSq, dx * dx + dy * dy + dz * dz);
  }
  sphere.radius = Math.sqrt(radiusSq);
  return true;
}
