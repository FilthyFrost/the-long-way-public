import * as THREE from 'three';
import { expect,it,vi } from 'vitest';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';
import { streamedCrownPrograms } from '../../src/game/scene/crowns/streamedCrownPrograms';
import { crownMaterial } from '../../src/game/render/crownMaterial';
import { floraMaterial } from '../../src/game/scene/flora/material';
import { VARIANTS,setFloraKit,floraKitOn } from '../../src/game/scene/crowns/species';
import { variantMultiVertex,variantMultiMaterial } from '../../src/game/scene/crowns/variantMultiDraw';
import { CrownView } from '../../src/game/scene/crowns/crownView';
import { vec3s } from '../../src/game/render/uniformArrays';
vi.mock('../../src/game/scene/flora/atlas',async original=>{const module=await original<Record<string,unknown>>();const T=await import('three');return{...module,floraAtlas:()=>new T.Texture()};});
vi.mock('../../src/game/scene/crowns/variantMultiDraw',async original=>{const module=await original<Record<string,unknown>>();return{...module,VARIANT_MULTI_ENABLED:true};});

function fixture(supported=true){
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(),target=new THREE.WebGLRenderTarget(8,8),base=crownMaterial();
  const renderer={extensions:{has:vi.fn(()=>supported)}} as unknown as THREE.WebGLRenderer;
  const plan=streamedCrownPrograms(renderer,scene,camera,target,base);return{scene,camera,target,base,plan};
}
function oracleMaterial(atlas:boolean){
  const material=crownMaterial();
  if(atlas){material.defines.CROWN_ATLAS=1;material.defines.ATLAS_LAYERS=VARIANTS;material.uniforms.tNormalAtlas={value:null};material.uniforms.tPaintAtlas={value:null};material.uniforms.uCards={value:vec3s(VARIANTS)};material.uniforms.uAtlasRows={value:1};}
  return material;
}
function multiOracle(source:THREE.ShaderMaterial){
  const material=source.clone();material.vertexShader=variantMultiVertex(source.vertexShader)!;material.fragmentShader=source.fragmentShader;
  const texture=new THREE.DataTexture(new Float32Array(28),7,1,THREE.RGBAFormat,THREE.FloatType);
  material.uniforms={...source.uniforms,tVariantRows:{value:texture}};material.extensions.multiDraw=true;return{material,texture};
}

it('keeps descriptors on the CrownView owner until its disposal and refuses reuse after disposal',()=>{
  const f=fixture(false),owner=Object.create(CrownView.prototype) as CrownView;
  const billboard=new THREE.PlaneGeometry();
  Object.assign(owner,{core:{renderer:{extensions:{has:()=>false}},scene:f.scene,camera:f.camera,frame:{rtScene:f.target}},
    material:f.base,disposed:false,loadingPrograms:null,species:[],uniques:new Map(),tiles:new Map(),billboard});
  const first=owner.programDescriptors(),owned=(first.descriptors.at(-1)!.object as THREE.Mesh).material as THREE.Material;
  const dispose=vi.spyOn(owned,'dispose');
  expect(owner.programDescriptors()).toBe(first);expect(dispose).not.toHaveBeenCalled();
  owner.dispose();expect(dispose).toHaveBeenCalledTimes(1);expect(()=>owner.programDescriptors()).toThrow('already disposed');
  f.plan.dispose();
});

it('reports unsupported actual variant source without mutating or disposing the borrowed base',()=>{
  const prior=floraKitOn();setFloraKit(false);
  try{
    const base=crownMaterial();base.vertexShader='void main(){gl_Position=vec4(position,1.0);}';
    const texture=new THREE.DataTexture(),dispose=vi.spyOn(base,'dispose');
    expect(variantMultiMaterial(base,texture)).toBeNull();
    const plan=streamedCrownPrograms({extensions:{has:()=>true}} as unknown as THREE.WebGLRenderer,new THREE.Scene(),new THREE.Camera(),new THREE.WebGLRenderTarget(8,8),base);
    expect(plan.receipt.unsupported).toEqual([{owner:'crown-multi',reason:'actual variant source producer rejected'}]);
    plan.dispose();expect(dispose).not.toHaveBeenCalled();base.dispose();texture.dispose();
  }finally{setFloraKit(prior);}
});

it('uses actual flora singleton and source producer contracts; never inserts a mesh or releases borrowed resources',()=>{
  const prior=floraKitOn();setFloraKit(true);
  try{
    const f=fixture(),flora=floraMaterial(),baseDispose=vi.spyOn(f.base,'dispose'),floraDispose=vi.spyOn(flora,'dispose');
    expect(f.scene.children).toHaveLength(0);expect(f.plan.receipt.contracts).toEqual(['crown-instanced','crown-multi','flora-kit-instanced','flora-kit-multi','crown-atlas-'+VARIANTS]);
    expect(f.plan.receipt.unsupported).toEqual([]);expect(f.plan.receipt.observedProgram211OwnerConfirmed).toBe(false);
    const descriptors=f.plan.descriptors.slice();
    for(const d of descriptors){expect(d.object.parent).toBeNull();expect(d.scene).toBe(f.scene);expect(d.camera).toBe(f.camera);expect(d.target).toBe(f.target);}
    expect((descriptors[2].object as THREE.Mesh).material).toBe(flora);
    const multi=descriptors[3].object as THREE.InstancedMesh & {isBatchedMesh:boolean};expect(multi.isInstancedMesh).toBe(true);expect(multi.isBatchedMesh).toBe(true);
    const owned=vi.spyOn((descriptors[4].object as THREE.Mesh).material as THREE.Material,'dispose');
    expect(owned).not.toHaveBeenCalled();f.plan.dispose();f.plan.dispose();
    expect(owned).toHaveBeenCalledTimes(1);expect(baseDispose).not.toHaveBeenCalled();expect(floraDispose).not.toHaveBeenCalled();f.base.dispose();
  }finally{setFloraKit(prior);}
});

it('omits extension-dependent contracts when extension unsupported and explicitly reports skipped paths',()=>{
  const prior=floraKitOn();setFloraKit(false);
  try{const f=fixture(false);expect(f.plan.receipt.contracts).toEqual(['crown-instanced','crown-atlas-'+VARIANTS]);expect(f.plan.receipt.skipped).toEqual([{owner:'crown-multi',reason:'WEBGL_multi_draw unavailable'},{owner:'flora-kit',reason:'toolkit disabled'}]);f.plan.dispose();f.base.dispose();}
  finally{setFloraKit(prior);}
});

it('matches independent original producer sources and pinned Three187 getParameters/cache keys for every descriptor',()=>{
  expect(THREE.REVISION).toBe('187');const prior=floraKitOn();setFloraKit(true);
  try{
    const f=fixture(),flora=floraMaterial(),atlas=oracleMaterial(true),multiBase=multiOracle(f.base),multiFlora=multiOracle(flora);
    const sources=[f.base,multiBase.material,flora,multiFlora.material,atlas];
    const factory=WebGLPrograms as unknown as (...args:unknown[])=>{getParameters:(...args:unknown[])=>unknown;getProgramCacheKey:(p:unknown)=>string;dispose():void};
    const programs=factory({getRenderTarget:()=>f.target,outputColorSpace:THREE.LinearSRGBColorSpace,toneMapping:THREE.NoToneMapping,state:{buffers:{depth:{getReversed:()=>true}}},shadowMap:{enabled:false,type:THREE.PCFShadowMap}},
      {get:()=>null},{has:()=>false},{precision:'highp',logarithmicDepthBuffer:false},{},{numPlanes:0,numIntersection:0});
    const lights={sun:[],directional:[],point:[],spot:[],spotLightMap:[],rectArea:[],hemi:[],sunShadowMap:[],directionalShadowMap:[],pointShadowMap:[],spotShadowMap:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};
    const keys:string[]=[];
    f.plan.descriptors.forEach((d,i)=>{
      const proxy=d.object as THREE.InstancedMesh,candidate=proxy.material as THREE.ShaderMaterial,source=sources[i];
      expect(candidate.vertexShader).toBe(source.vertexShader);expect(candidate.fragmentShader).toBe(source.fragmentShader);expect(candidate.defines).toEqual(source.defines);
      const actual=new THREE.InstancedMesh(new THREE.PlaneGeometry(),source,96);
      if(i===1||i===3)Object.assign(actual,{isBatchedMesh:true,_colorsTexture:null,_matricesTexture:null,_indirectTexture:null});
      const old=programs.getParameters(source,lights,[],f.scene,actual,[]),next=programs.getParameters(candidate,lights,[],f.scene,proxy,[]);
      expect(next).toEqual(old);expect(programs.getProgramCacheKey(next)).toBe(programs.getProgramCacheKey(old));keys.push(programs.getProgramCacheKey(next));actual.geometry.dispose();actual.dispose();
    });
    expect(new Set(keys).size).toBe(5);programs.dispose();f.plan.dispose();f.base.dispose();atlas.dispose();for(const m of[multiBase,multiFlora]){m.material.dispose();m.texture.dispose();}
  }finally{setFloraKit(prior);}
});
