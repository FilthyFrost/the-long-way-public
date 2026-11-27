import { encodeSaveBitmap, encodeSavePixels } from './saveShotPixels';

const yieldTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** One exact framebuffer snapshot in flight; never wait synchronously for the GPU. */
export class SaveShot {
  private worker: Worker | null = null;
  private disposed = false;
  private working = false;
  private pack: WebGLBuffer | null = null;
  private packBytes = 0;
  private gl: WebGL2RenderingContext | null = null;
  private finishWorker: ((url: string | null) => void) | null = null;

  constructor(private readonly bitmapSnapshot = typeof location === 'undefined' || new URLSearchParams(location.search).get('saveshot') !== 'pbo') {
    try {
      this.worker = new Worker(new URL('./saveShotWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<{ url: string | null }>) => this.finishWorker?.(event.data.url);
      this.worker.onerror = this.worker.onmessageerror = () => {
        this.finishWorker?.(null);
        this.worker?.terminate();
        this.worker = null;
      };
    } catch {
      // OffscreenCanvas can still encode asynchronously when workers are unavailable.
    }
  }

  get busy(): boolean { return this.working; }

  /** Reserve native-resolution storage while the loading card is still up. */
  prepare(gl: WebGL2RenderingContext, width: number, height: number): void {
    if (this.working || this.disposed || gl.isContextLost()) return;
    if (this.bitmapSnapshot && typeof createImageBitmap === 'function') return;
    this.reserve(gl, width * height * 4);
  }

  private reserve(gl: WebGL2RenderingContext, bytes: number): void {
    this.gl = gl;
    this.pack ??= gl.createBuffer();
    if (!this.pack || this.packBytes === bytes) return;
    const previous = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pack);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      this.packBytes = bytes;
    } finally {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, previous);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.finishWorker?.(null);
    this.worker?.terminate();
    this.worker = null;
    if (!this.working && this.pack) {
      this.gl?.deleteBuffer(this.pack);
      this.pack = null;
    }
  }

  async capture(gl: WebGL2RenderingContext, width: number, height: number): Promise<string | null> {
    if (this.working || this.disposed || width < 1 || height < 1 || gl.isContextLost()) return null;
    this.working = true;
    let buffer: WebGLBuffer | null = null, fence: WebGLSync | null = null;
    try {
      if (this.bitmapSnapshot && typeof createImageBitmap === 'function') {
        // Snapshot invocation happens before the first await, while this frame
        // is still in the default framebuffer. Its pixels are never read by JS
        // on the main thread. Same-frame JPEG bytes match the legacy Canvas path.
        const bitmap = await createImageBitmap(gl.canvas);
        if (this.disposed || gl.isContextLost()) { bitmap.close(); return null; }
        if (!this.worker) return await encodeSaveBitmap(bitmap);
        return await new Promise<string | null>((resolve) => {
          this.finishWorker = resolve;
          try {
            this.worker!.postMessage({ bitmap }, [bitmap]);
          } catch {
            bitmap.close();
            resolve(null);
          }
        });
      }
      const bytes = width * height * 4;
      this.reserve(gl, bytes);
      buffer = this.pack;
      if (!buffer) return null;
      const previous = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
      try {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        // Enqueued during the same render callback, before the browser can clear
        // its backbuffer. The asynchronous result is this frame, not a later one.
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      } finally {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, previous);
      }
      if (!fence) return null;
      gl.flush();
      for (;;) {
        await yieldTask();
        if (this.disposed || gl.isContextLost()) return null;
        const status = gl.clientWaitSync(fence, 0, 0);
        if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) break;
        if (status === gl.WAIT_FAILED) return null;
      }
      gl.deleteSync(fence);
      fence = null;
      const pixels = new Uint8Array(bytes);
      // Copy in bounded pieces so a native-resolution image cannot turn into
      // another long main-thread task after the fence has completed.
      const chunk = 512 * 1024;
      for (let offset = 0; offset < bytes; offset += chunk) {
        if (this.disposed || gl.isContextLost()) return null;
        const previous = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
        try {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, offset, pixels, offset, Math.min(chunk, bytes - offset));
        } finally {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, previous);
        }
        await yieldTask();
      }
      buffer = null;
      if (!this.worker) return await encodeSavePixels(pixels.buffer, width, height);
      return await new Promise<string | null>((resolve) => {
        this.finishWorker = resolve;
        this.worker!.postMessage({ pixels: pixels.buffer, width, height }, [pixels.buffer]);
      });
    } catch {
      return null;
    } finally {
      if (fence) gl.deleteSync(fence);
      if (this.disposed && this.pack) {
        gl.deleteBuffer(this.pack);
        this.pack = null;
      }
      this.finishWorker = null;
      this.working = false;
    }
  }
}
