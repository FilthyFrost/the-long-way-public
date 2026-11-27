import { encodeSaveBitmap, encodeSavePixels } from './saveShotPixels';

self.onmessage = async (event: MessageEvent<{ bitmap: ImageBitmap } | { pixels: ArrayBuffer; width: number; height: number }>) => {
  try {
    if ('bitmap' in event.data) {
      self.postMessage({ url: await encodeSaveBitmap(event.data.bitmap) });
      return;
    }
    const { pixels, width, height } = event.data;
    self.postMessage({ url: await encodeSavePixels(pixels, width, height) });
  } catch {
    self.postMessage({ url: null });
  }
};
