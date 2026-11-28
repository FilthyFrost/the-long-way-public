import * as THREE from 'three';

/** Internal prepared() clone only. collect/meshOf still compute exact native
 * final bounds from transformed positions. Never approximates transformed AABBs. */
export function deferPreparedBounds(source: THREE.BufferGeometry, clone: THREE.BufferGeometry, matrix: THREE.Matrix4): boolean {
  if (THREE.REVISION !== '187' || Object.getPrototypeOf(source) !== THREE.BufferGeometry.prototype ||
      source.clone !== THREE.BufferGeometry.prototype.clone || source.copy !== THREE.BufferGeometry.prototype.copy ||
      Object.getPrototypeOf(clone) !== THREE.BufferGeometry.prototype ||
      clone.applyMatrix4 !== THREE.BufferGeometry.prototype.applyMatrix4 ||
      clone.computeBoundingBox !== THREE.BufferGeometry.prototype.computeBoundingBox ||
      clone.computeBoundingSphere !== THREE.BufferGeometry.prototype.computeBoundingSphere ||
      Object.keys(source.morphAttributes).length || Object.keys(clone.morphAttributes).length ||
      (clone.boundingBox === null && clone.boundingSphere === null)) return false;
  for (const a of Object.values(clone.attributes)) {
    if (!(a instanceof THREE.BufferAttribute) ||
        a.getX !== THREE.BufferAttribute.prototype.getX || a.getY !== THREE.BufferAttribute.prototype.getY ||
        a.getZ !== THREE.BufferAttribute.prototype.getZ || a.getW !== THREE.BufferAttribute.prototype.getW ||
        a.setXYZ !== THREE.BufferAttribute.prototype.setXYZ || a.applyMatrix4 !== THREE.BufferAttribute.prototype.applyMatrix4 ||
        a.applyNormalMatrix !== THREE.BufferAttribute.prototype.applyNormalMatrix || a.transformDirection !== THREE.BufferAttribute.prototype.transformDirection) return false;
  }
  const p = clone.getAttribute('position');
  if (!(p instanceof THREE.BufferAttribute) ||
      (Object.getPrototypeOf(p) !== THREE.BufferAttribute.prototype && Object.getPrototypeOf(p) !== THREE.Float32BufferAttribute.prototype) ||
      p.itemSize !== 3 || p.normalized || !(p.array instanceof Float32Array) ||
      p.count * 3 !== p.array.length || p.applyMatrix4 !== THREE.BufferAttribute.prototype.applyMatrix4 ||
      p.getX !== THREE.BufferAttribute.prototype.getX || p.getY !== THREE.BufferAttribute.prototype.getY || p.getZ !== THREE.BufferAttribute.prototype.getZ ||
      p.setXYZ !== THREE.BufferAttribute.prototype.setXYZ || p.array.buffer === source.getAttribute('position')?.array.buffer) return false;
  const e = matrix.elements;
  // Finite affine bounds guarantee transformed Float32 positions remain finite.
  // Nonfinite/overflow/custom cases retain original native diagnostic behavior.
  if (Object.getPrototypeOf(matrix) !== THREE.Matrix4.prototype || e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1 ||
      !e.every(v => Number.isFinite(v) && Math.abs(v) <= 1e6)) return false;
  for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i]) || Math.abs(p.array[i]) > 1e30) return false;
  if ((clone.boundingBox !== null && Object.getPrototypeOf(clone.boundingBox) !== THREE.Box3.prototype) ||
      (clone.boundingSphere !== null && Object.getPrototypeOf(clone.boundingSphere) !== THREE.Sphere.prototype)) return false;
  clone.boundingBox = null; clone.boundingSphere = null;
  return true;
}
