import * as THREE from 'three';
import type { ProgramDescriptor } from '../../render/nonmainPrograms';
import { floraMaterial } from '../flora/material';
import { crownAtlasMaterial } from './crownAtlasMaterial';
import { VARIANTS, floraKitOn } from './species';
import { variantMultiMaterial, VARIANT_MULTI_ENABLED } from './variantMultiDraw';

export interface CrownProgramReceipt {
  contracts:string[]; skipped:{owner:string;reason:string}[];
  unsupported:{owner:string;reason:string}[]; atlasLayers:number;
  observedProgram211OwnerConfirmed:false;
}
export interface CrownProgramPreparation {
  descriptors:ProgramDescriptor[];receipt:CrownProgramReceipt;dispose():void;
}

/** Detached compile-only objects. Retain owned materials until CrownView disposal. Never draw. */
export function streamedCrownPrograms(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera,target:THREE.WebGLRenderTarget,baseMaterial:THREE.ShaderMaterial):CrownProgramPreparation {
  const descriptors:ProgramDescriptor[]=[],ownedMaterials:THREE.Material[]=[],textures:THREE.Texture[]=[],meshes:THREE.InstancedMesh[]=[];
  const receipt:CrownProgramReceipt={contracts:[],skipped:[],unsupported:[],atlasLayers:VARIANTS,observedProgram211OwnerConfirmed:false};
  // Plane has the same key-affecting normal/uv/position attributes as crown and toolkit draws; no color/morph/skin.
  const geometry=new THREE.PlaneGeometry();
  for(const [name,size] of [['aCrown',4],['aPart',1],['aVar',1]] as const)geometry.setAttribute(name,new THREE.Float32BufferAttribute(new Float32Array(4*size),size));
  for(const [name,size] of [['aLook',4],['aTree',4],['aFade',3],['aPick',1]] as const)geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(size),size));
  const add=(owner:string,material:THREE.ShaderMaterial,batching=false)=>{
    const mesh=new THREE.InstancedMesh(geometry,material,1);mesh.name='loading:'+owner;mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;
    const drawCount=geometry.index?geometry.index.count:geometry.getAttribute('position').count;
    if(batching)Object.assign(mesh,{isBatchedMesh:true,_multiDrawStarts:new Int32Array(1),_multiDrawCounts:new Int32Array([drawCount]),_multiDrawCount:1,_colorsTexture:null,_matricesTexture:null,_indirectTexture:null});
    meshes.push(mesh);descriptors.push({owner,object:mesh,camera,scene,target});receipt.contracts.push(owner);
  };
  const addMulti=(owner:string,material:THREE.ShaderMaterial)=>{
    if(!VARIANT_MULTI_ENABLED){receipt.skipped.push({owner,reason:'variant multi opt-out'});return;}
    if(!renderer.extensions.has('WEBGL_multi_draw')){receipt.skipped.push({owner,reason:'WEBGL_multi_draw unavailable'});return;}
    const texture=new THREE.DataTexture(new Float32Array(28),7,1,THREE.RGBAFormat,THREE.FloatType);
    texture.minFilter=texture.magFilter=THREE.NearestFilter;texture.generateMipmaps=false;texture.colorSpace=THREE.NoColorSpace;texture.needsUpdate=true;
    const candidate=variantMultiMaterial(material,texture);
    if(!candidate){texture.dispose();receipt.unsupported.push({owner,reason:'actual variant source producer rejected'});return;}
    textures.push(texture);ownedMaterials.push(candidate);add(owner,candidate,true);
  };
  let disposed=false;
  const dispose=()=>{if(disposed)return;disposed=true;for(const mesh of meshes)mesh.dispose();geometry.dispose();for(const material of ownedMaterials)material.dispose();for(const texture of textures)texture.dispose();descriptors.length=0;};
  try{
    add('crown-instanced',baseMaterial);addMulti('crown-multi',baseMaterial);
    if(floraKitOn()){const flora=floraMaterial();add('flora-kit-instanced',flora);addMulti('flora-kit-multi',flora);}
    else receipt.skipped.push({owner:'flora-kit',reason:'toolkit disabled'});
    const atlas=crownAtlasMaterial(VARIANTS);ownedMaterials.push(atlas);add('crown-atlas-'+VARIANTS,atlas);
    return {descriptors,receipt,dispose};
  }catch(error){dispose();throw error;}
}
