/**
 * Milestone 2 (P2-1 through P2-5) Comprehensive Conservation, Realism & Isolation Suite:
 *   P2-1: Mutually exclusive input mode lock (DOM-stub-safe text input & modifier guards,
 *         modal/Tab-list hotkey isolation, blur/visibility/menu held-input reset)
 *   P2-2: Unified single-authority net power ledger, off-vehicle appliance cutoff,
 *         alternator/push-charging realism, and volumetric coolant conservation
 *   P2-3: Atomic closure of all 5 water-alchemy exploits + freshwater lake/river scooping,
 *         hand-pump >= 2.5 L minimum reserve, junk_plate rename & early usable kit_plate
 *   P2-4: Realistic thermal thresholds (24.5 °C sun safe, 19 °C rain / 20 °C cab safe),
 *         waterproof winter gear, gas canopy shelter, seated roof/cage-door truth,
 *         alcohol cold-loss realism, and Milestone 1 zero thermal audio preservation
 *   P2-5: Smooth radiator cooling, persisted refillAbsorbed, ambient cooling floor,
 *         calibrated temp gauge, crash toast accuracy, bare-hand hot-engine guard,
 *         unified sleep world clock & >= 4 h full recovery, persistent revive parkBrake,
 *         slot-isolated grimeStore, safe .bak1/.bak2 rotation, and > 2 km behind-player pruning
 */
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitPart, newInstance, removePart, stockBuild } from '../../src/core/modcar/build';
import { settleNightRest } from '../../src/core/modcar/bedRest';
import { derive } from '../../src/core/modcar/derive';
import { frameDef } from '../../src/core/modcar/frames';
import { itemDef, newItem, type ItemInstance } from '../../src/core/modcar/items';
import { kitDef, KITS, thingKey } from '../../src/core/modcar/kits';
import { LOOT_V8, rollContainer } from '../../src/core/modcar/loot';
import { partDef } from '../../src/core/modcar/parts';
import {
  ALTERNATOR_W,
  alternatorWattsOf,
  ambientHeatFloor,
  CEILING_W,
  coolLooseEngine,
  HEAT_HOT,
  heatToCoolantC,
  ModSystems,
  REFILL_ABSORB_CAP,
  STARTER_KEEP,
  type ModEnv,
} from '../../src/core/modcar/systems';
import { mixCoolantRatio, newTool, pour as pourTool, setToolCoolant, siphon, toolCoolantRatio } from '../../src/core/modcar/tools';
import { airLines, drink, has as hasVital, newVitals, shouldPlaySapAudio, stepVitals, VITALS } from '../../src/core/modcar/vitals';
import { GARAGE_GENERATOR, newGenerator } from '../../src/core/modcar/workshop';
import { appOf, toggle } from '../../src/core/v3/appliances/appliances';
import { Buffs } from '../../src/core/v3/cooking/buffs';
import { cook, ingredientMoisture } from '../../src/core/v3/kitchen/cook';
import { BOWL, GAS, HOB, PLATE, STOVE, VESSEL } from '../../src/core/v3/kitchen/items';
import {
  addPortion,
  addPotWater,
  boilNotReadyWhy,
  COOK_S,
  dishUp,
  fireOf,
  loadCanister,
  outcomeOf,
  potWaterOf,
  putVessel,
  ready,
  setFire,
  SOUP_WATER_L,
  stoveStep,
  toss,
  TOSSES,
  type StoveTick,
} from '../../src/core/v3/kitchen/kit';
import { coffeeLack, coffeeMissingList, coffeeOf, coffeeStep, ND_COFFEE, pourBag, putCup, startBrew, working as coffeeWorking } from '../../src/core/v3/nd/coffee';
import { ND_COFFEE_MACHINE, ND_FRIDGE, ND_MUG, registerNdItems } from '../../src/core/v3/nd/items';
import {
  flowWhy,
  foundFill,
  initCraftedVessel,
  isCleanWaterVessel,
  isCoolantContaminated,
  itemCoolantRatio,
  itemVessel,
  ND_BUCKET,
  pour as pourVessel,
  PUMP_MIN_L,
  pumpFound,
  toolVessel,
  waterSourceKind,
} from '../../src/core/v3/nd/water';
import { DayClock, SkyState } from '../../src/core/env/time';
import { VehicleSim } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { hasSystemModifier, InputManager, isTextInputTarget } from '../../src/game/input';
import { CarPage } from '../../src/game/modcar/carPage';
import { forgetMasks, keepMask, keepOnly, keptMask, maskBelongsToSlot, slotMaskKey } from '../../src/game/modcar/grimeStore';
import { ModGame } from '../../src/game/modcar/ModGame';
import { ModPlayer, waterCanOf } from '../../src/game/modcar/player';
import { loadedFromBackup, loadSave, writeSave, type SaveV1 } from '../../src/game/modcar/save';
import { backupKeyOf, saveKeyOf, setActiveSlot } from '../../src/game/modcar/slots';
import { Appliances } from '../../src/game/modcar/v3/appliances/system';
import { NdWater } from '../../src/game/modcar/v3/nd-water/system';
import { powerOf } from '../../src/game/modcar/kernel/context';
import { Power, turnOnWattsOf } from '../../src/game/modcar/v3/power/system';
import { PRUNE_BEHIND_M, pruneSaveBehind } from '../../src/game/modcar/worldSave';
import { Workshop } from '../../src/game/modcar/workshop';
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/core/v3/nd/cards';

registerNdItems();

const ROOT = resolve(import.meta.dirname, '../..');
const FLAT_GROUND = { sample: () => ({ height: 0, surface: 0 }) };
const EMPTY_TICK = (): StoveTick => ({ burning: false, ranOut: false, before: null, after: null, asked: false });

function makeSimRig(frameId = 'sedan', opts: { fuel?: number } = { fuel: 1 }) {
  const build = stockBuild(frameId, opts);
  const sys = new ModSystems(build);
  const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
  sim.reset(0, 0, 0, 0);
  sys.bind(sim);
  return { build, sys, sim };
}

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

afterEach(() => {
  vi.unstubAllGlobals();
});

// ============================================================================
// P2-1: Mutually Exclusive Input Mode Lock
// ============================================================================
describe('Milestone 2 · P2-1: Mutually Exclusive Input Mode Lock', () => {
  it('InputManager works under minimal Node stubs, ignores text inputs & system modifiers, releases keyup, and resets on blur/visibility', () => {
    const winHandlers = new Map<string, ((e: unknown) => void)[]>();
    const docHandlers = new Map<string, ((e: unknown) => void)[]>();
    const docStub: {
      addEventListener: (t: string, fn: (e: unknown) => void) => void;
      pointerLockElement: unknown;
      hidden: boolean;
      activeElement?: unknown;
    } = {
      addEventListener: (t, fn) => {
        const list = docHandlers.get(t) ?? [];
        list.push(fn);
        docHandlers.set(t, list);
      },
      pointerLockElement: null,
      hidden: false,
    };
    vi.stubGlobal('window', {
      addEventListener: (t: string, fn: (e: unknown) => void) => {
        const list = winHandlers.get(t) ?? [];
        list.push(fn);
        winHandlers.set(t, list);
      },
    });
    vi.stubGlobal('document', docStub);
    vi.stubGlobal('HTMLElement', undefined);

    const canvas = { addEventListener: () => {} } as unknown as HTMLCanvasElement;
    const input = new InputManager(canvas);
    const actions: string[] = [];
    input.onAction((a) => actions.push(a));

    const emitWin = (type: string, ev: Record<string, unknown> = {}) => {
      for (const fn of winHandlers.get(type) ?? []) fn(ev);
    };
    const emitDoc = (type: string, ev: Record<string, unknown> = {}) => {
      for (const fn of docHandlers.get(type) ?? []) fn(ev);
    };

    // 1. Typing in <input>, <textarea>, or contentEditable NEVER swallows Digit1-9, Tab, R, C, T, Space
    const textTargets = [
      { tagName: 'INPUT', type: 'text' },
      { tagName: 'TEXTAREA' },
      { tagName: 'DIV', isContentEditable: true },
    ];
    const blockedCodes = ['Digit1', 'Digit5', 'Digit9', 'Tab', 'KeyR', 'KeyC', 'KeyT', 'Space', 'KeyW'];
    for (const target of textTargets) {
      expect(isTextInputTarget(target)).toBe(true);
      for (const code of blockedCodes) {
        const preventDefault = vi.fn();
        emitWin('keydown', { code, repeat: false, target, preventDefault });
        expect(preventDefault, `${target.tagName}:${code}`).not.toHaveBeenCalled();
        expect(input.isDown(code), `${target.tagName}:${code}`).toBe(false);
      }
    }
    expect(actions).toEqual([]);

    // Non-text inputs (button/checkbox/range) do NOT trigger text-input suppression
    expect(isTextInputTarget({ tagName: 'INPUT', type: 'button' })).toBe(false);
    expect(isTextInputTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTextInputTarget({ tagName: 'INPUT', type: 'range' })).toBe(false);

    // 2. System modifier shortcuts (Ctrl+C, Ctrl+V, Meta+R, Alt+Tab) NEVER trigger gameplay actions
    const modChords = [
      { code: 'KeyC', ctrlKey: true },
      { code: 'KeyV', ctrlKey: true },
      { code: 'KeyR', metaKey: true },
      { code: 'Tab', altKey: true },
    ];
    for (const chord of modChords) {
      expect(hasSystemModifier(chord)).toBe(true);
      const preventDefault = vi.fn();
      emitWin('keydown', { ...chord, repeat: false, target: { tagName: 'CANVAS' }, preventDefault });
      expect(preventDefault).not.toHaveBeenCalled();
      expect(input.isDown(chord.code)).toBe(false);
    }
    expect(actions).toEqual([]);

    // 3. Normal gameplay key works, and keyup STILL releases even after focus moves into an <input>
    const pd = vi.fn();
    emitWin('keydown', { code: 'KeyW', repeat: false, target: { tagName: 'CANVAS' }, preventDefault: pd });
    expect(input.isDown('KeyW')).toBe(true);
    docStub.activeElement = { tagName: 'INPUT', type: 'text' };
    emitWin('keyup', { code: 'KeyW', target: docStub.activeElement });
    expect(input.isDown('KeyW')).toBe(false);
    docStub.activeElement = undefined;

    // 4. blur and visibilitychange(hidden) cleanly clear held keys
    emitWin('keydown', { code: 'KeyW', repeat: false, target: { tagName: 'CANVAS' }, preventDefault: vi.fn() });
    expect(input.isDown('KeyW')).toBe(true);
    emitWin('blur');
    expect(input.isDown('KeyW')).toBe(false);

    emitWin('keydown', { code: 'KeyD', repeat: false, target: { tagName: 'CANVAS' }, preventDefault: vi.fn() });
    expect(input.isDown('KeyD')).toBe(true);
    docStub.hidden = true;
    emitDoc('visibilitychange');
    expect(input.isDown('KeyD')).toBe(false);
  });

  it('ModGame.isModalBlocked(), clearHeldInputs(), and hotkey/seated-Tab guards prevent leaks and sticky keys', () => {
    const game = Object.create(ModGame.prototype) as unknown as Record<string, unknown> & {
      isModalBlocked(): boolean;
    };
    game.menu = { isOpen: false };
    game.death = { open: false };
    game.deadT = -1;
    game.workshop = { open: false, crafting: false };
    game.places = { workshops: [] };
    game.dev = { open: false };
    expect(game.isModalBlocked()).toBe(false);

    (game.menu as { isOpen: boolean }).isOpen = true;
    expect(game.isModalBlocked()).toBe(true);
    (game.menu as { isOpen: boolean }).isOpen = false;

    (game.death as { open: boolean }).open = true;
    expect(game.isModalBlocked()).toBe(true);
    (game.death as { open: boolean }).open = false;

    game.deadT = 0.2;
    expect(game.isModalBlocked()).toBe(true);
    game.deadT = -1;

    (game.workshop as { open: boolean }).open = true;
    expect(game.isModalBlocked()).toBe(true);
    (game.workshop as { open: boolean }).open = false;

    (game.dev as { open: boolean }).open = true;
    expect(game.isModalBlocked()).toBe(true);
    (game.dev as { open: boolean }).open = false;

    // clearHeldInputs resets all held buttons, timers, and vehicle horn/crank cleanly
    const clearHeld = vi.fn();
    const setHorn = vi.fn();
    const crank = vi.fn();
    const playerRelease = vi.fn();
    const cockpitRelease = vi.fn();
    Object.assign(game, {
      input: { clearHeld },
      leftButton: true,
      rightButton: true,
      dropButton: true,
      leftDown: true,
      standT: 0.25,
      qHoldT: 0.4,
      qT: 0.1,
      sprintToggle: true,
      shiftWasDown: true,
      autoCrank: true,
      player: { qCharge: 0.8, release: playerRelease },
      seated: { sys: { setHorn, crank } },
      cockpit: { release: cockpitRelease },
    });
    (game as unknown as { clearHeldInputs(): void }).clearHeldInputs();
    expect(clearHeld).toHaveBeenCalledTimes(1);
    expect(game.leftButton).toBe(false);
    expect(game.rightButton).toBe(false);
    expect(game.dropButton).toBe(false);
    expect(game.standT).toBe(0);
    expect(game.qHoldT).toBe(-1);
    expect(game.autoCrank).toBe(false);
    expect((game.player as { qCharge: number }).qCharge).toBe(0);
    expect(setHorn).toHaveBeenCalledWith(false);
    expect(crank).toHaveBeenCalledWith(false);
    expect(playerRelease).toHaveBeenCalledWith('mouse');
    expect(cockpitRelease).toHaveBeenCalledTimes(1);

    // Structural verification of ModGame.ts bindings: text-input/modifier guard, modal guard, seated Tab-list guard, blur/visibilitychange
    const src = readFileSync(resolve(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    expect(src).toContain('if (isTextInputTarget(e.target) || hasSystemModifier(e)) return;');
    expect(src).toContain("window.addEventListener('blur', () => this.clearHeldInputs());");
    expect(src).toContain("document.addEventListener('visibilitychange'");
    expect(src).toContain('if (this.isModalBlocked()) return;');
    expect(src).toContain('if (this.listV || this.tabAt >= 0) return;');
  });

  it('CarPage capture-phase keydown guard never swallows TEXTAREA, contentEditable, or Ctrl/Meta/Alt shortcuts', () => {
    const captureListeners: ((e: KeyboardEvent) => void)[] = [];
    const origWin = (globalThis as { window?: unknown }).window;
    const origDoc = (globalThis as { document?: unknown }).document;
    const makeEl = () => ({
      className: '',
      textContent: '',
      innerHTML: '',
      classList: { toggle: () => {} },
      appendChild: () => {},
      remove: () => {},
    });
    const fakeWin = {
      addEventListener: (type: string, fn: (e: KeyboardEvent) => void, capture?: boolean) => {
        if (type === 'keydown' && capture) captureListeners.push(fn);
      },
      removeEventListener: () => {},
    };
    const fakeDoc = {
      head: { appendChild: () => {} },
      activeElement: null as unknown,
      createElement: () => makeEl(),
    };
    (globalThis as { window?: unknown }).window = fakeWin;
    (globalThis as { document?: unknown }).document = fakeDoc;
    try {
      const closeTab = vi.fn();
      const turnTab = vi.fn();
      const carPage = new CarPage({
        root: makeEl() as unknown as HTMLElement,
        car: () => null,
        nextTitle: () => '',
        turnTab,
        closeTab,
      });
      carPage.page.show(true);
      expect(captureListeners.length).toBe(1);
      const onKey = captureListeners[0];

      const fire = (opts: { code: string; target?: unknown; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }) => {
        const preventDefault = vi.fn();
        const stopImmediatePropagation = vi.fn();
        onKey({
          code: opts.code,
          target: opts.target ?? { tagName: 'BODY' },
          ctrlKey: !!opts.ctrlKey,
          metaKey: !!opts.metaKey,
          altKey: !!opts.altKey,
          repeat: false,
          preventDefault,
          stopImmediatePropagation,
        } as unknown as KeyboardEvent);
        return { preventDefault, stopImmediatePropagation };
      };

      // Editable text controls & contentEditable must NEVER be swallowed
      for (const target of [{ tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }, { tagName: 'INPUT', type: 'text' }]) {
        const r = fire({ code: 'Tab', target });
        expect(r.preventDefault).not.toHaveBeenCalled();
        expect(r.stopImmediatePropagation).not.toHaveBeenCalled();
      }
      // System modifier shortcuts (Ctrl+R, Ctrl+C, Alt+Tab, Meta+A) must NEVER be swallowed
      for (const chord of [
        { code: 'KeyR', ctrlKey: true },
        { code: 'KeyC', ctrlKey: true },
        { code: 'Tab', altKey: true },
        { code: 'KeyA', metaKey: true },
      ]) {
        const r = fire(chord);
        expect(r.preventDefault).not.toHaveBeenCalled();
        expect(r.stopImmediatePropagation).not.toHaveBeenCalled();
      }
      expect(closeTab).not.toHaveBeenCalled();
      expect(turnTab).not.toHaveBeenCalled();

      // Plain navigation keys still work when CarPage is open
      const navA = fire({ code: 'KeyA' });
      expect(navA.preventDefault).toHaveBeenCalledTimes(1);
      expect(navA.stopImmediatePropagation).toHaveBeenCalledTimes(1);
      expect(turnTab).toHaveBeenCalledWith(-1);

      const navTab = fire({ code: 'Tab' });
      expect(navTab.preventDefault).toHaveBeenCalledTimes(1);
      expect(closeTab).toHaveBeenCalledTimes(1);
      carPage.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = origWin;
      (globalThis as { document?: unknown }).document = origDoc;
    }
  });
});

// ============================================================================
// P2-2: Unified Power Conservation Ledger, Generator Realism & Coolant Conservation
// ============================================================================
describe('Milestone 2 · P2-2: Unified Power Ledger, Alternator Realism & Coolant Conservation', () => {
  it('250 W solar cannot power 1,000 W appliance at 20% reserve; 250 W solar steadily powers 45 W fridge at 240 fps', () => {
    const build = stockBuild('rv');
    fitPart(build, 'roof', newInstance('roof_solar'));
    build.parts.battery.fluids.charge = STARTER_KEEP;
    const sys = new ModSystems(build);

    const noonEnv = { ambientC: 22, sun: 1, domeOn: false };
    // 250 W solar vs 1,000 W appliance at 20% battery -> strictly shed (zero free power!)
    for (let i = 0; i < 60; i++) {
      const ok = sys.settlePower(1 / 60, noonEnv, 1000);
      expect(ok).toBe(false);
      expect(sys.applianceW).toBe(0);
    }
    // Only net chassis solar (+250 W) entered the battery
    expect(build.parts.battery.fluids.charge!).toBeGreaterThan(STARTER_KEEP);

    // Reset to exact STARTER_KEEP: 250 W solar vs 45 W fridge over 100 frames at 240 fps -> steadily powered, zero flicker
    build.parts.battery.fluids.charge = STARTER_KEEP;
    const sys2 = new ModSystems(build);
    for (let i = 0; i < 100; i++) {
      const ok = sys2.settlePower(1 / 240, noonEnv, 45);
      expect(ok).toBe(true);
      expect(sys2.applianceW).toBe(45);
    }
    expect(build.parts.battery.fluids.charge!).toBeGreaterThan(STARTER_KEEP);
  });

  it('15 W dome light drains down to 0% (never free at 20%) and causes zero order-inversion against appliances', () => {
    const build = stockBuild('sedan');
    build.parts.battery.fluids.charge = STARTER_KEEP;
    const sys = new ModSystems(build);
    const nightDome = { ambientC: 20, sun: 0, domeOn: true };

    // Dome light at 20% drains BELOW 20% all the way to 0%, then turns off
    expect(CEILING_W).toBe(15);
    sys.settlePower(3600, nightDome, 0);
    expect(build.parts.battery.fluids.charge!).toBeLessThan(STARTER_KEEP);
    for (let i = 0; i < 200 && (build.parts.battery.fluids.charge ?? 0) > 0; i++) {
      sys.settlePower(3600, nightDome, 0);
    }
    expect(build.parts.battery.fluids.charge).toBe(0);
    expect(sys.domeLit).toBe(false);
    expect(sys.canLightDome({ sun: 0 })).toBe(false);

    // Multi-frame regression at dead 0% battery: dome light stays OFF across subsequent frames with 0 W and 5 W (< 15 W) generation
    for (let i = 0; i < 12; i++) {
      sys.settlePower(1 / 60, nightDome, 0);
      expect(build.parts.battery.fluids.charge).toBe(0);
      expect(sys.domeLit).toBe(false);
      expect(sys.carLoadW).toBe(0);
    }
    for (let i = 0; i < 12; i++) {
      sys.settlePower(1 / 60, nightDome, 1000);
      expect(build.parts.battery.fluids.charge).toBe(0);
      expect(sys.domeLit).toBe(false);
    }
    const deadSolar = stockBuild('rv');
    fitPart(deadSolar, 'roof', newInstance('roof_solar'));
    deadSolar.parts.battery.fluids.charge = 0;
    const deadSolarSys = new ModSystems(deadSolar);
    // 5 W twilight solar (< 15 W CEILING_W) on a 0% battery must NOT light the dome light
    const twilight5W = { ambientC: 20, sun: 5 / 250, domeOn: true };
    for (let i = 0; i < 10; i++) {
      deadSolarSys.settlePower(1 / 60, twilight5W, 0);
      expect(deadSolarSys.domeLit).toBe(false);
      expect(deadSolarSys.carLoadW).toBe(0);
    }
    // 250 W noon solar (>= 15 W CEILING_W) on a 0% battery CAN light the dome light while paying its full 15 W
    deadSolarSys.settlePower(1 / 60, { ambientC: 20, sun: 1, domeOn: true }, 0);
    expect(deadSolarSys.domeLit).toBe(true);
    expect(deadSolarSys.carLoadW).toBe(CEILING_W);

    // No order inversion: 250 W solar + 15 W dome light + 80 W TV -> net +155 W stays steadily powered at 20%
    const rv = stockBuild('rv');
    fitPart(rv, 'roof', newInstance('roof_solar'));
    rv.parts.battery.fluids.charge = STARTER_KEEP;
    const rvSys = new ModSystems(rv);
    for (let i = 0; i < 60; i++) {
      const ok = rvSys.settlePower(1 / 60, { ambientC: 22, sun: 1, domeOn: true }, 80);
      expect(ok).toBe(true);
      expect(rvSys.domeLit).toBe(true);
      expect(rvSys.carLoadW).toBe(15);
      expect(rvSys.applianceW).toBe(80);
    }
  });

  it('Power.at and Power.step gate per-device turn-on wattage (no 1-frame free hob/coffee/TV loophole on solar)', () => {
    const power = new Power();
    const rvBuild = stockBuild('rv');
    fitPart(rvBuild, 'roof', newInstance('roof_solar'));
    rvBuild.parts.battery.fluids.charge = STARTER_KEEP;
    const rvSys = new ModSystems(rvBuild);
    const rv = { build: rvBuild, sys: rvSys, domeOn: false, sim: { px: 0, pz: 0 } } as never;

    const makeRiding = (item: ItemInstance) => ({
      uid: item.uid,
      item,
      x: 0,
      y: 0,
      z: 0,
      radius: 0.4,
      mid: 0.2,
      riding: { on: rv },
      device: false,
      obj: new THREE.Group(),
    });
    const fridge = makeRiding(newItem(ND_FRIDGE));
    const hob = makeRiding(newItem(HOB));
    const coffee = makeRiding(newItem(ND_COFFEE_MACHINE));
    const tv = makeRiding(newItem('junk_tv'));
    const lamp = makeRiding(newItem('junk_lamp'));
    expect(turnOnWattsOf(hob.item)).toBeGreaterThan(250);
    expect(turnOnWattsOf(coffee.item)).toBe(ND_COFFEE.watts);

    let sunLevel = 1;
    const list = [fridge, hob, coffee, tv, lamp];
    const powerAt: ((l: never) => 'on' | 'flat' | null | undefined)[] = [];
    const ctx = {
      vehicles: [rv],
      loose: { list, touch: () => {} },
      player: { aboard: { v: rv }, walker: { x: 0, z: 0 } },
      seated: null,
      env: { sky: { daylight: 1 }, state: { temp: 22, cloud: 0 } },
      powerEnvOf: () => ({ ambientC: 22, sun: sunLevel, domeOn: false }),
      powerAt,
      warmers: [],
      ui: { say: () => {} },
      sound: () => {},
    } as never;
    power.init(ctx);

    // At 20% starter-keep + 250 W solar: 850 W hob & 600 W coffee MUST be refused before Power.step runs
    expect(power.at(hob as never)).toBe('flat');
    expect(power.at(coffee as never)).toBe('flat');
    expect(power.at(tv as never)).toBe('on');

    // Step 1 frame with 45 W fridge running: battery gains tiny sliver (~0.200007) -> hob & coffee STILL refused (zero 1-frame loophole!)
    power.step(1 / 60, ctx);
    expect(power.at(hob as never)).toBe('flat');
    expect(power.at(coffee as never)).toBe('flat');
    expect(power.at(tv as never)).toBe('on');
    expect(power.at(lamp as never)).toBe('on');
    expect(power.statusOf.get(fridge.item.uid)?.powered).toBe(true);
    expect(power.statusOf.get(tv.item.uid)?.powered).toBe(true);
    expect(power.statusOf.get(hob.item.uid)?.powered).toBe(false);
    expect(power.statusOf.get(coffee.item.uid)?.powered).toBe(false);

    // Shedding path: force hob ON at 20% + 250 W solar -> Power.step sheds hob, keeps fridge, marks per-item statusOf.powered accurately
    rvBuild.parts.battery.fluids.charge = STARTER_KEEP;
    setFire(hob.item, 2, 'on');
    power.step(1 / 60, ctx);
    expect(fireOf(hob.item)).toBe(0);
    expect(power.statusOf.get(fridge.item.uid)?.powered).toBe(true);
    expect(power.statusOf.get(tv.item.uid)?.powered).toBe(true);
    expect(power.statusOf.get(hob.item.uid)?.powered).toBe(false);
    expect(power.statusOf.get(coffee.item.uid)?.powered).toBe(false);

    // 50 W twilight solar at 20% with no fridge: 80 W TV refused, 25 W lamp allowed
    list.splice(0, list.length, tv, lamp);
    rvBuild.parts.battery.fluids.charge = STARTER_KEEP;
    sunLevel = 50 / 250;
    power.step(1 / 60, ctx);
    expect(power.at(tv as never)).toBe('flat');
    expect(power.at(lamp as never)).toBe('on');
  });

  it('off-vehicle appliances refuse power-on and shut off immediately when unpowered', () => {
    const power = new Power();
    const apps = new Appliances();
    const makeLoose = (item: ItemInstance) => ({
      uid: item.uid,
      item,
      x: 10,
      y: 0,
      z: 10,
      radius: 0.4,
      mid: 0.2,
      riding: null,
      device: false,
      obj: new THREE.Group(),
    });
    const tv = makeLoose(newItem('junk_tv'));
    const lamp = makeLoose(newItem('junk_lamp'));
    const radio = makeLoose(newItem('junk_clockradio'));
    const record = makeLoose(newItem('junk_record'));
    record.item.state = { app: { vinyl: newItem('nd_vinyl_01') } };
    const coffee = makeLoose(newItem(ND_COFFEE_MACHINE));
    pourBag(coffee.item);
    putCup(coffee.item, newItem(ND_MUG));
    startBrew(coffee.item, true);
    expect(coffeeWorking(coffee.item)).toBe(true);

    // Pre-switch tv/lamp/radio/record ON before placing on grass
    toggle(tv.item, true);
    toggle(lamp.item, true);
    toggle(radio.item, true);
    toggle(record.item, true);

    const flashes: string[] = [];
    const touches: unknown[] = [];
    const systems = new Map<string, unknown>([['power', power]]);
    const ctx = {
      vehicles: [],
      loose: {
        rev: 1,
        list: [tv, lamp, radio, record, coffee],
        touch: (l: unknown) => touches.push(l),
      },
      systems,
      generatorOnNear: () => false,
      warmers: [],
      env: { sky: { night: 0 }, state: { temp: 20 } },
      player: {
        held: null,
        slots: [null, null],
        freeSlot: () => 0,
        flashWhy: (w: string) => flashes.push(w),
      },
      ui: { say: () => {} },
      sound: () => {},
      addRadios: () => {},
      core: { origin: { x: 0, y: 0, z: 0 } },
      cargo: {},
    } as never;

    // Power.step immediately turns off all off-vehicle unpowered appliances and aborts unheated coffee brew
    power.step(0.05, ctx);
    expect(powerOf(ctx, tv as never)).toBeNull();
    expect(appOf(tv.item).on).toBeFalsy();
    expect(appOf(lamp.item).on).toBeFalsy();
    expect(appOf(radio.item).on).toBeFalsy();
    expect(appOf(record.item).on).toBeFalsy();
    expect(coffeeWorking(coffee.item)).toBe(false);
    expect(touches.length).toBeGreaterThanOrEqual(5);

    // Appliances.press strictly refuses turning them back ON on grass (flashing '未通电')
    apps.init(ctx);
    apps.step(0.05, ctx);
    expect(apps.all.length).toBe(4);
    for (const unit of apps.all) {
      flashes.length = 0;
      apps.press(unit);
      expect(appOf(unit.item).on, unit.item.item).toBeFalsy();
      expect(flashes).toContain('未通电');
    }
  });

  it('pushing an engineless/stopped chassis never charges the battery; alternator scales realistically with engine power', () => {
    // 1. Engineless & stopped chassis pushed 500 m -> 0 charge
    const { build, sys, sim } = makeSimRig('sedan', { fuel: 1 });
    removePart(build, 'engine');
    sys.rebuild();
    build.parts.battery.fluids.charge = 0;
    sim.setParkBrake(false);
    const env: ModEnv = { ambientC: 20, dark: false, rain: 0, sun: 0 };
    for (let i = 0; i < 1800; i++) {
      sim.vx = 4;
      for (let k = 0; k < 10; k++) sim.substep({ steer: 0, throttle: 0, brake: 0, handbrake: 0 }, FLAT_GROUND);
      sys.update(0.25, env);
    }
    expect(sim.odometer).toBeGreaterThan(500);
    expect(build.parts.battery.fluids.charge).toBe(0);

    // 2. Alternator output scales realistically with derived engine peakKw
    expect(alternatorWattsOf(0)).toBe(0);
    const peakKwOf = (engId: string) => {
      const b = stockBuild('sedan');
      fitPart(b, 'engine', newInstance(engId));
      return derive(b).peakKw;
    };
    const mowerKw = peakKwOf('eng_mower');
    const i4Kw = peakKwOf('eng_i4');
    const v8Kw = peakKwOf('eng_v8');
    expect(mowerKw).toBeGreaterThan(0);
    expect(alternatorWattsOf(mowerKw)).toBeGreaterThanOrEqual(85);
    expect(alternatorWattsOf(mowerKw)).toBeLessThan(150);
    expect(alternatorWattsOf(i4Kw)).toBeGreaterThan(alternatorWattsOf(mowerKw) * 1.5);
    expect(alternatorWattsOf(v8Kw)).toBeGreaterThan(alternatorWattsOf(i4Kw));
    expect(alternatorWattsOf(v8Kw)).toBeLessThanOrEqual(ALTERNATOR_W);
    expect(alternatorWattsOf(500)).toBe(ALTERNATOR_W);
  });

  it('conserves volumetric coolantRatio across pour/siphon/water-jerrycan/ItemInstance and blocks drinking', () => {
    const build = stockBuild('sedan');
    build.parts.radiator.fluids.coolantL = 4.0;
    build.parts.radiator.fluids.coolantMix = 0.5;

    // 1. Siphon 50% mix from radiator into empty bottle -> ratio ≈ 0.5
    const bottle = newTool('bottle', { litres: 0 });
    const moved = siphon(bottle, build, 1.0);
    expect(moved).toBeGreaterThan(0.5);
    expect(toolCoolantRatio(bottle)).toBeCloseTo(0.5, 4);

    // 2. No 0.1 L -> 5.0 L 100% coolant alchemy: mixing equal pure water halves ratio to 0.25
    expect(mixCoolantRatio(0.1, 1.0, 4.9, 0.0)).toBeCloseTo(0.02, 4);
    expect(mixCoolantRatio(1.0, 0.5, 1.0, 0.0)).toBeCloseTo(0.25, 4);

    // Pouring 1 L pure water from a second bottle into a 1 L 50% radiator lowers coolantMix to 0.25
    build.parts.radiator.fluids.coolantL = 1.0;
    build.parts.radiator.fluids.coolantMix = 0.5;
    const pureWater = newTool('bottle', { litres: 1.0 });
    pourTool(pureWater, build, 5.0);
    expect(build.parts.radiator.fluids.coolantL).toBeCloseTo(2.0, 3);
    expect(build.parts.radiator.fluids.coolantMix).toBeCloseTo(0.25, 3);

    // 3. Siphoning radiator coolant into water-filled jerrycan propagates coolantRatio > 0
    const jcan = newTool('jerrycan', { water: true, litres: 1.0 });
    expect(toolCoolantRatio(jcan)).toBe(0);
    const jMoved = siphon(jcan, build, 1.0);
    expect(jMoved).toBeGreaterThan(0);
    expect(toolCoolantRatio(jcan)).toBeGreaterThan(0);
    expect(toolCoolantRatio(jcan)).toBeLessThan(0.25);

    // 4. Siphoning into ItemInstance water bottle via waterCanOf preserves coolantRatio & blocks drinking
    build.parts.radiator.fluids.coolantL = 4.0;
    build.parts.radiator.fluids.coolantMix = 0.6;
    const drinkBottle = newItem('drink_water', { litres: 0 });
    const proxy = waterCanOf(drinkBottle)!;
    expect(proxy).not.toBeNull();
    const sMoved = siphon(proxy, build, 1.0);
    expect(sMoved).toBeGreaterThan(0.5);
    expect(itemCoolantRatio(drinkBottle)).toBeCloseTo(0.6, 3);
    expect(isCoolantContaminated(drinkBottle)).toBe(true);
    expect(isCleanWaterVessel(itemVessel(drinkBottle))).toBe(false);

    // 5. Vessel-to-vessel pour conserves exact volumetric ratio (0.5 L @ 0.6 + 0.5 L @ 0 -> 0.3)
    const bucket = initCraftedVessel(newItem(ND_BUCKET));
    bucket.litres = 0.5;
    const vSrc = itemVessel(drinkBottle)!;
    const vDst = itemVessel(bucket)!;
    const pMoved = pourVessel(vSrc, vDst, 0.5);
    expect(pMoved).toBeCloseTo(0.5, 3);
    expect(itemCoolantRatio(bucket)).toBeCloseTo(0.3, 2);
    expect(isCoolantContaminated(bucket)).toBe(true);

    // 6. ModPlayer drinking block rejects coolant-contaminated bottle with '含冷却液，不可饮用'
    const said: string[] = [];
    const flashed: string[] = [];
    const host = {
      say: (t: string) => said.push(t),
      ui: { say: (t: string) => said.push(t) },
      sound: () => {},
      body: newVitals(),
      vehicles: [],
      loose: { list: [] },
    } as never;
    const pl = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown> & {
      act(dt: number, dropKey: boolean): void;
    };
    Object.assign(pl, {
      host,
      slots: [{ kind: 'item', item: drinkBottle }],
      sel: 0,
      worn: {},
      target: null,
      use: null,
      flow: null,
      hands: [],
      primary: false,
      primaryEdge: false,
      secondary: true,
      secondaryWas: false,
      spent: false,
      dropT: 0,
      pendingTap: null,
      progress: 0,
      progressKey: '',
      flashWhy: (w: string) => flashed.push(w),
    });
    const beforeL = drinkBottle.litres;
    pl.act(0.05, false);
    expect(pl.use).toBeNull();
    expect(drinkBottle.litres).toBe(beforeL);
    expect(said).toContain('含冷却液，不可饮用');
    expect(flashed).toContain('含冷却液不可饮用');

    // Cleanly clearing coolantRatio when emptied
    setToolCoolant(bottle, 0);
    expect(toolCoolantRatio(bottle)).toBe(0);
    expect(bottle.coolant).toBeUndefined();
  });

  it('invalidates NdWater.heldV() across in-place dump/siphon and preserves toolVessel liquid/coolant semantics', () => {
    // 1. Cached toolVessel receiving coolant in-place keeps liquid='water', blocks coffee mixing, and preserves coolantRatio on set liquid('water')
    const cleanBottle = newTool('bottle', { litres: 0 });
    const vBottle = toolVessel(cleanBottle)!;
    expect(vBottle).not.toBeNull();
    const coolBucket = initCraftedVessel(newItem(ND_BUCKET));
    coolBucket.litres = 2.0;
    coolBucket.state = { ...coolBucket.state, liquid: 'water', coolantRatio: 1 };
    const vBucket = itemVessel(coolBucket)!;
    expect(pourVessel(vBucket, vBottle, 1.0)).toBeCloseTo(1.0, 3);
    expect(vBottle.coolantRatio).toBeCloseTo(1, 3);
    expect(vBottle.liquid).toBe('water');

    // Setting liquid='water' on a contaminated toolVessel must NOT wipe coolant contamination
    vBottle.liquid = 'water';
    expect(toolCoolantRatio(cleanBottle)).toBeCloseTo(1, 3);
    expect(cleanBottle.coolant).toBe(true);

    // Must NOT pour coolant-contaminated bottle into a coffee mug ('other' mismatch)
    const coffeeMug = newItem(ND_MUG, { litres: 0.2 });
    const vCoffee = itemVessel(coffeeMug)!;
    expect(vCoffee.liquid).toBe('coffee');
    expect(flowWhy(vBottle, vCoffee)).toBe('other');
    expect(pourVessel(vBottle, vCoffee, 1.0)).toBe(0);

    // Pouring into an empty nd_mug stamps liquid='water' (never defaults to 'coffee') and propagates coolantRatio
    const emptyMug = newItem(ND_MUG, { litres: 0 });
    const vEmptyMug = itemVessel(emptyMug)!;
    expect(pourVessel(vBottle, vEmptyMug, 1.0)).toBeGreaterThan(0.1);
    expect(emptyMug.state?.liquid).toBe('water');
    expect(itemCoolantRatio(emptyMug)).toBeCloseTo(1, 3);
    expect(isCoolantContaminated(emptyMug)).toBe(true);

    // Same liquid/coolant preservation for jerrycan toolVessel
    const cleanCan = newTool('jerrycan', { litres: 0 });
    const vCan = toolVessel(cleanCan)!;
    expect(pourVessel(vBucket, vCan, 0.5)).toBeCloseTo(0.5, 3);
    expect(vCan.liquid).toBe('water');
    expect(vCan.coolantRatio).toBeCloseTo(1, 3);
    vCan.liquid = 'water';
    expect(toolCoolantRatio(cleanCan)).toBeCloseTo(1, 3);

    // 2. NdWater.heldV() invalidates immediately after Hold-F dump-to-empty on coolant bottle & fuel jerrycan without switching slots
    const ndWater = new NdWater();
    const freshWorld = {
      shape: (_x: number, _z: number, out: { wkind: number; frozen: number; wl: number; bed: number; bridge: number }) => {
        out.wkind = 2;
        out.frozen = 0;
        out.wl = 0.6;
        out.bed = 0.0;
        out.bridge = 0;
      },
    };
    const coolantTool = newTool('bottle', { litres: 2.0, coolant: true, coolantRatio: 1 });
    const heldCool = { kind: 'tool' as const, tool: coolantTool };
    const player = {
      held: heldCool as unknown,
      target: null,
      aside: false,
      eye: { x: 0, y: 1.5, z: 0 },
      dir: { x: 0, y: -0.7, z: 0.7 },
      walker: { x: 0, y: 0.6, z: 0 },
      hands: [] as unknown[],
      primary: false,
      flashWhy: () => {},
    };
    const ctx = {
      world: freshWorld,
      player,
      seated: null,
      core: { origin: { x: 0, y: 0, z: 0 } },
      ui: { items: { showDone: () => {} } },
      sound: () => {},
      addSolids: () => {},
    } as never;
    ndWater.init(ctx);

    // Initially cached as null while holding coolant
    expect(ndWater.heldV()).toBeNull();
    expect(ndWater.scoopCheck(ctx, heldCool)).toBeNull();

    // Hold-F dump-to-empty in-place (same heldCool object reference!)
    ndWater.hands.step!(heldCool, 1.5, false, false, true);
    expect(coolantTool.litres).toBe(0);
    expect(toolCoolantRatio(coolantTool)).toBe(0);
    // Immediately usable for lake scooping without switching hotbar slots!
    expect(ndWater.heldV()).not.toBeNull();
    expect(ndWater.scoopCheck(ctx, heldCool)?.kind).toBe('fresh');
    expect(ndWater.hands.press!(heldCool, 'mouse')).toBe(true);
    expect(coolantTool.litres).toBeGreaterThan(0.2);

    // Same for petrol jerrycan dumped empty in-place
    const fuelCan = newTool('jerrycan', { litres: 4.0, fuel: 'petrol' });
    const heldFuel = { kind: 'tool' as const, tool: fuelCan };
    player.held = heldFuel;
    expect(ndWater.heldV()).toBeNull();
    ndWater.hands.step!(heldFuel, 1.5, false, false, true);
    expect(fuelCan.litres).toBe(0);
    expect(ndWater.heldV()).not.toBeNull();
    expect(ndWater.scoopCheck(ctx, heldFuel)?.kind).toBe('fresh');

    // 3. Conversely: clean held bottle siphoning radiator coolant in-place invalidates cached non-null heldV() to null
    const freshBottle = newTool('bottle', { litres: 0 });
    const heldFresh = { kind: 'tool' as const, tool: freshBottle };
    player.held = heldFresh;
    expect(ndWater.heldV()).not.toBeNull();
    const radBuild = stockBuild('sedan');
    radBuild.parts.radiator.fluids.coolantL = 4.0;
    radBuild.parts.radiator.fluids.coolantMix = 1.0;
    expect(siphon(freshBottle, radBuild, 1.0)).toBeGreaterThan(0.5);
    expect(toolCoolantRatio(freshBottle)).toBeCloseTo(1, 3);
    expect(ndWater.heldV()).toBeNull();
    expect(ndWater.scoopCheck(ctx, heldFresh)).toBeNull();
  });
});

// ============================================================================
// P2-3: Atomic Water Conservation Closure + Honest Water Sources & Real Plate
// ============================================================================
describe('Milestone 2 · P2-3: Atomic Water Conservation Closure + Honest Water Sources & Real Plate', () => {
  it('closes cold/dry pot exploit and strictly conserves soup water (even after stoveStep spends pot water)', () => {
    // 1. Cold raw boil pot cannot be dished up
    const coldStove = newItem(STOVE);
    loadCanister(coldStove, newItem(GAS));
    putVessel(coldStove, newItem(VESSEL.boil));
    addPortion(coldStove, { id: 'tomato' });
    addPotWater(coldStove, SOUP_WATER_L);
    expect(ready(coldStove)).toBe(false);
    expect(boilNotReadyWhy(coldStove)).toBe('heat');
    expect(dishUp(coldStove, BOWL)).toBeNull();
    expect(cook({ way: 'boil', items: ['tomato'], done: 0, waterL: SOUP_WATER_L }).fail).toBe('raw');

    // 2. Dry heated boil pot (0 water) cannot be dished up
    const dryStove = newItem(STOVE);
    loadCanister(dryStove, newItem(GAS));
    putVessel(dryStove, newItem(VESSEL.boil));
    addPortion(dryStove, { id: 'garlic' });
    setFire(dryStove, 2);
    for (let t = 0; t < COOK_S.boil; t += 0.1) stoveStep(dryStove, 0.1, EMPTY_TICK());
    expect(ready(dryStove)).toBe(false);
    expect(boilNotReadyWhy(dryStove)).toBe('water');
    expect(dishUp(dryStove, BOWL)).toBeNull();

    // 3. Cooked boil pot with 0.25 L real water: waterSpent=1 allows dishing up AND strictly conserves water
    const wetStove = newItem(STOVE);
    loadCanister(wetStove, newItem(GAS));
    putVessel(wetStove, newItem(VESSEL.boil));
    const ings = ['garlic', 'potato', 'beef', 'onion'];
    for (const id of ings) addPortion(wetStove, { id });
    expect(addPotWater(wetStove, SOUP_WATER_L)).toBeCloseTo(SOUP_WATER_L, 5);
    setFire(wetStove, 2);
    // 4 portions cook slightly slower due to CROWD factor -> run full 26 s with needBoilWater=true so stoveStep spends the 0.25 L water
    for (let t = 0; t < COOK_S.boil * 1.3; t += 0.1) stoveStep(wetStove, 0.1, EMPTY_TICK(), true);
    // stoveStep spent the 0.25 L (s.water cleared, pot.waterSpent = 1)
    expect(potWaterOf(wetStove)).toBe(0);
    expect(ready(wetStove)).toBe(true);
    const out = outcomeOf(wetStove);
    const rawMoisture = ings.reduce((s, id) => s + ingredientMoisture(id), 0);
    expect(out.servings * out.water).toBeLessThanOrEqual(Math.round(SOUP_WATER_L * 100) + rawMoisture);
    expect(out.water).toBeGreaterThan(0);
    const served = dishUp(wetStove, BOWL);
    expect(served).not.toBeNull();
    expect(served!.item.state?.meal?.water).toBe(out.water);
  });

  it('closes dry bowl salad magic water while conserving real fruit/veg moisture', () => {
    const dryBowl = newItem(VESSEL.mix);
    addPortion(dryBowl, { id: 'garlic', cut: 1 });
    for (let i = 0; i < TOSSES; i++) toss(dryBowl);
    expect(outcomeOf(dryBowl).water).toBe(0);
    expect(cook({ way: 'mix', items: ['garlic', 'bread', 'cheese'], done: 1 }).water).toBe(0);

    const fruitSalad = cook({ way: 'mix', items: ['watermelon', 'tomato'], done: 1 });
    expect(fruitSalad.fail).toBeNull();
    expect(fruitSalad.water).toBe(ingredientMoisture('watermelon') + ingredientMoisture('tomato'));
    expect(fruitSalad.water).toBeGreaterThan(20);
  });

  it('enforces waterless coffee power & bean conservation and aborts cleanly on power cut', () => {
    const m = newItem(ND_COFFEE_MACHINE);
    const mug = newItem(ND_MUG);
    expect(coffeeMissingList(m, false)).toEqual(['coffee', 'cup', 'power']);
    pourBag(m);
    putCup(m, mug);
    expect(coffeeLack(m, false)).toBe('power');
    expect(startBrew(m, false)).toBe(false);

    // Mid-brew power cut aborts cleanly without creating coffee or consuming hopper beans
    expect(startBrew(m, true)).toBe(true);
    coffeeStep(m, 2.0, true);
    const cut = coffeeStep(m, 0.1, false);
    expect(cut.stopped).toBe(true);
    expect(coffeeWorking(m)).toBe(false);
    expect(mug.litres ?? 0).toBe(0);
    expect(coffeeOf(m).fill).toBeCloseTo(ND_COFFEE.bag, 4);

    // With beans + cup + power -> brews exact cup capacity (0.35 L) and conserves hopper beans 1:1
    expect(startBrew(m, true)).toBe(true);
    for (let t = 0; t < ND_COFFEE.brewS + 2; t += 0.1) coffeeStep(m, 0.1, true);
    expect(mug.litres).toBeCloseTo(0.35, 3);
    expect(coffeeOf(m).fill).toBeCloseTo(ND_COFFEE.bag - 0.35, 3);
  });

  it('marks crafted empty buckets as found & empty (0 L) so foundFill never spawns magic water/beer', () => {
    const crafted = initCraftedVessel(newItem(ND_BUCKET));
    expect(crafted.litres).toBe(0);
    expect(crafted.state?.found).toBe(true);
    expect(foundFill(crafted, 12345, 1)).toBe(false);
    expect(crafted.litres).toBe(0);
    expect(crafted.state?.liquid).toBeUndefined();

    // Verify both workshop.ts and nd-home/system.ts call initCraftedVessel on crafted outputs
    const wsSrc = readFileSync(resolve(ROOT, 'src/game/modcar/workshop.ts'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/game/modcar/v3/nd-home/system.ts'), 'utf8');
    expect(wsSrc).toContain('initCraftedVessel');
    expect(homeSrc).toContain('initCraftedVessel');
  });

  it('ships honest freshwater lake/river scooping, hand-pump >= 2.5 L floor, junk_plate rename & early kit_plate', () => {
    // 1. Freshwater / saltwater / frozen classification
    expect(waterSourceKind(1, 0, 0.5)).toBe('fresh');
    expect(waterSourceKind(2, 0, 0.5)).toBe('fresh');
    expect(waterSourceKind(3, 0, 0.5)).toBe('salt');
    expect(waterSourceKind(1, 0.8, 0.5)).toBe('frozen');
    expect(waterSourceKind(1, 0, 0.02)).toBeNull();
    expect(waterSourceKind(0, 0, 1.0)).toBeNull();

    // 2. Live NdWater freshwater scooping with both nd_bucket and kit_pot
    const ndWater = new NdWater();
    const sounds: string[] = [];
    const freshWorld = {
      shape: (_x: number, _z: number, out: { wkind: number; frozen: number; wl: number; bed: number; h: number }) => {
        out.wkind = 2;
        out.frozen = 0;
        out.wl = 0.6;
        out.bed = 0.0;
        out.h = 0.0;
      },
    };
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 1.5, 0);
    cam.lookAt(0, 0.4, -2);
    cam.updateMatrixWorld(true);

    const bucket = initCraftedVessel(newItem(ND_BUCKET));
    const pot = newItem(VESSEL.boil);
    const heldBucket = { kind: 'item' as const, item: bucket };
    const heldPot = { kind: 'item' as const, item: pot };
    const handsList: Array<{
      press?: (h: unknown, from: 'mouse' | 'key') => boolean;
      step?: (h: unknown, dt: number, e: boolean, rmb?: boolean, empty?: boolean) => void;
      release?: (h: unknown, from: 'mouse' | 'key') => void;
      words?: (h: unknown) => { text: string }[];
    }> = [];
    const ctx = {
      world: freshWorld,
      core: { camera: cam, origin: { x: 0, y: 0, z: 0 } },
      player: {
        hands: handsList,
        target: null,
        eye: { x: 0, y: 1.5, z: 0 },
        dir: { x: 0, y: -0.5, z: -0.866 },
        walker: { x: 0, y: 0.6, z: 0 },
        flashWhy: () => {},
      },
      seated: null,
      loose: { list: [], rev: 0, touch: () => {} },
      sound: (s: string) => sounds.push(s),
      addSolids: () => {},
    } as never;
    ndWater.init(ctx);
    const handsHandler = handsList[0];
    expect(handsHandler).toBeDefined();

    // Scoop into empty metal bucket
    expect(handsHandler.words!(heldBucket).some((w) => w.text === '舀水')).toBe(true);
    expect(handsHandler.press!(heldBucket, 'mouse')).toBe(true);
    handsHandler.step!(heldBucket, 1.0, false, false, false);
    handsHandler.release!(heldBucket, 'mouse');
    expect(bucket.litres!).toBeGreaterThan(0.5);
    expect(sounds).toContain('pour_water');

    // Scoop directly into cooking pot (kit_pot)
    expect(handsHandler.words!(heldPot).some((w) => w.text === '舀水')).toBe(true);
    expect(handsHandler.press!(heldPot, 'mouse')).toBe(true);
    handsHandler.step!(heldPot, 0.5, false, false, false);
    handsHandler.release!(heldPot, 'mouse');
    expect(potWaterOf(pot)).toBeGreaterThan(0.2);

    // 3. Hand pumps guarantee >= 2.5 L reserve at extreme 300 km drought fillScale
    expect(PUMP_MIN_L).toBe(2.5);
    for (let seed = 1; seed <= 25; seed++) {
      for (let key = 1; key <= 5; key++) {
        expect(pumpFound(seed, key, 0.001)).toBeGreaterThanOrEqual(PUMP_MIN_L);
      }
    }

    // 4. Honest plate: junk_plate renamed & kit_plate available in early cooking kit + kitchen cupboards
    expect(itemDef('junk_plate').name.zh).toBe('破搪瓷盘');
    expect(itemDef('junk_plate').name.en).toBe('Cracked enamel plate');
    const cookingSteps = kitDef('cooking').steps[1].things.map(thingKey);
    expect(cookingSteps).toContain(PLATE);
    expect(KITS.find((k) => k.id === 'cooking')?.held ?? []).not.toContain(PLATE);
    let sawPlate = false;
    for (let seed = 1; seed <= 80 && !sawPlate; seed++) {
      const rolled = rollContainer('cupboard', seed, 2000, 'house', LOOT_V8);
      if (rolled.some((f) => 'item' in f && f.item === PLATE)) sawPlate = true;
    }
    expect(sawPlate).toBe(true);
  });
});

// ============================================================================
// P2-4: Realistic Thermal Thresholds, Rain Shelter & Alcohol Physics
// ============================================================================
describe('Milestone 2 · P2-4: Realistic Thermal Thresholds, Rain Shelter & Alcohol Physics', () => {
  it('24.5 °C + 4.5 °C spring sunshine with ordinary clothes NEVER causes heatstroke', () => {
    expect(VITALS.heatLine).toBe(33.5);
    for (const worn of [6, 12]) {
      const lines = airLines(worn, false, VITALS, 29.0);
      expect(29.0).toBeLessThanOrEqual(lines.hot);
      const v = newVitals();
      for (let s = 0; s < 180; s++) {
        stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 24.5, sunLoadC: 4.5, warmth: worn, rain: false });
      }
      expect(v.temp).toBe(37.5);
      expect(hasVital(v, 'heat')).toBe(false);
    }
  });

  it('19 °C light rain and 20 °C heated cab while wet NEVER cause hypothermia; waterproof gear reduces wet chill', () => {
    for (const effC of [19, 20]) {
      const lines = airLines(0, true, VITALS, effC, 0);
      expect(effC).toBeGreaterThanOrEqual(lines.cold);
      const v = newVitals();
      v.effects.wet = 60;
      for (let s = 0; s < 120; s++) {
        stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: effC, warmth: 0, rain: effC === 19 });
      }
      expect(v.temp).toBe(37.5);
      expect(hasVital(v, 'hypo')).toBe(false);
    }

    // Waterproof winter gear attributes & chill attenuation
    const snowPantsWp = itemDef('wear_pants_snow').wear?.waterproof ?? 0;
    const skiGlovesWp = itemDef('wear_gloves_ski').wear?.waterproof ?? 0;
    expect(snowPantsWp).toBeGreaterThan(0);
    expect(skiGlovesWp).toBeGreaterThan(0);
    const bareWetCold = airLines(10, true, VITALS, 5, 0).cold;
    const wpWetCold = airLines(10, true, VITALS, 5, snowPantsWp + skiGlovesWp).cold;
    expect(wpWetCold).toBeLessThan(bareWetCold);
  });

  it('cage doors do not seal enclosed; canopy (>=0.25) shelters rain; roofless moto/open-door gets wet & no AC; airFeel syncs sunLoadC', () => {
    // 1. Cage door excluded from derived.enclosed
    const solid = stockBuild('sedan');
    const caged = stockBuild('sedan');
    fitPart(caged, 'door_FL', newInstance('door_cage'));
    fitPart(caged, 'door_FR', newInstance('door_cage'));
    expect(derive(caged).enclosed).toBeLessThan(derive(solid).enclosed);

    // 2. ModGame bodyThermal + airFeel + canopy shelter & seated roof/AC truth
    const game = Object.create(ModGame.prototype) as unknown as Record<string, unknown> & {
      bodyAirC(): number;
      airFeel(c?: number): '' | 'cold' | 'hot';
      bodyThermal(): { airC: number; sunLoadC: number; effC: number; inAcCab: boolean; shelter: number; sheltered: boolean };
      hasSeatRoof(v: unknown): boolean;
      hasSealedCab(v: unknown): boolean;
    };
    Object.assign(game, {
      place: 'road',
      seamless: true,
      seated: null,
      shelterNow: 0,
      warmers: [],
      buffs: new Buffs(),
      body: newVitals(),
      bodyMods: { foodK: 1, waterK: 1, staminaK: 1, sprintK: 1, warmth: 0, heatWaterK: 1, hpRegen: 0, heatLineBonus: 0, tempDrift: 0 },
      vitalsR: VITALS,
      player: { worn: {}, walker: { x: 0, z: 0, vx: 0, vz: 0, jumps: 0 } },
      env: { state: { temp: 30, rain: 0, cloud: 0, wind: 0 }, sky: { daylight: 1 } },
      thermalScratch: { airC: 20, sunLoadC: 0, windChillC: 0, effC: 20, inAcCab: false, hasFire: false, shelter: 0, sheltered: false },
      indoors: () => false,
      cabinOpen: () => 0,
    });

    // Direct outdoor sunLoadC capped at 4.5 °C and airFeel() matches effC (30 + 4.5 = 34.5 > 33.5 -> 'hot')
    const thSun = game.bodyThermal();
    expect(thSun.sunLoadC).toBeCloseTo(4.5, 5);
    expect(thSun.effC).toBeCloseTo(34.5, 5);
    expect(game.airFeel()).toBe('hot');

    // Gas station canopy (shelterNow = 0.30 >= 0.25) shelters player from rain and sun
    game.shelterNow = 0.3;
    (game.env as { state: { temp: number; rain: number; cloud: number; wind: number } }).state.rain = 0.8;
    const thCanopy = game.bodyThermal();
    expect(thCanopy.sheltered).toBe(true);
    expect(thCanopy.sunLoadC).toBe(0);

    // Roofless motorcycle -> hasSeatRoof=false, hasSealedCab=false, inAcCab=false
    const motoBuild = stockBuild('moto');
    const motoSys = new ModSystems(motoBuild);
    motoSys.running = true;
    const motoV = { sys: motoSys, sim: { px: 0, pz: 0, kmh: 30 }, view: { frame: frameDef('moto') } };
    game.seated = motoV;
    expect(game.hasSeatRoof(motoV)).toBe(false);
    expect(game.hasSealedCab(motoV)).toBe(false);
    expect(game.bodyThermal().inAcCab).toBe(false);

    // Open-door sedan -> hasSeatRoof=true, hasSealedCab=false, inAcCab=false
    const sedanBuild = stockBuild('sedan');
    const sedanSys = new ModSystems(sedanBuild);
    sedanSys.running = true;
    const sedanV = { sys: sedanSys, sim: { px: 0, pz: 0, kmh: 0 }, view: { frame: frameDef('sedan') } };
    game.seated = sedanV;
    game.cabinOpen = () => 1;
    expect(game.hasSeatRoof(sedanV)).toBe(true);
    expect(game.hasSealedCab(sedanV)).toBe(false);
    expect(game.bodyThermal().inAcCab).toBe(false);

    // Closed-door running sedan -> hasSealedCab=true, inAcCab=true
    game.cabinOpen = () => 0;
    expect(game.hasSealedCab(sedanV)).toBe(true);
    expect(game.bodyThermal().inAcCab).toBe(true);
  });

  it('alcohol in a -25 °C blizzard accelerates cooling (never warms to 37.5 °C) and preserves M1 zero thermal audio', () => {
    const sober = newVitals();
    const drunk = newVitals();
    drink(drunk, 'spirit', 0.2);
    expect(hasVital(drunk, 'drunk')).toBe(true);
    expect(drunk.gains.every((g) => g.temp === 0)).toBe(true);

    for (let s = 0; s < 30; s++) {
      stepVitals(sober, { dt: 1, sprinting: false, jumped: false, ambientC: -25, warmth: 0, rain: false });
      stepVitals(drunk, { dt: 1, sprinting: false, jumped: false, ambientC: -25, warmth: 0, rain: false });
    }
    expect(drunk.temp).toBeLessThan(sober.temp);
    expect(drunk.temp).toBeLessThan(34);

    // Milestone 1 strict thermal silence invariant
    expect(shouldPlaySapAudio('heat', 100, 0)).toBe(false);
    expect(shouldPlaySapAudio('cold', 100, 0)).toBe(false);
  });
});

// ============================================================================
// P2-5: Engine Cooling/Gauge, Sleep Clock, Revive ParkBrake, Grime & Save Prune
// ============================================================================
describe('Milestone 2 · P2-5: Engine Cooling/Gauge, Sleep Clock, Revive ParkBrake, Grime Isolation & Save Prune', () => {
  it('radiator cooling scales smoothly with fill fraction (no 0.02 L 3x cliff), persists refillAbsorbed, and clamps to ambient floor', () => {
    const envCool: ModEnv = { ambientC: 15, dark: false, rain: 0, sun: 0, hoodOpen: false };
    const coolDrop = (litres: number): number => {
      const { build, sys } = makeSimRig('sedan');
      build.parts.radiator.fluids.coolantL = litres;
      sys.heat = 80;
      sys.update(1.0, envCool);
      return 80 - sys.heat;
    };
    const dropDry = coolDrop(0);
    const dropSpoon = coolDrop(0.02);
    const dropFull = coolDrop(partDef('rad_std').radiator!.coolantL);
    // 0.02 L / 5.0 L = 0.4% fill -> within 3% of dry rate (no 3x jump!)
    expect(dropSpoon / dropDry).toBeLessThan(1.03);
    expect(dropFull).toBeGreaterThan(dropDry * 2.5);

    // refillAbsorbed persists on PartInstance across detach + reattach
    const { build, sys } = makeSimRig('sedan');
    sys.heat = 90;
    build.parts.engine.heat = 90;
    const firstDrop = sys.absorbRadiatorFill(10, 1);
    expect(firstDrop).toBeCloseTo(REFILL_ABSORB_CAP, 4);
    expect(build.parts.engine.refillAbsorbed).toBeCloseTo(REFILL_ABSORB_CAP, 4);
    const hotEngine = build.parts.engine;
    removePart(build, 'engine');
    sys.rebuild();
    fitPart(build, 'engine', hotEngine);
    sys.rebuild();
    expect(sys.absorbRadiatorFill(10, 1)).toBe(0);

    // 45 °C desert passive cooling floor > 0 for both mounted and loose engines
    const floor45 = ambientHeatFloor(45);
    expect(floor45).toBeGreaterThan(15);
    const { build: bDesert, sys: sDesert } = makeSimRig('sedan');
    sDesert.heat = 80;
    const desertEnv: ModEnv = { ambientC: 45, dark: false, rain: 0, sun: 1 };
    for (let i = 0; i < 120; i++) sDesert.update(1, desertEnv);
    expect(sDesert.heat).toBeCloseTo(floor45, 2);
    expect(sDesert.heat).toBeGreaterThan(10);

    const looseEng = newInstance('eng_i4');
    looseEng.heat = 80;
    for (let i = 0; i < 60; i++) coolLooseEngine(looseEng, 1, false, 'ground', 45);
    expect(looseEng.heat).toBeCloseTo(floor45, 2);
  });

  it('calibrates dashboard temp gauge (65% -> 105 °C, 85% -> >115 °C + lamp) and frontal crash leak toast', () => {
    expect(heatToCoolantC(0)).toBeCloseTo(20, 4);
    expect(heatToCoolantC(65)).toBeCloseTo(105, 4);
    expect(heatToCoolantC(85)).toBeGreaterThan(115);
    expect(heatToCoolantC(50)).toBeLessThan(100);

    const { sys } = makeSimRig('sedan');
    sys.heat = 50;
    sys.update(0, { ambientC: 20, dark: false, rain: 0, sun: 0 });
    expect(sys.dash.lamps.temp).toBe(false);
    sys.heat = HEAT_HOT;
    sys.update(0, { ambientC: 20, dark: false, rain: 0, sun: 0 });
    expect(sys.dash.coolantC).toBeCloseTo(heatToCoolantC(HEAT_HOT), 4);
    expect(sys.dash.lamps.temp).toBe(true);

    // Frontal crash toast: cond > 0.35 says splash, NOT '水箱（在漏水）'; cond <= 0.35 says '水箱（在漏水）'
    const c1 = makeSimRig('sedan');
    c1.build.parts.radiator.cond = 0.95;
    c1.build.parts.radiator.fluids.coolantL = 4;
    c1.sim.hits = 1;
    c1.sim.lastHitSpeed = 7.5; // through = (7.5-3)*0.04 = 0.18 -> cond drops to 0.77 (> 0.35)
    c1.sim.lastHitFront = true;
    c1.sys.update(0.05, { ambientC: 20, dark: false, rain: 0, sun: 0 });
    expect(c1.build.parts.radiator.cond).toBeGreaterThan(0.35);
    expect(c1.sys.dash.message?.text.zh ?? '').not.toContain('水箱（在漏水）');
    expect(c1.sys.dash.message?.text.zh ?? '').toContain('水箱（洒出冷却液）');

    const c2 = makeSimRig('sedan');
    c2.build.parts.radiator.cond = 0.4;
    c2.build.parts.radiator.fluids.coolantL = 4;
    c2.sim.hits = 1;
    c2.sim.lastHitSpeed = 7.5; // cond drops to 0.22 (<= 0.35)
    c2.sim.lastHitFront = true;
    c2.sys.update(0.05, { ambientC: 20, dark: false, rain: 0, sun: 0 });
    expect(c2.build.parts.radiator.cond).toBeLessThanOrEqual(0.35);
    expect(c2.sys.dash.message?.text.zh ?? '').toContain('水箱（在漏水）');
  });

  it('blocks bare-hand detaching of a hot engine (>70%) and allows it with gloves', () => {
    const { build, sys } = makeSimRig('sedan');
    sys.heat = 82;
    build.parts.engine.heat = 82;
    const engineMount = frameDef('sedan').mounts.find((m) => m.cat === 'engine')!;
    const vMock = { build, sys, sim: { kmh: 0 }, view: { shutOver: () => false, hasPanel: () => false }, radioOn: false };

    const burns: number[] = [];
    const said: string[] = [];
    const changed = vi.fn();
    const host = {
      burnHand: (hp: number) => burns.push(hp),
      say: (t: string) => said.push(t),
      ui: { say: (t: string) => said.push(t) },
      sound: () => {},
      changed,
      body: newVitals(),
    } as never;
    const pl = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown> & {
      act(dt: number, dropKey: boolean): void;
      held: { kind: string; inst?: { part: string } } | null;
    };
    Object.assign(pl, {
      host,
      slots: [null, null],
      sel: 0,
      worn: {},
      target: { kind: 'part', v: vMock, mount: engineMount },
      use: null,
      flow: null,
      hands: [],
      partUses: [],
      primary: true,
      primaryEdge: false,
      secondary: false,
      secondaryWas: false,
      spent: false,
      dropT: 0,
      pendingTap: null,
      progress: 0,
      progressKey: '',
      flashWhy: () => {},
    });

    // Bare-hand detach of >70% hot engine is blocked with mild burn
    pl.act(0.1, false);
    expect(build.parts.engine).toBeDefined();
    expect(burns).toEqual([4]);
    expect(said.some((s) => s.includes('引擎太烫'))).toBe(true);

    // Equipping gloves allows detaching the hot engine cleanly
    pl.worn = { gloves: newItem('wear_gloves_ski') };
    pl.spent = false;
    pl.progress = 0;
    pl.act(0.6, false);
    expect(build.parts.engine).toBeUndefined();
    expect(pl.held?.kind).toBe('part');
    expect(pl.held?.inst?.part).toBe('eng_i4');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('requires >= 4 h sleep for full recovery, synchronizes advanceWorldClock, and sets persistent parkBrake on revive', () => {
    // 1. Short 35-min nap (05:25 -> 06:00) yields proportional deathCap (< 3) and rested = false
    const nap = newVitals();
    nap.deathCap = 60;
    nap.cap = 55;
    nap.hp = 50;
    const napRes = settleNightRest(nap, 0.58);
    expect(napRes.rested).toBe(false);
    expect(napRes.deathCapAfter - napRes.deathCapBefore).toBeLessThan(3);

    // 4 h sleep awards full +12 (true bed) / +6 (portable cot) and rested = true
    const full = newVitals();
    full.deathCap = 60;
    full.cap = 55;
    full.hp = 50;
    const fullRes = settleNightRest(full, 4);
    expect(fullRes.rested).toBe(true);
    expect(fullRes.deathCapAfter - fullRes.deathCapBefore).toBe(12);

    const cot = newVitals();
    cot.deathCap = 60;
    cot.cap = 55;
    cot.hp = 50;
    const cotRes = settleNightRest(cot, 4, VITALS, { portable: true });
    expect(cotRes.rested).toBe(true);
    expect(cotRes.deathCapAfter - cotRes.deathCapBefore).toBe(6);

    // 2. Unified ModGame.advanceWorldClock advances engines, battery, generator fuel, and onTimeSkip hooks
    const rig = makeSimRig('sedan', { fuel: 1 });
    rig.sys.heat = 88;
    rig.build.parts.engine.heat = 88;
    rig.build.parts.battery.fluids.charge = 0.8;
    const looseEng = newInstance('eng_i4');
    looseEng.heat = 85;
    const heldEng = newInstance('eng_i4');
    heldEng.heat = 85;
    const ws = Object.create(Workshop.prototype) as Workshop;
    const gen = newGenerator(GARAGE_GENERATOR, 4, 'petrol');
    gen.on = true;
    Object.assign(ws, { gen, spec: GARAGE_GENERATOR });
    const skipped: number[] = [];
    const roadsideAdv = vi.fn();
    const game = Object.create(ModGame.prototype) as unknown as Record<string, unknown> & {
      advanceWorldClock(hours: number, simSeconds?: number): void;
      placeSafelyAfterRevive(): void;
    };
    const vEntry = {
      build: rig.build,
      sys: rig.sys,
      sim: rig.sim,
      domeOn: true,
      view: { frame: frameDef('sedan'), panelOpen: () => 0 },
    };
    Object.assign(game, {
      time: 0,
      env: { clock: new DayClock(1200), state: { temp: 15, cloud: 0, rain: 0, snow: 0 } },
      sleepSky: new SkyState(),
      powerEnvScratch: { ambientC: 15, sun: 0, domeOn: false },
      vehicles: [vEntry],
      loose: { list: [{ part: looseEng, riding: null }] },
      player: { slots: [{ kind: 'part', inst: heldEng }], walker: { place: () => {}, heading: 0 } },
      workshop: ws,
      places: { advanceGenerators: roadsideAdv },
      onTimeSkip: [(s: number) => skipped.push(s)],
      shedVehicleAppliances: () => {},
    });
    game.advanceWorldClock(6, 600);
    expect(rig.sys.heat).toBeLessThan(10);
    expect(looseEng.heat).toBe(0);
    expect(heldEng.heat).toBe(0);
    expect(rig.build.parts.battery.fluids.charge!).toBeLessThan(0.8);
    expect(ws.gen.tank.fuel.petrol ?? 0).toBeLessThan(4);
    expect(roadsideAdv).toHaveBeenCalled();
    expect(skipped.reduce((a, b) => a + b, 0)).toBeCloseTo(600, 4);

    // 3. Revive sets persistent parkBrake (survives subsequent physics substeps!)
    rig.sim.setParkBrake(false);
    rig.sim.vx = 10;
    game.seated = null;
    game.focus = vEntry;
    game.world = null;
    game.placeSafelyAfterRevive();
    expect(rig.sim.parkBrake).toBe(1);
    for (let i = 0; i < 20; i++) rig.sim.substep({ steer: 0, throttle: 0, brake: 0, handbrake: 0 }, FLAT_GROUND);
    expect(rig.sim.parkBrake).toBe(1);
    expect(Math.abs(rig.sim.vx)).toBeLessThan(0.05);
  });

  it('isolates grimeStore keys per save slot with legacy slot-0 fallback', async () => {
    expect(slotMaskKey('p1:body', 0)).toBe('__slot0__:p1:body');
    expect(slotMaskKey('p1:body', 2)).toBe('__slot2__:p1:body');
    expect(maskBelongsToSlot('__slot1__:p1', 1)).toBe(true);
    expect(maskBelongsToSlot('__slot1__:p1', 0)).toBe(false);
    expect(maskBelongsToSlot('legacy_key', 0)).toBe(true);
    expect(maskBelongsToSlot('legacy_key', 1)).toBe(false);

    const { idb, store } = makeMockIndexedDB();
    vi.stubGlobal('indexedDB', idb);
    vi.stubGlobal('CompressionStream', undefined);
    vi.stubGlobal('DecompressionStream', undefined);

    const tex = (v: number) => new Uint8Array(16).fill(v);
    // Seed a legacy un-prefixed key (belongs to slot 0) + slot 0, slot 1, slot 2 masks
    store.set('legacy_hood', { size: 2, data: tex(7), at: 1, doneDirt: [1], doneRust: [] });
    await keepMask('partA', 2, tex(10), { dirt: [], rust: [] }, 0);
    await keepMask('partB', 2, tex(20), { dirt: [], rust: [] }, 1);
    await keepMask('partC', 2, tex(30), { dirt: [], rust: [] }, 2);

    // Slot 0 reads legacy un-prefixed key; slot 1 does NOT
    const leg0 = await keptMask('legacy_hood', 2, 0);
    expect(leg0?.texels[0]).toBe(7);
    expect(await keptMask('legacy_hood', 2, 1)).toBeNull();

    // keepOnly on slot 1 removes unkept slot-1 keys without touching slot 0, slot 2, or legacy_hood
    await keepOnly([], 1);
    expect(await keptMask('partB', 2, 1)).toBeNull();
    expect((await keptMask('partA', 2, 0))?.texels[0]).toBe(10);
    expect((await keptMask('partC', 2, 2))?.texels[0]).toBe(30);
    expect((await keptMask('legacy_hood', 2, 0))?.texels[0]).toBe(7);

    // forgetMasks on slot 2 deletes only slot 2
    await forgetMasks(2);
    expect(await keptMask('partC', 2, 2)).toBeNull();
    expect((await keptMask('partA', 2, 0))?.texels[0]).toBe(10);
  });

  it('rotates valid .bak1/.bak2 backups, recovers corrupted primary via loadSave, and prunes untouched sites/wrecks > 2 km behind', () => {
    const storage = makeMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    setActiveSlot(0);

    const makeSave = (hour: number): SaveV1 => ({
      v: 2,
      at: 1000 + hour,
      place: 'road',
      hour,
      done: [],
      vehicles: [{ build: stockBuild('sedan'), x: 0, z: 0, yaw: 0 }],
      loose: [],
      player: { x: 0, z: 0, heading: 0 },
    });

    // Save 1 -> primary only; Save 2 -> Save 1 moves to .bak1; Save 3 -> Save 2 to .bak1, Save 1 to .bak2
    const save8 = makeSave(8);
    const save9 = makeSave(9);
    const save10 = makeSave(10);
    expect(writeSave(save8)).toBe(true);
    expect(storage.getItem(backupKeyOf(1, 0))).toBeNull();
    expect(writeSave(save9)).toBe(true);
    expect(JSON.parse(storage.getItem(backupKeyOf(1, 0))!).hour).toBe(8);
    expect(writeSave(save10)).toBe(true);
    expect(JSON.parse(storage.getItem(backupKeyOf(1, 0))!).hour).toBe(9);
    expect(JSON.parse(storage.getItem(backupKeyOf(2, 0))!).hour).toBe(8);

    // Writing identical save does NOT overwrite .bak2
    expect(writeSave(save10)).toBe(true);
    expect(JSON.parse(storage.getItem(backupKeyOf(1, 0))!).hour).toBe(9);
    expect(JSON.parse(storage.getItem(backupKeyOf(2, 0))!).hour).toBe(8);

    // Garbled primary save: writing a new save does NOT rotate the corrupt primary into .bak1;
    // loading while garbled recovers from .bak1 cleanly
    storage.setItem(saveKeyOf(0), '{corrupt-json');
    const recovered = loadSave();
    expect(recovered).not.toBeNull();
    expect(recovered!.hour).toBe(9);
    expect(loadedFromBackup()).toBe(1);

    // Atomic > 2000 m behind-player pruning preserves touched sites/wrecks and near sites
    expect(PRUNE_BEHIND_M).toBe(2000);
    const save = makeSave(12);
    save.world = {
      seed: 7,
      version: 8,
      sites: {
        site1a: 'house',
        site2b: 'station',
        site9c: 'camp',
      },
    };
    save.places = {
      searched: ['site1a/c0', 'site2b/c0', 'site9c/c0'],
      open: ['site1a/c0', 'site9c/c0'],
      left: { 'site2b/c0': [{ item: newItem('drink_water') }] },
      pumps: { 'site1a/p0': { petrol: 15, diesel: 0 }, 'site2b/p0': { petrol: 10, diesel: 0, touched: true } },
      taken: [],
      doors: { 'site1a/d0': 1, 'site2b/d0': 1 },
    };
    save.wrecks = {
      kept: {
        'site1a/w0': { build: stockBuild('sedan'), x: 0, z: 0, yaw: 0, loose: [], s: 5000, touched: false },
        'site2b/w0': { build: stockBuild('sedan'), x: 0, z: 0, yaw: 0, loose: [], s: 5500, touched: true },
        'site9c/w0': { build: stockBuild('sedan'), x: 0, z: 0, yaw: 0, loose: [], s: 9000, touched: false },
      },
      gone: [],
    };
    const siteS: Record<string, number> = { site1a: 5000, site2b: 5500, site9c: 9000 };
    const res = pruneSaveBehind(save, 10_000, (id) => siteS[id] ?? null, PRUNE_BEHIND_M);
    expect(res.prunedSites).toBe(1);
    expect(res.prunedWrecks).toBe(1);
    // site1a (5000 m < 8000 m, untouched) is completely pruned; site2b (touched) & site9c (>= 8000 m) survive!
    expect(save.places!.searched).toEqual(['site2b/c0', 'site9c/c0']);
    expect(save.places!.open).toEqual(['site9c/c0']);
    expect(save.places!.pumps).toEqual({ 'site2b/p0': { petrol: 10, diesel: 0, touched: true } });
    expect(save.places!.doors).toEqual({ 'site2b/d0': 1 });
    expect(Object.keys(save.wrecks!.kept)).toEqual(['site2b/w0', 'site9c/w0']);
    expect(save.world!.sites).toEqual({ site2b: 'station', site9c: 'camp' });
  });
});
