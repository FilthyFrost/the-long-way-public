import { renderSong, type Song } from './songSynth';

interface Job {
  id: number;
  song: Song;
  sampleRate: number;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(msg: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const { id, song, sampleRate } = e.data;
  try {
    const pcm = renderSong(song, sampleRate);
    ctx.postMessage({ id, pcm }, [pcm.buffer]);
  } catch {
    ctx.postMessage({ id, pcm: null }, []);
  }
};
