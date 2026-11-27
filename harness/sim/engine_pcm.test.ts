import {afterEach, expect, it, vi} from 'vitest';
import {EngineVoice} from '../../src/game/modcar/engineAudio';
import {AudioEngine} from '../../src/game/audio';
import {renderEnginePcm} from '../../src/game/modcar/enginePcmRecipes';
import {installEnginePcm, preparedEnginePcm} from '../../src/game/modcar/enginePcmCache';
import {prepareEnginePcm} from '../../src/game/modcar/enginePcmPrepare';

function context(sampleRate = 48000) {
  const buffers: AudioBuffer[] = [], starts: unknown[][] = [];
  const node = () => ({
    connect(target: unknown) {return target;},
    gain:{value:0},frequency:{value:0},Q:{value:0},detune:{value:0},
    start(...args: unknown[]) {starts.push(args);},
  });
  const ctx = {
    sampleRate, currentTime:0, state:'suspended', destination:node(),
    resume:async()=>{}, suspend:async()=>{},
    createBuffer(_channels:number, length:number, rate:number) {
      const data = new Float32Array(length);
      const result = {length,sampleRate:rate,duration:length/rate,getChannelData:()=>data,copyToChannel:(x:Float32Array)=>data.set(x)} as unknown as AudioBuffer;
      buffers.push(result);return result;
    },
    createGain:node,createBiquadFilter:node,createBufferSource:node,createWaveShaper:node,createOscillator:node,createDynamicsCompressor:node,createAnalyser:node,
  } as unknown as AudioContext;
  return {ctx,buffers,starts};
}
function bank(ctx: BaseAudioContext, samples: Float32Array[]) {
  const b = samples.map(x => {const b=ctx.createBuffer(1,x.length,ctx.sampleRate);b.copyToChannel(x as Float32Array<ArrayBuffer>,0);return b;});
  return {noise:b[0],mixNoise:b[1],pops:b.slice(2,8),blowOffs:b.slice(8,14),knocks:b.slice(14,17),click:b[17]};
}
const words = (x:Float32Array) => new Uint32Array(x.buffer,x.byteOffset,x.length);
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

it('prepares the identical graph silently, retaining the original nine source starts until the gesture',()=>{
  const legacy=context(),prepared=context();
  vi.stubGlobal('window',{AudioContext:class{constructor(){return legacy.ctx;}}});
  const original=new AudioEngine();original.start();
  const resume=vi.fn(async()=>{});prepared.ctx.resume=resume;
  vi.stubGlobal('window',{AudioContext:class{constructor(){return prepared.ctx;}}});
  const audio=new AudioEngine();
  expect(audio.prepareGraph()).toBe(true);
  expect(audio.output).toBeNull();expect(prepared.starts).toHaveLength(0);expect(resume).not.toHaveBeenCalled();
  expect(words(prepared.buffers[0].getChannelData(0))).toEqual(words(legacy.buffers[0].getChannelData(0)));
  expect(audio.prepareGraph()).toBe(true);expect(prepared.buffers).toHaveLength(1);
  audio.setVolume(.2);
  expect(audio.start()).toBe(true);expect(resume).toHaveBeenCalledOnce();
  expect(prepared.starts).toEqual(legacy.starts);expect(prepared.starts).toHaveLength(9);
  expect((audio.output as GainNode | null)?.gain.value).toBe(.55*.2);
  audio.start();expect(prepared.starts).toHaveLength(9);expect(prepared.buffers).toHaveLength(1);
});

it('a prepared graph respects a held context and a failed preparation falls back on the next gesture',()=>{
  const prepared=context();const resume=vi.fn(async()=>{});prepared.ctx.resume=resume;
  vi.stubGlobal('window',{AudioContext:class{constructor(){return prepared.ctx;}}});
  const audio=new AudioEngine();audio.prepareGraph();audio.hold(true);audio.start();
  expect(resume).not.toHaveBeenCalled();expect(prepared.starts).toHaveLength(9);
  const failed=context(),create=failed.ctx.createOscillator;let once=true;
  failed.ctx.createOscillator=()=>{if(once){once=false;throw Error('transient');}return create();};
  vi.stubGlobal('window',{AudioContext:class{constructor(){return failed.ctx;}}});
  const fallback=new AudioEngine();expect(fallback.prepareGraph()).toBe(false);
  expect(fallback.output).toBeNull();expect(failed.starts).toHaveLength(0);
  expect(fallback.start()).toBe(true);expect(failed.starts).toHaveLength(9);
});

it('matches all original engine constructor PCM and mix noise bytes at actual device rates',()=>{
  for(const sr of [44100,48000,96000]) {
    const legacy=context(sr);new EngineVoice(legacy.ctx,{} as AudioNode);
    const samples=renderEnginePcm(sr);
    expect(samples).toHaveLength(18);expect(legacy.buffers).toHaveLength(17);
    const engine=[samples[0],...samples.slice(2)];
    engine.forEach((x,i)=>expect(words(x)).toEqual(words(legacy.buffers[i].getChannelData(0))));
    const mix=context(sr);vi.stubGlobal('window',{AudioContext:class{constructor(){return mix.ctx;}}});
    expect(new AudioEngine().start()).toBe(true);expect(mix.buffers).toHaveLength(1);
    expect(words(samples[1])).toEqual(words(mix.buffers[0].getChannelData(0)));
  }
},30000);

it('adopts the bank without first-use buffer allocation and preserves source-start RNG offsets',()=>{
  const legacy=context(),prepared=context();new EngineVoice(legacy.ctx,{} as AudioNode);
  const ready=bank(prepared.ctx,renderEnginePcm(prepared.ctx.sampleRate));installEnginePcm(prepared.ctx,ready);
  prepared.buffers.length=0;const voice=new EngineVoice(prepared.ctx,{} as AudioNode);
  expect(prepared.buffers).toHaveLength(0);expect(prepared.starts).toEqual(legacy.starts);
  expect((voice as unknown as {popBufs:AudioBuffer[]}).popBufs[0]).toBe(ready.pops[0]);
  vi.stubGlobal('window',{AudioContext:class{constructor(){return prepared.ctx;}}});
  new AudioEngine().start();expect(prepared.buffers).toHaveLength(0);
  expect(preparedEnginePcm(context().ctx)).toBeUndefined();
});

it('installs only the complete transferred bank on its exact context',async()=>{
  const {ctx}=context();const terminate=vi.fn();
  class WorkerMock {
    onmessage?: (e:{data:unknown})=>void;terminate=terminate;
    postMessage({sampleRate}:{sampleRate:number}) {
      const samples=Array.from({length:18},(_,i)=>new Float32Array(i<2?sampleRate*2:3));
      this.onmessage?.({data:{sampleRate,samples}});
    }
  }
  vi.stubGlobal('Worker',WorkerMock);const first=prepareEnginePcm(ctx);expect(prepareEnginePcm(ctx)).toBe(first);
  const result=await first;expect(result.status).toBe('ready');expect(result.buffers).toBe(18);expect(result.bytes).toBe((48000*4+16*3)*4);
  expect(preparedEnginePcm(ctx)?.pops).toHaveLength(6);expect(terminate).toHaveBeenCalledOnce();
});

it('incomplete or wrong-rate transport and unavailable workers preserve fallback',async()=>{
  for(const fault of ['count','rate','samples','noise']) {
    const {ctx}=context();
    vi.stubGlobal('Worker',class {
      onmessage?: (e:{data:unknown})=>void;terminate(){}
      postMessage({sampleRate}:{sampleRate:number}) {
        const samples=Array.from({length:fault==='count'?17:18},(_,i)=>new Float32Array(i<2?sampleRate*2:3));
        if(fault==='samples') samples[2]=new Float32Array(0);
        if(fault==='noise') samples[0]=new Float32Array(1);
        this.onmessage?.({data:{sampleRate:sampleRate+(fault==='rate'?1:0),samples}});
      }
    });
    expect((await prepareEnginePcm(ctx)).status).toBe('fallback');expect(preparedEnginePcm(ctx)).toBeUndefined();
  }
  vi.stubGlobal('Worker',class {constructor(){throw Error('no worker');}});
  expect((await prepareEnginePcm(context().ctx)).status).toBe('fallback');
  vi.useFakeTimers();vi.stubGlobal('Worker',class{terminate(){}postMessage(){}});
  const pending=prepareEnginePcm(context().ctx);await vi.advanceTimersByTimeAsync(30001);
  expect((await pending).reason).toContain('timed out');
});
