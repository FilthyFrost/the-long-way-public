/**
 * What the player knows of the forage kinds (node W3): which kinds go by their own name, which are still
 * "an unknown mushroom", and which toxic look-alike is taken for its edible twin. Knowledge is the player's,
 * not the thing's: an item is always its true kind, and only what it is called and what its card says change.
 *
 * A kind is known when the compendium says so (it was tasted, a page was read, the developer said so), or by
 * the skill: every common kind from level 3, uncommon from 6, rare from 9; legendary kinds only by taste or
 * page. A toxic look-alike (ForageKind.twin) is NOT learnt by its rarity: while it is not known and its
 * edible twin is, it goes by the twin's name — that is the trap — until it is tasted, a page names it, or the
 * perk forage_twins tells the two apart.
 *
 * Everything here is worked out from the Progress and kept (a state a kind, the cards of the plants) until
 * the Progress says it changed (api.ts progressRev): the veil is asked every frame for the thing in the
 * hands and the thing under the mark, and answers from an array.
 */
import type { ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import { FORAGE_KINDS } from '../../../../core/v3/forage/kinds';
import { FORAGE_CATS, type ForageCat } from '../../../../core/v3/forage/types';
import type { ItemCard } from '../../itemInfo';
import { progress } from '../progress/api';
import { FORAGE_DOMAIN, KNOWN_FROM, WORDS } from './content';

/** a kind's index in FORAGE_KINDS by its id (a Map: an id that is no kind answers undefined, whatever it is) */
export const KIND_INDEX: ReadonlyMap<string, number> = new Map(FORAGE_KINDS.map((k, i) => [k.id, i]));

/** every kind's id, in the catalogue's order (the compendium's field) */
export const KIND_IDS: readonly string[] = FORAGE_KINDS.map((k) => k.id);

/** how a kind stands with the player (all wild forage species are shown cleanly by their real species names) */
export const KNOWN = 0;
export const UNKNOWN = 1;
/** a toxic look-alike taken for its edible twin */
export const MISTAKEN = 2;
export type Veil = typeof KNOWN | typeof UNKNOWN | typeof MISTAKEN;

/** every wild forage species is directly named with no unknown-plant blind-box veil */
export function veilOf(_index: number): Veil {
  return KNOWN;
}

/** real species name directly (never masked as "不认识的蘑菇") */
export function nameNow(index: number): Text {
  return FORAGE_KINDS[index].name;
}

/** no item veil: returns null for all items */
export function forageVeil(_id: string): Text | null {
  return null;
}

/** the kinds of one category, and of one rarity that the skill teaches (those without a twin) */
export function kindsOfCat(cat: ForageCat): string[] {
  return FORAGE_KINDS.filter((k) => k.cat === cat).map((k) => k.id);
}

export function kindsTaughtAt(level: number): string[] {
  return FORAGE_KINDS.filter((k) => k.twin === undefined && KNOWN_FROM[k.rarity] === level).map((k) => k.id);
}

/** the toxic look-alikes: what the perk forage_twins names */
export function twinKinds(): string[] {
  return FORAGE_KINDS.filter((k) => k.twin !== undefined).map((k) => k.id);
}

// ------------------------------------------------------------------ the cards

/** A forage item's card: always shows its real habitat & harvest tally directly. */
export function forageCardLines(inst: ItemInstance, card: ItemCard): void {
  const i = KIND_INDEX.get(inst.item);
  if (i === undefined) return;
  const k = FORAGE_KINDS[i];
  card.rows.push({ value: k.where.zh, label: WORDS.where.zh });
  card.rows.push({ value: `${progress.entry(FORAGE_DOMAIN, k.id)?.count ?? 0} 个`, label: WORDS.pickedSoFar.zh });
}

const pointCards = new Map<number, ItemCard>();
const pointWords = new Map<number, Text>();

/**
 * The card of a plant one can pick, as the mark shows it: kept by kind directly with real species name & habitat.
 */
export function pointCard(index: number): ItemCard {
  let card = pointCards.get(index);
  if (card) return card;
  const k = FORAGE_KINDS[index];
  card = {
    key: `forage:${k.id}:0`,
    icon: k.cat === 'resource' ? 'box' : 'food',
    cat: FORAGE_CATS[k.cat].name.zh,
    name: k.name.zh,
    stars: k.item.stars,
    badges: [],
    blurb: k.blurb,
    rows: [{ value: k.where.zh, label: WORDS.where.zh }],
    bars: [],
    notes: [],
    foot: {},
    kept: true,
  };
  pointCards.set(index, card);
  return card;
}

/** the prompt's words for a plant of this kind ("摘 <b>野生黑莓</b>" / "采 <b>牛肝菌</b>"), shown directly */
export function pointWord(index: number): Text {
  let w = pointWords.get(index);
  if (!w) {
    const k = FORAGE_KINDS[index];
    const verbZh = k.cat === 'fruit' || k.cat === 'flower' ? '摘' : WORDS.pick.zh;
    const verbEn = k.cat === 'fruit' || k.cat === 'flower' ? 'Pick' : WORDS.pick.en;
    w = { zh: `${verbZh} <b>${k.name.zh}</b>`, en: `${verbEn} <b>${k.name.en}</b>` };
    pointWords.set(index, w);
  }
  return w;
}
