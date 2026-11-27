import { foleyKey, recipe, type FoleyShot, type FoleyLoop, type FoleyOpts } from './foley';
import { Rng } from './synth';

export interface FoleyPcmJob { kind: FoleyShot | FoleyLoop; opts: FoleyOpts; variants: number; }

/** Byte-for-byte the current Foley.buffers seed and recipe, without Web Audio objects. */
export function renderFoleyPcm(job: FoleyPcmJob, sampleRate: number): { key: string; samples: Float32Array<ArrayBuffer>[] } {
  const key = foleyKey(job.kind, job.opts), render = recipe(job.kind, job.opts);
  const samples: Float32Array<ArrayBuffer>[] = [];
  for (let variant = 0; variant < job.variants; variant++) {
    let seed = 7 + variant * 7919;
    for (const c of key) seed = (seed * 31 + c.charCodeAt(0)) | 0;
    samples.push(render(sampleRate, new Rng(seed)) as Float32Array<ArrayBuffer>);
  }
  return { key, samples };
}
