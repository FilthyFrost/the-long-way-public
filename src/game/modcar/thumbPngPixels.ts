/** Native-size sRGB PNG; no resize, quality setting or alpha conversion in JavaScript. */
export async function encodeThumbBitmap(bitmap: ImageBitmap): Promise<string> {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new Error('Thumbnail canvas unavailable');
    context.drawImage(bitmap, 0, 0);
    return await thumbBlobUrl(await canvas.convertToBlob({ type: 'image/png' }));
  } finally { bitmap.close(); }
}

export async function thumbBlobUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:${blob.type};base64,${btoa(binary)}`;
}
