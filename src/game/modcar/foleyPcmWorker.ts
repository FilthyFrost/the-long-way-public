import { renderFoleyPcm, type FoleyPcmJob } from './foleyPcmRecipes';

self.onmessage = (event: MessageEvent<{ sampleRate: number; jobs: FoleyPcmJob[] }>) => {
  const { sampleRate, jobs } = event.data;
  try {
    let bytes = 0, count = 0;
    for (const job of jobs) {
      const result = renderFoleyPcm(job, sampleRate);
      bytes += result.samples.reduce((sum, array) => sum + array.byteLength, 0);
      count++;
      // Transfer each recipe as it finishes: no full PCM bank or duplicates retained in the worker.
    self.postMessage({ type: 'entry', sampleRate, ...result }, { transfer: result.samples.map(x => x.buffer) });
    }
    self.postMessage({ type: 'done', sampleRate, count, bytes });
  } catch (error) { self.postMessage({ type: 'error', sampleRate, reason: String(error) }); }
};
