// Kept worker-free so importing the exact recipes in a worker never imports its launcher.
const banks = new Map<number, Map<string, number>>();
export function preparedFoleyLoudness(sampleRate: number, key: string): number | undefined {
  return banks.get(sampleRate)?.get(key);
}
export function installFoleyReferences(sampleRate: number, entries: Array<[string, number]>): void {
  banks.set(sampleRate, new Map(entries));
}
