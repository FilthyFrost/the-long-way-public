import { afterEach, expect, it, vi } from 'vitest';
import { Foley, foleyKey, recipe, type FoleyLoop, type FoleyOpts, type FoleyShot } from '../../src/game/modcar/foley';
import { foleyReferenceEntries, renderFoleyReference } from '../../src/game/modcar/foleyReferenceRecipes';
import { prepareFoleyReferences } from '../../src/game/modcar/foleyReferenceBank';
import { installFoleyReferences, preparedFoleyLoudness } from '../../src/game/modcar/foleyReferenceCache';
import { Rng } from '../../src/game/modcar/synth';
import { momentaryMax, rmsOf } from '../../src/core/audio/loudness';
import { AudioEngine } from '../../src/game/audio';
import type { SoundArchive } from '../../src/game/modcar/soundArchive';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('matches exact original seed-7 loudness at 44.1, 48 and 96 kHz for loops and option families', () => {
  const cases: Array<[FoleyShot | FoleyLoop, FoleyOpts, boolean]> = [
    ['roll_gravel', {}, true], ['roll_asphalt', {}, true], ['pour', { liquid: 'oil' }, true],
    ['door_close', { material: 'fridge' }, false], ['part_pickup', { mass: 31 }, false],
    ['loot_reveal', { tier: 5 }, false], ['hammer_hit', { grind: 'wood' }, false],
  ];
  for (const sr of [44100, 48000, 96000]) for (const [kind, options, loop] of cases) {
    const samples = recipe(kind, options)(sr, new Rng(7));
    const expected = loop ? rmsOf(samples) : momentaryMax(samples, sr);
    expect(renderFoleyReference(kind, options, sr), kind+' at '+sr).toBe(expected);
  }
}, 30000);

it('covers current gameplay option keys without folding playback or mass-class semantics', () => {
  const keys = new Set([...foleyReferenceEntries()].map(([kind, options]) => foleyKey(kind, options)));
  for (const mass of [0, .1, .3, 1.9, 5, 10, 30, 100, 400])
    for (const kind of ['part_pickup','part_setdown','part_install','part_remove'])
      expect(keys.has(foleyKey(kind, {mass})), kind+' mass '+mass).toBe(true);
  expect(foleyKey('roll_gravel', {rate:2, gain:.1, cutoff:300, pan:-1})).toBe(foleyKey('roll_gravel', {}));
  expect(foleyKey('door_close', {})).not.toBe(foleyKey('door_close', {material:'metal'}));
  expect(foleyKey('container_open', {})).toBe(foleyKey('container_open', {material:'wood'}));
});

it('preserves archive selection RNG and exact playback normalization', () => {
  const sr=44117, record={buf:{duration:1},loud:{rms:.17,max:.22,dur:1}}, picks:number[]=[];
  const ctx={sampleRate:sr,createGain:()=>({connect:()=>{}})} as unknown as BaseAudioContext;
  const archive={live:true,has:()=>true,pick:(_cue:string,rng:number)=>{picks.push(rng);return record;}} as unknown as SoundArchive;
  const legacy=new Foley(ctx,{} as AudioNode), prepared=new Foley(ctx,{} as AudioNode);
  legacy.archive=archive; prepared.archive=archive;
  type Hidden={recorded:(k:FoleyLoop,o:FoleyOpts,loop:boolean)=>unknown};
  const original=(legacy as unknown as Hidden).recorded('roll_gravel',{},true);
  installFoleyReferences(sr,[[foleyKey('roll_gravel',{}),renderFoleyReference('roll_gravel',{},sr)]]);
  const next=(prepared as unknown as Hidden).recorded('roll_gravel',{},true);
  expect(next).toEqual(original);expect(picks[1]).toBe(picks[0]);
});

it('worker transport installs the actual-rate table once and terminates its worker', async () => {
  const terminate=vi.fn(),post=vi.fn();
  class MockWorker {
    onmessage?: (event:{data:unknown})=>void; terminate=terminate;
    postMessage(data:{sampleRate:number}) { post(data);this.onmessage?.({data:{sampleRate:data.sampleRate,entries:[['test-key',.123]]}}); }
  }
  vi.stubGlobal('Worker',MockWorker);
  const one=prepareFoleyReferences(48017),two=prepareFoleyReferences(48017);
  expect(one).toBe(two);expect((await one).status).toBe('ready');
  expect(post).toHaveBeenCalledWith({sampleRate:48017});expect(terminate).toHaveBeenCalledOnce();
  expect(preparedFoleyLoudness(48017,'test-key')).toBe(.123);
  expect(preparedFoleyLoudness(48018,'test-key')).toBeUndefined();
});

it('worker failure, corrupt messages and timeout return to the legacy path without hanging loading', async () => {
  vi.stubGlobal('Worker',class { constructor(){throw Error('unsupported');} });
  expect((await prepareFoleyReferences(44001)).status).toBe('fallback');
  class InvalidWorker {onmessage?: (event:{data:unknown})=>void;terminate(){}postMessage(){this.onmessage?.({data:{sampleRate:44002,entries:[['bad',NaN]]}});}}
  vi.stubGlobal('Worker',InvalidWorker);expect((await prepareFoleyReferences(44002)).status).toBe('fallback');
  vi.useFakeTimers();vi.stubGlobal('Worker',class {terminate(){}postMessage(){}});
  const wait=prepareFoleyReferences(44003);await vi.advanceTimersByTimeAsync(30001);
  expect((await wait).reason).toContain('timed out');
});

it('preparing the device context creates no voices and the original gesture reuses and resumes it', () => {
  const constructors=vi.fn(),voices=vi.fn(),resume=vi.fn(async()=>{}),suspend=vi.fn(async()=>{});
  const node=()=>({connect(target:unknown){return target;},gain:{value:0},frequency:{value:0},Q:{value:0},detune:{value:0},start:voices});
  class Context {
    sampleRate=48000;state='suspended';destination=node();resume=resume;suspend=suspend;
    constructor(){constructors();}
    createBuffer(_channels:number,size:number){const data=new Float32Array(size);return{getChannelData:()=>data};}
    createGain=node;createBiquadFilter=node;createDynamicsCompressor=node;createAnalyser=node;createOscillator=node;createBufferSource=node;
  }
  vi.stubGlobal('window',{AudioContext:Context});
  const audio=new AudioEngine(),context=audio.prepareContext();
  expect(context?.sampleRate).toBe(48000);expect(voices).not.toHaveBeenCalled();expect(audio.output).toBeNull();
  expect(audio.start()).toBe(true);expect(audio.context).toBe(context);expect(constructors).toHaveBeenCalledOnce();
  expect(resume).toHaveBeenCalled();expect(voices).toHaveBeenCalled();expect(audio.output).not.toBeNull();
});
