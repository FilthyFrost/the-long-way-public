import * as THREE from 'three';
import { crownMaterial } from '../../render/crownMaterial';
import { vec3s } from '../../render/uniformArrays';

/** Shared with CrownView.install; declarations and define order are the original producer's. */
export function crownAtlasMaterial(variants:number):THREE.ShaderMaterial {
  if(!Number.isSafeInteger(variants)||variants<1)throw Error('Invalid crown atlas layer count');
  const material=crownMaterial();
  material.defines.CROWN_ATLAS=1;
  material.defines.ATLAS_LAYERS=variants;
  material.uniforms.tNormalAtlas={value:null};
  material.uniforms.tPaintAtlas={value:null};
  material.uniforms.uCards={value:vec3s(variants)};
  material.uniforms.uAtlasRows={value:1};
  return material;
}
