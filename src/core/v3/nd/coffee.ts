/**
 * The coffee machine's rules (docs/ND/PLAN.md, Nomad Drive's coffee machine and coffee refill area as the game
 * has them): a bag of coffee poured into its hopper (E held a second with the bag in the hands, whenever the hopper is
 * not full: it is full then, the bag gone; its lid swings open by itself while one looks at the hopper and shuts
 * again after), a cup put under its spout (a mug, a coffee pot), the switch pressed: it brews for 7.5 s, then the
 * coffee runs into the cup at 0.5 L/s — as much as the hopper still has or the cup still takes, whichever is less.
 * It requires coffee beans, a cup with room, and power/heat — NO water reservoir (legacy `state.ndCoffee.water`
 * fields from old saves are lazily deleted on access/step). Its state rides on the machine (ItemState.ndCoffee),
 * the cup on it with it.
 * Pure: no three, no DOM.
 */
import { itemDef, type ItemInstance } from '../../modcar/items';
import { isCoolantContaminated } from './water';

export const ND_COFFEE = {
  /** a bag poured in (s) */
  pourS: 1,
  /** what a bag is good for (L of coffee) */
  bag: 1,
  /** electrical draw while brewing (W) */
  watts: 600,
  /** brewing (s), then the flow into the cup (L/s) */
  brewS: 7.5,
  flow: 0.5,
} as const;

export interface NdCoffeeState {
  /** the coffee in its hopper, as litres it is still good for */
  fill?: number;
  /** @deprecated legacy water reservoir field from old saves; lazily deleted on access/step */
  water?: number;
  /** the cup under its spout (it goes with the machine) */
  cup?: ItemInstance;
  /** brewing: seconds since the switch; pouring: litres still to run into the cup */
  brew?: number;
  pour?: number;
}

declare module '../../modcar/items' {
  interface ItemState {
    /** the ND coffee machine's (docs/ND/PLAN.md) */
    ndCoffee?: NdCoffeeState;
  }
}

const NONE: Readonly<NdCoffeeState> = {};

function cleanLegacyWater(s: NdCoffeeState | undefined): void {
  if (s && 'water' in s && !Object.isFrozen(s)) delete s.water;
}

export function coffeeOf(m: ItemInstance): Readonly<NdCoffeeState> {
  const s = m.state?.ndCoffee;
  cleanLegacyWater(s);
  return s ?? NONE;
}

function st(m: ItemInstance): NdCoffeeState {
  m.state ??= {};
  const s = (m.state.ndCoffee ??= {});
  cleanLegacyWater(s);
  return s;
}

/** a cup it takes under its spout: a thing one drinks coffee from (a mug, a coffee pot) */
export function isCup(inst: ItemInstance): boolean {
  const d = itemDef(inst.item).drink;
  return !!d && d.liquid === 'coffee';
}

/** how much more the cup takes (L) */
export function cupRoom(cup: ItemInstance): number {
  const d = itemDef(cup.item).drink;
  return d ? Math.max(0, d.litres - (cup.litres ?? 0)) : 0;
}

/** busy: brewing or pouring */
export function working(m: ItemInstance): boolean {
  const s = coffeeOf(m);
  return s.brew !== undefined || s.pour !== undefined;
}

/** cancel an active brew cycle (e.g. power/heat lost mid-brew); returns true if a brew was aborted */
export function abortBrew(m: ItemInstance): boolean {
  const s = m.state?.ndCoffee;
  cleanLegacyWater(s);
  if (!s || s.brew === undefined) return false;
  delete s.brew;
  return true;
}

/** unmet prerequisites before brewing can start (in deterministic display/check order) */
export type CoffeeMissing = 'coffee' | 'cup' | 'power' | 'full';

/** what it still lacks before it can brew ('' nothing) */
export type CoffeeLack = CoffeeMissing | 'busy' | '';

/** all simultaneously unmet prerequisites in deterministic order (empty if busy or ready to brew) */
export function coffeeMissingList(m: ItemInstance, powered = true): CoffeeMissing[] {
  const s = coffeeOf(m);
  if (s.brew !== undefined || s.pour !== undefined) return [];
  const missing: CoffeeMissing[] = [];
  if ((s.fill ?? 0) <= 1e-4) missing.push('coffee');
  if (!s.cup) missing.push('cup');
  else if (cupRoom(s.cup) <= 1e-4) missing.push('full');
  if (!powered) missing.push('power');
  return missing;
}

export function coffeeLack(m: ItemInstance, powered = true): CoffeeLack {
  return working(m) ? 'busy' : (coffeeMissingList(m, powered)[0] ?? '');
}

/** the hopper takes a bag (it is not full, not brewing) */
export function takesBag(m: ItemInstance): boolean {
  return (coffeeOf(m).fill ?? 0) < ND_COFFEE.bag - 1e-4 && !working(m);
}

/** a bag poured in: the hopper full (true when it took it) */
export function pourBag(m: ItemInstance): boolean {
  if (!takesBag(m)) return false;
  st(m).fill = ND_COFFEE.bag;
  return true;
}

/** a cup put under its spout (none there yet; rejects coolant-contaminated or non-coffee-filled mugs): true when it went */
export function putCup(m: ItemInstance, cup: ItemInstance): boolean {
  const s = st(m);
  if (s.cup || !isCup(cup) || working(m)) return false;
  if (isCoolantContaminated(cup)) return false;
  if ((cup.litres ?? 0) > 1e-4 && cup.state?.liquid && cup.state.liquid !== 'coffee') return false;
  s.cup = cup;
  return true;
}

/** the cup taken from under its spout (null: none, or busy brewing/pouring) */
export function takeCup(m: ItemInstance): ItemInstance | null {
  if (!coffeeOf(m).cup || working(m)) return null;
  const s = st(m);
  const c = s.cup!;
  delete s.cup;
  return c;
}

/** the switch: brewing begins (true) if nothing lacks */
export function startBrew(m: ItemInstance, powered = true): boolean {
  if (coffeeLack(m, powered)) return false;
  st(m).brew = 0;
  return true;
}

/** a step of brewing and pouring: what ran into the cup this step (L), whether finished, and whether aborted by power loss */
export function coffeeStep(m: ItemInstance, dt: number, powered = true): { ran: number; done: boolean; poured: boolean; stopped?: boolean } {
  const s = st(m);
  let ran = 0;
  let poured = false;
  if (s.brew !== undefined) {
    if (!powered) {
      delete s.brew;
      return { ran: 0, done: false, poured: false, stopped: true };
    }
    s.brew += dt;
    if (s.brew < ND_COFFEE.brewS) return { ran, done: false, poured };
    // brewed: the coffee runs (bounded by hopper beans and cup room; no water required)
    dt = s.brew - ND_COFFEE.brewS;
    delete s.brew;
    const want = Math.min(s.fill ?? 0, s.cup ? cupRoom(s.cup) : 0);
    if (want <= 1e-5) return { ran, done: true, poured };
    s.pour = want;
    poured = true;
  }
  if (s.pour !== undefined) {
    const d = Math.min(s.pour, ND_COFFEE.flow * dt);
    s.pour -= d;
    s.fill = Math.max(0, (s.fill ?? 0) - d);
    if (s.cup) s.cup.litres = (s.cup.litres ?? 0) + d;
    ran = d;
    if (s.pour <= 1e-6) {
      delete s.pour;
      if ((s.fill ?? 0) <= 1e-4) delete s.fill;
      return { ran, done: true, poured };
    }
  }
  return { ran, done: false, poured };
}
