import { renderSong, type Song } from './songSynth';

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const inflight = new Map<number, { resolve: (pcm: Float32Array) => void; song: Song; sr: number }>();

function failAllToSync(): void {
  workerFailed = true;
  if (worker) {
    worker.terminate();
    worker = null;
  }
  const jobs = [...inflight.values()];
  inflight.clear();
  for (const j of jobs) {
    setTimeout(() => j.resolve(renderSong(j.song, j.sr)), 0);
  }
}

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker !== 'function') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./songRenderWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; pcm: Float32Array | null }>) => {
      const entry = inflight.get(e.data.id);
      if (!entry) return;
      inflight.delete(e.data.id);
      if (e.data.pcm instanceof Float32Array && e.data.pcm.length > 0) {
        entry.resolve(e.data.pcm);
      } else {
        setTimeout(() => entry.resolve(renderSong(entry.song, entry.sr)), 0);
      }
    };
    worker.onerror = () => failAllToSync();
    worker.onmessageerror = () => failAllToSync();
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

/** Render a synthesized song off the main thread when Web Workers are available. */
export function renderSongAsync(song: Song, sr: number): Promise<Float32Array> {
  const w = getWorker();
  if (!w) {
    return new Promise((resolve) => {
      setTimeout(() => resolve(renderSong(song, sr)), 0);
    });
  }
  const id = nextId++;
  return new Promise((resolve) => {
    inflight.set(id, { resolve, song, sr });
    try {
      w.postMessage({ id, song, sampleRate: sr });
    } catch {
      inflight.delete(id);
      setTimeout(() => resolve(renderSong(song, sr)), 0);
    }
  });
}
