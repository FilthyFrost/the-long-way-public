import type { World, WorldWorkerSpec } from '../../core/world/terrain';
import type { WorkerRequest, WorkerResponse } from './worldBuildWorker';

interface WorkerSlot {
  worker: Worker;
  busy: number;
}

type PendingJob =
  | { type: 'terrain'; id: number; epoch: number; key: string; level: number; ix: number; iz: number }
  | { type: 'strip'; id: number; epoch: number; c: number; lod: number; span: number };

export class WorldBuildClient {
  private readonly spec: WorldWorkerSpec | null;
  private readonly pool: WorkerSlot[] = [];
  private readonly inflight = new Map<number, PendingJob>();
  private readonly poolSize: number;
  readonly maxInflight: number;
  private started = false;
  private failed = false;
  private disposed = false;
  private nextId = 1;

  constructor(
    world: World,
    private readonly onResult: (res: WorkerResponse) => void,
    poolSize?: number,
  ) {
    this.spec = typeof Worker === 'function' ? world.toWorkerSpec() : null;
    const hw = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    this.poolSize = poolSize ?? Math.min(4, Math.max(2, hw >> 1));
    this.maxInflight = this.poolSize * 2;
  }

  get available(): boolean {
    return !this.disposed && !this.failed && this.spec !== null;
  }

  get inflightCount(): number {
    return this.inflight.size;
  }

  private ensureStarted(): boolean {
    if (!this.available) return false;
    if (this.started) return this.pool.length > 0;
    this.started = true;
    const spec = this.spec!;
    try {
      for (let i = 0; i < this.poolSize; i++) {
        const worker = new Worker(new URL('./worldBuildWorker.ts', import.meta.url), { type: 'module' });
        const slot: WorkerSlot = { worker, busy: 0 };
        worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
          if (this.disposed || this.failed) return;
          if (slot.busy > 0) slot.busy--;
          const msg = e.data;
          this.inflight.delete(msg.id);
          this.onResult(msg);
        };
        worker.onerror = () => this.failToSync();
        worker.onmessageerror = () => this.failToSync();
        worker.postMessage({ type: 'init', spec } satisfies WorkerRequest);
        this.pool.push(slot);
      }
      return true;
    } catch {
      this.failToSync();
      return false;
    }
  }

  private failToSync(): void {
    if (this.failed) return;
    this.failed = true;
    for (const s of this.pool) {
      try {
        s.worker.terminate();
      } catch {
        // ignore termination error
      }
    }
    this.pool.length = 0;
    const pending = [...this.inflight.values()];
    this.inflight.clear();
    if (!this.disposed) {
      for (const j of pending) {
        this.onResult({ ...j, ok: false });
      }
    }
  }

  private pickSlot(): WorkerSlot | null {
    let best: WorkerSlot | null = null;
    for (const s of this.pool) {
      if (!best || s.busy < best.busy) best = s;
    }
    return best;
  }

  dispatchTerrain(epoch: number, key: string, level: number, ix: number, iz: number): number | null {
    if (!this.ensureStarted()) return null;
    const slot = this.pickSlot();
    if (!slot) return null;
    const id = this.nextId++;
    const job: PendingJob = { type: 'terrain', id, epoch, key, level, ix, iz };
    this.inflight.set(id, job);
    slot.busy++;
    try {
      slot.worker.postMessage(job satisfies WorkerRequest);
      return id;
    } catch {
      this.inflight.delete(id);
      if (slot.busy > 0) slot.busy--;
      this.failToSync();
      return null;
    }
  }

  dispatchStrip(epoch: number, c: number, lod: number, span: number): number | null {
    if (!this.ensureStarted()) return null;
    const slot = this.pickSlot();
    if (!slot) return null;
    const id = this.nextId++;
    const job: PendingJob = { type: 'strip', id, epoch, c, lod, span };
    this.inflight.set(id, job);
    slot.busy++;
    try {
      slot.worker.postMessage(job satisfies WorkerRequest);
      return id;
    } catch {
      this.inflight.delete(id);
      if (slot.busy > 0) slot.busy--;
      this.failToSync();
      return null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.inflight.clear();
    for (const s of this.pool) {
      try {
        s.worker.terminate();
      } catch {
        // ignore
      }
    }
    this.pool.length = 0;
  }
}
