import * as THREE from 'three';
export const MERGE_SELECTIVE_COPY_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('mergeselectivecopy')==='1';
const ATTR_CLASSES=new Set([THREE.BufferAttribute,THREE.Float32BufferAttribute,THREE.Int8BufferAttribute,THREE.Uint8BufferAttribute,THREE.Uint8ClampedBufferAttribute,THREE.Int16BufferAttribute,THREE.Uint16BufferAttribute,THREE.Int32BufferAttribute,THREE.Uint32BufferAttribute]);
const METHODS=['clone','getX','getY','getZ','getW','setX','setY','setZ','setW','setXYZ','applyMatrix4','applyNormalMatrix','transformDirection'] as const;
function canonicalAttribute(a:THREE.BufferAttribute|THREE.InterleavedBufferAttribute):a is THREE.BufferAttribute {
  if(!(a instanceof THREE.BufferAttribute)||!ATTR_CLASSES.has(a.constructor as typeof THREE.BufferAttribute))return false;
  return METHODS.every(k=>(a as unknown as Record<string,unknown>)[k]===(THREE.BufferAttribute.prototype as unknown as Record<string,unknown>)[k]);
}
/** Exact dependency copy for carMerge.prepared. Result is internal to preparation
 * and must not be published until its source color view has been replaced. */
export function cloneForPreparedMerge(source:THREE.BufferGeometry,paint:boolean):THREE.BufferGeometry {
  if(THREE.REVISION!=='187'||Object.getPrototypeOf(source)!==THREE.BufferGeometry.prototype
    ||source.clone!==THREE.BufferGeometry.prototype.clone||source.copy!==THREE.BufferGeometry.prototype.copy
    ||source.applyMatrix4!==THREE.BufferGeometry.prototype.applyMatrix4||Object.keys(source.morphAttributes).length
    ||Object.values(source.attributes).some(a=>!canonicalAttribute(a))||(source.index&&!canonicalAttribute(source.index)))return source.clone();
  const out=new THREE.BufferGeometry();out.name=source.name;
  if(source.index)out.setIndex(source.index.clone());
  // Preserve surviving property insertion order as well as every attribute byte.
  // Wear/id always get overwritten; aPaint is retained only for nonpaint parts.
  for(const[name,a]of Object.entries(source.attributes)){
    if(name==='color'||name==='aWear'||name==='aPartId'||(name==='aPaint'&&paint))out.setAttribute(name,a);
    else if(name==='position'||name==='normal'||name==='uv'||(name==='aPaint'&&!paint))out.setAttribute(name,a.clone());
  }
  out.morphTargetsRelative=source.morphTargetsRelative;
  out.boundingBox=source.boundingBox?.clone()??null;out.boundingSphere=source.boundingSphere?.clone()??null;
  out.setDrawRange(source.drawRange.start,source.drawRange.count);
  // Three r187 copy shares userData; preserve the existing crustGroups deletion
  // semantics rather than silently fixing unrelated source ownership here.
  out.userData=source.userData;
  (out as unknown as {_transformed:boolean})._transformed=(source as unknown as {_transformed:boolean})._transformed;
  return out;
}
