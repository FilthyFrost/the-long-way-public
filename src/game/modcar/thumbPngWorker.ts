import { encodeThumbBitmap } from './thumbPngPixels';

self.onmessage = async (event: MessageEvent<{ id: number; bitmap: ImageBitmap }>) => {
  const { id, bitmap } = event.data;
  const started = performance.now();
  try { self.postMessage({ id, url: await encodeThumbBitmap(bitmap), ms: performance.now() - started }); }
  catch { self.postMessage({ id, url: null, ms: performance.now() - started }); }
};
