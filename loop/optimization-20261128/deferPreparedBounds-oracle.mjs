import fs from 'node:fs/promises';
import * as THREE from 'three';
import {transform} from 'esbuild';
export async function loadDeferOracle(){
  const source=await fs.readFile(new URL('../../src/game/render/carMerge.ts',import.meta.url),'utf8');
  const begin=source.indexOf('function prepared('),end=source.indexOf('/** a mesh',begin);
  let body=source.slice(begin,end).replace('const g = MERGE_SELECTIVE_COPY_ENABLED ? cloneForPreparedMerge(src, !!paint) : src.clone();','const g = src.clone();');
  body=body.replace('  if (MERGE_PREPARED_BOUNDS_ENABLED) deferPreparedBounds(src, g, m);','');
  if(!body.includes('const g = src.clone();'))throw Error('prepared marker changed');
  const helper=(await fs.readFile(new URL('../../src/game/render/deferPreparedBounds.ts',import.meta.url),'utf8')).split(String.fromCharCode(10)).filter(l=>!l.startsWith('import ')).join(String.fromCharCode(10)).replaceAll('export ','');
  const helperJS=(await transform(helper,{loader:'ts',target:'es2022'})).code;
  const defer=new Function('THREE',helperJS+';return deferPreparedBounds;')(THREE);
  const ordinal=n=>{const a=n>65535?new Uint32Array(n):new Uint16Array(n);for(let i=0;i<n;i++)a[i]=i;return new THREE.BufferAttribute(a,1);};
  async function compile(text,direct=false){const js=(await transform(text,{loader:'ts',target:'es2022'})).code;return new Function('THREE','KEEP','ordinal','ownedFloat32Attribute','deferPreparedBounds',js+';return prepared;')(THREE,['position','normal','uv','color','aPaint','aWear','aPartId'],ordinal,(a,n)=>new THREE.Float32BufferAttribute(direct?a.buffer:a,n),defer);}
  const changed=body.replace('  g.applyMatrix4(m);','  deferPreparedBounds(src, g, m);'+String.fromCharCode(10)+'  g.applyMatrix4(m);');
  return {original:await compile(body),candidate:await compile(changed),direct:await compile(body,true),combined:await compile(changed,true),defer};
}

