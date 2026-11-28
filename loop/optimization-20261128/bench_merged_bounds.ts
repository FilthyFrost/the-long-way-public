import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {readFile,writeFile} from 'node:fs/promises';
import {computeMergedBounds} from '../../src/game/render/mergedBounds';
import {MergedCar} from '../../src/game/render/carMerge';
Object.assign(globalThis,{ProgressEvent:class {constructor(public type:string){}}});
const report:{cpuOnly:boolean;rows:unknown[]}={cpuOnly:true,rows:[]};
for(const name of ['sedan','pickup','rv']){
  const bytes=await readFile(`public/models/modcar/frames/${name}.glb`);
  const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const frame=new THREE.Group();frame.add(gltf.scene);
  const merged=new MergedCar(frame,[{id:1,object:gltf.scene,look:{paint:0x9e2f22}}]);
  const geometries=merged.group.children.map(o=>(o as THREE.Mesh).geometry);
  const original=()=>{for(const g of geometries){g.computeBoundingSphere();g.computeBoundingBox();}};
  const candidate=()=>{for(const g of geometries)computeMergedBounds(g);};
  for(let i=0;i<10;i++){original();candidate();}
  const times:{original:number[];candidate:number[]}={original:[],candidate:[]};
  for(let round=0;round<7;round++){
    const order=round%2?['original','candidate']as const:['candidate','original']as const;
    for(const key of order){const start=performance.now();for(let i=0;i<16;i++)(key==='original'?original:candidate)();times[key].push((performance.now()-start)/16);}
  }
  report.rows.push({name,geometryCount:geometries.length,vertices:geometries.reduce((n,g)=>n+g.attributes.position.count,0),perCarMs:times});merged.dispose();
}
await writeFile('loop/optimization-20261128/round27-merged-bounds-cpu.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
