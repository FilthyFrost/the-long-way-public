import { buildFoleyReferences } from './foleyReferenceRecipes';

self.onmessage = (event: MessageEvent<{ sampleRate: number }>) => {
  const { sampleRate } = event.data;
  try {
    self.postMessage({ sampleRate, entries: buildFoleyReferences(sampleRate) });
  } catch (error) {
    self.postMessage({ sampleRate, error: String(error) });
  }
};
