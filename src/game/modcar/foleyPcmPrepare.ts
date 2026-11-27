import { foleyKey, foleyVariants } from './foley';
import { foleyReferenceEntries } from './foleyReferenceRecipes';
import { installFoleyBuffers } from './foleyPcmCache';
import type { FoleyPcmJob } from './foleyPcmRecipes';

export interface FoleyPcmReceipt { status: 'ready' | 'fallback'; sampleRate: number; keys: number; buffers: number; bytes: number; ms: number; reason?: string; }
const pending = new WeakMap<BaseAudioContext, Promise<FoleyPcmReceipt>>();

/** Run only during loading, using the actual suspended game context; creates no sources or voices. */
export function prepareFoleyPcm(ctx: BaseAudioContext): Promise<FoleyPcmReceipt> {
  const prior = pending.get(ctx);
  if (prior) return prior;
  const jobs = new Map<string, FoleyPcmJob>();
  for (const [kind, opts] of foleyReferenceEntries()) jobs.set(foleyKey(kind, opts), { kind, opts, variants: foleyVariants(kind) });
  const started = performance.now(), sampleRate = ctx.sampleRate;
  const promise = new Promise<FoleyPcmReceipt>((resolve) => {
    let worker: Worker | null = null, timer: ReturnType<typeof setTimeout> | undefined, done = false;
    let bytes = 0, buffers = 0;
    const bank = new Map<string, AudioBuffer[]>();
    const finish = (ready: boolean, reason?: string): void => {
      if (done) return;
      done = true; if (timer !== undefined) clearTimeout(timer); worker?.terminate();
      if (ready) installFoleyBuffers(ctx, bank);
      const receipt: FoleyPcmReceipt = { status: ready ? 'ready' : 'fallback', sampleRate, keys: bank.size, buffers, bytes, ms: performance.now()-started, ...(reason ? {reason} : {}) };
      if (!ready) bank.clear();
      resolve(receipt);
    };
    try {
      worker = new Worker(new URL('./foleyPcmWorker.ts', import.meta.url), {type:'module'});
      worker.onmessage = (event: MessageEvent) => {
        if (done) return;
        const data = event.data;
        try {
          if (!data || data.sampleRate !== sampleRate) throw Error('Invalid PCM worker sample rate');
          if (data.type === 'entry') {
            const job = jobs.get(data.key);
            if (!job || bank.has(data.key) || !Array.isArray(data.samples) || data.samples.length !== job.variants) throw Error('Invalid PCM worker recipe');
            const list: AudioBuffer[] = [];
            for (const pcm of data.samples) {
              if (!(pcm instanceof Float32Array) || !pcm.length) throw Error('Invalid PCM worker samples');
              const buffer = ctx.createBuffer(1, pcm.length, sampleRate);
              buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
              list.push(buffer); bytes += pcm.byteLength; buffers++;
            }
            bank.set(data.key, list);
          } else if (data.type === 'done') {
            if (data.count !== jobs.size || bank.size !== jobs.size || data.bytes !== bytes) throw Error('Incomplete PCM worker bank');
            finish(true);
          } else throw Error(data.reason ?? 'Invalid PCM worker response');
        } catch (error) { finish(false, String(error)); }
      };
      worker.onerror = () => finish(false, 'PCM worker failed');
      worker.onmessageerror = () => finish(false, 'PCM worker message failed');
      timer = setTimeout(() => finish(false, 'PCM worker timed out'), 30000);
      worker.postMessage({sampleRate,jobs:[...jobs.values()]});
    } catch (error) { finish(false, String(error)); }
  });
  pending.set(ctx, promise);
  return promise;
}
