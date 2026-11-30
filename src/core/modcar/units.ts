/**
 * Pure unit conversion and formatting utilities for speed, distance and temperature.
 * Kept strictly free of DOM / Three.js / browser globals (Gate L0: core-purity.test.ts).
 */

export type SpeedUnit = 'kmh' | 'mph';
export type TempUnit = 'c' | 'f';

export interface UnitPrefs {
  speed: SpeedUnit;
  temp: TempUnit;
}

export const KMH_TO_MPH = 0.621371192237334;

let currentUnits: UnitPrefs = { speed: 'kmh', temp: 'c' };

export function getActiveUnits(): Readonly<UnitPrefs> {
  return currentUnits;
}

export function setActiveUnits(u: Partial<UnitPrefs>): void {
  currentUnits = {
    speed: u.speed === 'mph' ? 'mph' : u.speed === 'kmh' ? 'kmh' : currentUnits.speed,
    temp: u.temp === 'f' ? 'f' : u.temp === 'c' ? 'c' : currentUnits.temp,
  };
}

export function convertSpeed(kmh: number, unit: SpeedUnit = currentUnits.speed): number {
  return unit === 'mph' ? kmh * KMH_TO_MPH : kmh;
}

export function convertDistance(km: number, unit: SpeedUnit = currentUnits.speed): number {
  return unit === 'mph' ? km * KMH_TO_MPH : km;
}

export function convertTemp(c: number, unit: TempUnit = currentUnits.temp): number {
  return unit === 'f' ? c * 1.8 + 32 : c;
}

/** Temperature delta conversion (no +32 offset: +1 °C == +1.8 °F). */
export function convertTempDelta(deltaC: number, unit: TempUnit = currentUnits.temp): number {
  return unit === 'f' ? deltaC * 1.8 : deltaC;
}

export function speedUnitLabel(unit: SpeedUnit = currentUnits.speed): 'km/h' | 'mph' {
  return unit === 'mph' ? 'mph' : 'km/h';
}

export function distUnitLabel(unit: SpeedUnit = currentUnits.speed): 'km' | 'mi' {
  return unit === 'mph' ? 'mi' : 'km';
}

export function tempUnitLabel(unit: TempUnit = currentUnits.temp): '°C' | '°F' {
  return unit === 'f' ? '°F' : '°C';
}

export function formatSpeed(kmh: number, unit: SpeedUnit = currentUnits.speed, decimals = 0): string {
  const v = convertSpeed(kmh, unit);
  return `${decimals > 0 ? v.toFixed(decimals) : Math.round(v)} ${speedUnitLabel(unit)}`;
}

export function formatDistance(km: number, unit: SpeedUnit = currentUnits.speed): string {
  const v = convertDistance(km, unit);
  const s = v >= 10 ? String(Math.round(v)) : v.toFixed(1);
  return `${s} ${distUnitLabel(unit)}`;
}

export function formatTemp(c: number, unit: TempUnit = currentUnits.temp, decimals = 0): string {
  const v = convertTemp(c, unit);
  return `${decimals > 0 ? v.toFixed(decimals) : Math.round(v)} ${tempUnitLabel(unit)}`;
}

export function formatTempDelta(deltaC: number, unit: TempUnit = currentUnits.temp): string {
  const v = convertTempDelta(deltaC, unit);
  const rounded = Math.round(v * 10) / 10;
  const num = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${rounded > 0 ? '+' : ''}${num} ${tempUnitLabel(unit)}`;
}
