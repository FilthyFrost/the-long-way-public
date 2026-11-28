/** CPU-only oracle. Run only after CPU source window opens. */
import fs from 'node:fs/promises';
import * as THREE from 'three';
import {transform} from 'esbuild';
export async function loadPreparedOracle(){
  const source=await fs.readFile(new URL('../../src/game/render/carMerge.ts',import.meta.url),'utf8');
  const begin=source.indexOf('function prepared('),end=source.indexOf('/** a mesh',begin);
  if(begin<0||end<begin)throw Error('prepared source markers changed');
  const text=source.slice(begin,end).replace('  if (MERGE_PREPARED_BOUNDS_ENABLED) deferPreparedBounds(src, g, m);','').replace('const g = MERGE_SELECTIVE_COPY_ENABLED ? cloneForPreparedMerge(src, !!paint) : src.clone();','const g = src.clone();').replaceAll('ownedFloat32Attribute(', 'new THREE.Float32BufferAttribute(');if(text.split('const g = src.clone();').length!==2)throw Error('prepared clone call changed');
  const keep=['position','normal','uv','color','aPaint','aWear','aPartId'];
  const ordinal=n=>{const a=n>65535?new Uint32Array(n):new Uint16Array(n);for(let i=0;i<n;i++)a[i]=i;return new THREE.BufferAttribute(a,1);};
  const originalJS=(await transform(text,{loader:'ts',target:'es2022'})).code;
  const candidateJS=(await transform(text.replace('const g = src.clone();','const g = cloneForPreparedMerge(src, !!paint);'),{loader:'ts',target:'es2022'})).code;
  let helperTS=await fs.readFile(new URL('../../src/game/render/mergeSelectiveCopy.ts',import.meta.url),'utf8');
  helperTS=helperTS.slice(helperTS.indexOf(String.fromCharCode(10))+1).replaceAll('export ','');
  const helperJS=(await transform(helperTS,{loader:'ts',target:'es2022'})).code;
  const clone=new Function('THREE',helperJS+';return cloneForPreparedMerge;')(THREE);
  const directJS=(await transform(text.replaceAll('new THREE.Float32BufferAttribute(', 'ownedFloat32Attribute('),{loader:'ts',target:'es2022'})).code;
  const direct=new Function('THREE','KEEP','ordinal','ownedFloat32Attribute',directJS+';return prepared;')(THREE,keep,ordinal,(array,size)=>new THREE.Float32BufferAttribute(array.buffer,size));
  return{original:new Function('THREE','KEEP','ordinal',originalJS+';return prepared;')(THREE,keep,ordinal),candidate:new Function('THREE','KEEP','ordinal','cloneForPreparedMerge',candidateJS+';return prepared;')(THREE,keep,ordinal,clone),direct,clone};
}
export function geometrySnapshot(g){
  const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('hex');
  return{attributes:Object.fromEntries(Object.entries(g.attributes).map(([name,a])=>[name,{type:a.array.constructor.name,itemSize:a.itemSize,normalized:a.normalized,usage:a.usage,version:a.version,bytes:bytes(a.array)}])),index:g.index?{type:g.index.array.constructor.name,bytes:bytes(g.index.array)}:null,drawRange:{...g.drawRange},groups:g.groups.map(x=>({...x})),morphs:Object.keys(g.morphAttributes),morphTargetsRelative:g.morphTargetsRelative,name:g.name,bounds:{box:g.boundingBox?[...g.boundingBox.min.toArray(),...g.boundingBox.max.toArray()]:null,sphere:g.boundingSphere?[...g.boundingSphere.center.toArray(),g.boundingSphere.radius]:null},userData:{...g.userData},transformed:g._transformed};
}

