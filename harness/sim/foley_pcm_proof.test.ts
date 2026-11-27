import { expect, it } from 'vitest';
import { Foley, foleyKey, foleyVariants, type FoleyShot, type FoleyLoop, type FoleyOpts } from '../../src/game/modcar/foley';
import { renderFoleyPcm } from '../../src/game/modcar/foleyPcmRecipes';

function context(sampleRate: number) {
  const made: Float32Array[] = [];
  const ctx = { sampleRate, createGain: () => ({connect() {}}),
    createBuffer(_channels:number,length:number,rate:number) {
      const data=new Float32Array(length);made.push(data);
      return {length,sampleRate:rate,duration:length/rate,copyToChannel:(source:Float32Array)=>data.set(source),getChannelData:()=>data};
    },
  } as unknown as BaseAudioContext;
  return {ctx,made};
}

it('worker recipe variants are bit-identical to the original Foley.buffers path at actual sample rates', () => {
  const cases: Array<[FoleyShot | FoleyLoop, FoleyOpts]> = [
    ...(['door_open','door_close','part_pickup','part_setdown','part_install','key_turn','handbrake_pull','gear_shift','ratchet','latch'] as const).map(kind => [kind,{}] as [typeof kind,FoleyOpts]),
    ['roll_asphalt',{}],['roll_wet',{}],['roll_gravel',{}],['skid_asphalt',{}],
    ['tyre_burst',{}],['flat_flap',{}],['rim_grind',{}],['rare_glint',{}],['wreck_creak',{}],
    ['loot_reveal',{tier:5}],['flake_drop',{}],['chop',{}],
    ['door_close',{material:'metal'}],['part_pickup',{mass:31}],['pour',{liquid:'oil'}],
  ];
  for (const sampleRate of [44100,48000,96000]) for(const [kind,opts] of cases) {
    const legacy=context(sampleRate);
    new Foley(legacy.ctx,{} as AudioNode).warm([kind],opts);
    const worker=renderFoleyPcm({kind,opts,variants:foleyVariants(kind)},sampleRate);
    expect(worker.key).toBe(foleyKey(kind,opts));
    expect(worker.samples.length).toBe(legacy.made.length);
    for(let i=0;i<worker.samples.length;i++){
      const expected=legacy.made[i],actual=worker.samples[i];
      expect(actual.length).toBe(expected.length);
      // Byte words catch signed zero/NaN payload differences, not merely perceptual equality.
      expect(new Uint32Array(actual.buffer,actual.byteOffset,actual.length)).toEqual(new Uint32Array(expected.buffer));
    }
  }
},60000);
