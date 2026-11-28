import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {loadDeferOracle} from './deferPreparedBounds-oracle.mjs';
import {geometrySnapshot} from './mergeSelectiveCopy-oracle.mjs';
const {direct:original,combined:candidate,defer}=await loadDeferOracle();
globalThis.ProgressEvent??=class ProgressEvent{constructor(type,p){this.type=type;Object.assign(this,p);}};
const report={cpuOnly:true,diagnosticOnly:true,comparison:'directbuffers versus directbuffers+deferpreparedbounds',iterations:16,models:[]};
for(const frame of ['sedan','pickup','rv']){
  const path='public/models/modcar/frames/'+frame+'.glb',bytes=await fs.readFile(path),gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');gltf.scene.updateMatrixWorld(true);
  const meshes=[];gltf.scene.traverse(o=>{if(o.isMesh&&!Array.isArray(o.material))meshes.push(o);});meshes.sort((a,b)=>b.geometry.attributes.position.count-a.geometry.attributes.position.count);const rows=[];
  for(const mesh of meshes.slice(0,12)){const source=mesh.geometry;source.computeBoundingBox();source.computeBoundingSphere();const paint=mesh.material.name.toLowerCase().startsWith('paint')?new THREE.Color(.2,.4,.6):null,w=new THREE.Vector4(.1,.2,.3,.4),m=mesh.matrixWorld;
    const run=fn=>{const g=fn(source,m,paint,w,7);g.computeBoundingBox();const partBox=[...g.boundingBox.min.toArray(),...g.boundingBox.max.toArray()];g.computeBoundingSphere();g.computeBoundingBox();return{g,partBox};};
    const before=geometrySnapshot(source),a=run(original),b=run(candidate);assert.deepEqual(b.partBox,a.partBox);assert.deepEqual(geometrySnapshot(b.g),geometrySnapshot(a.g));assert.deepEqual(geometrySnapshot(source),before);a.g.dispose();b.g.dispose();
    const probe=source.clone(),eligible=defer(source,probe,m);probe.dispose();
    for(let i=0;i<6;i++){run(original).g.dispose();run(candidate).g.dispose();}
    const controls=[],candidates=[];for(let k=0;k<7;k++){for(const[fn,times]of(k%2?[[candidate,candidates],[original,controls]]:[[original,controls],[candidate,candidates]])){const at=performance.now();for(let j=0;j<report.iterations;j++)run(fn).g.dispose();times.push(performance.now()-at);}}
    rows.push({name:mesh.name,vertices:source.attributes.position.count,eligible,byteExact:true,controls,candidates});
  }report.models.push({frame,rows});
}console.log(JSON.stringify(report,null,2));
