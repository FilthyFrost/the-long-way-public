export interface EnginePcmBank {
  noise: AudioBuffer;
  mixNoise: AudioBuffer;
  pops: AudioBuffer[];
  blowOffs: AudioBuffer[];
  knocks: AudioBuffer[];
  click: AudioBuffer;
}
const banks = new WeakMap<BaseAudioContext, EnginePcmBank>();
export function preparedEnginePcm(ctx: BaseAudioContext): EnginePcmBank | undefined { return banks.get(ctx); }
export function installEnginePcm(ctx: BaseAudioContext, bank: EnginePcmBank): void { banks.set(ctx, bank); }
