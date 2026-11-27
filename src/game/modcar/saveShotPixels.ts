/** WebGL rows run bottom-up; Canvas ImageData runs top-down. */
export function flipSaveRows(pixels: Uint8ClampedArray, width: number, height: number): void {
  const stride = width * 4;
  const row = new Uint8ClampedArray(stride);
  for (let y = 0; y < Math.floor(height / 2); y++) {
    const top = y * stride, bottom = (height - y - 1) * stride;
    row.set(pixels.subarray(top, top + stride));
    pixels.copyWithin(top, bottom, bottom + stride);
    pixels.set(row, bottom);
  }
}

/** Same Canvas2D resize and JPEG settings as the original save card. */
export async function encodeSavePixels(buffer: ArrayBuffer, width: number, height: number): Promise<string> {
  const pixels = new Uint8ClampedArray(buffer);
  flipSaveRows(pixels, width, height);
  const full = new OffscreenCanvas(width, height);
  const small = new OffscreenCanvas(256, 144);
  const source = full.getContext('2d'), target = small.getContext('2d');
  if (!source || !target) throw new Error('Save picture canvas unavailable');
  source.putImageData(new ImageData(pixels, width, height), 0, 0);
  target.drawImage(full, 0, 0, 256, 144);
  return encodeCanvas(small);
}

/** Snapshot stays GPU-backed until the worker resizes the same source image. */
export async function encodeSaveBitmap(bitmap: ImageBitmap): Promise<string> {
  try {
    const small = new OffscreenCanvas(256, 144);
    const target = small.getContext('2d');
    if (!target) throw new Error('Save picture canvas unavailable');
    target.drawImage(bitmap, 0, 0, 256, 144);
    return await encodeCanvas(small);
  } finally {
    bitmap.close();
  }
}

async function encodeCanvas(canvas: OffscreenCanvas): Promise<string> {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.62 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:${blob.type};base64,${btoa(binary)}`;
}
