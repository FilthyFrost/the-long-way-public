import assert from 'node:assert/strict';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {loadDeferOracle} from './deferPreparedBounds-oracle.mjs';
import {geometrySnapshot} from './mergeSelectiveCopy-oracle.mjs';
const {original,candidate,defer}=await loadDeferOracle();
const kinds=['ordinary','nobox','nosphere','nobounds','morph','subclass','interleaved','no-normal','mirrored'];let checked=0;
function fixture(kind){const box=new THREE.BoxGeometry(2,3,4),g=new THREE.BufferGeometry().copy(box);box.dispose();g.computeBoundingBox();g.computeBoundingSphere();g.name='fixture';if(kind==='nobox'||kind==='nobounds')g.boundingBox=null;if(kind==='nosphere'||kind==='nobounds')g.boundingSphere=null;if(kind==='morph')g.morphAttributes.position=[g.attributes.position.clone()];if(kind==='subclass'){const sub=new THREE.InstancedBufferGeometry();THREE.BufferGeometry.prototype.copy.call(sub,g);return sub;}if(kind==='interleaved')g.setAttribute('position',new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Float32Array(g.attributes.position.array),3),3,0));if(kind==='no-normal')g.deleteAttribute('normal');return g;}
for(const kind of kinds)for(const paint of [null,new THREE.Color(.2,.4,.6)]){
  const a=fixture(kind),b=fixture(kind),before=geometrySnapshot(b),m=new THREE.Matrix4().compose(new THREE.Vector3(1,2,-3),new THREE.Quaternion().setFromEuler(new THREE.Euler(.2,.7,-.3)),new THREE.Vector3(kind==='mirrored'?-2:2,.7,1.3)),w=new THREE.Vector4(.1,.2,.3,.4);
  const x=original(a,m,paint,w,7),y=candidate(b,m,paint,w,7);
  // collect per-part box must remain exact, and final meshOf bounds authoritative.
  x.computeBoundingBox();y.computeBoundingBox();assert.deepEqual([...x.boundingBox.min.toArray(),...x.boundingBox.max.toArray()],[...y.boundingBox.min.toArray(),...y.boundingBox.max.toArray()]);
  x.computeBoundingSphere();x.computeBoundingBox();y.computeBoundingSphere();y.computeBoundingBox();
  assert.deepEqual(geometrySnapshot(y),geometrySnapshot(x),kind);assert.deepEqual(geometrySnapshot(b),before);
  for(const g of [a,b,x,y])g.dispose();checked++;
}
{const g=fixture('ordinary'),c=g.clone(),m=new THREE.Matrix4();c.computeBoundingSphere=()=>{throw Error('custom');};assert.equal(defer(g,c,m),false);checked++;}
{const g=fixture('ordinary'),c=g.clone(),m=new THREE.Matrix4();c.attributes.position.array[0]=NaN;assert.equal(defer(g,c,m),false);checked++;}
{const g=fixture('ordinary'),c=g.clone(),m=new THREE.Matrix4();m.elements[3]=1;assert.equal(defer(g,c,m),false);checked++;}
{const g=fixture('ordinary'),c=g.clone(),m=new THREE.Matrix4();assert.equal(defer(g,c,m),true);assert.equal(c.boundingBox,null);assert.equal(c.boundingSphere,null);assert.notEqual(g.boundingBox,null);assert.notEqual(g.boundingSphere,null);checked++;}
{const src=fixture('ordinary'),w=new THREE.Vector4(.1,.2,.3,.4),paint=new THREE.Color(.2,.4,.6);const a=[],b=[];for(let i=0;i<3;i++){const m=new THREE.Matrix4().makeTranslation(i*.2,i*.3,i*.7);a.push(original(src,m,paint,w,i+1));b.push(candidate(src,m,paint,w,i+1));a.at(-1).computeBoundingBox();b.at(-1).computeBoundingBox();}const x=mergeGeometries(a,false),y=mergeGeometries(b,false);x.computeBoundingSphere();x.computeBoundingBox();y.computeBoundingSphere();y.computeBoundingBox();assert.deepEqual(geometrySnapshot(x),geometrySnapshot(y));checked++;}
console.log(JSON.stringify({pass:true,checked,finalGeometryExact:true,partBoxesExact:true,sourceUnchanged:true}));
