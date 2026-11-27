import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { PartThumbs } from '../../src/game/modcar/thumbs';
const turn=():Promise<void>=>new Promise(resolve=>setImmediate(resolve));
const access=(thumbs:PartThumbs)=>thumbs as unknown as {draw:(obj:THREE.Object3D|null)=>string|null|Promise<string|null>};

it('keeps the canvas reserved through PNG completion, deduplicates keys and preserves the data URL cache',async()=>{
  const thumbs=new PartThumbs(),a=vi.fn(),b=vi.fn(),second=vi.fn(),load=vi.fn(async()=>new THREE.Group());
  let finish!:(url:string)=>void;
  const draw=vi.spyOn(access(thumbs),'draw').mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockReturnValue('png-b');
  thumbs.request('a',load,a);thumbs.request('a',load,b);thumbs.request('b',load,second);
  thumbs.pump();await turn();thumbs.pump();await turn();expect(draw).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);expect(a).not.toHaveBeenCalled();
  finish('png-a');await turn();expect(a).toHaveBeenCalledWith('png-a');expect(b).toHaveBeenCalledWith('png-a');
  const cached=vi.fn();thumbs.request('a',load,cached);expect(cached).toHaveBeenCalledWith('png-a');
  thumbs.pump();await turn();expect(second).toHaveBeenCalledWith('png-b');expect(load).toHaveBeenCalledTimes(2);
  thumbs.dispose();
});

it('does not publish pending loads or encoded results after owner disposal',async()=>{
  for(const phase of ['load','encode']){
    const thumbs=new PartThumbs(),done=vi.fn();let release!:()=>void;
    const load=phase==='load'?()=>new Promise<THREE.Object3D>(resolve=>{release=()=>resolve(new THREE.Group());}):async()=>new THREE.Group();
    vi.spyOn(access(thumbs),'draw').mockImplementation(()=>phase==='encode'?new Promise(resolve=>{release=()=>resolve('late');}):'late');
    thumbs.request('a',load,done);thumbs.pump();await turn();thumbs.dispose();release();await turn();
    expect(done).not.toHaveBeenCalled();thumbs.pump();
  }
});

it('continues after a synchronous model failure or a throwing observer',async()=>{
  const thumbs=new PartThumbs(),bad=vi.fn(),good=vi.fn(),observer=vi.fn();
  vi.spyOn(access(thumbs),'draw').mockReturnValue('ok');
  thumbs.request('bad',()=>{throw Error('missing');},bad);thumbs.pump();await turn();expect(bad).toHaveBeenCalledWith(null);
  thumbs.request('good',async()=>new THREE.Group(),()=>{throw Error('view closed');});
  thumbs.request('good',async()=>null,observer);thumbs.request('next',async()=>new THREE.Group(),good);
  thumbs.pump();await turn();expect(observer).toHaveBeenCalledWith('ok');thumbs.pump();await turn();expect(good).toHaveBeenCalledWith('ok');thumbs.dispose();
});
