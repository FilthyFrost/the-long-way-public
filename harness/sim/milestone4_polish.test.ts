/**
 * Milestone 4 (P4-1, P4-2, P4-3 + M2 Residuals) Comprehensive Verification Suite:
 *   P4-1:
 *     - Unified Q short-tap stow into ALL open containers (nd_fridge + door shelf, kit_cooler,
 *       nd_nightstand / nd_kitchen_stand shallow drawers with ANY_WAY lay-flat, nd_cabinet open rooms)
 *       without auto-opening closed doors, hijacking tabletops, or breaking charged throw
 *     - Healthy medicine rejection before consumption lock + positive-only >= 96% snap-to-100%/cap
 *     - Jerrycan opening closed vehicle fuel filler flap on LMB without same-press instant-pour
 *     - Dry soup pot ignition block (fuel/power checked before water drain) & non-E prompt wording
 *     - Bulky held-item center-view semi-transparency for unlit & cloned lit GLB materials + cleanup
 *     - M2 residuals: canvas wheel isModalBlocked() guard & forgetMasks(i) on importSlot / importSlotText
 *   P4-2:
 *     - Trimmed chassis/vehicle blurbs (4..32 chars)
 *     - Compact held-item .corner card when aiming at a world item while preserving cardHtml() contract
 *     - All 6 lying text fixes + active Tier 2 (0.22 m) / Tier 3 (0.25 m) scraper widths in Grime.stroke
 *     - F1 / F2 help & TAB Vehicle page footer cleanup
 *   P4-3:
 *     - Real trailer physics: single-counted cargo mass + live onWeigh sync, distance-proportional tire wear,
 *       wheelless hitch/tow block & mid-tow auto-unhitch, and world solid obstacle clearance
 *     - Water > soda > cola hydration monotonicity + proportional sip-volume drink buff scaling (Buffs.extend)
 *     - Heavy furniture (22-48 kg) real carry slowdown & no-sprint/no-jump vs sturdy buff override
 *     - 1,024 m floating-origin chase-cam rebase continuity (0 m jump)
 *     - Dead code cleanup (vitalsHud doze, nd-water sponge, nd_chest_2 / nd_key_2 retirement migration)
 */
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FRAME_BLURB, PART_BLURB } from '../../src/core/modcar/blurbs';
import { fitPart, newInstance, removePart, stockBuild } from '../../src/core/modcar/build';
import { derive } from '../../src/core/modcar/derive';
import { frameDef } from '../../src/core/modcar/frames';
import { cleanItem, itemDef, newItem, type ItemInstance } from '../../src/core/modcar/items';
import { ModSystems } from '../../src/core/modcar/systems';
import { cleanerOf, newTool, retireTool, type Cleaner } from '../../src/core/modcar/tools';
import {
  drink,
  drinkBuffDuration,
  eat,
  healthOf,
  medicate,
  medicineRejectWhy,
  newVitals,
  stepVitals,
  treat,
  VITALS,
} from '../../src/core/modcar/vitals';
import { VehicleSim } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { Buffs } from '../../src/core/v3/cooking/buffs';
import { COOLER, GAS, HOB, STOVE, VESSEL } from '../../src/core/v3/kitchen/items';
import { fireOf, loadCanister, potWaterOf, putVessel, SOUP_WATER_L } from '../../src/core/v3/kitchen/kit';
import {
  ND_BOOKSHELF,
  ND_CABINET,
  ND_COT,
  ND_DINNER_TABLE,
  ND_FRIDGE,
  ND_KITCHEN_STAND,
  ND_NIGHTSTAND,
  ND_SOFA,
  ND_SOFA_2,
  ND_WC,
  ND_WORKBENCH,
  registerNdItems,
} from '../../src/core/v3/nd/items';
import type { Box3 } from '../../src/core/v3/nd/place';
import { Solid } from '../../src/core/world/solids';
import { cardHtml } from '../../src/game/modcar/cards';
import { CargoBay } from '../../src/game/modcar/cargo';
import { CarPage } from '../../src/game/modcar/carPage';
import { Grime, GrimeMask, type GrimeOwner } from '../../src/game/modcar/grime';
import { forgetMasks, keepMask, keptMask } from '../../src/game/modcar/grimeStore';
import { HeldThing } from '../../src/game/modcar/held';
import { ItemHud } from '../../src/game/modcar/hudItems';
import { itemCard } from '../../src/game/modcar/itemInfo';
import { ModGame } from '../../src/game/modcar/ModGame';
import { ModPlayer, type Held } from '../../src/game/modcar/player';
import { importSlot, setActiveSlot } from '../../src/game/modcar/slots';
import { HELP, ModUI } from '../../src/game/modcar/ui';
import { ModVehicle } from '../../src/game/modcar/vehicle';
import { Kitchen } from '../../src/game/modcar/v3/kitchen/system';
import { NdHome } from '../../src/game/modcar/v3/nd-home/system';
import { NdStore } from '../../src/game/modcar/v3/nd-store/system';
import { Towing, trailerHasWheels } from '../../src/game/modcar/v3/tow/system';
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/core/v3/nd/cards';

registerNdItems();

const ROOT = resolve(import.meta.dirname, '../..');

const FLAT_LAND = {
  shape(_x: number, _z: number, out: { h: number; wl: number; bed: number; frozen: number }) {
    out.h = 0;
    out.wl = -100;
    out.bed = -10;
    out.frozen = 0;
  },
};

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  };
}

function makeMockIndexedDB() {
  const store = new Map<string, unknown>();
  const req = <T,>(fn: () => T) => {
    const r: { result?: T; onsuccess?: () => void; onerror?: () => void } = {};
    queueMicrotask(() => {
      try {
        r.result = fn();
        r.onsuccess?.();
      } catch {
        r.onerror?.();
      }
    });
    return r;
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    transaction: (_name: string, _mode: string) => {
      const tx: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; objectStore: () => unknown } = {
        objectStore: () => ({
          put: (val: unknown, key: string) => {
            store.set(String(key), val);
            return req(() => undefined);
          },
          get: (key: string) => req(() => store.get(String(key))),
          delete: (key: string) => {
            store.delete(String(key));
            return req(() => undefined);
          },
          getAllKeys: () => req(() => [...store.keys()]),
        }),
      };
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
      return tx;
    },
  };
  const idb = {
    open: () => {
      const r: { result: typeof db; onupgradeneeded?: () => void; onsuccess?: () => void; onerror?: () => void } = { result: db };
      queueMicrotask(() => r.onsuccess?.());
      return r;
    },
  };
  return { idb, store };
}

function makeMinimalDom() {
  class FakeEl {
    tagName: string;
    className = '';
    textContent = '';
    innerHTML = '';
    style: Record<string, string> = {};
    children: FakeEl[] = [];
    clientHeight = 720;
    offsetHeight = 100;
    scrollHeight = 100;
    private readonly classes = new Set<string>();
    readonly classList = {
      add: (...c: string[]) => c.forEach((x) => this.classes.add(x)),
      remove: (...c: string[]) => c.forEach((x) => this.classes.delete(x)),
      contains: (c: string) => this.classes.has(c),
      toggle: (c: string, force?: boolean) => {
        const next = force === undefined ? !this.classes.has(c) : !!force;
        if (next) this.classes.add(c);
        else this.classes.delete(c);
        return next;
      },
    };
    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    appendChild<T extends FakeEl>(child: T): T {
      this.children.push(child);
      return child;
    }
    append(...nodes: FakeEl[]): void {
      for (const n of nodes) this.children.push(n);
    }
    remove(): void {}
    setAttribute(): void {}
    addEventListener(): void {}
    querySelector(): FakeEl | null {
      return null;
    }
    querySelectorAll(): FakeEl[] {
      return [];
    }
  }
  const head = new FakeEl('head');
  const root = new FakeEl('div');
  const doc = {
    head,
    body: root,
    activeElement: null as unknown,
    createElement: (tag: string) => new FakeEl(tag),
    createElementNS: (_ns: string, tag: string) => new FakeEl(tag),
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return { root, head, doc, win, FakeEl };
}

function makeLooseItem(item: ItemInstance, x = 0, y = 0, z = 0, yaw = 0, moverNames: string[] = []) {
  const obj = new THREE.Group();
  obj.position.set(x, y, z);
  obj.rotation.y = -yaw;
  const model = new THREE.Group();
  model.name = `model:${item.item}`;
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.0, 0.6));
  bodyMesh.geometry.computeBoundingBox();
  model.add(bodyMesh);
  for (const name of moverNames) {
    const mv = new THREE.Group();
    mv.name = name;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.4));
    m.geometry.computeBoundingBox();
    mv.add(m);
    model.add(mv);
  }
  obj.add(model);
  obj.updateMatrixWorld(true);
  return {
    uid: item.uid,
    item,
    x,
    y,
    z,
    yaw,
    radius: 0.45,
    mid: 0.4,
    resting: true,
    riding: null as { on: ModVehicle } | null,
    shut: false,
    device: false,
    touched: true,
    obj,
  };
}

function makeVehicleRig(frameId: 'sedan' | 'pickup' | 'trailer', x = 0, z = 0, yaw = 0): ModVehicle {
  const build = stockBuild(frameId, { fuel: frameId === 'trailer' ? 0 : 1 });
  if (frameId !== 'trailer') {
    fitPart(build, 'hitch', newInstance('hitch_ball'));
  }
  const sys = new ModSystems(build);
  const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
  sim.reset(x, 0, z, yaw);
  sys.bind(sim);
  const frame = frameDef(frameId);
  const v = Object.create(ModVehicle.prototype) as ModVehicle;
  const solid = new Solid().set(x, z, frame.body.front - frame.body.rear, frame.body.halfWidth, yaw, 0, frame.body.top, false, `veh:${build.uid}:body`);
  Object.assign(v, {
    sys,
    sim,
    awake: 2,
    chaseBack: 0,
    solid: { solid, update: () => solid },
    walkSolids: { prefix: `veh:${build.uid}:` },
    view: {
      frame,
      lampsAs: null,
      lampsNow: { tail: false, brake: false, rev: false, hazard: false },
      hasFlap: true,
      capOpen: false,
      fillerOpen: () => false,
      hasPanel: () => false,
      panelOpen: () => 0,
      boundsOf: () => null,
      mountNode: () => null,
      shutOver: () => false,
    },
  });
  return v;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// ============================================================================
// P4-1: Key Unification, Anti-Misclick, Ergonomics & M2 Residuals
// ============================================================================
describe('Milestone 4 · P4-1: Key Unification, Anti-Misclick & Ergonomics', () => {
  it('P4-1a: Q short-tap stows into ALL open containers (fridge + door shelf, cooler, shallow drawer ANY_WAY, open cabinet) without auto-opening shut doors or hijacking tabletops', () => {
    const looseRoot = new THREE.Group();
    const list: ReturnType<typeof makeLooseItem>[] = [];
    const sounds: string[] = [];
    const flashes: string[] = [];
    const flung: unknown[] = [];

    const fridgeItem = newItem(ND_FRIDGE);
    fridgeItem.state = { open: [] };
    const fridge = makeLooseItem(fridgeItem, 2, 0, 0, 0, ['P_door']);

    const coolerItem = newItem(COOLER);
    coolerItem.state = { open: [] };
    const cooler = makeLooseItem(coolerItem, 0, 0, 2, 0, ['LID']);

    const nightstandItem = newItem(ND_NIGHTSTAND);
    nightstandItem.state = { open: ['P_drawer_a'] };
    const nightstand = makeLooseItem(nightstandItem, -2, 0, 0, 0, ['P_drawer_a']);

    const standItem = newItem(ND_KITCHEN_STAND);
    standItem.state = { open: ['P_door_a'] };
    const stand = makeLooseItem(standItem, 0, 0, -2, 0, ['P_drawer_a', 'P_door_a']);

    const cabinetItem = newItem(ND_CABINET);
    cabinetItem.state = { open: [] };
    const cabinet = makeLooseItem(cabinetItem, 4, 0, 0, 0, ['P_door_a']);

    const tableItem = newItem(ND_DINNER_TABLE);
    const table = makeLooseItem(tableItem, 4, 0, 2, 0);

    list.push(fridge, cooler, nightstand, stand, cabinet, table);
    for (const l of list) looseRoot.add(l.obj);

    const BOXES: Record<string, Box3> = {
      drink_cola: { minX: -0.033, maxX: 0.033, minY: 0, maxY: 0.115, minZ: -0.033, maxZ: 0.033 },
      drink_water: { minX: -0.04, maxX: 0.04, minY: 0, maxY: 0.14, minZ: -0.04, maxZ: 0.04 }, // taller than 8-9 cm drawer upright, fits laid flat (0.08 m)
      food_biscuits: { minX: -0.08, maxX: 0.08, minY: 0, maxY: 0.06, minZ: -0.06, maxZ: 0.06 },
    };

    const playerStub = {
      held: null as Held,
      eye: { x: 0, y: 1.5, z: 0 },
      dir: { x: 1, y: 0, z: 0 },
      walker: { x: 0, y: 0, z: 0, heading: 0 },
      target: null as unknown,
      shelver: null as { word(t: unknown): string | null; into(t: unknown, held: Held): boolean } | null,
      flashWhy: (w: string) => flashes.push(w),
      flow: null,
      pin: null,
      roomAhead: () => Infinity,
      endFlow: () => {},
      putDown: () => false,
    };

    const looseStub = {
      rev: 1,
      list,
      root: looseRoot,
      boards: null as unknown,
      keeper: null as unknown,
      surfaceAt: () => 0,
      keepApart: () => {},
      rest: (l: { resting: boolean }) => {
        l.resting = true;
      },
      touch: () => {
        looseStub.rev++;
      },
      shownItem: (it: ItemInstance, _owner: string, onReady?: (g: THREE.Group) => void) => {
        const g = new THREE.Group();
        const b = BOXES[it.item] ?? { minX: -0.05, maxX: 0.05, minY: 0, maxY: 0.1, minZ: -0.05, maxZ: 0.05 };
        g.userData.box = new THREE.Box3(new THREE.Vector3(b.minX, b.minY, b.minZ), new THREE.Vector3(b.maxX, b.maxY, b.maxZ));
        onReady?.(g);
        return g;
      },
      dropShown: () => {},
      placeShown: () => {},
      addItem: (item: ItemInstance, x: number, y: number, z: number, yaw: number) => {
        const l = makeLooseItem(item, x, y, z, yaw);
        list.push(l);
        looseStub.rev++;
        return l;
      },
      addPart: () => {
        throw new Error('unused');
      },
      addTool: () => {
        throw new Error('unused');
      },
      fling: (l: unknown) => flung.push(l),
    };

    const ctx = {
      core: { origin: { x: 0, y: 0, z: 0 } },
      loose: looseStub,
      player: playerStub,
      cargo: {
        boxOf: (h: NonNullable<Held>) => (h.kind === 'item' ? (BOXES[h.item.item] ?? { minX: -0.05, maxX: 0.05, minY: 0, maxY: 0.1, minZ: -0.05, maxZ: 0.05 }) : null),
      },
      vehicles: [],
      sound: (s: string) => sounds.push(s),
      ui: { say: () => {} },
    } as never;

    const home = new NdHome();
    const store = new NdStore();
    // Avoid Node fetch('/models/...') inside askRest; supply identity rest matrices directly
    (store as unknown as { askRest(v: { rest: Map<string, THREE.Matrix4>; restAsked: boolean }): void }).askRest = (v) => {
      v.restAsked = true;
      v.rest = new Map([
        ['P_door', new THREE.Matrix4()],
        ['P_drawer_a', new THREE.Matrix4()],
      ]);
    };
    home.init(ctx);
    store.init(ctx);
    home.lateUpdate(0.016, ctx);
    store.lateUpdate(0.016, ctx);

    const shelver = playerStub.shelver!;
    expect(shelver).not.toBeNull();

    // 1. Closed fridge, closed cooler, closed cabinet, and top-only dinner table MUST return false (never auto-open or hijack)
    const cola1 = newItem('drink_cola');
    playerStub.held = { kind: 'item', item: cola1 };
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${fridge.uid}:P_door`, loose: fridge } }, playerStub.held)).toBe(false);
    expect(fridgeItem.state!.open).toEqual([]);
    expect(shelver.into({ kind: 'device', device: { id: `lids:${cooler.uid}`, loose: cooler } }, playerStub.held)).toBe(false);
    expect(coolerItem.state!.open).toEqual([]);
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${cabinet.uid}`, loose: cabinet } }, playerStub.held)).toBe(false);
    expect(cabinetItem.state!.open).toEqual([]);
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${table.uid}`, loose: table } }, playerStub.held)).toBe(false);

    // 2. Open fridge (including swung door shelf): Q short-tap stows inside fridge
    fridgeItem.state!.open = ['P_door'];
    store.lateUpdate(0.016, ctx);
    playerStub.held = { kind: 'item', item: cola1 };
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${fridge.uid}:P_door`, loose: fridge } }, playerStub.held)).toBe(true);
    expect(playerStub.held).toBeNull();
    expect(fridgeItem.inside?.some((x) => x.uid === cola1.uid)).toBe(true);

    // 3. Open kit_cooler: Q short-tap stows inside cooler
    coolerItem.state!.open = ['LID'];
    store.lateUpdate(0.016, ctx);
    const cola2 = newItem('drink_cola');
    playerStub.held = { kind: 'item', item: cola2 };
    expect(shelver.into({ kind: 'device', device: { id: `lids:${cooler.uid}`, loose: cooler } }, playerStub.held)).toBe(true);
    expect(playerStub.held).toBeNull();
    expect(coolerItem.inside?.some((x) => x.uid === cola2.uid)).toBe(true);

    // 4. Open shallow nd_nightstand drawer: tall water bottle (0.14 m > 0.09 m drawer height) lays flat via ANY_WAY
    const tallWater = newItem('drink_water');
    playerStub.held = { kind: 'item', item: tallWater };
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${nightstand.uid}:P_drawer_a`, loose: nightstand } }, playerStub.held)).toBe(true);
    expect(playerStub.held).toBeNull();
    expect(nightstandItem.inside?.some((x) => x.uid === tallWater.uid)).toBe(true);
    const savedSpot = nightstandItem.state?.spots?.[tallWater.uid];
    expect(savedSpot).toBeDefined();
    expect(savedSpot![4]).toBeGreaterThan(0); // laid flat (lie = 'z' or 'x')

    // 5. Dual-system nd_kitchen_stand with open cupboard P_door_a (drawer closed): falls through nd-store -> nd-home open room!
    const biscuits1 = newItem('food_biscuits');
    const beforeLen = list.length;
    playerStub.held = { kind: 'item', item: biscuits1 };
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${stand.uid}:P_door_a`, loose: stand } }, playerStub.held)).toBe(true);
    expect(playerStub.held).toBeNull();
    expect(list.length).toBe(beforeLen + 1);
    expect(standItem.state!.open).toEqual(['P_door_a']); // drawer never auto-opened

    // 6. Open nd_cabinet: Q short-tap stows into open interior shelf via nd-home
    cabinetItem.state!.open = ['P_door_a'];
    const biscuits2 = newItem('food_biscuits');
    playerStub.held = { kind: 'item', item: biscuits2 };
    expect(shelver.into({ kind: 'device', device: { id: `nd-home:${cabinet.uid}`, loose: cabinet } }, playerStub.held)).toBe(true);
    expect(playerStub.held).toBeNull();
    expect(list.some((l) => l.item.uid === biscuits2.uid)).toBe(true);

    // 7. ModPlayer.throwHeld: charge01 < 0.08 uses shelver, while charge01 >= 0.08 bypasses shelver and flings
    const colaShort = newItem('drink_cola');
    const colaThrow = newItem('drink_cola');
    const shelverSpy = vi.fn(() => true);
    const throwRig = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown>;
    Object.assign(throwRig, {
      slots: [{ kind: 'item', item: colaShort }, { kind: 'item', item: colaThrow }],
      sel: 0,
      pin: null,
      flow: null,
      target: { kind: 'device', device: { id: `nd-home:${fridge.uid}`, loose: fridge } },
      shelver: { word: () => '放进冰箱', into: shelverSpy },
      eye: { x: 0, y: 1.5, z: 0 },
      dir: { x: 1, y: 0, z: 0 },
      walker: { x: 0, y: 0, z: 0, heading: 0 },
      roomAhead: () => Infinity,
      host: { loose: looseStub, sound: (s: string) => sounds.push(s) },
    });
    expect(ModPlayer.prototype.throwHeld.call(throwRig, 0.02)).toBe(true);
    expect(shelverSpy).toHaveBeenCalledTimes(1);
    expect(flung.length).toBe(0);

    // Charged throw (>= 0.08) bypasses shelver and flings normally
    throwRig.sel = 1;
    expect(ModPlayer.prototype.throwHeld.call(throwRig, 0.5)).toBe(true);
    expect(shelverSpy).toHaveBeenCalledTimes(1);
    expect(flung.length).toBe(1);
  });

  it('P4-1b: healthy medicine rejection blocks unnecessary use before 2.2s/4.5s lock, allows genuine needs, and >= 96% snap fires ONLY on positive gains / healing', () => {
    const healthy = newVitals();
    expect(medicineRejectWhy(healthy, itemDef('med_bandage'))).toBe('没有外伤，不用包扎');
    expect(medicineRejectWhy(healthy, itemDef('med_pain_2'))).toBe('现在很健康，不用吃药');
    expect(medicineRejectWhy(healthy, itemDef('nd_pills'))).toBe('现在很健康，不用吃药');
    expect(medicineRejectWhy(healthy, itemDef('nd_first_aid'))).toBe('现在很健康，不用吃药');

    // Genuine needs are allowed
    const scarred = newVitals();
    scarred.hp = 88;
    scarred.cap = 88;
    scarred.deathCap = 88;
    expect(medicineRejectWhy(scarred, itemDef('nd_first_aid'))).toBeNull();

    const sick = newVitals();
    sick.effects.sick1 = 120;
    expect(medicineRejectWhy(sick, itemDef('nd_pills'))).toBeNull();

    const hurt = newVitals();
    hurt.effects.hurt = 180;
    expect(medicineRejectWhy(hurt, itemDef('med_bandage'))).toBeNull();

    // Real ModPlayer.act() integration: healthy player pressing E on med_bandage / nd_pills / nd_first_aid / med_pain_2 gets rejected without starting use lock
    const body = newVitals();
    const sounds: string[] = [];
    const player = new ModPlayer(FLAT_LAND, {
      origin: { x: 0, y: 0, z: 0 },
      vehicles: [],
      loose: { list: [], pick: () => null, highlight: () => {} } as never,
      cargo: { showGhost: () => {} } as never,
      devices: [],
      tanks: [],
      ui: { lang: 'zh', say: () => {}, items: { showDone: () => {} } } as never,
      body,
      sound: (s: string) => sounds.push(s),
      enter: () => {},
      changed: () => {},
      cargoChanged: () => {},
      scrubStroke: () => {},
      paintStroke: () => {},
    } as never);
    const flashSpy = vi.spyOn(player, 'flashWhy');

    for (const [id, wantMsg] of [
      ['med_bandage', '没有外伤，不用包扎'],
      ['med_pain_2', '现在很健康，不用吃药'],
      ['nd_pills', '现在很健康，不用吃药'],
      ['nd_first_aid', '现在很健康，不用吃药'],
    ] as const) {
      const med = newItem(id);
      player.slots[0] = { kind: 'item', item: med };
      player.sel = 0;
      player.use = null;
      player.spent = false;
      player.secondary = true;
      (player as unknown as { secondaryWas: boolean }).secondaryWas = false;
      flashSpy.mockClear();
      sounds.length = 0;
      (player as unknown as { act(dt: number, drop: boolean): void }).act(0.016, false);
      expect(player.use, `${id} must not enter consumption lock when healthy`).toBeNull();
      expect(player.slots[0], `${id} must remain unconsumed`).toEqual({ kind: 'item', item: med });
      expect(flashSpy).toHaveBeenCalledWith(wantMsg);
      expect(sounds).not.toContain('pills');
    }

    // Now lower deathCap to 88 and verify nd_first_aid starts normally
    body.hp = 88;
    body.cap = 88;
    body.deathCap = 88;
    const aid = newItem('nd_first_aid');
    player.slots[0] = { kind: 'item', item: aid };
    player.spent = false;
    player.secondary = true;
    (player as unknown as { secondaryWas: boolean }).secondaryWas = false;
    (player as unknown as { act(dt: number, drop: boolean): void }).act(0.016, false);
    expect(player.use?.kind).toBe('pill');
    expect(player.use?.item).toBe(aid);

    // >= 96% snap-to-100% / cap on positive gain completion
    const vFood = newVitals();
    vFood.food = 90;
    eat(vFood, 7, 0); // reaches ~97 >= 96
    stepVitals(vFood, { dt: VITALS.gainOver + 0.1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false });
    expect(vFood.food).toBe(100);

    const vWater = newVitals();
    vWater.water = 90;
    drink(vWater, 'water', 0.07); // +7 -> ~97 >= 96
    stepVitals(vWater, { dt: VITALS.gainOver + 0.1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false });
    expect(vWater.water).toBe(100);

    // Reduced cap: 77/80 = 96.25% of cap -> snaps to cap (80), NEVER above cap
    const vHp = newVitals();
    vHp.cap = 80;
    vHp.hp = 72;
    eat(vHp, 0, 5.5); // 72 + 5.5 = 77.5 >= 80 * 0.96 (76.8)
    stepVitals(vHp, { dt: VITALS.gainOver + 0.1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false });
    expect(vHp.hp).toBe(80);
    expect(vHp.hp).toBeLessThanOrEqual(healthOf(vHp));

    // Immediate medicate / treat >= 96% of cap snaps cleanly to cap
    const vMed = newVitals();
    vMed.cap = 80;
    vMed.hp = 70;
    medicate(vMed, 7, 0); // 77 >= 76.8 -> 80
    expect(vMed.hp).toBe(80);

    const vTreat = newVitals();
    vTreat.cap = 80;
    vTreat.hp = 70;
    treat(vTreat, 7); // 77 >= 76.8 -> 80
    expect(vTreat.hp).toBe(80);

    // Passive drain through 97% must NEVER snap back to 100%
    const vDrain = newVitals();
    vDrain.food = 97.5;
    vDrain.water = 97.5;
    stepVitals(vDrain, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false });
    expect(vDrain.food).toBeLessThan(97.5);
    expect(vDrain.water).toBeLessThan(97.5);

    // Negative hydration (e.g. salty/dry food or spirit with water: -2 at water=99) must NOT snap water up to 100%
    const vNeg = newVitals();
    vNeg.water = 99;
    vNeg.food = 50;
    drink(vNeg, 'spirit', 0.4); // water gain = -2 -> water ~97 >= 96, but g.water < 0 so NO snap!
    stepVitals(vNeg, { dt: VITALS.gainOver + 0.1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false });
    expect(vNeg.water).toBeLessThan(98);
  });

  it('P4-1c: holding a fuel jerrycan opens closed vehicle fuel filler flap on LMB without same-press instant-pour, then pours after release & re-hold', () => {
    const veh = makeVehicleRig('sedan');
    veh.build.parts.fuelTank.fluids.fuel = { petrol: 10 };
    veh.view.capOpen = false;
    (veh.view as unknown as { fillerOpen: (l: string) => boolean }).fillerOpen = (l: string) => l === 'fuel' && veh.view.capOpen;

    const sounds: string[] = [];
    const player = new ModPlayer(FLAT_LAND, {
      origin: { x: 0, y: 0, z: 0 },
      vehicles: [veh],
      loose: { list: [], pick: () => null } as never,
      cargo: {} as never,
      devices: [],
      tanks: [],
      ui: { lang: 'zh', say: () => {}, items: { showDone: () => {} } } as never,
      body: newVitals(),
      sound: (s: string) => sounds.push(s),
      enter: () => {},
      changed: () => {},
      cargoChanged: () => {},
      scrubStroke: () => {},
      paintStroke: () => {},
    } as never);

    const jerry = newTool('jerrycan', { fuel: 'petrol', litres: 10 });
    player.slots[0] = { kind: 'tool', tool: jerry };
    player.sel = 0;

    // Frame 1: press LMB while aiming at closed fuel filler -> opens flap, plays 'latch', sets spent = true, flow remains null
    player.target = { kind: 'filler', v: veh, liquid: 'fuel', open: false, dist: 1, at: 1 };
    player.primary = true;
    (player as unknown as { primaryEdge: boolean }).primaryEdge = true;
    (player as unknown as { act(dt: number, drop: boolean): void }).act(0.016, false);

    expect(veh.view.capOpen).toBe(true);
    expect(sounds).toContain('latch');
    expect(player.spent).toBe(true);
    expect(player.flow).toBeNull();

    // Frame 2: LMB STILL held down while flap is now open -> spent guard prevents accidental instant-pour!
    player.target = { kind: 'filler', v: veh, liquid: 'fuel', open: true, dist: 1, at: 1 };
    (player as unknown as { primaryEdge: boolean }).primaryEdge = false;
    (player as unknown as { act(dt: number, drop: boolean): void }).act(0.1, false);
    expect(player.flow).toBeNull();
    expect(jerry.litres).toBe(10);

    // Frame 3: release LMB -> clears spent
    player.primary = false;
    (player as unknown as { act(dt: number, drop: boolean): void }).act(0.016, false);
    expect(player.spent).toBe(false);

    // Frame 4: press & hold LMB again -> pours normally!
    player.primary = true;
    (player as unknown as { primaryEdge: boolean }).primaryEdge = true;
    (player as unknown as { act(dt: number, drop: boolean): void }).act(0.25, false);
    expect(player.flow).not.toBeNull();
    expect(jerry.litres!).toBeLessThan(10);
  });

  it('P4-1d: dry soup pot refuses ignition with accurate LMB prompt (never hardcoded 按 E), checks power BEFORE draining water, and auto-draws clean water on fueled stove', () => {
    const flashes: string[] = [];
    const sounds: string[] = [];
    const touches: unknown[] = [];

    const makeKitchenEnv = (stoveId: string, powered: 'on' | 'flat' | null, carried: Held[]) => {
      const kitchen = new Kitchen();
      const stoveItem = newItem(stoveId);
      if (stoveId === STOVE) loadCanister(stoveItem, newItem(GAS));
      putVessel(stoveItem, newItem(VESSEL.boil));
      const loose = makeLooseItem(stoveItem);
      const unit = { kind: 'stove', loose, item: stoveItem };
      const ctx = {
        player: {
          slots: carried,
          flashWhy: (w: string) => flashes.push(w),
        },
        loose: { touch: (l: unknown) => touches.push(l) },
        sound: (s: string) => sounds.push(s),
        powerAt: [() => powered],
      } as never;
      (kitchen as unknown as { game: unknown }).game = ctx;
      return { kitchen, unit, stoveItem };
    };

    // 1. Dry soup pot with NO carried water refuses ignition & prompt mentions '左键' and NOT '按 E'
    const dry = makeKitchenEnv(STOVE, null, [null, null]);
    dry.kitchen.flame(dry.unit as never, 2);
    expect(fireOf(dry.stoveItem)).toBe(0);
    expect(flashes.at(-1)).toContain('左键');
    expect(flashes.at(-1)).not.toContain('按 E');

    // 2. Dry soup pot on UNPOWERED hob WITH carried clean water fails for 'nopower' WITHOUT draining water
    flashes.length = 0;
    const bottle = newItem('drink_water', { litres: 1.0 });
    const unpowered = makeKitchenEnv(HOB, null, [{ kind: 'item', item: bottle }, null]);
    unpowered.kitchen.flame(unpowered.unit as never, 2);
    expect(fireOf(unpowered.stoveItem)).toBe(0);
    expect(bottle.litres).toBe(1.0);
    expect(flashes.at(-1)).toContain('未通电');

    // 3. Dry soup pot on fueled stove WITH carried clean water auto-draws SOUP_WATER_L and ignites
    flashes.length = 0;
    const bottle2 = newItem('drink_water', { litres: 1.0 });
    const fueled = makeKitchenEnv(STOVE, null, [{ kind: 'item', item: bottle2 }, null]);
    fueled.kitchen.flame(fueled.unit as never, 1);
    expect(fireOf(fueled.stoveItem)).toBe(1);
    expect(potWaterOf(fueled.stoveItem)).toBeCloseTo(SOUP_WATER_L, 4);
    expect(bottle2.litres).toBeCloseTo(1.0 - SOUP_WATER_L, 4);
  });

  it('P4-1e + M2 residuals: HeldThing fades bulky unlit & cloned lit items safely (zero shared-mat mutation + clean dispose), ModGame wheel is modal-guarded, and importSlot/importSlotText clears grime masks', async () => {
    // 1. HeldThing bulky fade on foot (lit GLB clone path + unlit SeeLayer path + dispose)
    const scene = new THREE.Scene();
    const frame: { overlay: unknown } = { overlay: null };
    const held = new HeldThing({ scene, frame } as never);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
    cam.position.set(0, 1.5, 0);
    cam.lookAt(1, 1.5, 0);
    cam.updateMatrixWorld(true);

    // Inject a bulky lit mesh (MeshStandardMaterial) offset from exact center so we test the on-foot bulky floor cleanly
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, opacity: 1, transparent: false });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), sharedMat);
    mesh.position.set(0.55, -0.55, -0.4);
    mesh.geometry.computeBoundingBox();
    const inner = (held as unknown as { inner: THREE.Group }).inner;
    inner.add(mesh);
    (held as unknown as { large: boolean; big: number; seeScale: number; piecesStale: boolean; key: string }).large = true;
    (held as unknown as { big: number }).big = 1.2;
    (held as unknown as { seeScale: number }).seeScale = 1;
    (held as unknown as { piecesStale: boolean }).piecesStale = true;
    (held as unknown as { key: string }).key = 'test:fridge';

    for (let i = 0; i < 40; i++) {
      held.update(0.05, cam, true, 0, 0);
    }
    expect(held.fade.lit).toBe(true);
    expect(held.fade.weight).toBeGreaterThanOrEqual(0.64);
    expect(mesh.material).not.toBe(sharedMat); // cloned once, never mutates shared cached material!
    expect(sharedMat.opacity).toBe(1);
    expect(sharedMat.transparent).toBe(false);
    const clonedMat = mesh.material as THREE.MeshStandardMaterial;
    expect(clonedMat.transparent).toBe(true);
    expect(clonedMat.opacity).toBeLessThanOrEqual(0.6); // ~0.35..0.58 faded
    const disposeSpy = vi.spyOn(clonedMat, 'dispose');

    // Seated mode turns off bulky fade floor and restores opacity
    held.seatedMode = true;
    for (let i = 0; i < 40; i++) {
      held.update(0.05, cam, true, 0, 0);
    }
    expect(held.fade.want).toBe(0);
    expect(clonedMat.opacity).toBeCloseTo(1, 3);

    // Hiding (show = false) immediately restores opacity cleanly
    held.seatedMode = false;
    for (let i = 0; i < 20; i++) held.update(0.05, cam, true, 0, 0);
    expect(clonedMat.opacity).toBeLessThan(0.7);
    held.update(0.05, cam, false, 0, 0);
    expect(clonedMat.opacity).toBeCloseTo(1, 3);

    held.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    sharedMat.dispose();

    // 2. ModGame.ts wheel listener is strictly guarded by isModalBlocked()
    const modGameSrc = readFileSync(resolve(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    expect(modGameSrc).toMatch(/canvas\.addEventListener\('wheel',\s*\(e\)\s*=>\s*\{\s*if\s*\(this\.isModalBlocked\(\)\)\s*return;/);

    // 3. importSlot() triggers onSlotClear -> forgetMasks(i) ONLY for target slot, and importSlotText() awaits forgetMasks before reopen()
    const mem = makeMemoryStorage();
    const { idb } = makeMockIndexedDB();
    vi.stubGlobal('localStorage', mem);
    vi.stubGlobal('indexedDB', idb);

    setActiveSlot(1);
    await keepMask('vehA:body', 1, new Uint8Array([1, 2, 3, 4]), { dirt: [], rust: [] }, 1);
    await keepMask('vehB:body', 1, new Uint8Array([5, 6, 7, 8]), { dirt: [], rust: [] }, 2);
    expect(await keptMask('vehA:body', 1, 1)).not.toBeNull();
    expect(await keptMask('vehB:body', 1, 2)).not.toBeNull();

    const validSave = JSON.stringify({ v: 2, vehicles: [{ build: stockBuild('sedan'), x: 0, z: 0, yaw: 0 }], loose: [] });
    expect(importSlot(1, validSave)).toBeNull();
    // Flush microtask queue so async IndexedDB forgetMasks completes
    await new Promise((r) => setTimeout(r, 20));
    expect(await keptMask('vehA:body', 1, 1)).toBeNull();
    expect(await keptMask('vehB:body', 1, 2)).not.toBeNull();

    // Active-slot importSlotText awaits forgetMasks(1) BEFORE invoking reopen()
    await keepMask('vehC:body', 1, new Uint8Array([9, 9, 9, 9]), { dirt: [], rust: [] }, 1);
    expect(await keptMask('vehC:body', 1, 1)).not.toBeNull();
    let reopenMaskState: unknown = 'not-called';
    const reopenDone = new Promise<void>((resolveReopen) => {
      const fakeGame = Object.create(ModGame.prototype) as unknown as Record<string, unknown>;
      fakeGame.saveOff = false;
      fakeGame.reopen = () => {
        void keptMask('vehC:body', 1, 1).then((m) => {
          reopenMaskState = m;
          resolveReopen();
        });
      };
      const err = (fakeGame as unknown as { importSlotText(i: number, t: string): string | null }).importSlotText(1, validSave);
      expect(err).toBeNull();
    });
    await reopenDone;
    expect(reopenMaskState).toBeNull();
    await forgetMasks(2);
  });
});

// ============================================================================
// P4-2: HUD Declutter + All 6 Lying Texts + F1/F2 & TAB Footer Cleanup
// ============================================================================
describe('Milestone 4 · P4-2: HUD Declutter, 6 Lying Texts, Scraper Tiers & F1/F2/TAB Cleanup', () => {
  it('all FRAME_BLURB entries are concise and readable (4 <= length <= 32)', () => {
    const entries = Object.entries(FRAME_BLURB);
    expect(entries.length).toBeGreaterThanOrEqual(15);
    for (const [id, text] of entries) {
      expect(text.length, `FRAME_BLURB.${id} length (${text.length}): ${text}`).toBeGreaterThanOrEqual(4);
      expect(text.length, `FRAME_BLURB.${id} length (${text.length}): ${text}`).toBeLessThanOrEqual(32);
    }
  });

  it('ItemHud compacts held card with .corner when aiming at a world item while cardHtml(card, true, false) markup stays intact', () => {
    const { root, doc, win } = makeMinimalDom();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);

    const hud = new ItemHud(root as unknown as HTMLElement);
    const heldCard = itemCard(newItem('drink_water'));
    const aimCard = itemCard(newItem('food_biscuits'));

    // Full cardHtml contract check (must remain unchanged for held compact mode)
    const html = cardHtml(heldCard, true, false);
    expect(html).toContain('大瓶矿泉水');
    expect(html).toContain('class="hd"');

    // Held only -> NOT corner
    hud.showCards(heldCard, null, true, false, false);
    expect(hud.held.el.classList.contains('corner')).toBe(false);

    // Held + Aimed -> .corner enabled on held.el
    hud.showCards(heldCard, aimCard, true, false, false);
    expect(hud.held.el.classList.contains('corner')).toBe(true);

    // Aim cleared -> grace timer keeps .corner for 0.35s, then update() clears .corner
    hud.showCards(heldCard, null, true, false, false);
    expect(hud.held.el.classList.contains('corner')).toBe(true);
    hud.update(0.5);
    expect(hud.held.el.classList.contains('corner')).toBe(false);
  });

  it('Tier 2 (0.22 m) & Tier 3 (0.25 m) scrapers actually drive wider Grime.stroke half-widths than Tier 1 (0.10 m) with non-regressive rust removal', () => {
    const c1 = cleanerOf(newTool('scraper', { tier: 1 }))!;
    const c2 = cleanerOf(newTool('scraper', { tier: 2 }))!;
    const c3 = cleanerOf(newTool('scraper', { tier: 3 }))!;
    expect(c1.width).toBeCloseTo(0.10, 4);
    expect(c2.width).toBeCloseTo(0.22, 4);
    expect(c3.width).toBeCloseTo(0.25, 4);
    expect(c2.take[2]).toBeGreaterThan(c1.take[2]);
    expect(c3.take[2]).toBeGreaterThan(c2.take[2]);

    // Milestone 3: retireTool downgrades retired tier-2/3 scrapers and sponge/brush to tier-1 plastic scraper
    expect(retireTool(newTool('scraper', { tier: 1 }))).toBe(false);
    expect(retireTool(newTool('scraper', { tier: 2 }))).toBe(true);
    expect(retireTool(newTool('scraper', { tier: 3 }))).toBe(true);
    expect(retireTool(newTool('sponge'))).toBe(true);
    expect(retireTool(newTool('brush'))).toBe(true);

    // Real Grime.stroke + ModGame.prototype.scrubStroke wiring
    const mockRenderer = {
      getRenderTarget: () => null,
      autoClear: true,
      getClearColor: (c: THREE.Color) => c,
      getClearAlpha: () => 1,
      setRenderTarget: () => {},
      setClearColor: () => {},
      clear: () => {},
      render: () => {},
    } as unknown as THREE.WebGLRenderer;
    const grime = new Grime(mockRenderer);
    const mask = new GrimeMask('test:body', 64, 1);
    const owner: GrimeOwner = {
      key: 'test:body',
      meshes: [],
      look: { setGrime: () => {}, setGrimeWet: () => {} } as never,
      size: 64,
      kind: 1,
      frame: new THREE.Group(),
      amounts: { dirt: 0.8, crust: 0.8, rust: 0.8 },
    };

    const recordedHalfs: number[] = [];
    const origStroke = grime.stroke.bind(grime);
    vi.spyOn(grime, 'stroke').mockImplementation((m, o, s) => {
      recordedHalfs.push(s.half);
      origStroke(m, o, s);
    });

    const host = {
      grime,
      grimeOwnerOf: () => owner,
      openGrime: () => mask,
      coats: null,
      coatCover: new Map(),
      cleaning: new Map(),
      loose: { grimeParts: () => [] },
    };

    const mStrokeUniforms = (grime as unknown as { mStroke: THREE.ShaderMaterial }).mStroke.uniforms;
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(0.3, 0, 0);
    const side = new THREE.Vector3(0, 0, 1);
    const hit = { v: null, loose: null, owner: 'test:body', normal: new THREE.Vector3(0, 1, 0), label: '车身' };

    for (const [tier, c] of [[1, c1], [2, c2], [3, c3]] as [1 | 2 | 3, Cleaner][]) {
      const tool = newTool('scraper', { tier });
      ModGame.prototype.scrubStroke.call(host, hit as never, a, b, side, tool, c, 0.05);
      expect(mStrokeUniforms.uHalf.value).toBeCloseTo(c.width / 2, 5);
    }
    expect(recordedHalfs).toEqual([0.05, 0.11, 0.125]);
    expect(recordedHalfs[1]).toBeGreaterThan(recordedHalfs[0]);
    expect(recordedHalfs[2]).toBeGreaterThan(recordedHalfs[1]);
    mask.dispose();
  });

  it('fixes ALL 6 lying texts plus F1/F2 Help and TAB Vehicle footer', () => {
    // 1. Tire repair kit: '+50% 轮胎耐久' / '50% 轮胎耐久', zero '30% 胎纹'
    const tireKitBlurb = itemDef('nd_tire_kit').blurb ?? '';
    expect(tireKitBlurb).not.toContain('30%');
    expect(tireKitBlurb).not.toContain('胎纹');
    expect(tireKitBlurb).toContain('50%');
    expect(tireKitBlurb).toContain('轮胎耐久');

    // 2. Wire-mesh cage door: matches real armor: 0.2 + unsealed rain exposure
    expect(PART_BLURB.door_cage.zh).toContain('20%');
    expect(PART_BLURB.door_cage.zh).toContain('不防雨');

    // 3. Peanut butter: grants sturdy buff matching its heavy-furniture carry blurb
    const pb = itemDef('nd_peanut_butter');
    expect(pb.blurb).toContain('大力士');
    expect(pb.eat?.buffs?.some((b) => b.id === 'sturdy')).toBe(true);

    // 4. Cot & building bed & bedRest daytime rest texts: zero '避暑避雨' / stale '精力' claims
    const cotBlurb = itemDef(ND_COT).blurb ?? '';
    expect(cotBlurb).not.toContain('避暑');
    expect(cotBlurb).not.toContain('避雨');
    expect(cotBlurb).not.toContain('精力');
    expect(cotBlurb).toContain('冲刺体力');

    const placesSrc = readFileSync(resolve(ROOT, 'src/game/modcar/places.ts'), 'utf8');
    expect(placesSrc).not.toContain('避暑避雨');
    const bedRestSrc = readFileSync(resolve(ROOT, 'src/game/modcar/v3/nd-home/bedRest.ts'), 'utf8');
    expect(bedRestSrc).toContain('躺下恢复冲刺体力（不回血）');
    expect(bedRestSrc).not.toContain('恢复精力');

    // 5. Soda card hydration synced to '+31' (0.33 L * 95/L = 31.35)
    const sodaCard = itemCard(newItem('drink_soda'));
    const waterRow = sodaCard.rows?.find((r) => r.label.includes('口渴') || r.label.includes('水分') || r.value.includes('+31'));
    expect(waterRow?.value).toContain('+31');
    expect(JSON.stringify(sodaCard)).not.toContain('+36');

    // 6. F1 HELP, F2 showAssists, and TAB CarPage footer
    expect(HELP).toContain('倒空手中容器液体');
    expect(HELP).toContain('<b>F</b>');
    expect(HELP).not.toContain('无主功能件');
    // E row must not claim 倒/抽液 (now on LMB)
    const eRow = HELP.split('\n').find((line) => line.includes('<b>E</b> / 长按 <b>E</b>')) ?? '';
    expect(eRow).not.toContain('倒/抽液');

    const { root, doc, win } = makeMinimalDom();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);
    const ui = new ModUI();
    ui.showAssists([{ label: '自动换挡', on: true }]);
    const assistHtml = (ui as unknown as { assist: { innerHTML: string } }).assist.innerHTML;
    expect(assistHtml).not.toContain('默认：硬核');
    expect(assistHtml).toContain('F2 关闭');

    const carPage = new CarPage({
      root: root as unknown as HTMLElement,
      car: () => null,
      nextTitle: () => '人物',
      turnTab: () => {},
      closeTab: () => {},
    });
    carPage.page.show(true);
    const carHtml = (carPage as unknown as { el: { innerHTML: string } }).el.innerHTML;
    expect(carHtml).not.toContain('回清单');
    expect(carHtml).not.toContain('下一页');
    expect(carHtml).toContain('点击顶部栏切页');
    carPage.dispose();
  });
});

// ============================================================================
// P4-3: Trailer Real Physics + Drink Scaling + Heavy Furniture + Rebase + Dead Code
// ============================================================================
describe('Milestone 4 · P4-3: Trailer Physics, Drink Buffs, Heavy Furniture, Chase Rebase & Cleanup', () => {
  it('trailer physics: single-counted cargo mass with live onWeigh sync, tire wear + cond sync, wheelless hitch/tow block & mid-tow unhitch, and world solid clearance', () => {
    const tow = makeVehicleRig('pickup', 0, 0, 0);
    const trailer = makeVehicleRig('trailer', -4.7, 0, 0);

    // 1. Derived.cargoMass cleanly isolates cargo from bare+parts mass
    const baseTrailerMass = trailer.sys.derived.mass - trailer.sys.derived.cargoMass;
    expect(trailer.sys.derived.cargoMass).toBe(0);
    expect(baseTrailerMass).toBeGreaterThan(400);

    let trailerCargoKg = 0;
    const weighed: ModVehicle[] = [];
    const cargo = Object.create(CargoBay.prototype) as CargoBay;
    Object.assign(cargo, {
      extraLoads: [],
      onWeigh: [],
      weighing: new Set<ModVehicle>(),
      loadOf: (v: ModVehicle) => (v === trailer ? trailerCargoKg : 0),
      loose: {
        list: [],
      },
      worldToModel: () => {},
    });
    // Override CargoBay.weigh to run real extraLoads + build.cargo + sys.rebuild + onWeigh cascade
    const origWeigh = CargoBay.prototype.weigh;
    cargo.weigh = (v: ModVehicle) => {
      weighed.push(v);
      const loads = v === trailer && trailerCargoKg > 0 ? [{ m: trailerCargoKg, x: 0, y: 0.5, z: 0 }] : [];
      for (const extra of cargo.extraLoads) {
        for (const c of extra(v)) loads.push(c);
      }
      v.build.cargo = loads.length ? loads : undefined;
      v.sys.rebuild();
      for (const cb of cargo.onWeigh) cb(v);
    };
    expect(typeof origWeigh).toBe('function');

    const worldSolids: Solid[] = [];
    const says: string[] = [];
    let surfaceKind = 0; // asphalt
    const ctx = {
      vehicles: [tow, trailer],
      cargo,
      interact: { add: () => {} },
      world: {
        heightAt: () => 0,
        surfaceAt: () => surfaceKind,
      },
      player: {
        solids: {
          solidsNear: (_x: number, _z: number, _r: number, out: Solid[]) => {
            for (const s of worldSolids) out.push(s);
          },
        },
      },
      seated: null,
      renderAlpha: 1,
      ui: { say: (s: string) => says.push(s) },
      sound: () => {},
    } as never;

    const towing = new Towing();
    towing.init(ctx);

    // 2. Wheelless block: removing a tire OR a rim rejects hitch() & towNear() with '挂车缺少车轮，无法拖挂'
    const [rim0, rim1] = trailer.view.frame.mounts.filter((m) => m.cat === 'rim').map((m) => m.id);
    expect(rim0).toBeDefined();
    expect(rim1).toBeDefined();
    expect(trailerHasWheels(trailer)).toBe(true);
    const savedTire = trailer.build.parts[rim0].sub.tire!;
    delete trailer.build.parts[rim0].sub.tire;
    expect(trailerHasWheels(trailer)).toBe(false);
    expect(towing.hitch(trailer, tow)).toBe(false);
    const whyNoTire = (towing as unknown as { towNear(t: ModVehicle): { why?: { zh: string } } }).towNear(trailer);
    expect(whyNoTire.why?.zh).toBe('挂车缺少车轮，无法拖挂');

    // Restore tire, remove whole rim
    trailer.build.parts[rim0].sub.tire = savedTire;
    const savedRim = removePart(trailer.build, rim0)!;
    expect(trailerHasWheels(trailer)).toBe(false);
    expect(towing.hitch(trailer, tow)).toBe(false);
    fitPart(trailer.build, rim0, savedRim);
    expect(trailerHasWheels(trailer)).toBe(true);

    // 3. Hitch & single-counted 100 kg cargo mass via live onWeigh cascade
    expect(towing.hitch(trailer, tow)).toBe(true);
    const extraEmpty = (tow.build.cargo ?? []).reduce((s, c) => s + c.m, 0);
    expect(extraEmpty).toBeCloseTo(baseTrailerMass, 2);

    trailerCargoKg = 100;
    cargo.weigh(trailer); // triggers onWeigh -> re-weighs tow automatically!
    const extraLoaded = (tow.build.cargo ?? []).reduce((s, c) => s + c.m, 0);
    // Exact single-counted trailerEmpty + 100 kg (NEVER trailerEmpty + 200 kg double-count!)
    expect(extraLoaded).toBeCloseTo(baseTrailerMass + 100, 2);
    expect(extraLoaded - extraEmpty).toBeCloseTo(100, 2);
    expect(derive(trailer.build).cargoMass).toBeCloseTo(100, 2);

    // 4. Distance-proportional tire wear + syncTireCond across 1,000 m towing
    const tRL = trailer.build.parts[rim0].sub.tire!;
    const tRR = trailer.build.parts[rim1].sub.tire!;
    tRL.tread = 1;
    tRL.cond = 1;
    tRR.tread = 1;
    tRR.cond = 1;
    surfaceKind = 1; // dirt/gravel for measurable wear
    for (let i = 1; i <= 100; i++) {
      tow.sim.px = tow.sim.ppx = i * 10;
      towing.step(0.5, ctx);
    }
    expect(tRL.tread!).toBeLessThan(1);
    expect(tRR.tread!).toBeLessThan(1);
    expect(tRL.cond).toBeCloseTo(tRL.tread!, 4);
    expect(tRR.cond).toBeCloseTo(tRR.tread!, 4);

    // 5. World solid obstacle clearance pushes trailer clear while ignoring floor, self, and tow solids
    tow.sim.px = tow.sim.ppx = 1020;
    tow.sim.pz = tow.sim.ppz = 0;
    tow.sim.vx = 10;
    tow.sim.vz = 0;
    towing.step(0.1, ctx);
    const clearX = trailer.sim.px;
    const clearZ = trailer.sim.pz;

    // Floor solid + self solid + tow solid directly on trailer axle must cause ZERO deflection
    worldSolids.push(
      new Solid().set(clearX, clearZ, 5, 5, 0, -0.5, 2.0, true, 'site:floor'),
      new Solid().set(clearX, clearZ, 2, 2, 0, 0, 2.0, false, `veh:${trailer.build.uid}:body`),
      new Solid().set(clearX, clearZ, 2, 2, 0, 0, 2.0, false, `veh:${tow.build.uid}:body`),
    );
    towing.step(0.1, ctx);
    expect(Math.hypot(trailer.sim.px - clearX, trailer.sim.pz - clearZ)).toBeLessThan(0.05);

    // Real rock/building wall overlapping right side of trailer axle pushes trailer away and damps tow speed
    worldSolids.length = 0;
    worldSolids.push(new Solid().set(clearX, clearZ + 0.5, 1.0, 0.8, 0, 0, 2.5, false, 'site:wall'));
    tow.sim.vx = 10;
    towing.step(0.1, ctx);
    expect(trailer.sim.pz).toBeLessThan(clearZ - 0.1);
    expect(tow.sim.vx).toBeLessThan(10);

    // 6. Removing wheel mid-tow automatically unhitches with clear warning
    says.length = 0;
    delete trailer.build.parts[rim1].sub.tire;
    towing.step(0.1, ctx);
    expect(towing.towOf(trailer)).toBeNull();
    expect(says).toContain('挂车缺少车轮，无法拖挂');
  });

  it('water strictly out-hydrates soda (> cola) and drink buffs scale linearly with sip litres without shortening meal buffs', () => {
    // 1. Equal 0.33 L hydration: water > soda > cola
    const drinkGain = (liquid: 'water' | 'soda' | 'cola') => {
      const v = newVitals();
      v.water = 20;
      drink(v, liquid, 0.33);
      stepVitals(v, { dt: VITALS.gainOver + 0.05, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false });
      return v.water - 20;
    };
    const wHyd = drinkGain('water');
    const sHyd = drinkGain('soda');
    const cHyd = drinkGain('cola');
    expect(wHyd).toBeGreaterThan(sHyd);
    expect(sHyd).toBeGreaterThan(cHyd);

    // 2. Pure drinkBuffDuration + ModGame.prototype.drank proportional scaling
    expect(drinkBuffDuration('energy', 30, 0.04)).toBeCloseTo((30 * 0.04) / 0.55, 4);
    expect(drinkBuffDuration('energy', 30, 0.55)).toBeCloseTo(30, 4);
    expect(drinkBuffDuration('energy', 30, 2.0)).toBe(30);

    const buffs = new Buffs();
    const game = Object.create(ModGame.prototype) as unknown as Record<string, unknown>;
    Object.assign(game, {
      body: newVitals(),
      vitalsR: VITALS,
      buffs,
      events: { has: () => false, emit: () => {} },
      drankEvent: { liquid: 'water', litres: 0 },
    });

    // Tiny 0.04 L sip of 0.55 L energy drink -> ~2.18 s (NOT full 30 s exploit!)
    ModGame.prototype.drank.call(game, 'energy', 0.04, false);
    expect(buffs.left('speed')).toBeCloseTo((30 * 0.04) / 0.55, 2);
    expect(buffs.left('speed')).toBeLessThan(3);

    // Continuous sipping through full 0.55 L reaches full 30 s cap smoothly
    for (let i = 0; i < 20; i++) ModGame.prototype.drank.call(game, 'energy', 0.04, false);
    expect(buffs.left('speed')).toBeCloseTo(30, 4);

    // Active 60 s meal speed buff MUST NEVER be truncated by drinking a small sip of energy/cola
    buffs.clear();
    buffs.add('speed', 60, 'meal', 1.2);
    ModGame.prototype.drank.call(game, 'energy', 0.04, false);
    expect(buffs.left('speed')).toBeGreaterThanOrEqual(60);
    expect(buffs.entries().find((b) => b.id === 'speed')?.slot).toBe('meal');
  });

  it('heavy 22-48 kg furniture enforces real carry slowdown & no-sprint/no-jump, overridden cleanly by sturdy buff', () => {
    const heavyIds = [ND_SOFA, ND_BOOKSHELF, ND_FRIDGE, ND_KITCHEN_STAND, ND_SOFA_2, ND_WC, ND_CABINET, ND_WORKBENCH] as const;
    for (const id of heavyIds) {
      const def = itemDef(id);
      expect(def.mass, `${id} mass`).toBeGreaterThanOrEqual(22);
      expect(def.carryWalk, `${id} must not bypass carry weight with carryWalk`).toBeUndefined();
    }

    let sturdy = 0;
    const player = new ModPlayer(FLAT_LAND, {
      origin: { x: 0, y: 0, z: 0 },
      vehicles: [],
      loose: { list: [], pick: () => null, highlight: () => {} } as never,
      cargo: { showGhost: () => {} } as never,
      devices: [],
      tanks: [],
      ui: { lang: 'zh', say: () => {}, prompt: () => {}, items: { showCards: () => {}, showHotbar: () => {}, showActions: () => {}, showKeys: () => {}, showTransfer: () => {} } } as never,
      body: newVitals(),
      sturdyStrength: () => sturdy,
      iconOf: () => null,
      sound: () => {},
      enter: () => {},
      changed: () => {},
      cargoChanged: () => {},
      scrubStroke: () => {},
      paintStroke: () => {},
    } as never);
    player.aside = true;

    const keys = { run: true, jump: false, drop: false, take: false, forward: 0, right: 0 };

    for (const id of [ND_FRIDGE, ND_CABINET] as const) {
      player.slots[0] = { kind: 'item', item: newItem(id) };
      player.sel = 0;

      // Without sturdy buff: slowed down, cannot sprint, cannot jump
      sturdy = 0;
      player.update(0.016, 0, 0, keys);
      expect(player.walker.loadShare, `${id} without sturdy`).toBeLessThan(1);
      expect(player.walker.loadRun, `${id} without sturdy`).toBe(false);
      expect(player.walker.loadJump, `${id} without sturdy`).toBe(false);

      // With sturdy buff (peanut butter / milk / beer / sturdy meal): fast walk + sprint + jump restored
      sturdy = 1;
      player.update(0.016, 0, 0, keys);
      expect(player.walker.loadShare, `${id} with sturdy`).toBeGreaterThan(1);
      expect(player.walker.loadRun, `${id} with sturdy`).toBe(true);
      expect(player.walker.loadJump, `${id} with sturdy`).toBe(true);
    }
  });

  it('chase-cam compensates chasePos by exact (oldOrigin - newOrigin) on 1,024 m floating-origin rebase (0 m world jump)', () => {
    const origin = { x: 0, y: 0, z: 0 };
    const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 1000);
    const sedan = makeVehicleRig('sedan', 1030, 0, 0);
    Object.assign(sedan.view, {
      wipers: [],
      wipe: { phase: 0, period: 0, regrow: 0, wiped: 0 },
      wiperAngle: 0,
      isParked: false,
      detail: 0,
      setParked: () => {},
      setDetail: () => {},
      highlight: () => {},
      update: () => {},
      pose: { x: 1030, y: 0.5, z: 0 },
    });

    const core = {
      origin,
      camera: cam,
      frame: { rtScene: { width: 1280, height: 720 }, outline: null },
      shadowFocus: new THREE.Vector3(),
      exposure: 1,
      maybeRebase: (fx: number, _fy: number, _fz: number) => {
        if (Math.abs(fx - origin.x) >= 1024) {
          origin.x += 1024;
          return true;
        }
        return false;
      },
      place: () => {},
    };

    const game = Object.create(ModGame.prototype) as unknown as Record<string, unknown>;
    const chasePos = new THREE.Vector3(1024, 2.5, 0); // render space before rebase (world x = 1024)
    Object.assign(game, {
      core,
      place: 'road',
      seamless: true,
      manualWiper: 'auto',
      time: 0,
      world: null,
      worldView: null,
      provingRun: null,
      bl: { a: 0, b: 0, t: 0 },
      blSky: { a: 0, b: 0, t: 0 },
      env: { wiperMode: 'off', wiperAngle: 0, wipePeriod: 0, wipePhase: 0, glassWet: 0, camX: 0, camZ: 0, sky: {}, update: () => {} },
      vehicles: [sedan],
      seated: sedan,
      seatAt: 'driver',
      focus: sedan,
      garage: null,
      viewMode: 'chase',
      basis: new Float64Array(9),
      chasePos,
      chaseTarget: new THREE.Vector3(),
      chaseInit: true,
      menu: { isOpen: false },
      played: true,
      params: { shot: false },
      workshop: null,
      benchB: 0,
      deadT: -1,
      tabAt: -1,
      listV: null,
      her: { ready: false, thirdPerson: false },
      heldThing: {
        set: () => {},
        setUse: () => {},
        pin: () => {},
        room: Infinity,
        frameSize: () => {},
        eyeShift: new THREE.Vector3(),
        seatedMode: false,
        update: () => {},
        pouring: 0,
      },
      player: {
        walker: { x: 1030, y: 0, z: 0, heading: 0, pitch: 0, sway: 0 },
        held: null,
        use: null,
        target: null,
        scrub: null,
        flow: null,
        lastMoved: 0,
        cardsOn: true,
        outlineTarget: null,
        heldDrawnElsewhere: false,
        roomAhead: () => Infinity,
      },
      showScrub: () => {},
      stepSpray: () => {},
      allWorkshops: () => [],
      stream: { update: () => {} },
      liquidColour: () => 0,
      updateBeam: () => {},
      updateHer: () => {},
      cockpit: { update: () => {}, aimed: null, aimedLoose: null, aimCard: null },
      loose: { highlight: () => {} },
      ui: { items: { showCards: () => {} }, update: () => {} },
      stepGauges: () => {},
      keepRainOut: () => {},
      pressGrass: () => {},
      devTools: { beforeEnv: () => {}, afterEnv: () => {} },
      updateSplashes: () => {},
      kernel: { tick: () => {} },
      systems: { lateUpdate: () => {} },
      updateHudBits: () => {},
      updateAudio: () => {},
    });

    // World position before rebase: origin(0) + chasePos(1024) = 1024
    const worldBefore = origin.x + chasePos.x;
    expect(worldBefore).toBe(1024);

    // Call updateViews with dt = 1/240 crossing 1,024 m rebase
    (game as unknown as { updateViews(dt: number, alpha: number): void }).updateViews(1 / 240, 1);

    expect(origin.x).toBe(1024);
    // Render-space chasePos must be near 0 (shifted by -1024), NOT stuck near +1024 causing a 1 km 1-frame flash!
    const worldAfter = origin.x + cam.position.x;
    expect(Math.abs(cam.position.x)).toBeLessThan(20);
    expect(Math.abs(worldAfter - worldBefore)).toBeLessThan(1.0);
  });

  it('dead code & save migration: cleanItem migrates legacy nd_chest_2 / nd_key_2, and vitalsHud / nd-water removed dead stubs', () => {
    const loss = { unknown: 0 };
    const chest2 = cleanItem({ uid: 'legacy_c2', item: 'nd_chest_2' }, loss);
    const key2 = cleanItem({ uid: 'legacy_k2', item: 'nd_key_2' }, loss);
    expect(loss.unknown).toBe(0);
    expect(chest2?.item).toBe('nd_chest_1');
    expect(key2?.item).toBe('nd_key_1');

    const vitalsHudSrc = readFileSync(resolve(ROOT, 'src/game/modcar/vitalsHud.ts'), 'utf8');
    expect(vitalsHudSrc).not.toContain('.doze');
    expect(vitalsHudSrc).not.toContain('dozeIn');

    const ndWaterSrc = readFileSync(resolve(ROOT, 'src/game/modcar/v3/nd-water/system.ts'), 'utf8');
    expect(ndWaterSrc).not.toContain('spongeHeld');
    expect(ndWaterSrc).not.toContain('洗海绵');
  });
});
