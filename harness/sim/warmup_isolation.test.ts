import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';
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
  const f=fixture(true),disposed=[...new Set(f.root.children.map(o=>(o as THREE.Mesh).geometry))].map(g=>vi.spyOn(g,'dispose')),materialDisposed=vi.spyOn(f.extra,'dispose');
  expect(f.root.parent).toBeNull();expect(f.scene.children).toEqual(f.originalChildren);
  expect(f.root.children.length).toBeGreaterThan(100);expect(f.root.position).toEqual(f.camera.position);
  const target=f.compileAsync.mock.calls[0][2];expect(target.environment).toBe(f.scene.environment);expect(target.fog).toBe(f.scene.fog);
  expect(f.root.children.some(o=>(o as THREE.Mesh).material===f.extra)).toBe(true);
  f.resolve(undefined);expect(await f.promise).toBe(f.root.children.length);
  expect(f.scene.children).toEqual(f.originalChildren);expect(disposed).toHaveLength(2);expect(disposed.every(g=>g.mock.calls.length===1)).toBe(true);expect(materialDisposed).not.toHaveBeenCalled();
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
  const f=fixture(isolated),geometry=[...new Set(f.root.children.map(o=>(o as THREE.Mesh).geometry))].map(g=>vi.spyOn(g,'dispose'));
  const materials=f.root.children.map(o=>vi.spyOn((o as THREE.Mesh).material as THREE.Material,'dispose'));
  f.reject(Error('compile failed'));await expect(f.promise).rejects.toThrow('compile failed');
  expect(f.root.parent).toBeNull();expect(f.scene.children).toEqual(f.originalChildren);expect(geometry).toHaveLength(2);expect(geometry.every(g=>g.mock.calls.length===1)).toBe(true);
  expect(materials.every(m=>m.mock.calls.length===0)).toBe(true);
});

it('covers actual Three RGB and RGBA cache keys for every vertex-color car variant without drawing',async()=>{
  expect(THREE.REVISION).toBe('187');
  const f=fixture(true);
  // Invoke Three's real key construction, with no WebGL context or program acquisition.
  const makePrograms=WebGLPrograms as unknown as (...args:unknown[])=>{
    getParameters:(...args:unknown[])=>{vertexAlphas:boolean;[key:string]:unknown};
    getProgramCacheKey:(parameters:unknown)=>string;
    dispose:()=>void;
  };
  const programs=makePrograms({
    getRenderTarget:()=>null,outputColorSpace:THREE.LinearSRGBColorSpace,toneMapping:THREE.NoToneMapping,
    state:{buffers:{depth:{getReversed:()=>true}}},shadowMap:{enabled:false,type:THREE.PCFShadowMap},
  },{get:()=>null},{has:()=>false},{precision:'highp',logarithmicDepthBuffer:false},{},{numPlanes:0,numIntersection:0});
  const lights={sun:[],directional:[],point:[],spot:[],spotLightMap:[],rectArea:[],hemi:[],
    sunShadowMap:[],directionalShadowMap:[],pointShadowMap:[],spotShadowMap:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};
  const meshes=f.root.children as THREE.Mesh<THREE.BufferGeometry,THREE.Material>[];
  const byMaterial=new Map<THREE.Material,typeof meshes>();
  for(const mesh of meshes){
    const list=byMaterial.get(mesh.material)??[];list.push(mesh);byMaterial.set(mesh.material,list);
  }
  let alphaVariants=0;
  for(const [material,pair] of byMaterial){
    if(material===f.extra){expect(pair).toHaveLength(1);expect(pair[0].geometry.getAttribute('color').itemSize).toBe(3);continue;}
    if(!material.vertexColors){expect(pair).toHaveLength(1);continue;}
    alphaVariants++;
    expect(pair.map(m=>m.geometry.getAttribute('color').itemSize)).toEqual([3,4]);
    const parameters=pair.map(m=>programs.getParameters(material,lights,[],f.scene,m,[]));
    expect(parameters.map(p=>p.vertexAlphas)).toEqual([false,true]);
    // The color width must be the ONLY change to the actual renderer contract.
    expect({...parameters[1],vertexAlphas:false}).toEqual(parameters[0]);
    const rgb=programs.getProgramCacheKey(parameters[0]).split(',');
    const rgba=programs.getProgramCacheKey(parameters[1]).split(',');
    const differences=rgb.flatMap((value,i)=>value===rgba[i]?[]:[[Number(value),Number(rgba[i])]]);
    expect(differences).toHaveLength(1);
    expect(differences[0][1]-differences[0][0]).toBe(1<<11);
    expect(Array.from(pair[1].geometry.getAttribute('color').array)).toEqual(new Array(12).fill(1));
  }
  expect(alphaVariants).toBeGreaterThan(50);
  expect(f.scene.children).toEqual(f.originalChildren);expect(f.root.parent).toBeNull();
  f.resolve(undefined);await f.promise;programs.dispose();
});
