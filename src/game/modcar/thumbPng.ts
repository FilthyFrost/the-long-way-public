import { thumbBlobUrl } from './thumbPngPixels';

/** One unchanged WebGL canvas snapshot at a time; PNG encode/readback happens off the game thread. */
export class ThumbPng {
  readonly stats = { requested: 0, completed: 0, failed: 0, fallback: 0, snapshotMaxMs: 0, workerMaxMs: 0, totalMaxMs: 0, mode: 'idle', reason: '' };
  private worker: Worker | null = null;
  private triedWorker = false;
  private disposed = false;
  private working = false;
  private serial = 0;
  private cancel: (() => void) | null = null;
  private pending: { id: number; finish: (url: string | null) => void } | null = null;

  private ensureWorker(): Worker | null {
    if (this.triedWorker) return this.worker;
    this.triedWorker = true;
    try {
      const worker = new Worker(new URL('./thumbPngWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ id: number; url: string | null; ms?: number }>) => {
        if (event.data.id !== this.pending?.id) return;
        this.stats.workerMaxMs = Math.max(this.stats.workerMaxMs, event.data.ms ?? 0);
        this.pending.finish(event.data.url);
      };
      worker.onerror = worker.onmessageerror = () => {
        this.stats.reason = 'PNG worker failed';
        this.pending?.finish(null); this.worker?.terminate(); this.worker = null;
      };
      this.worker = worker;
    } catch { this.stats.reason = 'PNG worker unavailable'; }
    return this.worker;
  }

  dispose(): void {
    this.disposed = true; this.cancel?.(); this.pending?.finish(null);
    this.worker?.terminate(); this.worker = null;
  }

  async capture(canvas: HTMLCanvasElement): Promise<string | null> {
    if (this.working || this.disposed) return null;
    this.working = true; this.stats.requested++;
    const started = performance.now();
    let url: string | null = null;
    try {
      const worker = this.ensureWorker();
      if (worker && typeof createImageBitmap === 'function') {
        // Invoke before the first await. The queued snapshot is this exact rendered icon.
        let bitmap: ImageBitmap | null = null;
        try {
          const at = performance.now();
          const snapshot = createImageBitmap(canvas);
          this.stats.snapshotMaxMs = Math.max(this.stats.snapshotMaxMs, performance.now() - at);
          bitmap = await this.waitBitmap(snapshot);
        } catch (error) { this.stats.reason = String(error); }
        if (bitmap) {
          if (this.disposed) { bitmap.close(); return null; }
          this.stats.mode = 'worker-bitmap';
          url = await this.encode(worker, bitmap);
        }
      }
      if (!url && !this.disposed) {
        // Capability/error fallback remains asynchronous and uses the identical preserved canvas.
        this.stats.mode = 'canvas-blob'; this.stats.fallback++;
        url = await this.canvasBlob(canvas);
      }
      if (this.disposed) return null;
      if (url) this.stats.completed++; else this.stats.failed++;
      return url;
    } catch (error) { this.stats.reason = String(error); this.stats.failed++; return null; }
    finally { this.working = false; this.stats.totalMaxMs = Math.max(this.stats.totalMaxMs, performance.now() - started); }
  }

  private waitBitmap(snapshot: Promise<ImageBitmap>): Promise<ImageBitmap | null> {
    return new Promise(resolve => {
      let ended = false;
      const finish = (bitmap: ImageBitmap | null): void => {
        if (ended) { bitmap?.close(); return; }
        ended = true; clearTimeout(timer); this.cancel = null; resolve(bitmap);
      };
      const timer = setTimeout(() => { this.stats.reason = 'Bitmap snapshot timeout'; finish(null); }, 10000);
      this.cancel = () => finish(null);
      snapshot.then(bitmap => finish(bitmap), () => finish(null));
    });
  }

  private encode(worker: Worker, bitmap: ImageBitmap): Promise<string | null> {
    const id = ++this.serial;
    return new Promise(resolve => {
      let ended = false;
      const finish = (url: string | null): void => {
        if (ended) return; ended = true; clearTimeout(timer); this.pending = null; resolve(url);
      };
      const timer = setTimeout(() => { this.stats.reason = 'PNG worker timeout'; worker.terminate(); if (this.worker === worker) this.worker = null; finish(null); }, 10000);
      this.pending = { id, finish };
      try { worker.postMessage({ id, bitmap }, [bitmap]); }
      catch { bitmap.close(); finish(null); }
    });
  }

  private canvasBlob(canvas: HTMLCanvasElement): Promise<string | null> {
    return new Promise(resolve => {
      let ended = false;
      const finish = (url: string | null): void => {
        if (ended) return; ended = true; clearTimeout(timer); this.cancel = null; resolve(url);
      };
      const timer = setTimeout(() => finish(null), 10000);
      this.cancel = () => finish(null);
      try { canvas.toBlob(blob => {
        if (ended || this.disposed) return finish(null);
        if (!blob) return finish(null);
        void thumbBlobUrl(blob).then(finish, () => finish(null));
      }, 'image/png'); } catch { finish(null); }
    });
  }
}
