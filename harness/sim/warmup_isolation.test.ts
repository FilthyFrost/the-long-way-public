import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { warmShaders } from '../../src/game/render/warmup';

function fixture(isolated:boolean) {
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  camera.position.set(4,2,-8);scene.add(new THREE.HemisphereLight(),new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()));
  scene.fog=new THREE.Fog(0x456789,10,100);scene.environment=new THREE.Texture();
  const originalChildren=scene.children.slice(),extra=new THREE.MeshBasicMaterial();
  let resolve!:(value:unknown)=>void,reject!:(error:unknown)=>void,root!:THREE.Group;
  const compileAsync=vi.fn((object:THREE.Object3D,usedCamera:THREE.Camera,target:THREE.Scene)=>{
    root=object as THREE.Group;expect(usedCamera).toBe(camera);expect(target).toBe(scene);
    return new Promise((a,b)=>{resolve=a;reject=b;});
  });
  const promise=warmShaders({compileAsync} as unknown as THREE.WebGLRenderer,scene,camera,[extra],{isolated});
  const geometry=(root.children[0] as THREE.Mesh).geometry;
  return{scene,camera,originalChildren,extra,compileAsync,promise,root,geometry,resolve,reject};
}

it('keeps every warm dummy detached while compilation is pending, with original target lights/environment',async()=>{
  const f=fixture(true),disposed=vi.spyOn(f.geometry,'dispose'),materialDisposed=vi.spyOn(f.extra,'dispose');
  expect(f.root.parent).toBeNull();expect(f.scene.children).toEqual(f.originalChildren);
  expect(f.root.children.length).toBeGreaterThan(100);expect(f.root.position).toEqual(f.camera.position);
  const target=f.compileAsync.mock.calls[0][2];expect(target.environment).toBe(f.scene.environment);expect(target.fog).toBe(f.scene.fog);
  expect(f.root.children.some(o=>(o as THREE.Mesh).material===f.extra)).toBe(true);
  f.resolve(undefined);expect(await f.promise).toBe(f.root.children.length);
  expect(f.scene.children).toEqual(f.originalChildren);expect(disposed).toHaveBeenCalledTimes(1);expect(materialDisposed).not.toHaveBeenCalled();
});

it('compiles identical material/attribute variants to the original live-scene path',async()=>{
  const a=fixture(false),b=fixture(true);
  const structure=(root:THREE.Group)=>root.children.map(o=>{const mesh=o as THREE.Mesh,material=mesh.material as THREE.ShaderMaterial;return{
    type:material.type,vertex:material.vertexShader,fragment:material.fragmentShader,defines:material.defines,side:material.side,transparent:material.transparent,
    attrs:Object.fromEntries(Object.entries(mesh.geometry.attributes).map(([name,x])=>[name,{itemSize:x.itemSize,array:Array.from(x.array),normalized:x.normalized}])),
  };});
  expect(structure(b.root)).toEqual(structure(a.root));expect(a.root.parent).toBe(a.scene);expect(b.root.parent).toBeNull();
  a.resolve(undefined);b.resolve(undefined);await Promise.all([a.promise,b.promise]);
  expect(a.scene.children).toEqual(a.originalChildren);expect(b.scene.children).toEqual(b.originalChildren);
});

it.each([false,true])('cleans transient geometry after compile rejection without disposing retained programs (isolated=%s)',async isolated=>{
  const f=fixture(isolated),geometry=vi.spyOn(f.geometry,'dispose');
  const materials=f.root.children.map(o=>vi.spyOn((o as THREE.Mesh).material as THREE.Material,'dispose'));
  f.reject(Error('compile failed'));await expect(f.promise).rejects.toThrow('compile failed');
  expect(f.root.parent).toBeNull();expect(f.scene.children).toEqual(f.originalChildren);expect(geometry).toHaveBeenCalledTimes(1);
  expect(materials.every(m=>m.mock.calls.length===0)).toBe(true);
});
