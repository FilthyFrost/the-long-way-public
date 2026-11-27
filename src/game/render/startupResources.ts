import type { Clouds } from '../env/clouds';
import { floraCoverMask } from '../scene/flora/atlas';

export interface StartupResourceReceipt {
  cloudMs: number;
  maskMs: number;
  maskBytes: number;
  errors: string[];
}

/** Loading-only preparation of existing resources. Failures retain their original lazy fallback. */
export function prepareStartupResources(clouds: Pick<Clouds, 'prepareTarget'> | null, options: { cloud?: boolean; flora?: boolean } = {}): StartupResourceReceipt {
  const receipt: StartupResourceReceipt = { cloudMs: 0, maskMs: 0, maskBytes: 0, errors: [] };
  if (options.cloud && clouds) {
    try { receipt.cloudMs = clouds.prepareTarget(); }
    catch (error) { receipt.errors.push('cloud: ' + String(error)); }
  }
  if (options.flora) {
    const started = performance.now();
    try { receipt.maskBytes = floraCoverMask().mask.byteLength; }
    catch (error) { receipt.errors.push('flora: ' + String(error)); }
    finally { receipt.maskMs = performance.now() - started; }
  }
  return receipt;
}
