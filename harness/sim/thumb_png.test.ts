import { afterEach, expect, it, vi } from 'vitest';
import { ThumbPng } from '../../src/game/modcar/thumbPng';
import { encodeThumbBitmap } from '../../src/game/modcar/thumbPngPixels';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const turn = (): Promise<void> => new Promise(resolve => setImmediate(resolve));
function fixture(failWorker = false) {
  const sent: { id: number; bitmap: ImageBitmap }[] = [];
  const workers: WorkerMock[] = [];
  class WorkerMock {
    onmessage?: (event: { data: { id: number; url: string | null; ms: number } }) => void;
    onerror?: () => void; onmessageerror?: () => void;
    terminate = vi.fn();
    constructor() { if (failWorker) throw Error('no worker'); workers.push(this); }
    postMessage(message: { id: number; bitmap: ImageBitmap }, transfer: unknown[]) { expect(transfer).toEqual([message.bitmap]); sent.push(message); }
  }
  vi.stubGlobal('Worker', WorkerMock);
  const bitmap = { width: 176, height: 132, close: vi.fn() } as unknown as ImageBitmap;
  const snapshot = vi.fn(async () => bitmap); vi.stubGlobal('createImageBitmap', snapshot);
  const toBlob = vi.fn((done: (blob: Blob) => void, type: string) => { expect(type).toBe('image/png'); done(new Blob([new Uint8Array([1,2,3])], { type })); });
  const canvas = { width: 176, height: 132, toBlob, toDataURL: vi.fn(() => { throw Error('synchronous encoding forbidden'); }) } as unknown as HTMLCanvasElement;
  const codec = new ThumbPng();
  return { codec, canvas, bitmap, snapshot, sent, workers, toBlob };
}

it('snapshots the same canvas before yielding and transfers the exact bitmap to a PNG worker', async () => {
  const f=fixture(), result=f.codec.capture(f.canvas);
  expect(f.snapshot).toHaveBeenCalledWith(f.canvas);
  expect(await f.codec.capture(f.canvas)).toBeNull(); // only one source image can own the canvas
  await turn();
  expect(f.sent).toEqual([{id:1,bitmap:f.bitmap}]);
  f.workers[0].onmessage!({data:{id:1,url:'data:image/png;base64,exact',ms:2}});
  expect(await result).toBe('data:image/png;base64,exact');
  expect(f.toBlob).not.toHaveBeenCalled(); expect(f.canvas.toDataURL).not.toHaveBeenCalled();
  expect(f.bitmap.close).not.toHaveBeenCalled();
  expect(f.codec.stats).toMatchObject({completed:1,mode:'worker-bitmap',workerMaxMs:2});
  f.codec.dispose();
});

it('ignores a stale response id and falls back asynchronously when the worker fails', async () => {
  const f=fixture(), result=f.codec.capture(f.canvas); await turn();
  f.workers[0].onmessage!({data:{id:999,url:'wrong',ms:1}});
  expect(f.codec.stats.completed).toBe(0);
  f.workers[0].onerror!();
  expect(await result).toBe('data:image/png;base64,AQID');
  expect(f.toBlob).toHaveBeenCalledOnce(); expect(f.canvas.toDataURL).not.toHaveBeenCalled();
  expect(f.workers[0].terminate).toHaveBeenCalledOnce();
});

it('uses PNG toBlob when worker capability is unavailable', async () => {
  const f=fixture(true); expect(await f.codec.capture(f.canvas)).toBe('data:image/png;base64,AQID');
  expect(f.snapshot).not.toHaveBeenCalled(); expect(f.codec.stats.fallback).toBe(1);
});

it('preserves a picture through the asynchronous fallback if bitmap snapshot throws', async () => {
  const f=fixture(); f.snapshot.mockImplementation(()=>{throw Error('snapshot unavailable');});
  expect(await f.codec.capture(f.canvas)).toBe('data:image/png;base64,AQID');
  expect(f.toBlob).toHaveBeenCalledOnce(); expect(f.canvas.toDataURL).not.toHaveBeenCalled(); f.codec.dispose();
});

it('cancels pending worker work without producing a late thumbnail', async () => {
  const f=fixture(), result=f.codec.capture(f.canvas); await turn(); f.codec.dispose();
  expect(await result).toBeNull();
  f.workers[0].onmessage!({data:{id:1,url:'late',ms:1}});
  expect(await f.codec.capture(f.canvas)).toBeNull(); expect(f.toBlob).not.toHaveBeenCalled();
});

it('closes a bitmap that arrives after disposal', async () => {
  const f=fixture(); let finish!: (value: ImageBitmap)=>void;
  f.snapshot.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const result=f.codec.capture(f.canvas); f.codec.dispose(); expect(await result).toBeNull();
  finish(f.bitmap); await turn(); expect(f.bitmap.close).toHaveBeenCalledOnce(); expect(f.sent).toHaveLength(0);
});

it('bounds a stalled worker and releases the queue through the async fallback', async () => {
  const f=fixture(); vi.useFakeTimers(); const result=f.codec.capture(f.canvas);
  await vi.advanceTimersByTimeAsync(10001);
  expect(await result).toBe('data:image/png;base64,AQID');
  expect(f.workers[0].terminate).toHaveBeenCalledOnce(); expect(f.codec.stats.reason).toBe('PNG worker timeout');
});

it('worker encoding uses original dimensions, sRGB, PNG, no resize and closes the transferred bitmap', async () => {
  const bitmap={width:176,height:132,close:vi.fn()} as unknown as ImageBitmap;
  const draw=vi.fn(), encode=vi.fn(async()=>new Blob([new Uint8Array([7,8,9])],{type:'image/png'}));
  class Canvas {
    constructor(w:number,h:number){expect([w,h]).toEqual([176,132]);}
    getContext(kind:string,options:unknown){expect(kind).toBe('2d');expect(options).toEqual({colorSpace:'srgb'});return{drawImage:draw};}
    convertToBlob=encode;
  }
  vi.stubGlobal('OffscreenCanvas',Canvas);
  expect(await encodeThumbBitmap(bitmap)).toBe('data:image/png;base64,BwgJ');
  expect(draw).toHaveBeenCalledWith(bitmap,0,0);expect(encode).toHaveBeenCalledWith({type:'image/png'});
  expect(bitmap.close).toHaveBeenCalledOnce();
});
