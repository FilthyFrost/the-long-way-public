import { popSample, blowOffSample, rodKnockSample, solenoidSample } from './engineAudio';
import { noise, Rng } from './synth';

/** Original AudioEngine.start white-noise recipe, unchanged integer sequence. */
export function renderMixNoise(sampleRate: number): Float32Array {
  const data = new Float32Array(sampleRate * 2);
  let s = 22222;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    data[i] = (s >>> 8) / 8388608 - 1;
  }
  return data;
}
/** Original EngineVoice constructor recipes and order; no playback RNG touched. */
export function renderEnginePcm(sampleRate: number): Float32Array[] {
  const arrays: Float32Array[] = [noise(sampleRate * 2, new Rng(0xabcdef)), renderMixNoise(sampleRate)];
  for (let k = 0; k < 6; k++) arrays.push(popSample(sampleRate, 101 + k, k % 3 === 2));
  for (const size of [0, .5, 1]) for (let k = 0; k < 2; k++) arrays.push(blowOffSample(sampleRate, 211 + k + size * 10, size));
  for (let k = 0; k < 3; k++) arrays.push(rodKnockSample(sampleRate, 307 + k));
  arrays.push(solenoidSample(sampleRate, 401));
  return arrays;
}
