import { installEnginePcm } from './enginePcmCache';
export interface EnginePcmReceipt {status: 'ready' | 'fallback'; sampleRate: number; buffers: number; bytes: number; ms: number; reason?: string;}
const pending = new WeakMap<BaseAudioContext, Promise<EnginePcmReceipt>>();
/** Loading-only, no AudioNodes or sources created. A partial bank is never published. */
export function prepareEnginePcm(ctx: BaseAudioContext): Promise<EnginePcmReceipt> {
  const prior = pending.get(ctx); if (prior) return prior;
  const sampleRate = ctx.sampleRate, began = performance.now();
  const promise = new Promise<EnginePcmReceipt>(resolve => {
    let done = false, worker: Worker | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (status: 'ready' | 'fallback', buffers = 0, bytes = 0, reason?: string): void => {
      if (done) return; done = true;
      if (timer !== undefined) clearTimeout(timer);
      worker?.terminate();
      resolve({status,sampleRate,buffers,bytes,ms:performance.now()-began,...(reason ? {reason} : {})});
    };
    try {
      worker = new Worker(new URL('./enginePcmWorker.ts', import.meta.url), {type:'module'});
      worker.onmessage = (event: MessageEvent) => {
        if (done) return;
        try {
          const {samples, sampleRate: rate} = event.data ?? {};
          if (rate !== sampleRate || !Array.isArray(samples) || samples.length !== 18 || samples.some(x => !(x instanceof Float32Array) || !x.length)) throw Error('Invalid engine PCM bank');
          if (samples[0].length !== sampleRate * 2 || samples[1].length !== sampleRate * 2) throw Error('Invalid engine noise length');
          let bytes = 0;
          const list: AudioBuffer[] = samples.map((x: Float32Array<ArrayBuffer>) => {
            const b = ctx.createBuffer(1, x.length, sampleRate);
            b.copyToChannel(x, 0); bytes += x.byteLength; return b;
          });
          installEnginePcm(ctx, {noise:list[0],mixNoise:list[1],pops:list.slice(2,8),blowOffs:list.slice(8,14),knocks:list.slice(14,17),click:list[17]});
          finish('ready', list.length, bytes);
        } catch(error) { finish('fallback',0,0,String(error)); }
      };
      worker.onerror = worker.onmessageerror = () => finish('fallback',0,0,'Engine PCM worker failed');
      timer = setTimeout(() => finish('fallback',0,0,'Engine PCM worker timed out'), 30000);
      worker.postMessage({sampleRate});
    } catch(error) { finish('fallback',0,0,String(error)); }
  });
  pending.set(ctx,promise);return promise;
}
