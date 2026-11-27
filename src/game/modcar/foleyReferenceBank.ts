/** Exact synthetic-reference loudness, prepared by a worker before live play. */
import { installFoleyReferences } from './foleyReferenceCache';
export interface FoleyReferenceReceipt {
  sampleRate: number; status: 'working' | 'ready' | 'fallback'; count: number; ms: number; reason?: string;
}
const pending = new Map<number, Promise<FoleyReferenceReceipt>>();
const receipts = new Map<number, FoleyReferenceReceipt>();

export function foleyReferenceReceipt(sampleRate: number): FoleyReferenceReceipt | null {
  const receipt = receipts.get(sampleRate);
  return receipt ? { ...receipt } : null;
}

export function prepareFoleyReferences(sampleRate: number): Promise<FoleyReferenceReceipt> {
  const existing = pending.get(sampleRate);
  if (existing) return existing;
  const started = performance.now();
  receipts.set(sampleRate, { sampleRate, status: 'working', count: 0, ms: 0 });
  const promise = new Promise<FoleyReferenceReceipt>((resolve) => {
    let worker: Worker | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = (entries: Array<[string, number]> | null, reason?: string): void => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      worker?.terminate();
      if (entries) installFoleyReferences(sampleRate, entries);
      const receipt: FoleyReferenceReceipt = { sampleRate, status: entries ? 'ready' : 'fallback',
        count: entries?.length ?? 0, ms: performance.now() - started, ...(reason ? { reason } : {}) };
      receipts.set(sampleRate, receipt);
      resolve(receipt);
    };
    try {
      if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw Error('Invalid sample rate');
      worker = new Worker(new URL('./foleyReferenceWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ sampleRate: number; entries?: Array<[string, number]>; error?: string }>) => {
        const data = event.data;
        if (!data || data.sampleRate !== sampleRate || !Array.isArray(data.entries) || !data.entries.length ||
            data.entries.some(e => !Array.isArray(e) || typeof e[0] !== 'string' || !Number.isFinite(e[1]) || e[1] < 0)) {
          finish(null, data?.error ?? 'Invalid worker response');
          return;
        }
        finish(data.entries);
      };
      worker.onerror = () => finish(null, 'Reference worker failed');
      worker.onmessageerror = () => finish(null, 'Reference worker message failed');
      // A failed worker must never trap the loading screen. Legacy synthesis is the fallback.
      timer = setTimeout(() => finish(null, 'Reference worker timed out'), 30000);
      worker.postMessage({ sampleRate });
    } catch (error) { finish(null, String(error)); }
  });
  pending.set(sampleRate, promise);
  return promise;
}
