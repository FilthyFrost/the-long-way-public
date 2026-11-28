/**
 * Cooking & timed-buff contracts (pure types, no Three/DOM).
 */
import type { Text } from '../contracts/base';

/** what a non-pantry edible item is to the pot (forage, fish, frozen packs) */
export type IngClass = 'meat' | 'poultry' | 'fish' | 'shellfish' | 'egg' | 'mushroom' | 'veg' | 'root' | 'fruit' | 'grain' | 'nut' | 'herb' | 'spice' | 'flower' | 'sweet' | 'liquid';

/** the five tastes an ingredient adds, each 0 … 3: salt, sweet, sour, hot, savoury */
export type Taste = readonly [salt: number, sweet: number, sour: number, hot: number, umami: number];

export interface Ingredient {
  readonly item: string;
  readonly cls: IngClass;
  readonly food: number;
  readonly hp: number;
  readonly sick: 0 | 1 | 2;
  readonly taste: Taste;
  readonly tags: readonly string[];
  readonly raw: boolean;
  readonly processed: boolean;
}

/** the six live, HUD-visible, gameplay-wired timed buffs */
export type BuffId = 'speed' | 'sturdy' | 'warm' | 'cool' | 'hearty' | 'lucky';

export const BUFF_IDS: readonly BuffId[] = ['speed', 'sturdy', 'warm', 'cool', 'hearty', 'lucky'];

export interface BuffGrant {
  readonly id: BuffId;
  readonly sec: number;
  readonly strength?: number;
  readonly slot?: 'meal' | 'drink' | 'other';
}

export type BuffText = Text;
