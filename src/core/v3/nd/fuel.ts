/**
 * A filling station's pump as Nomad Drive has it (docs/ND/PLAN.md, ND5; its liquid transfer system: gas pump body,
 * gas pump nozzle, nozzle holster): one pump on its island, never filled again, and given for nothing. Its nozzle is
 * taken off the holster into the hands, the hose after it (as long as it needs: never shorter than 2.1 m) as far as
 * eight metres from where it hangs; held to a vehicle's filler or a jerrycan it goes into it (a quarter of a second,
 * a fifth back out), and the second button held runs two litres a second. Let go of, put away or taken too far, it is
 * back on its holster.
 *
 * Unified v10 petrol rule: 100% of pumps, nozzles, cans, and labels serve canonical petrol (`'petrol'` / "汽油"),
 * sharing one single underground petrol tank per gas station (16-28 L in v10, decaying via V10_FUEL_DECAY to 10-18 L).
 */
import { hash2 } from '../../math/rng';
import { CANONICAL_FUEL, type FuelType } from '../../modcar/types';
import { curvesFor } from '../../modcar/v8Curves';

export const ND_FUEL = {
  /** what a legacy pump holds (L) */
  litres: 50,
  /** the least of it a legacy pump is found with (a share of full) */
  low: 0.297,
  /** how fast it runs (L/s) */
  rate: 2,
  /** how far the nozzle goes from its holster before it is pulled back (m) */
  tether: 8,
  /** into a filler and back out again (s) */
  inS: 0.25,
  outS: 0.2,
  /** how near a filler or a can's mouth the nozzle goes into it (m, from the eye) */
  reach: 1.7,
  /** the hose's least length (m) */
  hoseMin: 2.1,
} as const;

/** World v10 single shared underground petrol tank range (0-20 km, decaying via V10_FUEL_DECAY to 10.2-17.9 L by 60 km). */
export const ND_FUEL_V10 = {
  minL: 16,
  maxL: 28,
} as const;

/** Canonical unified fuel display labels (100% petrol / "汽油"). */
export const FUEL_LABEL = { zh: '汽油', en: 'petrol' } as const;

/** Canonical Chinese label for any fuel reference (always "汽油"). */
export function fuelLabelZh(_fuel?: string): string {
  return FUEL_LABEL.zh;
}

/** Check whether a fuel id matches the canonical unified petrol type. */
export function isCanonicalFuel(fuel?: string): boolean {
  return fuel === undefined || fuel === CANONICAL_FUEL;
}

/**
 * What a station's single underground petrol tank has in it when it is first come to (L):
 * the same every visit to the place. In World v10 (`version >= 10`), scales 16-28 L by `V10_FUEL_DECAY(s)`
 * (16-28 L through 20 km -> 10.2-17.9 L by 60 km); legacy calls without `version >= 10` keep 14.9-50 L.
 */
export function pumpFound(siteSeed: number, worldSeed: number, s?: number, version?: number): number {
  const k = (hash2(siteSeed | 0, 0xf0e1, worldSeed | 0) >>> 0) / 4294967296;
  if ((version ?? 0) >= 10) {
    const safeS = s !== undefined && Number.isFinite(s) ? Math.max(0, s) : 0;
    const base = ND_FUEL_V10.minL + (ND_FUEL_V10.maxL - ND_FUEL_V10.minL) * k;
    const decay = curvesFor(version!).fuelDecay(safeS);
    return Math.round(base * decay * 10) / 10;
  }
  return Math.round(ND_FUEL.litres * (ND_FUEL.low + (1 - ND_FUEL.low) * k) * 10) / 10;
}

/** Which fuel a station's pump gives: 100% unified canonical petrol (`'petrol'`; return typed as transitional `FuelType` for legacy callers). */
export function pumpFuel(_siteSeed?: number, _worldSeed?: number): FuelType {
  return CANONICAL_FUEL;
}

/** how long the hose hangs between the pump and the nozzle `d` metres off (m) */
export function hoseLength(d: number): number {
  return Math.max(ND_FUEL.hoseMin, d + 0.12);
}

/** how much runs in dt seconds: as fast as it runs, no more than there is nor than there is room for */
export function runFor(dt: number, left: number, room: number): number {
  return Math.max(0, Math.min(ND_FUEL.rate * dt, left, room));
}
