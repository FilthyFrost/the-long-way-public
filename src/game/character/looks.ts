/**
 * Character appearance presets & sanitization for the 3D Character Creator (Phase 4):
 *  - 6 skin tones (indices 0..4 preserved verbatim from original saves, +1 ivory)
 *  - 8 helmet shells (indices 0..5 preserved, +2 new tones)
 *  - 8 helmet racing stripe colors + 3 stripe styles (0=none, 1=single, 2=twin)
 *  - 5 visor tints
 *  - 5 base outfit palettes (`ClothPaint`, index 0 = original `NIGHTDRESS`)
 *
 * Legacy saves containing only `{ skin, helmet }` migrate losslessly via `cleanLook()`.
 */
import * as THREE from 'three';
import { NIGHTDRESS, type ClothPaint } from './clothMaterial';
import { HER_SKIN, type SkinPaint } from './material';

const C = (r: number, g: number, b: number): THREE.Color => new THREE.Color().setRGB(r, g, b);

export interface SkinLook {
  name: string;
  en: string;
  paint: SkinPaint;
}

/** 6 skin tones (index 0 is her original skin; linear paints) */
export const SKINS: readonly SkinLook[] = [
  { name: '深棕', en: 'Deep Umber', paint: HER_SKIN },
  {
    name: '棕',
    en: 'Chestnut',
    paint: {
      lit: C(0.36, 0.2, 0.14),
      shade: C(0.29, 0.15, 0.115),
      deep: C(0.19, 0.09, 0.08),
      palmLit: C(0.55, 0.36, 0.28),
      palmShade: C(0.36, 0.21, 0.17),
      blush: C(0.45, 0.17, 0.13),
    },
  },
  {
    name: '小麦',
    en: 'Wheat',
    paint: {
      lit: C(0.52, 0.32, 0.22),
      shade: C(0.42, 0.24, 0.18),
      deep: C(0.28, 0.15, 0.12),
      palmLit: C(0.68, 0.48, 0.38),
      palmShade: C(0.47, 0.3, 0.24),
      blush: C(0.6, 0.26, 0.2),
    },
  },
  {
    name: '暖白',
    en: 'Warm Fair',
    paint: {
      lit: C(0.7, 0.48, 0.36),
      shade: C(0.56, 0.36, 0.29),
      deep: C(0.38, 0.22, 0.19),
      palmLit: C(0.8, 0.6, 0.5),
      palmShade: C(0.6, 0.42, 0.35),
      blush: C(0.76, 0.38, 0.32),
    },
  },
  {
    name: '瓷白',
    en: 'Porcelain',
    paint: {
      lit: C(0.82, 0.62, 0.52),
      shade: C(0.66, 0.47, 0.42),
      deep: C(0.46, 0.3, 0.28),
      palmLit: C(0.88, 0.7, 0.62),
      palmShade: C(0.7, 0.52, 0.46),
      blush: C(0.86, 0.48, 0.44),
    },
  },
  {
    name: '冷白',
    en: 'Ivory',
    paint: {
      lit: C(0.88, 0.72, 0.66),
      shade: C(0.7, 0.54, 0.52),
      deep: C(0.5, 0.36, 0.37),
      palmLit: C(0.92, 0.78, 0.74),
      palmShade: C(0.74, 0.59, 0.56),
      blush: C(0.9, 0.56, 0.54),
    },
  },
];

export interface StripeLook {
  name: string;
  en: string;
  color: THREE.Color;
}

/** 8 independent racing stripe colors */
export const STRIPES: readonly StripeLook[] = [
  { name: '炽橙', en: 'Blaze Orange', color: C(0.92, 0.3, 0.1) },
  { name: '钴蓝', en: 'Cobalt Blue', color: C(0.1, 0.3, 0.82) },
  { name: '焦棕', en: 'Espresso', color: C(0.33, 0.17, 0.08) },
  { name: '象牙白', en: 'Ivory White', color: C(0.9, 0.88, 0.84) },
  { name: '耀金', en: 'Rally Gold', color: C(0.9, 0.68, 0.18) },
  { name: '猩红', en: 'Crimson', color: C(0.85, 0.12, 0.1) },
  { name: '薄荷', en: 'Mint', color: C(0.2, 0.74, 0.58) },
  { name: '炭黑', en: 'Carbon', color: C(0.08, 0.08, 0.09) },
];

export type StripeStyle = 0 | 1 | 2;

export const STRIPE_STYLES: readonly { id: StripeStyle; name: string; en: string }[] = [
  { id: 0, name: '无条纹', en: 'None' },
  { id: 1, name: '单条纹', en: 'Single' },
  { id: 2, name: '双赛车条', en: 'Twin' },
];

export interface HelmetLook {
  name: string;
  en: string;
  shellLit: THREE.Color;
  shellShade: THREE.Color;
  stripe: THREE.Color;
  defaultStripe: number;
}

/** 8 helmet shells (indices 0..5 match original saves; `defaultStripe` maps legacy saves cleanly) */
export const HELMETS: readonly HelmetLook[] = [
  { name: '象牙白', en: 'Pearl White', shellLit: C(0.86, 0.85, 0.84), shellShade: C(0.6, 0.61, 0.68), stripe: STRIPES[0].color, defaultStripe: 0 },
  { name: '冷雾白', en: 'Glacier White', shellLit: C(0.84, 0.87, 0.9), shellShade: C(0.56, 0.6, 0.7), stripe: STRIPES[1].color, defaultStripe: 1 },
  { name: '奶黄', en: 'Buttercream', shellLit: C(0.88, 0.76, 0.46), shellShade: C(0.62, 0.53, 0.38), stripe: STRIPES[2].color, defaultStripe: 2 },
  { name: '拉力红', en: 'Rally Red', shellLit: C(0.7, 0.11, 0.08), shellShade: C(0.46, 0.07, 0.1), stripe: STRIPES[3].color, defaultStripe: 3 },
  { name: '墨绿', en: 'Racing Green', shellLit: C(0.09, 0.28, 0.19), shellShade: C(0.05, 0.18, 0.16), stripe: STRIPES[4].color, defaultStripe: 4 },
  { name: '哑光黑', en: 'Matte Black', shellLit: C(0.09, 0.09, 0.1), shellShade: C(0.045, 0.045, 0.07), stripe: STRIPES[5].color, defaultStripe: 5 },
  { name: '晴空蓝', en: 'Sky Blue', shellLit: C(0.24, 0.54, 0.8), shellShade: C(0.14, 0.33, 0.56), stripe: STRIPES[3].color, defaultStripe: 3 },
  { name: '荒漠沙', en: 'Desert Sand', shellLit: C(0.72, 0.56, 0.38), shellShade: C(0.48, 0.36, 0.26), stripe: STRIPES[7].color, defaultStripe: 7 },
];

export interface VisorLook {
  name: string;
  en: string;
  color: THREE.Color;
  swatch: THREE.Color;
}

/** 5 helmet visor tints */
export const VISORS: readonly VisorLook[] = [
  { name: '烟熏黑', en: 'Smoke', color: C(0.06, 0.07, 0.1), swatch: C(0.12, 0.14, 0.18) },
  { name: '冰晶蓝', en: 'Ice Blue', color: C(0.12, 0.34, 0.56), swatch: C(0.24, 0.56, 0.82) },
  { name: '琥珀金', en: 'Amber Gold', color: C(0.56, 0.32, 0.06), swatch: C(0.86, 0.56, 0.16) },
  { name: '铬镜银', en: 'Chrome', color: C(0.38, 0.42, 0.48), swatch: C(0.68, 0.72, 0.78) },
  { name: '翡翠绿', en: 'Emerald', color: C(0.08, 0.36, 0.26), swatch: C(0.16, 0.62, 0.44) },
];

export interface OutfitLook {
  name: string;
  en: string;
  paint: ClothPaint;
}

/** 5 base dress / under-layer fabric palettes (index 0 = original NIGHTDRESS) */
export const OUTFITS: readonly OutfitLook[] = [
  { name: '经典白', en: 'Classic White', paint: NIGHTDRESS },
  {
    name: '炭黑',
    en: 'Charcoal',
    paint: {
      lit: C(0.18, 0.18, 0.21),
      shade: C(0.09, 0.09, 0.13),
      deep: C(0.05, 0.05, 0.08),
      bandLit: C(0.56, 0.52, 0.46),
      bandShade: C(0.34, 0.31, 0.34),
    },
  },
  {
    name: '鼠尾草',
    en: 'Sage',
    paint: {
      lit: C(0.42, 0.56, 0.46),
      shade: C(0.24, 0.34, 0.31),
      deep: C(0.14, 0.21, 0.21),
      bandLit: C(0.76, 0.72, 0.64),
      bandShade: C(0.46, 0.43, 0.44),
    },
  },
  {
    name: '赤陶红',
    en: 'Terracotta',
    paint: {
      lit: C(0.66, 0.26, 0.22),
      shade: C(0.4, 0.14, 0.16),
      deep: C(0.25, 0.08, 0.11),
      bandLit: C(0.84, 0.76, 0.64),
      bandShade: C(0.52, 0.46, 0.42),
    },
  },
  {
    name: '藏青',
    en: 'Navy',
    paint: {
      lit: C(0.18, 0.28, 0.48),
      shade: C(0.1, 0.16, 0.31),
      deep: C(0.06, 0.09, 0.2),
      bandLit: C(0.78, 0.76, 0.72),
      bandShade: C(0.48, 0.47, 0.52),
    },
  },
];

export interface CharacterLook {
  skin: number;
  helmet: number;
  stripe: number;
  stripeStyle: StripeStyle;
  visor: number;
  outfit: number;
}

export const DEFAULT_LOOK: CharacterLook = {
  skin: 0,
  helmet: 0,
  stripe: 0,
  stripeStyle: 1,
  visor: 0,
  outfit: 0,
};

function idx(v: unknown, len: number, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < len ? n : fallback;
}

/** Sanitize any partial or legacy look object into a valid CharacterLook. */
export function cleanLook(
  l: { skin?: unknown; helmet?: unknown; stripe?: unknown; stripeStyle?: unknown; visor?: unknown; outfit?: unknown } | null | undefined,
): CharacterLook {
  const skin = idx(l?.skin, SKINS.length, DEFAULT_LOOK.skin);
  const helmet = idx(l?.helmet, HELMETS.length, DEFAULT_LOOK.helmet);
  const defaultStripe = HELMETS[helmet]?.defaultStripe ?? DEFAULT_LOOK.stripe;
  const stripe = idx(l?.stripe, STRIPES.length, defaultStripe);
  const rawStyle = Number(l?.stripeStyle);
  const stripeStyle: StripeStyle = rawStyle === 0 || rawStyle === 1 || rawStyle === 2 ? rawStyle : DEFAULT_LOOK.stripeStyle;
  const visor = idx(l?.visor, VISORS.length, DEFAULT_LOOK.visor);
  const outfit = idx(l?.outfit, OUTFITS.length, DEFAULT_LOOK.outfit);
  return { skin, helmet, stripe, stripeStyle, visor, outfit };
}

/** Generate a cohesive random character appearance. */
export function randomLook(rng: () => number = Math.random): CharacterLook {
  const pick = (n: number): number => Math.min(n - 1, Math.floor(rng() * n));
  const styles: readonly StripeStyle[] = [0, 1, 2];
  return {
    skin: pick(SKINS.length),
    helmet: pick(HELMETS.length),
    stripe: pick(STRIPES.length),
    stripeStyle: styles[pick(styles.length)],
    visor: pick(VISORS.length),
    outfit: pick(OUTFITS.length),
  };
}

/** Linear THREE.Color to CSS hex string in sRGB space (for UI swatches). */
export function css(c: THREE.Color): string {
  return `#${c.getHexString(THREE.SRGBColorSpace)}`;
}
