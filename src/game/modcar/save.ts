/**
 * The game in progress kept in the browser (localStorage), so a reload or a closed tab goes on where it
 * stopped: the vehicles as built (every part's wear, paint and fluids, the fuel in the tank), the things
 * lying about in the workshop and the one in the hands, the checklist, where one stands, the hour; on the
 * road, the vehicle and how far along the road it is. Written every half minute and when the page goes
 * out of sight.
 *
 * Reading is strict about what a vehicle is built of and tolerant about what one carries. A frame or a part
 * this build does not know sets the whole save aside (not deleted: a later build may read it again) and a
 * new game begins. A thing of a kind the catalogue does not have (a system that is not in this build, a
 * kind renamed since) is left out, wherever it was held — in a slot of the hotbar, on the floor, riding in a
 * vehicle or a wreck, in a place's container, in a basket — counted, and everything else is read
 * (docs/V3/nodes/N0-items.md). Every thing one carries is made sound as it is read (items.ts cleanItem), its
 * uid and those of what is in it are kept from being given out again, and what goes off without a time to
 * count from starts at the time of the save's own clock.
 *
 * Where a save holds things is known in ONE place, `thingLists`: checking, the uids and the tolerant
 * reading all walk that, and so does writing, which never writes a stack used up.
 *
 * A save says which world it was made in (`SavedWorld`: the seed, and since there are versions of the
 * generator its version, how many regions it knows and its revision). A world this build cannot make again — a
 * version it does not have, more regions than its registry holds — sets the save aside like a vehicle it does
 * not know, and `loadRefusal` says why. What is done with a save of a revision other than this build's is in
 * worldSave.ts.
 */
import { fitAxles, reserveUids, syncTireCond } from '../../core/modcar/build';
import { frameDef } from '../../core/modcar/frames';
import { cleanItem, hasItem, itemDef, itemIdNow, newItem, reserveItemUids, retiredKind, setFreshRate, stampFresh, type ItemInstance, type LoadLoss } from '../../core/modcar/items';
import { difficultyOf, type Difficulty } from '../../core/modcar/difficulty';
import { engineHeatOf, HEAT_UNLOCK } from '../../core/modcar/systems';
import { GARAGE_GENERATOR } from '../../core/modcar/workshop';
import type { BuffsSave } from '../../core/v3/cooking/buffs';
import type { WearSlot } from '../../core/modcar/items';
import type { Vitals } from '../../core/modcar/vitals';
import { stockOf, type Stock } from '../../core/modcar/crafting';
import { CREEL, CREEL_SLOTS, isLargeFish } from '../../core/v3/fishing/lite/items';
import { GAS_FULL } from '../../core/v3/kitchen/items';
import type { KitsState } from '../../core/modcar/kits';
import type { RescueState } from '../../core/modcar/needs';
import type { PlannedFind } from '../../core/modcar/schedule';
import type { WorkshopSave } from './workshop';
import type { WrecksSave } from './wrecks';
import type { PlacesSave } from './places';
import { hasPart, isManuallyCleanable, keepInsideClean, normalizePartId, partDef } from '../../core/modcar/parts';
import { SCRAPERS, TOOL_INFO, newTool, reserveToolUids, retireTool, type Tool } from '../../core/modcar/tools';
import { batteryCapShare, CANONICAL_FUEL, mergeLegacyFuel, normalizeFuelType, type Build, type LegacyFuelType, type PartDef, type PartInstance, type Text } from '../../core/modcar/types';
import { WorldClock, type ClockSave } from '../../core/kernel/clock';
import type { SliceRecord } from '../../core/kernel/slices';
import { handRegions } from '../../core/world/biomes';
import { NEWEST_WORLD, rulesFor, type WorldVersion } from '../../core/world/rules';
import { itemNow } from './itemTime';
import type { JournalSave } from './journal';
import type { CharacterLook } from '../character/looks';
import { activeSlot, backupKeyOf, putKept, rotateBackups, SAVE_VERSION, saveKeyOf } from './slots';
export { SAVE_VERSION };

export interface SavedVehicle {
  build: Build;
  x: number;
  z: number;
  yaw: number;
  radioOn?: boolean;
  radioSong?: number;
  /** in a world of version 2: how far along the road its nearest road point is (m), to be stood on the road again there if the generator's revision changes (worldSave.ts) */
  s?: number;
  /** which making of its living space the things in it were put in under (core/modcar/aboard.ts roomRev); absent: the first */
  room?: number;
}

/**
 * Which world a save was made in. A save from before there were versions of the generator holds the seed
 * alone and is of version 1, as is every save of a version 1 world still: its shape has not changed.
 */
export interface SavedWorld {
  seed: number;
  /** the generator's version (core/world/rules.ts); absent: 1 */
  version?: WorldVersion;
  /** how many regions of the registry the world knows; absent: the version's own count (version 1: its six) */
  regionCount?: number;
  /** version 2: the generator's revision the save was written under (rules.ts WORLD_REV); absent in version 1, which has none */
  rev?: number;
  /**
   * Version 2: the kind of every place the save remembers something of (a container searched, a pump's litres,
   * a wreck kept or taken, a door), by the place's id. A generator of another revision may stand another place
   * on that stretch under the same id: what was remembered of a place that is no longer of its kind is forgotten.
   */
  sites?: Record<string, string>;
}

export interface SavedLoose {
  part?: PartInstance;
  tool?: Tool;
  item?: ItemInstance;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** riding on a vehicle (its index in `vehicles`): where in its frame, turned how; in which of its zones */
  on?: number;
  pos?: number[];
  rot?: number[];
  zone?: string;
  lie?: 'z' | 'x';
  /** in a world of version 2, lying about beyond the yard: how far along the road its nearest road point is (m) */
  s?: number;
}

export interface SaveV1 {
  v: 1 | 2;
  /** when it was written (ms since 1970) */
  at: number;
  place: 'garage' | 'road';
  /** the clock's hour */
  hour: number;
  /** the checklist's steps done */
  done: string[];
  vehicles: SavedVehicle[];
  loose: SavedLoose[];
  /** where one stands (`s`, in a world of version 2: how far along the road that is, m) */
  player: { x: number; z: number; heading: number; s?: number };
  /** the hotbar: what is in each slot, and which is in the hands (absent in older saves: they put it down) */
  hands?: ({ part?: PartInstance; tool?: Tool; item?: ItemInstance } | null)[];
  sel?: number;
  /** the backpack one has on (its slots are the hands' after the first two) */
  pack?: ItemInstance;
  /** the clothes one has on, by where they go (absent in saves from before J6: the old jacket and shoes, as one always had them) */
  worn?: Partial<Record<WearSlot, ItemInstance>>;
  /** the head lamp one has on (7th equip slot: 'lamp', Milestone 3 §6.3) */
  lamp?: ItemInstance | null;
  /** the body: life and health, stamina, food, water, energy, temperature, what lasts a while */
  body?: Vitals;
  /** where one last slept: how far along the road (m) — the pause menu goes back there (absent: nowhere yet) */
  sleptAt?: number;
  /** what a good meal left behind, still going (core/v3/cooking/buffs.ts) */
  buffs?: BuffsSave;
  /** how hard the journey is (core/modcar/difficulty.ts; single baseline 'standard', legacy values coerced on load) */
  difficulty?: Difficulty;
  /** how the workshop was laid out when the game began (absent in saves from before J5: the classic one) */
  kit?: 'j5' | 'classic';
  /**
   * the materials (scrap and components: shared counts, docs/MODCAR.md §14). A game kept before there were two has
   * organics and chemicals in it: read with crafting.ts stockOf (its chemicals are its components)
   */
  stock?: Stock;
  /** what one has learnt to make from blueprints (recipe ids: docs/V3/plan/finish.md §六 2) */
  learned?: string[];
  /** the blueprint each of the plan's places was found to have: its place's key → the recipe, and how far down the road it is (m) */
  sheets?: Record<string, { r: string; s: number }>;
  /** how the sets stand (core/modcar/kits.ts: which of each has been picked up, which step is out) */
  kits?: KitsState;
  /** the finds added to the plan as the game went (a set's steps, what one was all but out of): put back into the plan when the game is taken up */
  finds?: PlannedFind[];
  /** what one is all but out of and has been promised at the next place (core/modcar/needs.ts rescueFinds): each asked for once */
  rescue?: RescueState;
  /** the workshop's machines: the generator's tank and whether it runs */
  workshop?: WorkshopSave;
  /** on the road: how far along it the vehicle is (m), on which road (the world: its seed, and what `world` says of it) */
  road?: SavedWorld & { s: number };
  /**
   * The workshop a place in the world (docs/MODCAR.md §17): which world (its seed, and the generator that made
   * it). Everything is where it was in it, in the yard or down the road; the vehicle one sat in (an index into
   * `vehicles`), to sit in it again.
   */
  world?: SavedWorld;
  seat?: number;
  /** … and which of its front seats, when not the driver's (docs/V3/nodes/M1-interact.md) */
  seatAt?: 'pass';
  /** walking about inside a vehicle's living space (an index into `vehicles`), where in it and facing which way (docs/V3/nodes/M2-rv.md) */
  aboard?: { v: number; x: number; z: number; yaw: number };
  /** the wrecks by the road (docs/MODCAR.md §19): the ones kept as they were left, by id; the ones taken (vehicles of one's own now) */
  wrecks?: WrecksSave;
  /** the places by the road (§20): the containers searched and what is left in them, the pumps' litres, the things taken */
  places?: PlacesSave;
  /**
   * The V3 systems' parts of the save (core/kernel/slices.ts), by slice id: the version each was written with
   * and its data. Read back slice by slice, tolerantly: one that does not read never sets the save aside, and
   * one this build does not know is kept as it is. Absent in older saves and while no system keeps anything.
   */
  slices?: SliceRecord;
  /**
   * The world's clock (core/kernel/clock.ts): the day and the hour of the journey, and the hour it began at.
   * Absent in older saves: their journey's clock begins at the hour they were saved at.
   */
  clock?: ClockSave;
  /** driver name chosen in the New Game wizard (absent in older saves) */
  name?: string;
  /** how she looks (skin, helmet, stripe, stripeStyle, visor, outfit: character/looks.ts; absent: default) */
  look?: CharacterLook;
  /** seconds played, the menus and the nights slept through left out (absent in older saves: none counted) */
  playS?: number;
  /** the compendium's record beside the fish (journal.ts: the vehicles driven, the keepsakes met, the photographs taken; absent: nothing yet) */
  journal?: JournalSave;
}

/** where the save lies: the place the page goes on with (slots.ts: the first is where the one save always lay) */
const key = (): string => saveKeyOf();

// ------------------------------------------------------------------ where a save holds things

/** one place in a save where a thing is held: a part, a tool, or a thing one carries (one of the three) */
export type SavedSlot = { part?: PartInstance; tool?: Tool; item?: ItemInstance };

interface ThingList {
  list: (SavedSlot | null)[];
  /** its places are the hotbar's slots: one that is emptied stays, empty; elsewhere what holds nothing is taken out of the list */
  slots: boolean;
}

/**
 * Every list of a save whose entries hold things: THE one place that knows where a save keeps them. What
 * lies about and what rides in one's own vehicles; the hotbar; what rides in the wrecks kept as they were
 * left; what is left in the places' containers. (The backpack one has on is the one thing held outside a
 * list: `walkThings` and `forEachSavedItem` take it after these.)
 *
 * A holder added to the save's shape is added HERE, and writes the whole thing (an ItemInstance, not its
 * id): then it is checked, cleaned, counted and its uids are kept like the rest. The systems' slices are not
 * walked: each slice reads its own part of the save, and keeps the uids of the things in it itself.
 */
function thingLists(s: SaveV1): ThingList[] {
  const out: ThingList[] = [];
  if (Array.isArray(s.loose)) out.push({ list: s.loose, slots: false });
  if (Array.isArray(s.hands)) out.push({ list: s.hands, slots: true });
  const kept: unknown = s.wrecks?.kept;
  if (kept && typeof kept === 'object') for (const w of Object.values(kept as WrecksSave['kept'])) if (w && Array.isArray(w.loose)) out.push({ list: w.loose, slots: false });
  const left: unknown = s.places?.left;
  if (left && typeof left === 'object') for (const list of Object.values(left as PlacesSave['left'])) if (Array.isArray(list)) out.push({ list, slots: false });
  return out;
}

/**
 * The ONE walk over everything a save holds: `keep` is handed every slot that holds something (the backpack
 * one has on as a slot of its own) and says whether it stays; it may put another thing in the slot's place.
 * What does not stay is taken out of its list — in the hotbar its slot is emptied, so the other slots stay
 * where they are and a selected slot that held it is an empty one — and the backpack is taken off.
 */
function walkThings(s: SaveV1, keep: (slot: SavedSlot) => boolean): void {
  for (const { list, slots } of thingLists(s)) {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      const stays = slot !== null && typeof slot === 'object' && keep(slot);
      if (slots) {
        if (!stays) list[i] = null;
      } else if (stays) list[n++] = slot;
    }
    if (!slots) list.length = n;
  }
  if (s.pack !== undefined) {
    const slot: SavedSlot = { item: s.pack };
    if (keep(slot) && slot.item) s.pack = slot.item;
    else delete s.pack;
  }
  // (what one has on: each piece a slot of its own; one that does not stay is taken off)
  if (s.worn && typeof s.worn === 'object') {
    for (const k of Object.keys(s.worn) as (keyof NonNullable<SaveV1['worn']>)[]) {
      const it = s.worn[k];
      const slot: SavedSlot = { item: it };
      if (it && typeof it === 'object' && keep(slot) && slot.item) s.worn[k] = slot.item;
      else delete s.worn[k];
    }
  }
  // (7th equip slot: head lamp)
  if (s.lamp !== undefined) {
    if (s.lamp && typeof s.lamp === 'object') {
      const slot: SavedSlot = { item: s.lamp };
      if (keep(slot) && slot.item) s.lamp = slot.item;
      else delete s.lamp;
    } else {
      delete s.lamp;
    }
  }
}

/** every thing one carries that a save holds, wherever it is held, each with what is in it (nothing is changed) */
export function forEachSavedItem(s: SaveV1, fn: (x: ItemInstance, box: ItemInstance | null) => void): void {
  const visitedParts = new Set<PartInstance>();
  const visitedItems = new Set<ItemInstance>();
  const walkItem = (inst: ItemInstance | undefined, box: ItemInstance | null, depth = 0): void => {
    if (!inst || typeof inst !== 'object' || visitedItems.has(inst) || depth > 12) return;
    visitedItems.add(inst);
    fn(inst, box);
    if (Array.isArray(inst.inside)) {
      for (const child of inst.inside) {
        if (child && typeof child === 'object') walkItem(child, inst, depth + 1);
      }
    }
    const st = inst.state as { carried?: unknown } | undefined;
    if (st && typeof st === 'object' && Array.isArray(st.carried)) {
      for (const c of st.carried) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const co = c as { part?: PartInstance; item?: ItemInstance };
        if (co.part && typeof co.part === 'object') walkPart(co.part);
        if (co.item && typeof co.item === 'object') walkItem(co.item, inst, depth + 1);
      }
    }
  };
  const walkPart = (p: PartInstance | undefined): void => {
    if (!p || typeof p !== 'object' || visitedParts.has(p)) return;
    visitedParts.add(p);
    if (p.tape && typeof p.tape === 'object') walkItem(p.tape, null);
    if (p.sub && typeof p.sub === 'object') for (const sub of Object.values(p.sub)) walkPart(sub);
  };
  if (Array.isArray(s.vehicles)) {
    for (const v of s.vehicles) if (v?.build?.parts && typeof v.build.parts === 'object') for (const p of Object.values(v.build.parts)) walkPart(p);
  }
  const kept = s.wrecks?.kept;
  if (kept && typeof kept === 'object') {
    for (const w of Object.values(kept)) if (w?.build?.parts && typeof w.build.parts === 'object') for (const p of Object.values(w.build.parts)) walkPart(p);
  }
  for (const { list } of thingLists(s)) {
    for (const slot of list) {
      if (!slot || typeof slot !== 'object') continue;
      if (slot.item) walkItem(slot.item, null);
      if (slot.part) walkPart(slot.part);
    }
  }
  if (s.pack) walkItem(s.pack, null);
  if (s.lamp) walkItem(s.lamp, null);
  for (const it of Object.values(s.worn ?? {})) if (it) walkItem(it, null);
}

// ------------------------------------------------------------------ reading

/** what the last loadSave left out: how many things (a stack counts its count) of kinds this build does not have, and which kinds */
let lost: LoadLoss & { kinds: string[] } = { unknown: 0, kinds: [] };

/** what the last loadSave could not read back: things of kinds this build does not have (0 after a load that read everything, and when nothing was loaded) */
export function loadLoss(): Readonly<LoadLoss & { kinds: readonly string[] }> {
  return lost;
}

/** why the last loadSave set the save aside, where there are words for it (null: it read, there was none, or it was no save at all) */
let refused: Text | null = null;

/** why the last loadSave set the save aside and a new game began: the line for the player, and for the log (null: nothing to say) */
export function loadRefusal(): Text | null {
  return refused;
}

/** a save that cannot be gone on with, and the line that says why */
class Refusal extends Error {
  constructor(readonly words: Text) {
    super(words.en);
  }
}

/** the world a save names (the one world with the workshop in it, else the road of a save from before it); null: it names none */
export function worldOfSave(s: SaveV1): SavedWorld | null {
  const w: unknown = s.world ?? s.road;
  return w && typeof w === 'object' ? (w as SavedWorld) : null;
}

/**
 * Can this build make the save's world again? It cannot when the save is of a version of the generator it
 * does not have, or of a world that knows more regions than its registry holds (a save from a later build):
 * then this throws, with the line that says so. (The world itself is asked: rulesFor is what would throw as
 * the world was made.)
 */
function checkWorld(s: SaveV1): void {
  const w = worldOfSave(s);
  if (!w) return;
  const version = w.version === undefined ? 1 : w.version;
  try {
    rulesFor(version, { regionCount: w.regionCount });
  } catch {
    const known = handRegions();
    if (!Number.isInteger(version) || version < 1 || version > NEWEST_WORLD) throw new Refusal({ zh: `这个存档的世界是第 ${String(version)} 版生成的，这个版本的游戏做不出来：存档已另存，开始了新游戏。`, en: `the save is of a world of generator version ${String(version)}, which this build does not have: set aside, a new game begun` });
    throw new Refusal({ zh: `这个存档的世界有 ${String(w.regionCount)} 种区域，这个版本的游戏只有 ${known} 种，做不出来：存档已另存，开始了新游戏。`, en: `the save is of a world of ${String(w.regionCount)} regions and this build's registry holds ${known}: set aside, a new game begun` });
  }
}

/** the line for a load that left things out: for the player, and for the log */
export function lossWords(n: number, kinds: readonly string[] = []): Text {
  return { zh: `有 ${n} 件认不出的东西没能读回来`, en: `${n} thing${n === 1 ? '' : 's'} of kinds this build does not have ${n === 1 ? 'was' : 'were'} not read back${kinds.length ? ` (${kinds.join(', ')})` : ''}` };
}

/** the world's time a save was written at, as the kernel will take its clock back (0: a save from before the clock, or one whose clock does not read) */
function worldSecondsOf(s: SaveV1): number {
  const c = new WorldClock();
  c.begin(s.hour);
  c.restore(s.clock);
  return c.worldSeconds;
}

/** a tool as the game can hold it: one of the kinds there are, with a uid */
function isTool(t: unknown): t is Tool {
  const x = t as Partial<Tool> | null;
  return !!x && typeof x === 'object' && typeof x.uid === 'string' && typeof x.kind === 'string' && Object.prototype.hasOwnProperty.call(TOOL_INFO, x.kind);
}

/** the kinds a thing from a save names that the catalogue does not have (its own, and those of what is in it; a kind a system merged into another is had) */
function unknownKinds(raw: unknown, into: Set<string>): void {
  const r = raw as { item?: unknown; inside?: unknown } | null;
  if (!r || typeof r !== 'object') return;
  // (a kind retired is read as what took its place: not lost)
  const gone = (id: string): boolean => !hasItem(id) && !retiredKind(id);
  if (typeof r.item === 'string' && gone(r.item)) into.add(r.item);
  if (Array.isArray(r.inside)) for (const x of r.inside) if (x && typeof x === 'object' && typeof (x as { item?: unknown }).item === 'string' && gone((x as { item: string }).item)) into.add((x as { item: string }).item);
}

/**
 * World v8 unified single battery: migrate legacy `build.parts.houseBattery` losslessly.
 * If the vehicle's main `battery` mount is empty or holds a smaller-capacity battery than the legacy houseBattery,
 * promote the legacy houseBattery into `battery` (preserving charge) and return any displaced old battery to ride
 * loose in the vehicle. Otherwise return the legacy houseBattery to ride loose. Zero lost parts!
 */
export function migrateHouseBattery(build: Build): PartInstance[] {
  const legacy = build.parts.houseBattery;
  if (!legacy) return [];
  delete build.parts.houseBattery;
  const f = frameDef(build.frame);
  const batMount = f.mounts.find((m) => m.cat === 'battery');
  if (!batMount) return [legacy];
  const cur = build.parts[batMount.id];
  const legacyKwh = partDef(legacy.part).battery?.kWh ?? 0;
  const curKwh = cur ? (partDef(cur.part).battery?.kWh ?? 0) : -1;
  if (!cur) {
    build.parts[batMount.id] = legacy;
    return [];
  }
  if (legacyKwh > curKwh) {
    build.parts[batMount.id] = legacy;
    return [cur];
  }
  return [legacy];
}

/** the parts of a build on mounts its frame does not have (a frame made anew since): taken off it, and given back */
function offMounts(build: Build): PartInstance[] {
  const f = frameDef(build.frame);
  const out: PartInstance[] = [];
  for (const id of Object.keys(build.parts)) {
    if (f.mounts.some((m) => m.id === id)) continue;
    out.push(build.parts[id]);
    delete build.parts[id];
  }
  return out;
}

/** Milestone 3 retired items converted losslessly into exact catalogue salvage on load before unknownKinds/cleanItem. */
const RETIRED_SALVAGE: Readonly<Record<string, { scrap?: number; components?: number }>> = {
  // Removed from kitchen/items.ts & blueprints (exact pre-M3 catalogue salvage values)
  kit_board: { scrap: 2 },
  kit_spice: { scrap: 1 },
  bp_flashlight: { scrap: 2 },
  // Still registered in BASE_ITEMS (resolved dynamically via itemDef(id).salvage so it can never drift)
  hammer_1: { scrap: 6 },
  hammer_2: { scrap: 14 },
  hammer_3: { scrap: 15 },
  flare_gun: { scrap: 35 },
};

function retiredSalvageOf(id: string): { scrap?: number; components?: number } | null {
  if (!Object.prototype.hasOwnProperty.call(RETIRED_SALVAGE, id)) return null;
  return hasItem(id) ? itemDef(id).salvage : RETIRED_SALVAGE[id];
}

/**
 * Milestone 3 pre-unknownKinds lossless save migration:
 *   - Converts retired items (`kit_board`, `kit_spice`, `hammer_1..3`, `flare_gun`, `bp_flashlight`) across
 *     all holders (`hands`, `worn`, `pack`, `lamp`, `loose`, `wrecks.kept[].loose`, `places.left`, nested
 *     `inside[]`, and furniture `state.carried[]`) into exact catalogue scrap/component credits in `s.stock`
 *     without incrementing `loss.unknown`.
 *   - Downgrades retired tier-2/3 scrapers (including inside `state.carried[]`) to tier 1 via `retireTool()`,
 *     crediting the exact SCRAPERS salvage delta (+4 S for tier 2, +7 S for tier 3).
 *   - Strips `'flashlight'` from `s.learned` and deletes any `s.sheets` entries pointing to `r === 'flashlight'`.
 *   - Clamps legacy `kit_gas` / stove canister gas values into `[0, GAS_FULL]` (`[0, 360]`).
 */
export function migrateRetiredThings(s: SaveV1): void {
  const credit = (scrap: number, components = 0): void => {
    if (scrap <= 0 && components <= 0) return;
    const cur = stockOf(s.stock);
    cur.scrap += scrap;
    cur.components += components;
    s.stock = cur;
  };

  const migrateTool = (t: unknown): void => {
    if (!isTool(t)) return;
    if (t.kind === 'scraper' && (t.tier === 2 || t.tier === 3)) {
      credit(SCRAPERS[t.tier].salvage.scrap - SCRAPERS[1].salvage.scrap, 0);
      retireTool(t);
    }
  };

  const clampGas = (r: Record<string, unknown>): void => {
    const id = r.item;
    if (id !== 'kit_gas' && id !== 'kit_stove' && id !== 'kit_stove2') return;
    const st = r.state;
    if (!st || typeof st !== 'object' || Array.isArray(st)) return;
    const so = st as Record<string, unknown>;
    if (id === 'kit_gas' && typeof so.gas === 'number' && Number.isFinite(so.gas)) {
      so.gas = Math.max(0, Math.min(GAS_FULL, so.gas));
    }
    const kit = so.kit;
    if (kit && typeof kit === 'object' && !Array.isArray(kit)) {
      const ko = kit as Record<string, unknown>;
      if (typeof ko.gas === 'number' && Number.isFinite(ko.gas)) {
        ko.gas = Math.max(0, Math.min(GAS_FULL, ko.gas));
      }
    }
    if (id === 'kit_stove2' && Array.isArray(so.burners)) {
      for (const b of so.burners) {
        if (b && typeof b === 'object' && !Array.isArray(b)) clampGas(b as Record<string, unknown>);
      }
    }
  };

  const migrateItem = (raw: unknown, depth = 0): boolean => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || depth > 8) return true;
    const r = raw as Record<string, unknown>;
    const sal = typeof r.item === 'string' ? retiredSalvageOf(r.item) : null;
    if (sal) {
      const n = r.n;
      const qty = typeof n === 'number' && !Number.isNaN(n) ? (n < 1 ? 0 : Math.min(Math.floor(n), 9999)) : 1;
      if (qty > 0) credit((sal.scrap ?? 0) * qty, (sal.components ?? 0) * qty);
      return false;
    }
    clampGas(r);
    if (Array.isArray(r.inside)) {
      const kept: unknown[] = [];
      for (const x of r.inside) {
        if (migrateItem(x, depth + 1)) kept.push(x);
      }
      if (kept.length) r.inside = kept;
      else delete r.inside;
    }
    const st = r.state;
    if (st && typeof st === 'object' && !Array.isArray(st)) {
      const so = st as Record<string, unknown>;
      if (Array.isArray(so.carried)) {
        const kept: unknown[] = [];
        for (const c of so.carried) {
          if (!c || typeof c !== 'object' || Array.isArray(c)) {
            kept.push(c);
            continue;
          }
          const co = c as Record<string, unknown>;
          if (co.tool !== undefined) migrateTool(co.tool);
          if (co.item !== undefined && !migrateItem(co.item, depth + 1)) continue;
          kept.push(c);
        }
        if (kept.length) so.carried = kept;
        else delete so.carried;
        if (Object.keys(so).length === 0) delete r.state;
      }
    }
    return true;
  };

  walkThings(s, (slot) => {
    if (slot.part) return true;
    if (slot.tool) {
      migrateTool(slot.tool);
      return true;
    }
    if (slot.item !== undefined) return migrateItem(slot.item, 0);
    return true;
  });

  if (Array.isArray(s.learned)) {
    const next = s.learned.filter((id) => id !== 'flashlight');
    if (next.length !== s.learned.length) s.learned = next;
  }
  if (s.sheets && typeof s.sheets === 'object') {
    for (const k of Object.keys(s.sheets)) {
      if (s.sheets[k]?.r === 'flashlight') delete s.sheets[k];
    }
  }
  if (Array.isArray(s.finds)) {
    const isRetiredThing = (t: unknown): boolean =>
      !!t && typeof t === 'object' && typeof (t as { item?: unknown }).item === 'string' && Object.prototype.hasOwnProperty.call(RETIRED_SALVAGE, (t as { item: string }).item);
    const nextFinds = s.finds.filter((f) => {
      if (!f || typeof f !== 'object') return false;
      if (isRetiredThing(f.thing)) return false;
      if (Array.isArray(f.with)) {
        const w = f.with.filter((x) => !isRetiredThing(x));
        if (w.length) f.with = w;
        else delete f.with;
      }
      return true;
    });
    if (nextFinds.length !== s.finds.length) s.finds = nextFinds;
  }
}

// ------------------------------------------------------------------ v10 lossless migrations

/** Summary returned by `migrateUnifiedPetrol`. */
export interface FuelMigrationStats {
  tanks: number;
  tools: number;
  pumps: number;
  generators: number;
  finds: number;
}

/** Summary returned by `migrateCreelOverflow`. */
export interface CreelMigrationStats {
  creels: number;
  spilled: number;
  spilledLarge: number;
  spilledExcess: number;
}

/** Summary returned by `migrateBatteries`. */
export interface BatteryMigrationStats {
  checked: number;
  defaultedCond: number;
  clampedCharge: number;
}

/** Combined summary returned by `migrateSaveData`. */
export interface SaveMigrationReport {
  fuel: FuelMigrationStats;
  creel: CreelMigrationStats;
  battery: BatteryMigrationStats;
}

/** Walk every `Tool` instance anywhere in a save (loose, hands, wrecks, places, and recursively inside `state.carried[]`). */
function forEachSavedTool(s: SaveV1, fn: (t: Tool) => void): void {
  const visitedItems = new Set<ItemInstance>();
  const visitedTools = new Set<Tool>();
  const visitTool = (t: Tool | undefined): void => {
    if (!t || typeof t !== 'object' || visitedTools.has(t)) return;
    visitedTools.add(t);
    fn(t);
  };
  const walkItem = (inst: ItemInstance | undefined, depth = 0): void => {
    if (!inst || typeof inst !== 'object' || visitedItems.has(inst) || depth > 12) return;
    visitedItems.add(inst);
    if (Array.isArray(inst.inside)) {
      for (const child of inst.inside) walkItem(child, depth + 1);
    }
    const st = inst.state as { carried?: unknown } | undefined;
    if (st && typeof st === 'object' && Array.isArray(st.carried)) {
      for (const c of st.carried) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const co = c as { tool?: Tool; item?: ItemInstance };
        if (co.tool) visitTool(co.tool);
        if (co.item) walkItem(co.item, depth + 1);
      }
    }
  };
  for (const { list } of thingLists(s)) {
    for (const slot of list) {
      if (!slot || typeof slot !== 'object') continue;
      if (slot.tool) visitTool(slot.tool);
      if (slot.item) walkItem(slot.item, 0);
    }
  }
  if (s.pack) walkItem(s.pack, 0);
  if (s.lamp) walkItem(s.lamp, 0);
  for (const it of Object.values(s.worn ?? {})) if (it) walkItem(it, 0);
}

/** True when a raw fuel map contains legacy keys (`diesel`/`mix2t`), non-finite/non-positive litres, or exceeds `maxL`. */
function fuelMapNeedsMigration(fuel: unknown, maxL?: number): boolean {
  if (fuel === undefined) return false;
  if (fuel === null || typeof fuel !== 'object' || Array.isArray(fuel)) return true;
  const rec = fuel as Record<string, unknown>;
  const keys = Object.keys(rec);
  if (keys.length === 0) return false;
  if (keys.length !== 1 || keys[0] !== CANONICAL_FUEL) return true;
  const val = rec[CANONICAL_FUEL];
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return true;
  if (maxL !== undefined && Number.isFinite(maxL) && maxL >= 0 && val > maxL) return true;
  return false;
}

/** Losslessly normalize a single part's `fluids.fuel` map into canonical petrol clamped to tank capacity. */
function migratePartFuel(p: PartInstance, def?: PartDef): boolean {
  if (!p || typeof p !== 'object') return false;
  const partId = typeof p.part === 'string' ? normalizePartId(p.part) : '';
  const resolved = def ?? (partId && hasPart(partId) ? partDef(partId) : undefined);
  const maxL = resolved?.fuelTank?.litres;
  if (!p.fluids || typeof p.fluids !== 'object' || Array.isArray(p.fluids)) {
    if (resolved?.fuelTank) {
      p.fluids = {};
      return true;
    }
    return false;
  }
  if (p.fluids.fuel === undefined) return false;
  if (!fuelMapNeedsMigration(p.fluids.fuel, maxL)) return false;
  if (p.fluids.fuel === null || typeof p.fluids.fuel !== 'object' || Array.isArray(p.fluids.fuel)) {
    if (resolved?.fuelTank) p.fluids.fuel = {};
    else delete p.fluids.fuel;
    return true;
  }
  p.fluids.fuel = mergeLegacyFuel(p.fluids.fuel as Partial<Record<LegacyFuelType, number>>, maxL);
  return true;
}

/** True when a single tool needs unified-petrol or litres sanitization. */
function toolNeedsFuelMigration(t: Tool): boolean {
  if (!t || typeof t !== 'object') return false;
  if (t.kind === 'jerrycan') {
    if (t.litres !== undefined && (typeof t.litres !== 'number' || !Number.isFinite(t.litres) || t.litres < 0 || t.litres > TOOL_INFO.jerrycan.capacity)) return true;
    if (t.water) return t.fuel !== undefined;
    const hasLitres = typeof t.litres === 'number' && Number.isFinite(t.litres) && t.litres > 0;
    if (t.fuel !== undefined && t.fuel !== CANONICAL_FUEL) return true;
    if (t.fuel === undefined && hasLitres) return true;
    return false;
  }
  if (t.fuel !== undefined) {
    if (t.fuel !== CANONICAL_FUEL) return true;
    if (t.litres !== undefined && (typeof t.litres !== 'number' || !Number.isFinite(t.litres) || t.litres < 0)) return true;
  }
  return false;
}

/** Normalize any jerrycan or fuel-carrying tool in place to canonical `'petrol'` with sanitized litres. */
function migrateToolFuel(t: Tool): boolean {
  if (!t || typeof t !== 'object') return false;
  let changed = false;
  if (t.kind === 'jerrycan') {
    if (t.litres !== undefined) {
      if (typeof t.litres !== 'number' || !Number.isFinite(t.litres) || t.litres < 0) {
        t.litres = 0;
        changed = true;
      } else if (t.litres > TOOL_INFO.jerrycan.capacity) {
        t.litres = TOOL_INFO.jerrycan.capacity;
        changed = true;
      }
    }
    if (t.water) {
      if (t.fuel !== undefined) {
        delete t.fuel;
        changed = true;
      }
    } else {
      const hasLitres = typeof t.litres === 'number' && Number.isFinite(t.litres) && t.litres > 0;
      if (t.fuel !== undefined || hasLitres) {
        const next = normalizeFuelType(t.fuel);
        if (t.fuel !== next) {
          t.fuel = next;
          changed = true;
        }
      }
    }
  } else if (t.fuel !== undefined) {
    const next = normalizeFuelType(t.fuel);
    if (t.fuel !== next) {
      t.fuel = next;
      changed = true;
    }
    if (t.litres !== undefined && (typeof t.litres !== 'number' || !Number.isFinite(t.litres) || t.litres < 0)) {
      t.litres = 0;
      changed = true;
    }
  }
  return changed;
}

/** True when a gas station pump entry has unmerged `diesel`, stray `mix2t`, or non-finite/negative values. */
function pumpNeedsFuelMigration(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return true;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.petrol !== 'number' || !Number.isFinite(rec.petrol) || rec.petrol < 0) return true;
  if (typeof rec.diesel !== 'number' || !Number.isFinite(rec.diesel) || rec.diesel !== 0) return true;
  if ('mix2t' in rec) return true;
  return false;
}

/** Losslessly merge `diesel`/`mix2t` into `petrol` (`diesel: 0`) on all gas station pump records. */
function migratePumpRecords(pumps: PlacesSave['pumps'] | undefined): number {
  if (!pumps || typeof pumps !== 'object') return 0;
  let migrated = 0;
  for (const id of Object.keys(pumps)) {
    const raw: unknown = pumps[id];
    if (!pumpNeedsFuelMigration(raw)) continue;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      pumps[id] = { petrol: 0, diesel: 0 };
      migrated++;
      continue;
    }
    const rec = raw as Record<string, unknown>;
    const pv = typeof rec.petrol === 'number' && Number.isFinite(rec.petrol) ? Math.max(0, rec.petrol) : 0;
    const dv = typeof rec.diesel === 'number' && Number.isFinite(rec.diesel) ? Math.max(0, rec.diesel) : 0;
    const mv = typeof rec.mix2t === 'number' && Number.isFinite(rec.mix2t) ? Math.max(0, rec.mix2t) : 0;
    const mergedPetrol = Math.round((pv + dv + mv) * 1e6) / 1e6;
    pumps[id] = {
      petrol: mergedPetrol,
      diesel: 0,
      ...(rec.touched === true ? { touched: true } : {}),
    };
    migrated++;
  }
  return migrated;
}

/** True when a workshop generator tank holds legacy `diesel`/`mix2t`, invalid capacity, or invalid fuel map/litres. */
function generatorNeedsFuelMigration(ws: WorkshopSave | undefined): boolean {
  if (!ws || typeof ws !== 'object' || !ws.gen || typeof ws.gen !== 'object') return false;
  const tank = ws.gen.tank;
  if (!tank || typeof tank !== 'object') return false;
  if (typeof tank.capacity !== 'number' || !Number.isFinite(tank.capacity) || tank.capacity < 0) return true;
  if (!tank.fuel || typeof tank.fuel !== 'object' || Array.isArray(tank.fuel)) return true;
  return fuelMapNeedsMigration(tank.fuel, tank.capacity);
}

/** Losslessly merge a workshop generator tank's `diesel`/`mix2t` into canonical `petrol`, sanitizing capacity and invalid litres. */
function migrateGeneratorTank(ws: WorkshopSave | undefined): boolean {
  if (!generatorNeedsFuelMigration(ws)) return false;
  const tank = ws!.gen.tank;
  if (typeof tank.capacity !== 'number' || !Number.isFinite(tank.capacity) || tank.capacity < 0) {
    tank.capacity = GARAGE_GENERATOR.tankL;
  }
  tank.fuel = tank.fuel && typeof tank.fuel === 'object' && !Array.isArray(tank.fuel) ? mergeLegacyFuel(tank.fuel as Partial<Record<LegacyFuelType, number>>, tank.capacity) : {};
  return true;
}

/** True when a single planned find thing carries legacy non-petrol `fuel` or invalid fuel-tool `litres`. */
function plannedFindThingNeedsFuelMigration(t: unknown): boolean {
  if (!t || typeof t !== 'object') return false;
  const o = t as { tool?: unknown; fuel?: unknown; litres?: unknown };
  const isFuelTool = o.tool === 'jerrycan' || o.fuel !== undefined;
  if (!isFuelTool) return false;
  if (o.fuel !== undefined && o.fuel !== CANONICAL_FUEL) return true;
  if (o.litres !== undefined) {
    if (typeof o.litres !== 'number' || !Number.isFinite(o.litres) || o.litres < 0) return true;
    if (o.tool === 'jerrycan' && o.litres > TOOL_INFO.jerrycan.capacity) return true;
  }
  return false;
}

/** True when any planned find entry in `s.finds` carries a legacy non-petrol `fuel` field or invalid fuel-tool `litres`. */
function findsNeedFuelMigration(finds: SaveV1['finds']): boolean {
  if (!Array.isArray(finds)) return false;
  for (const f of finds) {
    if (!f || typeof f !== 'object') continue;
    if (plannedFindThingNeedsFuelMigration(f.thing)) return true;
    if (Array.isArray(f.with) && f.with.some(plannedFindThingNeedsFuelMigration)) return true;
  }
  return false;
}

/** Normalize any planned find fuel-tool `fuel` fields to canonical `'petrol'` and sanitize `litres`. */
function migratePlannedFindFuels(finds: SaveV1['finds']): number {
  if (!Array.isArray(finds)) return 0;
  let migrated = 0;
  const fix = (t: unknown): void => {
    if (!plannedFindThingNeedsFuelMigration(t)) return;
    const o = t as { tool?: unknown; fuel?: string; litres?: number };
    let changed = false;
    if (o.fuel !== undefined && o.fuel !== CANONICAL_FUEL) {
      o.fuel = normalizeFuelType(o.fuel);
      changed = true;
    }
    if (o.litres !== undefined) {
      if (typeof o.litres !== 'number' || !Number.isFinite(o.litres) || o.litres < 0) {
        o.litres = 0;
        changed = true;
      } else if (o.tool === 'jerrycan' && o.litres > TOOL_INFO.jerrycan.capacity) {
        o.litres = TOOL_INFO.jerrycan.capacity;
        changed = true;
      }
    }
    if (changed) migrated++;
  };
  for (const f of finds) {
    if (!f || typeof f !== 'object') continue;
    fix(f.thing);
    if (Array.isArray(f.with)) for (const w of f.with) fix(w);
  }
  return migrated;
}

/** Fast read-only predicate: true when `s` contains any legacy `'diesel'`/`'mix2t'` or invalid fuel values. */
function needsFuelMigration(s: SaveV1): boolean {
  let dirty = false;
  forEachSavedPart(s, (p) => {
    if (dirty) return;
    const partId = typeof p.part === 'string' ? normalizePartId(p.part) : '';
    const resolved = partId && hasPart(partId) ? partDef(partId) : undefined;
    if (!p.fluids || typeof p.fluids !== 'object' || Array.isArray(p.fluids)) {
      if (resolved?.fuelTank) dirty = true;
      return;
    }
    if (p.fluids.fuel === undefined) return;
    if (fuelMapNeedsMigration(p.fluids.fuel, resolved?.fuelTank?.litres)) dirty = true;
  });
  if (dirty) return true;
  forEachSavedTool(s, (t) => {
    if (!dirty && toolNeedsFuelMigration(t)) dirty = true;
  });
  if (dirty) return true;
  if (s.places?.pumps && typeof s.places.pumps === 'object') {
    for (const p of Object.values(s.places.pumps)) if (pumpNeedsFuelMigration(p)) return true;
  }
  if (generatorNeedsFuelMigration(s.workshop)) return true;
  if (s.places?.shops && typeof s.places.shops === 'object') {
    for (const ws of Object.values(s.places.shops)) if (generatorNeedsFuelMigration(ws)) return true;
  }
  return findsNeedFuelMigration(s.finds);
}

/**
 * World v10 Migration #1 — 100% Unified Petrol (Lossless):
 * Recursively migrates all vehicle & wreck fuel tanks (clamped to tank capacity via `mergeLegacyFuel`),
 * loose/held/carried/nested jerrycans & fuel-tagged tools, gas station pump saves (`diesel` merged into
 * `petrol` with `diesel: 0`), workshop generator tanks, and planned finds, sanitizing NaN/negative values
 * so zero `'diesel'` or `'mix2t'` survives into live state. Idempotent.
 */
export function migrateUnifiedPetrol(s: SaveV1): FuelMigrationStats {
  const stats: FuelMigrationStats = { tanks: 0, tools: 0, pumps: 0, generators: 0, finds: 0 };
  forEachSavedPart(s, (p) => {
    if (migratePartFuel(p)) stats.tanks++;
  });
  forEachSavedTool(s, (t) => {
    if (migrateToolFuel(t)) stats.tools++;
  });
  stats.pumps += migratePumpRecords(s.places?.pumps);
  if (migrateGeneratorTank(s.workshop)) stats.generators++;
  if (s.places?.shops && typeof s.places.shops === 'object') {
    for (const ws of Object.values(s.places.shops)) {
      if (migrateGeneratorTank(ws)) stats.generators++;
    }
  }
  stats.finds += migratePlannedFindFuels(s.finds);
  return stats;
}

/** Normalize one battery part's permanent `cond` (default 1.0) and clamp `fluids.charge` to `<= batteryCapShare(cond)`. */
function migrateBatteryPart(p: PartInstance, def?: PartDef): { isBattery: boolean; defaultedCond: boolean; clampedCharge: boolean } {
  if (!p || typeof p !== 'object') return { isBattery: false, defaultedCond: false, clampedCharge: false };
  const partId = typeof p.part === 'string' ? normalizePartId(p.part) : '';
  const resolved = def ?? (partId && hasPart(partId) ? partDef(partId) : undefined);
  if (!resolved?.battery) return { isBattery: false, defaultedCond: false, clampedCharge: false };
  let defaultedCond = false;
  let clampedCharge = false;
  if (typeof p.cond !== 'number' || !Number.isFinite(p.cond)) {
    p.cond = 1;
    defaultedCond = true;
  } else if (p.cond < 0 || p.cond > 1) {
    p.cond = Math.max(0, Math.min(1, p.cond));
    defaultedCond = true;
  }
  const cap = batteryCapShare(p.cond);
  if (!p.fluids || typeof p.fluids !== 'object' || Array.isArray(p.fluids)) {
    p.fluids = {};
  }
  if (p.fluids.charge !== undefined) {
    const raw = p.fluids.charge;
    const next = typeof raw !== 'number' || Number.isNaN(raw) || raw === -Infinity ? 0 : raw === Infinity ? cap : Math.max(0, Math.min(cap, raw));
    if (next !== raw) {
      p.fluids.charge = next;
      clampedCharge = true;
    }
  }
  return { isBattery: true, defaultedCond, clampedCharge };
}

/**
 * World v10 Migration #3 — B7 Legacy Battery `cond` & Capacity Ceiling:
 * Recursively inspects every battery part (installed in vehicles/wrecks, loose, held, in places, or inside
 * `state.carried[]`): defaults missing/non-finite `cond` to `1.0`, clamps `cond` to `[0, 1]`, and clamps
 * `fluids.charge` to `[0, batteryCapShare(cond)]`. Idempotent.
 */
export function migrateBatteries(s: SaveV1): BatteryMigrationStats {
  const stats: BatteryMigrationStats = { checked: 0, defaultedCond: 0, clampedCharge: 0 };
  forEachSavedPart(s, (p) => {
    const r = migrateBatteryPart(p);
    if (!r.isBattery) return;
    stats.checked++;
    if (r.defaultedCond) stats.defaultedCond++;
    if (r.clampedCharge) stats.clampedCharge++;
  });
  return stats;
}

interface SpillAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
  s?: number;
  /** when true, `anchor` already sits beside a vehicle flank — spread fish along the side instead of wrapping under the chassis */
  besideVehicle?: boolean;
}

function vehicleHalfWidthOf(build: Build | undefined): number {
  const frameId = build?.frame;
  if (typeof frameId !== 'string') return 1.0;
  try {
    return frameDef(frameId).body.halfWidth;
  } catch {
    return 1.0;
  }
}

/**
 * World v10 Migration #2 — 5-Slot Fish Creel Overflow & Giant Fish Spill (Lossless):
 * Inspects every `fishing_creel` across player hotbar, equipped slots, loose world items, vehicle cargo,
 * kept wrecks, place containers, and nested `inside[]` / `state.carried[]` containers/shelves.
 * Keeps up to `CREEL_SLOTS` (5) valid non-large fish inside the creel and safely spills all oversized
 * (`isLargeFish`) and excess fish right next to the creel (or beside the vehicle / at the player's feet)
 * with open-air decay rate so ZERO fish are ever deleted. Idempotent.
 */
export function migrateCreelOverflow(s: SaveV1, nowS?: number): CreelMigrationStats {
  const stats: CreelMigrationStats = { creels: 0, spilled: 0, spilledLarge: 0, spilledExcess: 0 };
  const visited = new Set<ItemInstance>();
  const spilledWorld: SavedLoose[] = [];
  // Legacy non-seamless road saves (ModGame.ts:2071) only restore `s.loose` items with `on === 0` (restowed onto/beside vehicle 0).
  const legacyRoadOnly = !s.world && s.place === 'road' && Array.isArray(s.vehicles) && s.vehicles.length > 0;

  const round3 = (n: number): number => Math.round(n * 1000) / 1000;
  const vehicleFlankAnchor = (
    veh: { build?: Build; x: number; z: number; yaw: number; s?: number },
    fallbackY = 0,
    fallbackS?: number,
  ): SpillAnchor => {
    const yaw = Number.isFinite(veh.yaw) ? veh.yaw : 0;
    const side = vehicleHalfWidthOf(veh.build) + 0.75;
    // Right flank of vehicle heading: road tangent is (cos(-yaw), sin(-yaw)), right normal is (sin(yaw), cos(yaw))
    const rx = Math.sin(yaw);
    const rz = Math.cos(yaw);
    const arc = fallbackS ?? veh.s;
    return {
      x: round3(veh.x + rx * side),
      y: fallbackY,
      z: round3(veh.z + rz * side),
      yaw,
      ...(arc !== undefined && Number.isFinite(arc) ? { s: arc } : {}),
      besideVehicle: true,
    };
  };

  const playerAnchor = (): SpillAnchor => {
    const px = Number.isFinite(s.player?.x) ? s.player.x : 0;
    const pz = Number.isFinite(s.player?.z) ? s.player.z : 0;
    const heading = Number.isFinite(s.player?.heading) ? s.player.heading : 0;
    if (s.seat !== undefined && Array.isArray(s.vehicles) && s.vehicles[s.seat]) {
      const v = s.vehicles[s.seat];
      if (Number.isFinite(v.x) && Number.isFinite(v.z)) {
        return vehicleFlankAnchor(v, 0, v.s ?? s.player?.s);
      }
    }
    if (s.aboard && Array.isArray(s.vehicles) && s.vehicles[s.aboard.v]) {
      const v = s.vehicles[s.aboard.v];
      if (Number.isFinite(v.x) && Number.isFinite(v.z) && Math.hypot(px - v.x, pz - v.z) > 8) {
        return vehicleFlankAnchor(v, 0, v.s ?? s.player?.s);
      }
    }
    return { x: px, y: 0, z: pz, yaw: heading, ...(s.player?.s !== undefined && Number.isFinite(s.player.s) ? { s: s.player.s } : {}) };
  };

  const looseAnchor = (l: SavedLoose, veh?: { build?: Build; x: number; z: number; yaw: number; s?: number }): SpillAnchor => {
    const ly = Number.isFinite(l.y) ? l.y : 0;
    const arc = l.s ?? veh?.s;
    if (veh && Number.isFinite(veh.x) && Number.isFinite(veh.z)) {
      return vehicleFlankAnchor(veh, ly, arc);
    }
    const x = Number.isFinite(l.x) ? l.x : 0;
    const z = Number.isFinite(l.z) ? l.z : 0;
    const yaw = Number.isFinite(l.yaw) ? l.yaw : 0;
    return { x, y: ly, z, yaw, ...(arc !== undefined && Number.isFinite(arc) ? { s: arc } : {}) };
  };

  const worldEmitter = (anchor: SpillAnchor): ((fish: ItemInstance) => void) => {
    let idx = 0;
    return (fish: ItemInstance): void => {
      let x: number;
      let z: number;
      if (anchor.besideVehicle) {
        const fx = Math.cos(anchor.yaw);
        const fz = -Math.sin(anchor.yaw);
        const rx = Math.sin(anchor.yaw);
        const rz = Math.cos(anchor.yaw);
        const along = ((idx % 5) - 2) * 0.42;
        const out = Math.floor(idx / 5) * 0.42;
        x = round3(anchor.x + fx * along + rx * out);
        z = round3(anchor.z + fz * along + rz * out);
      } else {
        const angle = idx * 2.399963229728653;
        const dist = 0.35 + 0.16 * Math.floor(idx / 6);
        x = round3(anchor.x + Math.cos(angle) * dist);
        z = round3(anchor.z + Math.sin(angle) * dist);
      }
      const entry: SavedLoose = {
        item: fish,
        x,
        y: anchor.y,
        z,
        yaw: round3((anchor.yaw + idx * 0.6) % (Math.PI * 2)),
        ...(legacyRoadOnly ? { on: 0 } : {}),
        ...(anchor.s !== undefined && Number.isFinite(anchor.s) ? { s: anchor.s } : {}),
      };
      idx++;
      spilledWorld.push(entry);
    };
  };

  const visitItem = (inst: ItemInstance | undefined, emit: (fish: ItemInstance) => void, depth = 0): void => {
    if (!inst || typeof inst !== 'object' || visited.has(inst) || depth > 12) return;
    visited.add(inst);
    if (inst.item === CREEL && Array.isArray(inst.inside)) {
      const kept: ItemInstance[] = [];
      const spilled: ItemInstance[] = [];
      let droppedMalformed = false;
      for (const entry of inst.inside) {
        if (!entry || typeof entry !== 'object') {
          droppedMalformed = true;
          continue;
        }
        if (isLargeFish(entry)) {
          spilled.push(entry);
          stats.spilledLarge++;
        } else if (kept.length < CREEL_SLOTS) {
          kept.push(entry);
        } else {
          spilled.push(entry);
          stats.spilledExcess++;
        }
      }
      if (spilled.length > 0) {
        stats.creels++;
        stats.spilled += spilled.length;
        if (kept.length > 0) inst.inside = kept;
        else delete inst.inside;
        const st = inst.state as { spots?: Record<string, unknown> } | undefined;
        if (st && typeof st === 'object' && st.spots && typeof st.spots === 'object') {
          for (const f of spilled) {
            if (typeof f.uid === 'string') delete st.spots[f.uid];
          }
          if (Object.keys(st.spots).length === 0) delete st.spots;
          if (Object.keys(st).length === 0) delete inst.state;
        }
        for (const f of spilled) {
          if (nowS !== undefined && Number.isFinite(nowS) && hasItem(f.item)) {
            setFreshRate(f, nowS, 1);
          } else if (f.fk !== undefined) {
            delete f.fk;
          }
          emit(f);
        }
      } else if (droppedMalformed) {
        if (kept.length > 0) inst.inside = kept;
        else delete inst.inside;
      }
    }
    if (Array.isArray(inst.inside)) {
      for (const child of inst.inside) visitItem(child, emit, depth + 1);
    }
    const st = inst.state as { carried?: unknown } | undefined;
    if (st && typeof st === 'object' && Array.isArray(st.carried)) {
      for (const c of st.carried) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const co = c as { item?: ItemInstance };
        if (co.item) visitItem(co.item, emit, depth + 1);
      }
    }
  };

  const pEmit = worldEmitter(playerAnchor());
  if (Array.isArray(s.hands)) {
    for (const slot of s.hands) if (slot?.item) visitItem(slot.item, pEmit, 0);
  }
  if (s.pack) visitItem(s.pack, pEmit, 0);
  if (s.lamp) visitItem(s.lamp, pEmit, 0);
  for (const it of Object.values(s.worn ?? {})) if (it) visitItem(it, pEmit, 0);

  if (Array.isArray(s.loose)) {
    for (const l of s.loose) {
      if (!l || typeof l !== 'object' || !l.item) continue;
      const veh = l.on !== undefined && Array.isArray(s.vehicles) ? s.vehicles[l.on] : undefined;
      visitItem(l.item, worldEmitter(looseAnchor(l, veh)), 0);
    }
  }

  const keptWrecks = s.wrecks?.kept;
  if (keptWrecks && typeof keptWrecks === 'object') {
    for (const w of Object.values(keptWrecks)) {
      if (!w || !Array.isArray(w.loose)) continue;
      for (const l of w.loose) {
        if (!l || typeof l !== 'object' || !l.item) continue;
        visitItem(l.item, worldEmitter(looseAnchor(l, w)), 0);
      }
    }
  }

  const leftPlaces = s.places?.left;
  if (leftPlaces && typeof leftPlaces === 'object') {
    for (const list of Object.values(leftPlaces)) {
      if (!Array.isArray(list)) continue;
      const spilledHere: { item: ItemInstance }[] = [];
      const emitHere = (fish: ItemInstance): void => void spilledHere.push({ item: fish });
      for (const slot of list) {
        if (slot && typeof slot === 'object' && slot.item) visitItem(slot.item, emitHere, 0);
      }
      if (spilledHere.length > 0) list.push(...spilledHere);
    }
  }

  if (spilledWorld.length > 0) {
    (s.loose ??= []).push(...spilledWorld);
  }
  return stats;
}

/**
 * Pure composite v10 save-data migration helper (runs Migrations #1, #2, and #3 in deterministic order in place):
 *   1. `migrateUnifiedPetrol(s)` — lossless unified petrol across tanks, tools, pumps, generators, and finds.
 *   2. `migrateBatteries(s)` — B7 default missing/non-finite `cond = 1.0` & clamp `charge <= batteryCapShare(cond)`.
 *   3. `migrateCreelOverflow(s, nowS)` — D7 keep <= 5 non-large fish in creels, spilling oversized/excess fish safely.
 * Idempotent on already-migrated saves.
 */
export function migrateSaveData(s: SaveV1, nowS?: number): SaveMigrationReport {
  const fuel = migrateUnifiedPetrol(s);
  const battery = migrateBatteries(s);
  const creel = migrateCreelOverflow(s, nowS);
  return { fuel, creel, battery };
}

/**
 * Clean a raw saved item via `cleanItem` while preserving any valid fish stored inside a nested `fishing_creel`
 * placed in an outer container's `inside[]` (so `cleanItem`'s 1-level `inner` strip never deletes creel fish before
 * `migrateCreelOverflow` can safely spill overflow/oversized fish).
 */
function cleanItemPreservingNestedCreels(raw: unknown, loss: LoadLoss, kinds: Set<string>): ItemInstance | null {
  const detached: { creel: Record<string, unknown>; fish: unknown[] }[] = [];
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>;
    const outerId = typeof r.item === 'string' ? r.item : '';
    const notDepleted = !(typeof r.n === 'number' && !Number.isNaN(r.n) && r.n < 1);
    const resolvedOuter = outerId ? itemIdNow(outerId) : null;
    const outerMayHold = notDepleted && ((resolvedOuter !== null && !!itemDef(resolvedOuter).holds) || retiredKind(outerId));
    if (outerMayHold && Array.isArray(r.inside)) {
      for (const ch of r.inside) {
        if (!ch || typeof ch !== 'object' || Array.isArray(ch)) continue;
        const co = ch as Record<string, unknown>;
        if (co.item === CREEL && Array.isArray(co.inside) && co.inside.length > 0) {
          detached.push({ creel: co, fish: co.inside });
          delete co.inside;
        }
      }
    }
  }
  unknownKinds(raw, kinds);
  const cleaned = cleanItem(raw, loss);
  if (detached.length > 0) {
    if (cleaned && Array.isArray(cleaned.inside)) {
      for (const { creel, fish } of detached) {
        if (!cleaned.inside.includes(creel as unknown as ItemInstance)) continue;
        const kept: ItemInstance[] = [];
        for (const f of fish) {
          unknownKinds(f, kinds);
          const cf = cleanItem(f, loss);
          if (cf) kept.push(cf);
        }
        if (kept.length > 0) (creel as unknown as ItemInstance).inside = kept;
      }
    } else {
      // Outer container did not survive (or does not hold items): account for any detached children cleanly
      for (const { fish } of detached) {
        for (const f of fish) {
          unknownKinds(f, kinds);
          const cf = cleanItem(f, loss);
          if (cf) loss.unknown++;
        }
      }
    }
  }
  return cleaned;
}

/** Recursively walk `inst` and every nested `inside[]` child with reference cycle/dedup protection. */
function walkItemTree(
  inst: ItemInstance,
  fn: (x: ItemInstance, box: ItemInstance | null) => void,
  seen: Set<ItemInstance>,
  box: ItemInstance | null = null,
  depth = 0,
): void {
  if (!inst || typeof inst !== 'object' || seen.has(inst) || depth > 12) return;
  seen.add(inst);
  fn(inst, box);
  if (Array.isArray(inst.inside)) {
    for (const child of inst.inside) {
      if (child && typeof child === 'object') walkItemTree(child, fn, seen, inst, depth + 1);
    }
  }
}

/**
 * A save made ready to be played on, in place. Throws when a vehicle or a part in it is of a kind this build
 * does not have (the save is then set aside). Otherwise: every thing one carries is cleaned and what cannot
 * be read back is left out and counted in `loss`; the uids of every part, tool and thing are kept from being
 * given out again (those of things inside things too), a uid held twice is held once; what goes off without
 * a time starts at the save's own time, and no thing is written as of a later time than that.
 */
function readThings(s: SaveV1, loss: LoadLoss, kinds: Set<string>): void {
  const partIds: string[] = [];
  const items: ItemInstance[] = [];
  const tools: Tool[] = [];
  const visitedParts = new Set<PartInstance>();
  const cleanCarried = (inst: ItemInstance, depth = 0): void => {
    if (depth > 8) return;
    const st = inst.state;
    if (!st || typeof st !== 'object' || Array.isArray(st)) return;
    const so = st as Record<string, unknown>;
    if (!Array.isArray(so.carried)) return;
    const kept: unknown[] = [];
    for (const c of so.carried) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
      const co = c as Record<string, unknown>;
      if (co.part && typeof co.part === 'object') {
        part(co.part as PartInstance);
        delete co.tool;
        delete co.item;
        kept.push(co);
        continue;
      }
      if (co.tool !== undefined) {
        delete co.item;
        if (!isTool(co.tool)) {
          loss.unknown++;
          kinds.add(`tool:${String((co.tool as { kind?: unknown } | null)?.kind)}`);
          continue;
        }
        retireTool(co.tool);
        migrateToolFuel(co.tool);
        tools.push(co.tool);
        kept.push(co);
        continue;
      }
      if (co.item !== undefined) {
        const cc = cleanItemPreservingNestedCreels(co.item, loss, kinds);
        if (!cc) continue;
        co.item = cc;
        items.push(cc);
        cleanCarried(cc, depth + 1);
        if (Array.isArray(cc.inside)) {
          for (const inner of cc.inside) cleanCarried(inner, depth + 2);
        }
        kept.push(co);
      }
    }
    if (kept.length) so.carried = kept;
    else delete so.carried;
    if (Object.keys(so).length === 0) delete inst.state;
  };
  const part = (i: PartInstance): void => {
    if (visitedParts.has(i)) return;
    visitedParts.add(i);
    if (typeof i.part === 'string') i.part = normalizePartId(i.part);
    const def = partDef(i.part);
    // (what goes inside a car is clean now: docs/V3/plan/hands.md §五)
    keepInsideClean(i);
    // strip stale grime-mask flags on legacy mechanical / interior parts that are never manually cleaned
    if (i.grime && !isManuallyCleanable(def)) i.grime = false;
    if (def.engine) {
      if (i.heat !== undefined || i.tempC !== undefined) {
        i.heat = engineHeatOf(i);
        if (i.tempC !== undefined) delete i.tempC;
      }
      if (i.overheatLock && engineHeatOf(i) <= HEAT_UNLOCK) delete i.overheatLock;
    }
    if (def.tire) {
      if (i.tread === undefined || !Number.isFinite(i.tread)) {
        i.tread = Math.max(0, Math.min(1, Number.isFinite(i.cond) ? i.cond : 1));
      } else {
        i.tread = Math.max(0, Math.min(1, i.tread));
      }
      syncTireCond(i);
    }
    // v10 Migration #1 (part fuel tanks -> unified petrol) & #3 (B7 battery cond & charge ceiling)
    migratePartFuel(i, def);
    migrateBatteryPart(i, def);
    if (i.tape !== undefined) {
      unknownKinds(i.tape, kinds);
      const c = cleanItem(i.tape, loss);
      if (c) {
        i.tape = c;
        items.push(c);
        cleanCarried(c, 0);
      } else {
        delete i.tape;
        delete i.tapeAt;
      }
    }
    if (i.tapeAt !== undefined && !Number.isFinite(i.tapeAt)) delete i.tapeAt;
    if (i.vol !== undefined && !Number.isFinite(i.vol)) delete i.vol;
    partIds.push(i.uid);
    for (const sub of Object.values(i.sub ?? {})) part(sub);
  };
  const builds = [...s.vehicles, ...Object.values(s.wrecks?.kept ?? {})];
  for (const v of builds) {
    frameDef(v.build.frame);
    partIds.push(v.build.uid);
    for (const i of Object.values(v.build.parts)) part(i);
  }
  // (v8: migrate legacy houseBattery losslessly before stripping retired mounts into loose cargo)
  s.vehicles.forEach((v, i) => {
    for (const p of [...migrateHouseBattery(v.build), ...offMounts(v.build)]) (s.loose ??= []).push({ part: p, x: v.x, y: 0, z: v.z, yaw: 0, on: i });
  });
  for (const w of Object.values(s.wrecks?.kept ?? {})) {
    const off = [...migrateHouseBattery(w.build), ...offMounts(w.build)];
    if (off.length) (w.loose = Array.isArray(w.loose) ? w.loose : []).push(...off.map((p) => ({ part: p, x: w.x, y: 0, z: w.z, yaw: 0 })));
  }
  // (lists that are no lists hold nothing: the game that reads them takes them for lists)
  if (s.hands !== undefined && !Array.isArray(s.hands)) delete s.hands;
  for (const w of Object.values(s.wrecks?.kept ?? {})) if (!Array.isArray(w.loose)) w.loose = [];
  const left: Record<string, unknown> | undefined = s.places?.left;
  if (left && typeof left === 'object') for (const id of Object.keys(left)) if (!Array.isArray(left[id])) delete left[id];

  // Milestone 3 lossless migration BEFORE unknownKinds()/cleanItem() so retired items credit stock with 0 unknown loss
  migrateRetiredThings(s);

  walkThings(s, (slot) => {
    // one thing to a slot: the first there is, as the game takes them (a part, else a tool, else a thing)
    if (slot.part) {
      part(slot.part);
      delete slot.tool;
      delete slot.item;
      return true;
    }
    if (slot.tool) {
      delete slot.item;
      if (!isTool(slot.tool)) {
        // (a tool of a kind there is not: left out and counted like a thing of an unknown kind)
        loss.unknown++;
        kinds.add(`tool:${String((slot.tool as { kind?: unknown }).kind)}`);
        return false;
      }
      // (the sponge, the brush and the better scrapers are retired: a plastic scraper in their place)
      retireTool(slot.tool);
      migrateToolFuel(slot.tool);
      tools.push(slot.tool);
      return true;
    }
    if (slot.item === undefined) return false;
    const c = cleanItemPreservingNestedCreels(slot.item, loss, kinds);
    if (!c) return false;
    slot.item = c;
    items.push(c);
    cleanCarried(c, 0);
    if (Array.isArray(c.inside)) {
      for (const inner of c.inside) cleanCarried(inner, 1);
    }
    return true;
  });

  // v10 Migration #1 (pumps, workshop generators, planned finds -> 100% unified petrol)
  migratePumpRecords(s.places?.pumps);
  migrateGeneratorTank(s.workshop);
  if (s.places?.shops && typeof s.places.shops === 'object') {
    for (const ws of Object.values(s.places.shops)) migrateGeneratorTank(ws);
  }
  migratePlannedFindFuels(s.finds);

  // (parts, tools and things made from now on get ids past the ones read back)
  reserveUids(partIds);
  reserveToolUids(tools.map((t) => t.uid));
  const itemIds: string[] = [];
  const seenReserveObj = new Set<ItemInstance>();
  for (const c of items) walkItemTree(c, (x) => void itemIds.push(x.uid), seenReserveObj);
  reserveItemUids(itemIds);
  // one uid, one thing: where a save holds one twice (tools' uids were not kept from being given out again
  // before this was written, so older saves do), the second gets a new one
  const seenTools = new Set<string>();
  for (const t of tools) {
    if (seenTools.has(t.uid)) t.uid = newTool(t.kind).uid;
    seenTools.add(t.uid);
  }
  const seenItems = new Set<string>();
  const seenDedupObj = new Set<ItemInstance>();
  for (const c of items) {
    walkItemTree(
      c,
      (x, box) => {
        if (seenItems.has(x.uid)) {
          const oldUid = x.uid;
          const nextUid = newItem(x.item).uid;
          x.uid = nextUid;
          const spots = (box?.state as { spots?: Record<string, unknown> } | undefined)?.spots;
          if (spots && typeof spots === 'object' && Object.prototype.hasOwnProperty.call(spots, oldUid) && !Object.prototype.hasOwnProperty.call(spots, nextUid)) {
            spots[nextUid] = spots[oldUid];
            delete spots[oldUid];
          }
        }
        seenItems.add(x.uid);
      },
      seenDedupObj,
    );
  }
  // (one from before the axles had parts of their own: their factory ones fitted, docs/MODCAR.md §22)
  for (const v of builds) fitAxles(v.build);

  // what goes off: none of it written as of a time the clock has not reached (a save whose clock was lost
  // would hold it fresh until the clock caught up), and what has no time starts now
  const now = worldSecondsOf(s);
  const seenFreshObj = new Set<ItemInstance>();
  for (const c of items) {
    walkItemTree(
      c,
      (x) => {
        if (x.t0 !== undefined && x.t0 > now) x.t0 = now;
      },
      seenFreshObj,
    );
    stampFresh(c, now);
  }

  // v10 Migration #2 (D7 5-slot creel overflow & giant fish spill — after cleaning, UID dedup & freshness stamp)
  migrateCreelOverflow(s, now);
}

/** which of the save's copies the last loadSave read: 0 the save itself, 1 or 2 an older copy (the save would not be read) */
let readFrom = 0;
export function loadedFromBackup(): number {
  return readFrom;
}

/** Shared structural guard for both `writeSave` and `readSave` so corrupt/mid-teardown snapshots never poison primary storage. */
function hasValidCoreShape(s: unknown): s is SaveV1 {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  const o = s as Partial<SaveV1>;
  if (
    o.v !== SAVE_VERSION ||
    !Array.isArray(o.vehicles) ||
    !o.vehicles.length ||
    !Array.isArray(o.loose) ||
    !o.player ||
    typeof o.player !== 'object' ||
    Array.isArray(o.player) ||
    typeof o.player.x !== 'number' ||
    !Number.isFinite(o.player.x) ||
    typeof o.player.z !== 'number' ||
    !Number.isFinite(o.player.z)
  ) {
    return false;
  }
  for (const v of o.vehicles) {
    if (
      !v ||
      typeof v !== 'object' ||
      Array.isArray(v) ||
      typeof v.x !== 'number' ||
      !Number.isFinite(v.x) ||
      typeof v.z !== 'number' ||
      !Number.isFinite(v.z) ||
      !v.build ||
      typeof v.build !== 'object' ||
      Array.isArray(v.build) ||
      !v.build.parts ||
      typeof v.build.parts !== 'object' ||
      Array.isArray(v.build.parts)
    ) {
      return false;
    }
  }
  if (o.world !== undefined) {
    if (!o.world || typeof o.world !== 'object' || Array.isArray(o.world) || typeof o.world.seed !== 'number' || !Number.isFinite(o.world.seed)) {
      return false;
    }
  }
  if (o.road !== undefined) {
    if (!o.road || typeof o.road !== 'object' || Array.isArray(o.road) || typeof o.road.seed !== 'number' || !Number.isFinite(o.road.seed)) {
      return false;
    }
  }
  return true;
}

/** a save's text read: the save, or what it throws (not a save; a world this build cannot make) */
function readSave(raw: string): SaveV1 {
  const s = JSON.parse(raw) as SaveV1;
  if (!hasValidCoreShape(s)) {
    throw new Error('not a save');
  }
  if (typeof s.player.heading !== 'number' || !Number.isFinite(s.player.heading)) s.player.heading = 0;
  for (const v of s.vehicles) {
    if (typeof v.yaw !== 'number' || !Number.isFinite(v.yaw)) v.yaw = 0;
  }
  // (a world this build cannot make again: nothing of the save is read)
  checkWorld(s);
  if (s.difficulty !== undefined) s.difficulty = difficultyOf(s.difficulty);
  delete (s as unknown as Record<string, unknown>).customDiff;
  const loss = { unknown: 0 };
  const kinds = new Set<string>();
  readThings(s, loss, kinds);
  lost = { unknown: loss.unknown, kinds: [...kinds].sort() };
  return s;
}

export function loadSave(): SaveV1 | null {
  let raw: string | null = null;
  lost = { unknown: 0, kinds: [] };
  refused = null;
  readFrom = 0;
  const KEY = key();
  try {
    raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    return readSave(raw);
  } catch (e) {
    if (e instanceof Refusal) refused = e.words;
    // (put aside: a later build may read it again)
    try {
      if (raw) localStorage.setItem(`${KEY}.unread`, raw);
      localStorage.removeItem(KEY);
    } catch {
      // storage unavailable
    }
    // (a save that is no save — cut short, garbled: its older copies, the newer first. A world this build cannot
    // make is no such thing: its copies are of the same world.)
    if (!(e instanceof Refusal)) {
      for (const n of [1, 2] as const) {
        try {
          const b = localStorage.getItem(backupKeyOf(n));
          if (!b) continue;
          lost = { unknown: 0, kinds: [] };
          const s = readSave(b);
          readFrom = n;
          if (!putKept(KEY, b)) {
            try {
              localStorage.removeItem(`${KEY}.unread`);
            } catch {
              // ignore
            }
            putKept(KEY, b);
          }
          return s;
        } catch {
          lost = { unknown: 0, kinds: [] };
          // the next one
        }
      }
    }
    return null;
  }
}

/**
 * A thing handed back to the game from a save, or from a list kept since (a wreck's riders): what goes off
 * and has no time to count from starts at the world's time now. (loadSave has done this for everything it
 * read; this is for what was kept in the session and never started.)
 */
export function backInTheWorld(inst: ItemInstance): ItemInstance {
  stampFresh(inst, itemNow());
  return inst;
}

// ------------------------------------------------------------------ writing

/** a stack used up (its count reads 0): whoever held it should have let go of it; it is never written */
const usedUp = (x: ItemInstance): boolean => (x.n ?? 1) <= 0;

/** every part instance a save holds (vehicle builds, kept wrecks, loose/hands/places, `state.carried[]`, and their sub-parts) */
function forEachSavedPart(s: SaveV1, fn: (p: PartInstance) => void): void {
  const visitedParts = new Set<PartInstance>();
  const visitedItems = new Set<ItemInstance>();
  const walkPart = (p: PartInstance | undefined): void => {
    if (!p || typeof p !== 'object' || visitedParts.has(p)) return;
    visitedParts.add(p);
    fn(p);
    if (p.tape && typeof p.tape === 'object') walkItem(p.tape, 0);
    if (p.sub && typeof p.sub === 'object') for (const sub of Object.values(p.sub)) walkPart(sub);
  };
  const walkItem = (inst: ItemInstance | undefined, depth = 0): void => {
    if (!inst || typeof inst !== 'object' || visitedItems.has(inst) || depth > 12) return;
    visitedItems.add(inst);
    if (Array.isArray(inst.inside)) {
      for (const child of inst.inside) walkItem(child, depth + 1);
    }
    const st = inst.state as { carried?: unknown } | undefined;
    if (st && typeof st === 'object' && Array.isArray(st.carried)) {
      for (const c of st.carried) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const co = c as { part?: PartInstance; item?: ItemInstance };
        if (co.part) walkPart(co.part);
        if (co.item) walkItem(co.item, depth + 1);
      }
    }
  };
  if (Array.isArray(s.vehicles)) {
    for (const v of s.vehicles) if (v?.build?.parts && typeof v.build.parts === 'object') for (const p of Object.values(v.build.parts)) walkPart(p);
  }
  const kept = s.wrecks?.kept;
  if (kept && typeof kept === 'object') {
    for (const w of Object.values(kept)) if (w?.build?.parts && typeof w.build.parts === 'object') for (const p of Object.values(w.build.parts)) walkPart(p);
  }
  for (const { list } of thingLists(s)) {
    for (const slot of list) {
      if (!slot || typeof slot !== 'object') continue;
      if (slot.part) walkPart(slot.part);
      if (slot.item) walkItem(slot.item, 0);
    }
  }
  if (s.pack) walkItem(s.pack, 0);
  if (s.lamp) walkItem(s.lamp, 0);
  for (const it of Object.values(s.worn ?? {})) if (it) walkItem(it, 0);
}

/**
 * The save as it may be written: itself when nothing in it is a stack used up, a non-cleanable grime flag,
 * or legacy non-petrol fuel — the usual case, and nothing is copied — otherwise a clean copy without them.
 * The game's own things are never changed by being saved.
 */
export function writableSave(s: SaveV1): SaveV1 {
  let bad = false;
  forEachSavedItem(s, (x) => {
    if (usedUp(x)) bad = true;
  });
  if (!bad) {
    forEachSavedPart(s, (p) => {
      if (p.grime && typeof p.part === 'string' && !isManuallyCleanable(p.part)) bad = true;
    });
  }
  if (!bad && needsFuelMigration(s)) bad = true;
  if (!bad) return s;
  const copy = JSON.parse(JSON.stringify(s)) as SaveV1;
  const cleanItemWrite = (x: ItemInstance, depth = 0): boolean => {
    if (usedUp(x)) return false;
    if (depth > 12) return true;
    if (Array.isArray(x.inside)) {
      x.inside = x.inside.filter((y) => y && typeof y === 'object' && cleanItemWrite(y, depth + 1));
      if (!x.inside.length) delete x.inside;
    }
    const st = x.state as Record<string, unknown> | undefined;
    if (st && typeof st === 'object' && !Array.isArray(st) && Array.isArray(st.carried)) {
      const kept: unknown[] = [];
      for (const c of st.carried) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) {
          kept.push(c);
          continue;
        }
        const co = c as { part?: PartInstance; item?: ItemInstance };
        if (co.part) cleanPart(co.part);
        if (co.item && !cleanItemWrite(co.item, depth + 1)) continue;
        kept.push(c);
      }
      if (kept.length) st.carried = kept;
      else delete st.carried;
      if (Object.keys(st).length === 0) delete x.state;
    }
    return true;
  };
  const cleanPart = (p: PartInstance | undefined): void => {
    if (!p || typeof p !== 'object') return;
    if (p.grime && typeof p.part === 'string' && !isManuallyCleanable(p.part)) p.grime = false;
    if (p.tape && typeof p.tape === 'object' && !cleanItemWrite(p.tape, 0)) {
      delete p.tape;
      delete p.tapeAt;
    }
    if (p.sub && typeof p.sub === 'object') for (const sub of Object.values(p.sub)) cleanPart(sub);
  };
  if (Array.isArray(copy.vehicles)) {
    for (const v of copy.vehicles) if (v?.build?.parts && typeof v.build.parts === 'object') for (const p of Object.values(v.build.parts)) cleanPart(p);
  }
  const kept = copy.wrecks?.kept;
  if (kept && typeof kept === 'object') {
    for (const w of Object.values(kept)) if (w?.build?.parts && typeof w.build.parts === 'object') for (const p of Object.values(w.build.parts)) cleanPart(p);
  }
  walkThings(copy, (slot) => {
    if (slot.part) cleanPart(slot.part);
    const x = slot.item;
    if (!x) return true;
    return cleanItemWrite(x, 0);
  });
  // Normalize any legacy diesel/mix2t or non-finite fuel on save so persisted JSON is 100% unified petrol
  migrateUnifiedPetrol(copy);
  return copy;
}

/** write the save; false when the browser would not keep it (its storage full or unavailable): the game goes on unsaved */
export function writeSave(s: SaveV1): boolean {
  if (!hasValidCoreShape(s)) {
    return false;
  }
  let text: string;
  try {
    text = JSON.stringify(writableSave(s));
  } catch {
    return false;
  }
  if (!text) return false;
  const slot = activeSlot();
  const k = key();
  let prev: string | null = null;
  try {
    prev = localStorage.getItem(k);
  } catch {
    prev = null;
  }
  if (prev === text) return true;
  if (prev && prev !== text) rotateBackups(slot);
  // (room made for it when the storage is full: the other places' restore points and older copies go first)
  if (putKept(k, text, slot)) return true;
  // Last-resort quota recovery: evict any stale `.unread` diagnostic blob on this slot and retry once
  try {
    if (localStorage.getItem(`${k}.unread`) !== null) {
      localStorage.removeItem(`${k}.unread`);
      return putKept(k, text, slot);
    }
  } catch {
    // storage unavailable
  }
  return false;
}

export function clearSave(): void {
  try {
    localStorage.removeItem(key());
  } catch {
    // storage unavailable
  }
}
