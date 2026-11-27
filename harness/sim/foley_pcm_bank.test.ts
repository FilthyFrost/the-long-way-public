import { afterEach, expect, it, vi } from 'vitest';
import { Foley, foleyKey, foleyVariants } from '../../src/game/modcar/foley';
import { prepareFoleyPcm } from '../../src/game/modcar/foleyPcmPrepare';
import { installFoleyBuffers, preparedFoleyBuffers } from '../../src/game/modcar/foleyPcmCache';
import type { FoleyPcmJob } from '../../src/game/modcar/foleyPcmRecipes';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function context(sampleRate = 48000) {
  const copy = vi.fn();
  const create = vi.fn((_channels: number, length: number, rate: number) => ({
    length, sampleRate: rate, copyToChannel: copy,
  }));
  const ctx = { sampleRate, createBuffer: create, createGain: () => ({ connect() {} }) } as unknown as BaseAudioContext;
  return { ctx, create, copy };
}

it('publishes only a complete actual-context bank and directly reuses AudioBuffer identity at first use', async () => {
  const { ctx, create, copy } = context();
  const terminate = vi.fn();
  class WorkerMock {
    onmessage?: (event: { data: unknown }) => void;
    terminate = terminate;
    postMessage({ sampleRate, jobs }: { sampleRate: number; jobs: FoleyPcmJob[] }) {
      let bytes = 0;
      for (const job of jobs) {
        const key = foleyKey(job.kind, job.opts);
        const samples = Array.from({ length: job.variants }, () => new Float32Array([0, -.25, .5]));
        bytes += samples.reduce((sum, item) => sum + item.byteLength, 0);
        this.onmessage?.({ data: { type: 'entry', sampleRate, key, samples } });
        expect(preparedFoleyBuffers(ctx, key)).toBeUndefined();
      }
      this.onmessage?.({ data: { type: 'done', sampleRate, count: jobs.length, bytes } });
    }
  }
  vi.stubGlobal('Worker', WorkerMock);
  const first = prepareFoleyPcm(ctx);
  expect(prepareFoleyPcm(ctx)).toBe(first);
  const receipt = await first;
  expect(receipt.status).toBe('ready');
  expect(receipt.keys).toBeGreaterThan(200);
  expect(receipt.buffers).toBe(create.mock.calls.length);
  expect(terminate).toHaveBeenCalledOnce();
  const key = foleyKey('door_open', {}), bank = preparedFoleyBuffers(ctx, key);
  expect(bank?.length).toBe(foleyVariants('door_open'));
  create.mockClear(); copy.mockClear();
  const foley = new Foley(ctx, {} as AudioNode);
  foley.warm(['door_open']); foley.warm(['door_open']);
  expect(create).not.toHaveBeenCalled(); expect(copy).not.toHaveBeenCalled();
  expect((foley as unknown as {cache: Map<string, AudioBuffer[]>}).cache.get(key)).toBe(bank);
  expect(preparedFoleyBuffers(context().ctx, key)).toBeUndefined();
});

it.each(['wrong-rate', 'duplicate', 'incomplete', 'invalid-samples', 'wrong-count', 'worker-error'])('rejects %s without publishing a partial bank', async fault => {
  const { ctx } = context();
  const terminate = vi.fn();
  class WorkerMock {
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    terminate = terminate;
    postMessage({ sampleRate, jobs }: { sampleRate: number; jobs: FoleyPcmJob[] }) {
      const job = jobs[0], key = foleyKey(job.kind, job.opts);
      const entry = { type: 'entry', sampleRate, key, samples: Array.from({ length: job.variants }, () => new Float32Array([.2])) };
      if (fault === 'wrong-rate') entry.sampleRate++;
      if (fault === 'invalid-samples') entry.samples[0] = new Float32Array(0);
      if (fault === 'wrong-count') entry.samples.pop();
      this.onmessage?.({ data: entry });
      if (fault === 'duplicate') this.onmessage?.({ data: entry });
      if (fault === 'worker-error') this.onerror?.();
      this.onmessage?.({ data: { type: 'done', sampleRate, count: jobs.length, bytes: 0 } });
      expect(preparedFoleyBuffers(ctx, key)).toBeUndefined();
    }
  }
  vi.stubGlobal('Worker', WorkerMock);
  expect((await prepareFoleyPcm(ctx)).status).toBe('fallback');
  expect(terminate).toHaveBeenCalledOnce();
});

it('construction failure and timeout retain the synchronous recipe fallback', async () => {
  vi.stubGlobal('Worker', class { constructor() { throw Error('unavailable'); } });
  const { ctx, create } = context();
  expect((await prepareFoleyPcm(ctx)).status).toBe('fallback');
  new Foley(ctx, {} as AudioNode).warm(['key_turn']);
  expect(create).toHaveBeenCalledTimes(foleyVariants('key_turn'));
  vi.useFakeTimers();
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class { terminate = terminate; postMessage() {} });
  const pending = prepareFoleyPcm(context().ctx);
  await vi.advanceTimersByTimeAsync(30001);
  expect((await pending).reason).toContain('timed out');
  expect(terminate).toHaveBeenCalledOnce();
});

it('an unexpected prepared variant count falls back to the original full recipe', () => {
  const { ctx, create } = context();
  installFoleyBuffers(ctx, new Map([[foleyKey('door_open', {}), []]]));
  new Foley(ctx, {} as AudioNode).warm(['door_open']);
  expect(create).toHaveBeenCalledTimes(foleyVariants('door_open'));
});
