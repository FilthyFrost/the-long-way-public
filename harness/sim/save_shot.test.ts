import { afterEach, expect, it, vi } from 'vitest';
import { SaveShot } from '../../src/game/modcar/saveShot';
import { flipSaveRows } from '../../src/game/modcar/saveShotPixels';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('flips exact RGBA rows without changing pixels, including an odd middle row', () => {
  const rows = new Uint8ClampedArray(Array.from({ length: 3 * 2 * 4 }, (_, i) => i));
  flipSaveRows(rows, 2, 3);
  expect([...rows]).toEqual([16,17,18,19,20,21,22,23,8,9,10,11,12,13,14,15,0,1,2,3,4,5,6,7]);
  flipSaveRows(rows, 2, 3);
  expect([...rows]).toEqual(Array.from({ length: 24 }, (_, i) => i));
});

function fixture(bitmapSnapshot = false, workerFailure = false) {
  vi.useFakeTimers();
  const prior = {}, allocated = {};
  let binding: unknown = prior;
  const received: ArrayBuffer[] = [];
  const receivedBitmaps: ImageBitmap[] = [];
  class WorkerMock {
    onmessage?: (event: { data: { url: string } }) => void;
    onerror?: () => void;
    onmessageerror?: () => void;
    terminate = vi.fn();
    postMessage(message: { pixels: ArrayBuffer } | { bitmap: ImageBitmap }) {
      if (workerFailure) { this.onmessageerror?.(); return; }
      if ('bitmap' in message) receivedBitmaps.push(message.bitmap);
      else received.push(message.pixels);
      this.onmessage?.({ data: { url: 'data:image/jpeg;base64,exact' } });
    }
  }
  vi.stubGlobal('Worker', WorkerMock);
  const gl = {
    canvas: {},
    PIXEL_PACK_BUFFER: 1, PIXEL_PACK_BUFFER_BINDING: 2, STREAM_READ: 3, RGBA: 4, UNSIGNED_BYTE: 5,
    SYNC_GPU_COMMANDS_COMPLETE: 6, ALREADY_SIGNALED: 7, CONDITION_SATISFIED: 8, WAIT_FAILED: 9, TIMEOUT_EXPIRED: 10,
    isContextLost: vi.fn(() => false), createBuffer: vi.fn(() => allocated),
    getParameter: vi.fn(() => binding), bindBuffer: vi.fn((_target, buffer) => { binding = buffer; }),
    bufferData: vi.fn(), readPixels: vi.fn(), fenceSync: vi.fn(() => ({})), flush: vi.fn(),
    clientWaitSync: vi.fn().mockReturnValueOnce(10).mockReturnValue(8),
    getBufferSubData: vi.fn((_target, sourceOffset: number, destination: Uint8Array, destinationOffset: number, length: number) => {
      for (let i = 0; i < length; i++) destination[destinationOffset + i] = (sourceOffset + i) % 251;
    }),
    deleteSync: vi.fn(), deleteBuffer: vi.fn(),
  };
  return { gl, capture: new SaveShot(bitmapSnapshot), prior, received, receivedBitmaps, binding: () => binding };
}

it('snapshots this frame before yielding and transfers it without main-thread pixel readback', async () => {
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  const snapshot = vi.fn(async () => bitmap);
  vi.stubGlobal('createImageBitmap', snapshot);
  const f = fixture(true), gl = f.gl as unknown as WebGL2RenderingContext;
  f.capture.prepare(gl, 2560, 1440);
  const done = f.capture.capture(gl, 2560, 1440);
  expect(snapshot).toHaveBeenCalledWith(f.gl.canvas);
  expect(f.capture.busy).toBe(true);
  expect(await done).toBe('data:image/jpeg;base64,exact');
  expect(f.receivedBitmaps).toEqual([bitmap]);
  expect(f.gl.createBuffer).not.toHaveBeenCalled();
  expect(f.gl.readPixels).not.toHaveBeenCalled();
  expect(f.gl.getBufferSubData).not.toHaveBeenCalled();
  expect(bitmap.close).not.toHaveBeenCalled();
  expect(f.capture.busy).toBe(false);
});

it('releases busy state when the worker cannot deserialize a transferred snapshot', async () => {
  vi.stubGlobal('createImageBitmap', async () => ({ close: vi.fn() }));
  const f = fixture(true, true);
  expect(await f.capture.capture(f.gl as unknown as WebGL2RenderingContext, 2560, 1440)).toBeNull();
  expect(f.capture.busy).toBe(false);
});

it('closes a pending bitmap if capture is disposed before its snapshot resolves', async () => {
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  let resolve!: (value: ImageBitmap) => void;
  vi.stubGlobal('createImageBitmap', () => new Promise<ImageBitmap>((done) => { resolve = done; }));
  const f = fixture(true);
  const done = f.capture.capture(f.gl as unknown as WebGL2RenderingContext, 2560, 1440);
  f.capture.dispose();
  resolve(bitmap);
  expect(await done).toBeNull();
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(f.receivedBitmaps).toHaveLength(0);
});

it('queues the current frame, waits for its fence, then copies bounded chunks with GL state restored', async () => {
  const f = fixture(), gl = f.gl as unknown as WebGL2RenderingContext;
  f.capture.prepare(gl, 512, 512);
  const done = f.capture.capture(gl, 512, 512);
  expect(f.capture.busy).toBe(true);
  expect(f.gl.readPixels).toHaveBeenCalledOnce();
  expect(f.gl.getBufferSubData).not.toHaveBeenCalled();
  expect(f.binding()).toBe(f.prior);
  await vi.runAllTimersAsync();
  expect(await done).toBe('data:image/jpeg;base64,exact');
  expect(f.gl.getBufferSubData).toHaveBeenCalledTimes(2);
  expect(f.gl.getBufferSubData.mock.calls.every((call) => call[4] <= 512 * 1024)).toBe(true);
  expect(f.binding()).toBe(f.prior);
  expect(new Uint8Array(f.received[0]).at(-1)).toBe((512 * 512 * 4 - 1) % 251);
  expect(f.capture.busy).toBe(false);
  const again = f.capture.capture(gl, 512, 512);
  await vi.runAllTimersAsync();
  await again;
  expect(f.gl.bufferData).toHaveBeenCalledOnce();
  f.capture.dispose();
  expect(f.gl.deleteBuffer).toHaveBeenCalledOnce();
});

it('cancels a disposed capture and releases its fence/storage without reading or encoding', async () => {
  const f = fixture();
  const done = f.capture.capture(f.gl as unknown as WebGL2RenderingContext, 20, 20);
  f.capture.dispose();
  await vi.runAllTimersAsync();
  expect(await done).toBeNull();
  expect(f.gl.getBufferSubData).not.toHaveBeenCalled();
  expect(f.received).toHaveLength(0);
  expect(f.gl.deleteSync).toHaveBeenCalledOnce();
  expect(f.gl.deleteBuffer).toHaveBeenCalledOnce();
  expect(f.capture.busy).toBe(false);
});
