// STAGE ONLY; run after GPU END before implementing any consecutive-run path.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { WebGLBindingStates } from 'three/src/renderers/webgl/WebGLBindingStates.js';
import { WebGLIndexedBufferRenderer } from 'three/src/renderers/webgl/WebGLIndexedBufferRenderer.js';

it('current Three binds offset matrix and pick views to the original uploaded attribute buffers',()=>{
  const pointers:{location:number;size:number;stride:number;offset:number;buffer:unknown}[]=[];
  let bound:unknown=null;const matrixBuffer={},pickBuffer={};
  const gl={MAX_VERTEX_ATTRIBS:34921,ARRAY_BUFFER:34962,FLOAT:5126,INT:5124,UNSIGNED_INT:5125,
    getParameter:()=>16,createVertexArray:()=>({}),bindVertexArray:()=>{},enableVertexAttribArray:()=>{},disableVertexAttribArray:()=>{},vertexAttribDivisor:()=>{},
    bindBuffer:(_kind:number,buffer:unknown)=>{bound=buffer;},
    vertexAttribPointer:(location:number,size:number,_type:number,_normalized:boolean,stride:number,offset:number)=>{pointers.push({location,size,stride,offset,buffer:bound});}};
  const matrix=new THREE.InstancedBufferAttribute(new Float32Array(16*10),16),pick=new THREE.InstancedBufferAttribute(new Float32Array(10),1);
  const attributes={get:(a:unknown)=>{const source=(a as {data?:unknown}).data??a;return{buffer:source===matrix?matrixBuffer:pickBuffer,type:5126,bytesPerElement:4};},update:()=>{throw Error('No fresh upload belongs in the run binding');}};
  const state=new WebGLBindingStates(gl as never,attributes as never);
  const geometry=new THREE.BufferGeometry(),object=new THREE.InstancedMesh(geometry,new THREE.ShaderMaterial(),0);object.instanceMatrix=matrix;
  const view=(a:THREE.InstancedBufferAttribute,offset:number)=>new THREE.InterleavedBufferAttribute(a as unknown as THREE.InterleavedBuffer,a.itemSize,offset);
  geometry.setAttribute('instanceMatrix',view(matrix,3*16));geometry.setAttribute('aPick',view(pick,3));
  const program={id:1,getAttributes:()=>({instanceMatrix:{location:0,locationSize:4},aPick:{location:4,locationSize:1}})};
  state.setup(object,object.material as THREE.Material,program as never,geometry,null as never);
  expect(pointers.map(p=>[p.location,p.size,p.stride,p.offset])).toEqual([[0,4,64,192],[1,4,64,208],[2,4,64,224],[3,4,64,240],[4,1,4,12]]);
  expect(pointers.slice(0,4).every(p=>p.buffer===matrixBuffer)).toBe(true);expect(pointers[4].buffer).toBe(pickBuffer);
  // Restoration replaces view identities with original attributes; actual engine rebinds offset zero.
  pointers.length=0;geometry.deleteAttribute('instanceMatrix');geometry.setAttribute('aPick',pick);
  state.setup(object,object.material as THREE.Material,program as never,geometry,null as never);
  expect(pointers.map(p=>p.offset)).toEqual([0,16,32,48,0]);
});

it('zero-instance indexed submission performs no native draw or info update',()=>{
  const gl={drawElementsInstanced:()=>{throw Error('Unexpected native draw');}};
  const info={update:()=>{throw Error('Unexpected info increment');}};
  const draw=new WebGLIndexedBufferRenderer(gl as never,{} as never,info as never);
  draw.renderInstances(0,100,0);
});
