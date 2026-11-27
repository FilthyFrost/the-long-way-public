// STAGE ONLY, unrun; original production intentionally fails until two declarations added after freeze.
import * as THREE from 'three';
import {expect,it} from 'vitest';
import {Precipitation} from '../../src/game/env/precip';
import {globals} from '../../src/game/render/shaderlib';
it('all six precipitation layers declare every headlight input in the vertex stage with original global bindings',()=>{
  const scene=new THREE.Scene(),precip=new Precipitation(scene,0.01);
  const materials=scene.children.map(o=>(o as THREE.Mesh).material as THREE.ShaderMaterial);
  expect(materials).toHaveLength(6);
  for(const material of materials){
    const source=material.vertexShader;
    const used=new Set(source.match(/\buHead[A-Za-z0-9_]*\b/g));
    for(const name of used){
      const matches=[...source.matchAll(new RegExp('uniform\\s+(\\w+)\\s+'+name+'\\s*;','g'))];
      expect(matches, name).toHaveLength(1);
      const binding=globals[name as keyof typeof globals];
      if(!binding) throw new Error(`missing global ${name}`);
      expect(material.uniforms[name]).toBe(binding);
      if(matches[0][1]==='float')expect(typeof binding.value).toBe('number');
      else if(matches[0][1]==='vec4')expect(binding.value).toBeInstanceOf(THREE.Vector4);
    }
  }
  const sources=materials.map(m=>m.vertexShader);
  precip.update(1/240,{rain:1,snow:1,hail:1,dust:1,leaf:1,gust:1},new THREE.Vector3(1,0,0),new THREE.Vector3());
  expect(materials.map(m=>m.vertexShader)).toEqual(sources);
  for(const material of materials){expect(material.uniforms.uHeadCone).toBe(globals.uHeadCone);expect(material.uniforms.uHeadReach).toBe(globals.uHeadReach);}
  for(const object of scene.children){const mesh=object as THREE.Mesh;mesh.geometry.dispose();(mesh.material as THREE.Material).dispose();}
});
