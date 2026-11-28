import * as THREE from 'three';
import type { ProgramDescriptor } from './nonmainPrograms';

export interface ShadowCompilePass {owner:string;layer:number;material:THREE.Material;camera:THREE.Camera;target:THREE.WebGLRenderTarget}
export interface ShadowProxyReceipt {objects:number;ordinary:number;instanced:number;skinned:number;unsupported:{owner:string;object:string;reason:string}[]}
export interface ShadowProgramDescriptors {descriptors:ProgramDescriptor[];receipt:ShadowProxyReceipt;release():void}

/** Compile-only typed proxies borrow original geometry/material data; they are never rendered. */
export function shadowProgramDescriptors(scene:THREE.Scene, passes:readonly ShadowCompilePass[]):ShadowProgramDescriptors {
  const receipt:ShadowProxyReceipt={objects:0,ordinary:0,instanced:0,skinned:0,unsupported:[]};
  const descriptors:ProgramDescriptor[]=[];
  for(const pass of passes){
    const group=new THREE.Group();group.name='loading:'+pass.owner;
    const unsupported=(source:THREE.Object3D,reason:string)=>receipt.unsupported.push({owner:pass.owner,object:source.name||source.type,reason});
    scene.traverseVisible(source=>{
      if((source.layers.mask&(1<<pass.layer))===0)return;
      const mesh=source as THREE.Mesh;
      if(!mesh.isMesh)return;
      if((mesh as THREE.BatchedMesh).isBatchedMesh){unsupported(source,'batched contract not prepared');return;}
      if(!(mesh.geometry instanceof THREE.BufferGeometry)){unsupported(source,'unknown geometry');return;}
      const sourceMaterials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
      if(!sourceMaterials.some(m=>m?.visible))return;
      // Actual renderObjects honors allowOverride individually. Never claim those draw contracts covered.
      if(sourceMaterials.some(m=>m?.visible&&!m.allowOverride)){unsupported(source,'material rejects shadow override');return;}
      let proxy:THREE.Mesh;
      if(Object.getPrototypeOf(source)===THREE.InstancedMesh.prototype){
        const original=source as THREE.InstancedMesh;
        const instanced=new THREE.InstancedMesh(original.geometry,pass.material,0);
        instanced.instanceMatrix=original.instanceMatrix;instanced.instanceColor=original.instanceColor;
        instanced.morphTexture=original.morphTexture;instanced.count=original.count;
        proxy=instanced;receipt.instanced++;
      }else if(Object.getPrototypeOf(source)===THREE.SkinnedMesh.prototype){
        const original=source as THREE.SkinnedMesh;
        const skinned=new THREE.SkinnedMesh(original.geometry,pass.material);
        skinned.skeleton=original.skeleton;skinned.bindMode=original.bindMode;
        skinned.bindMatrix.copy(original.bindMatrix);skinned.bindMatrixInverse.copy(original.bindMatrixInverse);
        proxy=skinned;receipt.skinned++;
      }else if(Object.getPrototypeOf(source)===THREE.Mesh.prototype){
        proxy=new THREE.Mesh(mesh.geometry,pass.material);receipt.ordinary++;
      }else{unsupported(source,'unknown mesh subclass');return;}
      proxy.name=source.name;proxy.frustumCulled=false;proxy.matrixAutoUpdate=false;
      proxy.matrix.copy(source.matrixWorld);proxy.matrixWorld.copy(source.matrixWorld);
      proxy.layers.mask=source.layers.mask;
      if(mesh.morphTargetInfluences)proxy.morphTargetInfluences=mesh.morphTargetInfluences.slice();
      if(mesh.morphTargetDictionary)proxy.morphTargetDictionary={...mesh.morphTargetDictionary};
      group.add(proxy);receipt.objects++;
    });
    if(group.children.length)descriptors.push({owner:pass.owner,object:group,camera:pass.camera,scene,target:pass.target});
  }
  return{descriptors,receipt,release(){for(const descriptor of descriptors)descriptor.object.clear();}};
}
