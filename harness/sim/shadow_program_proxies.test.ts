import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';
import { shadowProgramDescriptors } from '../../src/game/render/shadowProgramProxies';
import { prepareNonmainPrograms } from '../../src/game/render/nonmainPrograms';
import { Clouds } from '../../src/game/env/clouds';

function fixture(){
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(),target=new THREE.WebGLRenderTarget(16,16);
  const sourceMaterial=new THREE.MeshBasicMaterial(),override=new THREE.ShaderMaterial({side:THREE.DoubleSide,colorWrite:false,vertexShader:'void main(){gl_Position=vec4(position,1.0);}',fragmentShader:'void main(){gl_FragColor=vec4(1.0);}'});
  const plain=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  const normal=plain.clone().setAttribute('normal',new THREE.Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3));
  const ordinary=new THREE.Mesh(plain,sourceMaterial),withNormal=new THREE.Mesh(normal,sourceMaterial);
  const instanced=new THREE.InstancedMesh(normal,sourceMaterial,2),colored=new THREE.InstancedMesh(normal,sourceMaterial,2);
  colored.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array([1,0,0,0,1,0]),3);
  const morphed=new THREE.InstancedMesh(normal.clone(),sourceMaterial,1);
  morphed.geometry.morphAttributes.position=[plain.getAttribute('position')];morphed.updateMorphTargets();
  morphed.morphTexture=new THREE.DataTexture(new Float32Array(4),1,1);
  const skin=new THREE.SkinnedMesh(normal,sourceMaterial);skin.skeleton=new THREE.Skeleton([new THREE.Bone()]);
  const objects:THREE.Mesh[]=[ordinary,withNormal,instanced,colored,morphed,skin];
  objects.forEach((m,i)=>{m.name='proxy-source-'+i;m.layers.set(1);scene.add(m);});
  const pass={owner:'test-shadow',layer:1,material:override,camera,target};
  return{scene,camera,target,sourceMaterial,override,plain,normal,objects,pass};
}

it('preserves source-type program contracts and borrows resources without copying instance arrays or touching source hierarchy',()=>{
  const f=fixture(),children=f.scene.children.slice();
  const geometries=f.objects.map(o=>o.geometry),dispose=geometries.map(g=>vi.spyOn(g,'dispose'));
  const materialDispose=vi.spyOn(f.override,'dispose'),sourceDispose=vi.spyOn(f.sourceMaterial,'dispose');
  const updates=f.objects.map(o=>vi.spyOn(o,'updateMatrixWorld'));
  const prepared=shadowProgramDescriptors(f.scene,[f.pass]),proxies=prepared.descriptors[0].object.children as THREE.Mesh[];
  expect(proxies).toHaveLength(6);expect(prepared.receipt).toMatchObject({objects:6,ordinary:2,instanced:3,skinned:1,unsupported:[]});
  for(let i=0;i<proxies.length;i++){
    expect(Object.getPrototypeOf(proxies[i])).toBe(Object.getPrototypeOf(f.objects[i]));
    expect(proxies[i].geometry).toBe(f.objects[i].geometry);expect(proxies[i].material).toBe(f.override);
  }
  for(const index of [2,3,4]){const p=proxies[index] as THREE.InstancedMesh,s=f.objects[index] as THREE.InstancedMesh;
    expect(p.instanceMatrix).toBe(s.instanceMatrix);expect(p.instanceColor).toBe(s.instanceColor);expect(p.morphTexture).toBe(s.morphTexture);expect(p.count).toBe(s.count);}
  expect((proxies[5] as THREE.SkinnedMesh).skeleton).toBe((f.objects[5] as THREE.SkinnedMesh).skeleton);
  expect(prepared.descriptors[0]).toMatchObject({scene:f.scene,camera:f.camera,target:f.target});
  prepared.release();expect(f.scene.children).toEqual(children);expect(proxies).toHaveLength(0);
  expect(updates.every(x=>x.mock.calls.length===0)).toBe(true);expect(dispose.every(x=>x.mock.calls.length===0)).toBe(true);
  expect(materialDispose).not.toHaveBeenCalled();expect(sourceDispose).not.toHaveBeenCalled();
});

it('matches the actual pinned Three key for each ordinary, colored-instance, morph and skin source',()=>{
  expect(THREE.REVISION).toBe('187');const f=fixture(),prepared=shadowProgramDescriptors(f.scene,[f.pass]);
  const factory=WebGLPrograms as unknown as (...args:unknown[])=>{getParameters:(...args:unknown[])=>unknown;getProgramCacheKey:(p:unknown)=>string;dispose():void};
  const programs=factory({getRenderTarget:()=>f.target,outputColorSpace:THREE.LinearSRGBColorSpace,toneMapping:THREE.NoToneMapping,
    state:{buffers:{depth:{getReversed:()=>true}}},shadowMap:{enabled:false,type:THREE.PCFShadowMap}},
    {get:()=>null},{has:()=>false},{precision:'highp',logarithmicDepthBuffer:false},{},{numPlanes:0,numIntersection:0});
  const lights={sun:[],directional:[],point:[],spot:[],spotLightMap:[],rectArea:[],hemi:[],sunShadowMap:[],directionalShadowMap:[],pointShadowMap:[],spotShadowMap:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};
  const keys:string[]=[];
  prepared.descriptors[0].object.children.forEach((proxy,i)=>{
    const actual=programs.getParameters(f.override,lights,[],f.scene,f.objects[i],[]);
    const compiled=programs.getParameters(f.override,lights,[],f.scene,proxy,[]);
    expect(compiled).toEqual(actual);
    expect(programs.getProgramCacheKey(compiled)).toBe(programs.getProgramCacheKey(actual));keys.push(programs.getProgramCacheKey(actual));
  });
  expect(new Set(keys).size).toBe(6);programs.dispose();prepared.release();
});

it('reports unsupported batches/custom types/override exceptions and respects visibility without pruning children by parent layers',()=>{
  const f=fixture();f.scene.clear();
  const hidden=new THREE.Group();hidden.visible=false;hidden.add(f.objects[0]);f.scene.add(hidden);
  const parent=new THREE.Group();parent.layers.set(0);parent.add(f.objects[1]);f.scene.add(parent);
  const rejectMaterial=f.sourceMaterial.clone();rejectMaterial.allowOverride=false;const rejected=new THREE.Mesh(f.plain,rejectMaterial);rejected.layers.set(1);f.scene.add(rejected);
  const batch=new THREE.BatchedMesh(1,3,3,f.sourceMaterial);batch.layers.set(1);f.scene.add(batch);
  class UnknownMesh extends THREE.Mesh {}
  const unknown=new UnknownMesh(f.plain,f.sourceMaterial);unknown.layers.set(1);f.scene.add(unknown);
  const wrongLayer=f.objects[2];wrongLayer.layers.set(3);f.scene.add(wrongLayer);
  const prepared=shadowProgramDescriptors(f.scene,[f.pass]);
  expect(prepared.receipt.objects).toBe(1);expect(prepared.descriptors[0].object.children[0].name).toBe(f.objects[1].name);
  expect(prepared.receipt.unsupported.map(x=>x.reason)).toEqual(['material rejects shadow override','batched contract not prepared','unknown mesh subclass']);
  prepared.release();
});

it('submits detached proxies under exact target and restores target/viewport/scissor before pending async readiness',async()=>{
  const f=fixture(),prepared=shadowProgramDescriptors(f.scene,[f.pass]);
  const previous=new THREE.WebGLRenderTarget(3,3),viewport=new THREE.Vector4(1,2,3,4),scissor=new THREE.Vector4(4,3,2,1);
  let current:THREE.WebGLRenderTarget|null=previous,resolve!:(x:unknown)=>void;
  const renderer={getRenderTarget:()=>current,getActiveCubeFace:()=>2,getActiveMipmapLevel:()=>3,
    getViewport:(v:THREE.Vector4)=>v.copy(viewport),getScissor:(v:THREE.Vector4)=>v.copy(scissor),getScissorTest:()=>true,
    setRenderTarget:vi.fn((t:THREE.WebGLRenderTarget|null)=>{current=t;}),setViewport:vi.fn(),setScissor:vi.fn(),setScissorTest:vi.fn(),render:vi.fn(),clear:vi.fn(),
    compileAsync:vi.fn((object:THREE.Object3D,camera:THREE.Camera,scene:THREE.Scene)=>{
      expect(current).toBe(f.target);expect(object.parent).toBeNull();expect(scene).toBe(f.scene);expect(camera).toBe(f.camera);
      expect(f.scene.overrideMaterial).toBeNull();return new Promise(a=>{resolve=a;});
    })};
  const pending=prepareNonmainPrograms(renderer as unknown as THREE.WebGLRenderer,prepared.descriptors);
  expect(current).toBe(previous);expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(previous,2,3);
  expect(renderer.setViewport).toHaveBeenLastCalledWith(viewport);expect(renderer.setScissor).toHaveBeenLastCalledWith(scissor);expect(renderer.setScissorTest).toHaveBeenLastCalledWith(true);
  expect(renderer.render).not.toHaveBeenCalled();expect(renderer.clear).not.toHaveBeenCalled();
  resolve(undefined);expect((await pending).status).toBe('ready');prepared.release();
});

it.each(['throw','reject'])('restores renderer state and reports %s without drawing or disposing sources',async mode=>{
  const f=fixture(),prepared=shadowProgramDescriptors(f.scene,[f.pass]);
  const previous=new THREE.WebGLRenderTarget(3,3);let current:THREE.WebGLRenderTarget|null=previous;
  const renderer={getRenderTarget:()=>current,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    getViewport:(v:THREE.Vector4)=>v.set(0,0,3,3),getScissor:(v:THREE.Vector4)=>v.set(0,0,3,3),getScissorTest:()=>false,
    setRenderTarget:(target:THREE.WebGLRenderTarget|null)=>{current=target;},setViewport:vi.fn(),setScissor:vi.fn(),setScissorTest:vi.fn(),
    render:vi.fn(),clear:vi.fn(),compileAsync:()=>{if(mode==='throw')throw Error('compile failure');return Promise.reject(Error('compile failure'));}};
  const pending=prepareNonmainPrograms(renderer as unknown as THREE.WebGLRenderer,prepared.descriptors);
  expect(current).toBe(previous);const receipt=await pending;expect(receipt.status).toBe('partial');
  expect(receipt.owners[0]).toMatchObject({status:'failed',reason:'Error: compile failure'});
  expect(renderer.render).not.toHaveBeenCalled();expect(renderer.clear).not.toHaveBeenCalled();prepared.release();
});

it('cloud descriptor only reads exact private objects and leaves layout/light/uniform state untouched',()=>{
  // Avoid procedural texture generation: test the loading descriptor on an owner-shaped object.
  const owner=Object.create(Clouds.prototype) as Clouds;
  const scene=new THREE.Scene(),carReflScene=new THREE.Scene(),camera=Object.assign(new THREE.Camera(),{_reversedDepth:true}),target=new THREE.WebGLCubeRenderTarget(8),carReflTarget=new THREE.WebGLCubeRenderTarget(8);
  const uniforms={uFace:{value:4}},centre=new THREE.Vector2(NaN,NaN);
  Object.assign(owner,{scene,carReflScene,camera,target,carReflTarget,uniforms,centre,unit:7,cycle:true,cover:-1,renderer:{render:vi.fn(),setRenderTarget:vi.fn()}});
  const descriptors=owner.programDescriptors();
  expect(descriptors).toEqual([
    {owner:'clouds',object:scene,camera,scene,target,face:0},
    {owner:'clouds-car-refl',object:carReflScene,camera,scene:carReflScene,target:carReflTarget,face:0},
  ]);
  expect(uniforms.uFace.value).toBe(4);expect(Number.isNaN(centre.x)&&Number.isNaN(centre.y)).toBe(true);
  expect(owner).toMatchObject({unit:7,cycle:true,cover:-1});
});

it('bounds unresolved readiness, observes a late rejection and never rewrites the timeout receipt',async()=>{
  vi.useFakeTimers();
  try{
    const f=fixture(),prepared=shadowProgramDescriptors(f.scene,[f.pass]);
    const previous=new THREE.WebGLRenderTarget(3,3);let current:THREE.WebGLRenderTarget|null=previous,reject!:(error:unknown)=>void;
    const renderer={getRenderTarget:()=>current,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
      getViewport:(v:THREE.Vector4)=>v.set(0,0,3,3),getScissor:(v:THREE.Vector4)=>v.set(0,0,3,3),getScissorTest:()=>false,
      setRenderTarget:(target:THREE.WebGLRenderTarget|null)=>{current=target;},setViewport:vi.fn(),setScissor:vi.fn(),setScissorTest:vi.fn(),
      compileAsync:()=>new Promise((_resolve,b)=>{reject=b;})};
    const pending=prepareNonmainPrograms(renderer as unknown as THREE.WebGLRenderer,prepared.descriptors,20);
    expect(current).toBe(previous);await vi.advanceTimersByTimeAsync(21);
    const receipt=await pending;expect(receipt.status).toBe('timeout');expect(receipt.owners[0].status).toBe('timeout');
    const snapshot=JSON.stringify(receipt);reject(Error('late compile rejection'));await Promise.resolve();
    expect(JSON.stringify(receipt)).toBe(snapshot);prepared.release();
  }finally{vi.useRealTimers();}
});
