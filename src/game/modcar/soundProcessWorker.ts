import { momentaryMax, rmsOf, type Loudness } from '../../core/audio/loudness';

interface Job {
  id: number;
  channels: Float32Array[];
  sampleRate: number;
  stereo: boolean;
  needLoud: boolean;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(msg: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const { id, channels, sampleRate, stereo, needLoud } = e.data;
  try {
    const len = channels[0]?.length ?? 0;
    let monoBuf: Float32Array | null = null;
    if (!stereo && channels.length > 1) {
      monoBuf = new Float32Array(len);
      for (let c = 0; c < channels.length; c++) {
        const ch = channels[c];
        for (let i = 0; i < len; i++) monoBuf[i] += ch[i];
      }
      const k = 1 / channels.length;
      for (let i = 0; i < len; i++) monoBuf[i] *= k;
    }
    const x = monoBuf ?? channels[0];
    const loud: Loudness | null = needLoud && x
      ? { rms: rmsOf(x), max: momentaryMax(x, sampleRate), dur: len / sampleRate }
      : null;
    if (monoBuf) {
      ctx.postMessage({ id, mono: monoBuf, loud }, [monoBuf.buffer]);
    } else {
      ctx.postMessage({ id, mono: null, loud }, []);
    }
  } catch {
    ctx.postMessage({ id, mono: null, loud: null }, []);
  }
};
