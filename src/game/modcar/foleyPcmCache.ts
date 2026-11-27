/** Actual-context AudioBuffers, fully installed before play. No worker imports here. */
const banks = new WeakMap<BaseAudioContext, Map<string, AudioBuffer[]>>();
export function preparedFoleyBuffers(ctx: BaseAudioContext, key: string): AudioBuffer[] | undefined {
  return banks.get(ctx)?.get(key);
}
export function installFoleyBuffers(ctx: BaseAudioContext, bank: Map<string, AudioBuffer[]>): void {
  banks.set(ctx, bank);
}
