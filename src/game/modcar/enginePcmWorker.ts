import { renderEnginePcm } from './enginePcmRecipes';
self.onmessage = (event: MessageEvent<{sampleRate: number}>) => {
  const {sampleRate} = event.data;
  try {
    const samples = renderEnginePcm(sampleRate) as Float32Array<ArrayBuffer>[];
    self.postMessage({sampleRate, samples}, {transfer: samples.map(x => x.buffer)});
  } catch(error) { self.postMessage({sampleRate, error: String(error)}); }
};
