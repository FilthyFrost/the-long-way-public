/**
 * Round 5 Polish Comprehensive Regression & Invariants Suite (Phases 1–6):
 *   Phase 1 — Waterless Coffee Machine, Red Forehead Switch (E-only), Direct LMB Cup Docking & Rigid Assets
 *   Phase 2 — 6-Vessel Drink Prompt Order (E Drink above F Dump), Min-Sip Quick Tap, & Coolant Safety
 *   Phase 3 — Unified Responsive Loading Screen (`--u` viewport scaling, zero `#boot`, zero undefined vars)
 *   Phase 4 — Grinder & Polisher Capsule SDF (`uRound`), `GRINDER` Tunings, `partLook` Polish, & Scoped Measure
 *   Phase 5 — All 11 Golden Crops (Airy Foliage, Protruding Fruits, Root Bounds, Rice Panicles, 3-Bed Ripe Guard)
 *   Phase 6 — 3-Domain Mechanical Wear, `isManuallyCleanable`, `mendPart` Visual Refresh, `carMerge` color.a & `CarLook.setCleanable`
 */
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ENGINE_KIT_CATS, fitPart, mendPart, newInstance, stockBuild } from '../../src/core/modcar/build';
import { itemDef, newItem, type ItemInstance } from '../../src/core/modcar/items';
import {
  INSIDE_CATS,
  isManuallyCleanable,
  isMechanicalPart,
  MECHANICAL_CATS,
  mechanicalWearVisual,
  PARTS,
} from '../../src/core/modcar/parts';
import { newVitals } from '../../src/core/modcar/vitals';
import {
  coffeeLack,
  coffeeMissingList,
  coffeeOf,
  coffeeStep,
  ND_COFFEE,
  pourBag,
  putCup,
  startBrew,
  takeCup,
  working,
} from '../../src/core/v3/nd/coffee';
import { GRINDER, spinStep } from '../../src/core/v3/nd/grinder';
import { CROP_IDS, CROP_INFO, ND_COFFEE_MACHINE, ND_GRINDER, ND_MUG, ND_PLANTER, ND_POT, registerNdItems } from '../../src/core/v3/nd/items';
import { fruitsLeft, pick, potOf, potStep, sow, stageOf, water } from '../../src/core/v3/nd/plants';
import { initCraftedVessel, ND_BUCKET, ND_WATER_CAN } from '../../src/core/v3/nd/water';
import type { GarageDevice } from '../../src/game/modcar/garageStub';
import { partLook } from '../../src/game/modcar/loose';
import { ModGame } from '../../src/game/modcar/ModGame';
import { ModPlayer, type Held } from '../../src/game/modcar/player';
import { NdCoffee } from '../../src/game/modcar/v3/nd-coffee/system';
import { drawCrop, planCrop } from '../../src/game/modcar/v3/nd-garden/crops';
import { NdGarden } from '../../src/game/modcar/v3/nd-garden/system';
import { GRINDER_CFG, NdGrinder } from '../../src/game/modcar/v3/nd-grinder/system';
import { NdKits } from '../../src/game/modcar/v3/nd-kit/system';
import { NdWater } from '../../src/game/modcar/v3/nd-water/system';
import { CarLook } from '../../src/game/render/carMaterials';
import { mergeCarParts, MergedCar } from '../../src/game/render/carMerge';
import '../../src/game/modcar/v3/kitchen/index';

registerNdItems();

const ROOT = resolve(import.meta.dirname, '../..');

function makeLooseItem(item: ItemInstance, x = 0, y = 0, z = 0) {
  return {
    uid: item.uid,
    item,
    part: null,
    tool: null,
    x,
    y,
    z,
    yaw: 0,
    vy: 0,
    resting: true,
    obj: new THREE.Group(),
    radius: 0.3,
    mid: 0.2,
    riding: null,
    device: false,
    shut: false,
  };
}

// ============================================================================
// Phase 1: Waterless Coffee Maker, E-only Red Switch, Direct LMB Cup Docking
// ============================================================================
describe('Round 5 · Phase 1: Coffee Machine Polish & Invariants', () => {
  it('brews waterless, lazily deletes legacy s.water, enumerates coffeeMissingList combos, and blocks takeCup during brew & pour', () => {
    const m = newItem(ND_COFFEE_MACHINE);
    // Legacy save with obsolete s.water field is lazily purged on access without breaking
    m.state = { ndCoffee: { water: 0.85, fill: 0 } };
    expect(coffeeOf(m).water).toBeUndefined();
    expect('water' in m.state.ndCoffee!).toBe(false);

    // Multi-item missing list combos in deterministic order
    expect(coffeeMissingList(m, false)).toEqual(['coffee', 'cup', 'power']);
    expect(coffeeMissingList(m, true)).toEqual(['coffee', 'cup']);

    expect(pourBag(m)).toBe(true);
    expect(coffeeMissingList(m, false)).toEqual(['cup', 'power']);
    expect(coffeeMissingList(m, true)).toEqual(['cup']);

    const mug = newItem(ND_MUG, { litres: 0 });
    expect(putCup(m, mug)).toBe(true);
    expect(coffeeMissingList(m, false)).toEqual(['power']);
    expect(coffeeMissingList(m, true)).toEqual([]);
    expect(coffeeLack(m, true)).toBe('');

    // Waterless brew starts immediately with beans + cup + power
    expect(startBrew(m, true)).toBe(true);
    expect(working(m)).toBe(true);
    expect(coffeeMissingList(m, true)).toEqual([]);
    expect(coffeeLack(m, true)).toBe('busy');

    // takeCup() strictly returns null during BOTH brew AND pour phases
    expect(takeCup(m)).toBeNull();
    coffeeStep(m, 3.0, true);
    expect(coffeeOf(m).brew).toBeDefined();
    expect(takeCup(m)).toBeNull();

    // Advance into active pour phase (brewS = 7.5 s -> at 7.6 s pouring is active, not finished)
    coffeeStep(m, 4.6, true);
    expect(coffeeOf(m).brew).toBeUndefined();
    expect(coffeeOf(m).pour).toBeDefined();
    expect(working(m)).toBe(true);
    expect(takeCup(m)).toBeNull();

    // Finish pouring -> cup is full, takeCup() succeeds, and full cup reports ['full']
    coffeeStep(m, 1.0, true);
    expect(working(m)).toBe(false);
    expect(mug.litres).toBeCloseTo(0.35, 4);
    expect(coffeeMissingList(m, true)).toEqual(['full']);
    expect(coffeeMissingList(m, false)).toEqual(['full', 'power']);
    expect(takeCup(m)).toBe(mug);
  });

  it('NdCoffee exposes E-only switch with secondaryOnly, grabbable()===null always on switch & on all 4 parts while working, direct LMB cup dock, and targetClaimsE prevents drinking held mug', () => {
    const sys = new NdCoffee();
    const machineItem = newItem(ND_COFFEE_MACHINE);
    const machineLoose = makeLooseItem(machineItem);
    const said: string[] = [];
    const sounds: string[] = [];
    let powered = true;

    const slots: Held[] = [null, null];
    const playerMock = {
      held: null as Held,
      slots,
      sel: 0,
      walker: { x: 0, y: 0, z: 0 },
      eye: { x: 0, y: 1.5, z: 0 },
      dir: { x: 1, y: 0, z: 0 },
      placer: null,
      receive: () => 0,
      takeLoose: () => true,
      flashWhy: () => {},
    };
    const ctx = {
      loose: {
        rev: 1,
        list: [machineLoose],
        touch: () => {},
        keepApart: () => {},
        cabinLampOf: () => new THREE.Color(0, 0, 0),
      },
      player: playerMock,
      seated: null,
      core: { origin: { x: 0, y: 0, z: 0 } },
      ui: { lang: 'zh' as const, say: (t: string) => said.push(t) },
      sound: (s: string) => sounds.push(s),
      powerAt: [() => (powered ? ('on' as const) : null)],
      warmers: [],
      systems: new Map(),
      placeSlots: [],
    } as never;

    sys.init(ctx);
    sys.step(0.05, ctx);

    const parts: GarageDevice[] = [];
    sys.near({ x: 0, z: 0 }, 3, parts);
    expect(parts.length).toBe(4);

    const byKind = new Map(parts.map((d) => [d.id.split(':').pop()!, d]));
    const sw = byKind.get('switch')!;
    const hopper = byKind.get('hopper')!;
    const cupPart = byKind.get('cup')!;
    const body = byKind.get('body')!;
    expect(sw).toBeDefined();
    expect(hopper).toBeDefined();
    expect(cupPart).toBeDefined();
    expect(body).toBeDefined();

    // Switch is strictly E-only (secondaryOnly + secondary defined) and NEVER grabbable, even when idle
    expect(sw.secondaryOnly).toBe(true);
    expect(sw.secondary).not.toBeNull();
    expect(sw.grabbable!()).toBeNull();
    // Other 3 parts ARE grabbable while idle
    expect(hopper.grabbable!()).not.toBeNull();
    expect(cupPart.grabbable!()).not.toBeNull();
    expect(body.grabbable!()).not.toBeNull();

    // Direct LMB cup docking on 'cup' and 'body', rejected on 'switch' and 'hopper'
    const potHeld: NonNullable<Held> = { kind: 'item', item: newItem('coffee_pot', { litres: 0 }) };
    const mugHeld: NonNullable<Held> = { kind: 'item', item: newItem(ND_MUG, { litres: 0 }) };
    expect(cupPart.take!(potHeld)).toMatchObject({ ok: true });
    expect(cupPart.take!(mugHeld)).toMatchObject({ ok: true });
    expect(body.take!(potHeld)).toMatchObject({ ok: true });
    expect(sw.take!(potHeld)).toBeNull();
    expect(hopper.take!(potHeld)).toBeNull();

    // Actually dock pot via useWith()
    slots[0] = potHeld;
    playerMock.held = potHeld;
    cupPart.useWith!(potHeld);
    expect(coffeeOf(machineItem).cup).toBe(potHeld.item);
    expect(slots[0]).toBeNull();

    // Test ModPlayer.targetClaimsE on BOX_SWITCH while holding a full coffee mug -> NEVER drinks mug!
    const fullMug = newItem(ND_MUG, { litres: 0.35 });
    const drankCalls: unknown[] = [];
    const pl = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown> & {
      targetClaimsE(t: unknown, h: Held): boolean;
      act(dt: number, dropKey: boolean): void;
    };
    Object.assign(pl, {
      host: {
        ui: { lang: 'zh', say: (t: string) => said.push(t), items: { showDone: () => {} } },
        sound: () => {},
        drank: (...a: unknown[]) => drankCalls.push(a),
        body: newVitals(),
      },
      slots: [{ kind: 'item', item: fullMug }],
      sel: 0,
      worn: {},
      target: { kind: 'device', device: sw, dist: 0.8 },
      use: null,
      flow: null,
      hands: [],
      partUses: [],
      primary: false,
      primaryEdge: false,
      secondary: true,
      secondaryWas: false,
      spent: false,
      dropT: 0,
      pendingTap: null,
      progress: 0,
      progressKey: '',
      flashWhy: () => {},
    });

    expect(pl.targetClaimsE(pl.target, { kind: 'item', item: fullMug })).toBe(true);
    // Press E while missing coffee beans -> reports missing toast, does NOT drink held mug!
    said.length = 0;
    pl.act(0.05, false);
    expect(pl.use).toBeNull();
    expect(fullMug.litres).toBe(0.35);
    expect(drankCalls).toHaveLength(0);
    expect(said.some((s) => s.includes('咖啡豆'))).toBe(true);

    // Pour beans, press E on switch -> starts brewing, ALL 4 parts return grabbable() === null while working
    pourBag(machineItem);
    powered = true;
    pl.spent = false;
    pl.secondary = true;
    pl.secondaryWas = false;
    pl.act(0.05, false);
    expect(working(machineItem)).toBe(true);
    expect(fullMug.litres).toBe(0.35);
    expect(drankCalls).toHaveLength(0);
    for (const part of [sw, hopper, cupPart, body]) {
      expect(part.grabbable!(), part.id).toBeNull();
    }

    // Advance into pour phase -> STILL grabbable() === null across all 4 parts
    coffeeStep(machineItem, ND_COFFEE.brewS + 0.2, true);
    expect(coffeeOf(machineItem).pour).toBeDefined();
    for (const part of [sw, hopper, cupPart, body]) {
      expect(part.grabbable!(), `${part.id}:pour`).toBeNull();
    }
  });

  it('assets.ts RIGID regex preserves BEANS, N_gauge, LID, BUTTON_power, and markers as separate animated nodes', () => {
    const src = readFileSync(resolve(ROOT, 'src/game/modcar/assets.ts'), 'utf8');
    const m = src.match(/const RIGID = (\/[^/]+\/);/);
    expect(m).not.toBeNull();
    const rigidRe = new RegExp(m![1].slice(1, -1));
    for (const node of ['BEANS', 'N_gauge', 'LID', 'BUTTON_power', 'M_cup', 'M_spout', 'M_lamp', 'M_hopper']) {
      expect(rigidRe.test(node), node).toBe(true);
    }
  });
});

// ============================================================================
// Phase 2: 6-Vessel Drink Prompt Order, Min-Sip Quick Tap, & Coolant Safety
// ============================================================================
describe('Round 5 · Phase 2: 6-Vessel Drink Prompt & Min-Sip Quick Tap', () => {
  it('ModPlayer.heldKeys() places liquid-specific E drink at index 0 ABOVE F dump for all 6 vessels', () => {
    const ndWater = new NdWater();
    const vessels: Array<{ id: string; litres: number; expectedDrink: string; liquid?: 'coffee' | 'water' | 'milk' }> = [
      { id: ND_MUG, litres: 0.35, expectedDrink: '喝咖啡', liquid: 'coffee' },
      { id: 'coffee_pot', litres: 0.8, expectedDrink: '喝咖啡', liquid: 'coffee' },
      { id: 'drink_water', litres: 1.0, expectedDrink: '喝水', liquid: 'water' },
      { id: ND_WATER_CAN, litres: 5.0, expectedDrink: '喝水', liquid: 'water' },
      { id: ND_BUCKET, litres: 4.0, expectedDrink: '喝水', liquid: 'water' },
      { id: 'ing_milk', litres: 0.75, expectedDrink: '喝牛奶', liquid: 'milk' },
    ];

    const pl = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown> & {
      heldKeys(only?: boolean): Array<{ keys: string[]; hold?: boolean; text: string; off?: boolean; why?: string }>;
      held: Held;
    };
    const host = {
      ui: { lang: 'zh' as const, items: { showDone: () => {} } },
      listOpen: false,
      sound: () => {},
    };
    Object.assign(pl, {
      host,
      slots: [null, null],
      sel: 0,
      worn: {},
      target: null,
      aside: false,
      placer: null,
      shelver: null,
      hands: [],
      keyNotes: [],
      eye: { x: 0, y: 1.5, z: 0 },
      dir: { x: 1, y: 0, z: 0 },
      walker: { x: 0, y: 0, z: 0 },
    });

    const waterCtx = {
      world: null,
      player: pl,
      seated: null,
      core: { origin: { x: 0, y: 0, z: 0 } },
      ui: host.ui,
      sound: () => {},
      addSolids: () => {},
    } as never;
    ndWater.init(waterCtx);

    for (const v of vessels) {
      const item = newItem(v.id, { litres: v.litres });
      if (v.liquid) item.state = { ...(item.state ?? {}), liquid: v.liquid };
      (pl.slots as Held[])[0] = { kind: 'item', item };
      const keys = pl.heldKeys();
      expect(keys.length, v.id).toBeGreaterThanOrEqual(2);
      // Index 0: liquid-specific E drink action (enabled)
      expect(keys[0].keys, v.id).toEqual(['E']);
      expect(keys[0].text, v.id).toBe(v.expectedDrink);
      expect(keys[0].off, v.id).toBeFalsy();
      // F dump appears strictly BELOW index 0
      const fIdx = keys.findIndex((a) => a.keys.includes('F'));
      expect(fIdx, `${v.id} should include F dump`).toBeGreaterThan(0);
      expect(keys[fIdx].text, v.id).toContain('倒空');
    }
  });

  it('quick-tap E commits min(startLitres, 0.12 L) without stalling on <0.12 L vessels, and rejects coolant safely', () => {
    const makePlayer = (item: ItemInstance) => {
      const drankLog: Array<{ liquid: string; litres: number; finished?: boolean }> = [];
      const said: string[] = [];
      const flashed: string[] = [];
      const pl = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown> & {
        act(dt: number, dropKey: boolean): void;
        heldKeys(only?: boolean): Array<{ keys: string[]; text: string; off?: boolean; why?: string }>;
        use: unknown;
      };
      Object.assign(pl, {
        host: {
          ui: { lang: 'zh' as const, say: (t: string) => said.push(t), items: { showDone: () => {} } },
          say: (t: string) => said.push(t),
          sound: () => {},
          drank: (liquid: string, litres: number, finished?: boolean) => drankLog.push({ liquid, litres, finished }),
          body: newVitals(),
          listOpen: false,
        },
        slots: [{ kind: 'item', item }],
        sel: 0,
        worn: {},
        target: null,
        use: null,
        flow: null,
        hands: [],
        keyNotes: [],
        partUses: [],
        placer: null,
        shelver: null,
        primary: false,
        primaryEdge: false,
        secondary: false,
        secondaryWas: false,
        spent: false,
        dropT: 0,
        pendingTap: null,
        progress: 0,
        progressKey: '',
        flashWhy: (w: string) => flashed.push(w),
      });
      return { pl, drankLog, said, flashed };
    };

    // Case A: 0.35 L coffee mug -> quick tap E (1 frame pressed, then released) commits ~0.12 L
    const mug = newItem(ND_MUG, { litres: 0.35 });
    const a = makePlayer(mug);
    a.pl.secondary = true;
    a.pl.secondaryWas = false;
    a.pl.act(1 / 60, false);
    expect(a.pl.use).not.toBeNull();
    // Release E immediately after tap
    a.pl.secondary = false;
    a.pl.secondaryWas = true;
    for (let i = 0; i < 240 && a.pl.use !== null; i++) {
      a.pl.act(1 / 60, false);
      a.pl.secondaryWas = false;
    }
    expect(a.pl.use).toBeNull();
    const totalA = a.drankLog.reduce((s, e) => s + e.litres, 0);
    expect(totalA).toBeCloseTo(0.12, 2);
    expect(mug.litres).toBeCloseTo(0.23, 2);

    // Case B: < 0.12 L vessel (0.05 L remaining) -> quick tap E drains cleanly to 0 without stalling
    const smallCup = newItem(ND_MUG, { litres: 0.05 });
    const b = makePlayer(smallCup);
    b.pl.secondary = true;
    b.pl.secondaryWas = false;
    b.pl.act(1 / 60, false);
    b.pl.secondary = false;
    b.pl.secondaryWas = true;
    for (let i = 0; i < 240 && b.pl.use !== null; i++) {
      b.pl.act(1 / 60, false);
      b.pl.secondaryWas = false;
    }
    expect(b.pl.use).toBeNull();
    expect(smallCup.litres).toBe(0);
    expect(b.drankLog.some((e) => e.finished === true)).toBe(true);

    // Case C: Coolant-contaminated vessel is safely rejected in both heldKeys() and act()
    const poisoned = initCraftedVessel(newItem(ND_BUCKET));
    poisoned.litres = 1.5;
    poisoned.state = { ...(poisoned.state ?? {}), liquid: 'water', coolantRatio: 0.4 };
    const c = makePlayer(poisoned);
    const keys = c.pl.heldKeys();
    expect(keys[0]).toMatchObject({ keys: ['E'], off: true, why: '含冷却液不可饮用' });
    c.pl.secondary = true;
    c.pl.secondaryWas = false;
    c.pl.act(1 / 60, false);
    expect(c.pl.use).toBeNull();
    expect(poisoned.litres).toBe(1.5);
    expect(c.drankLog).toHaveLength(0);
    expect(c.said).toContain('含冷却液，不可饮用');
  });
});

// ============================================================================
// Phase 3: Unified Responsive Loading Screen
// ============================================================================
describe('Round 5 · Phase 3: Responsive Loading Screen Scaling & Cleanup', () => {
  it('index.html, modcar.html, and ui.ts declare viewport --u scaling, zero #boot, and zero undefined --grain/--smoke on .mc-load', () => {
    const files = [
      { name: 'index.html', path: resolve(ROOT, 'index.html') },
      { name: 'modcar.html', path: resolve(ROOT, 'modcar.html') },
      { name: 'src/game/modcar/ui.ts', path: resolve(ROOT, 'src/game/modcar/ui.ts') },
    ];
    for (const f of files) {
      const src = readFileSync(f.path, 'utf8');
      expect(src, `${f.name} --u`).toContain('--u: clamp(0.7px, min(100vw / 1280, 100vh / 720), 3px)');
      expect(src, `${f.name} box width`).toContain('calc(620 * var(--u))');
      expect(src, `${f.name} bar height`).toContain('height: calc(3 * var(--u))');
      expect(src, `${f.name} zero #boot`).not.toMatch(/id=["']boot["']|#boot\b/);
    }
    // Specifically verify .mc-load / #mc-load rules never reference undefined var(--grain) or var(--smoke)
    const uiSrc = readFileSync(resolve(ROOT, 'src/game/modcar/ui.ts'), 'utf8');
    const mcLoadLine = uiSrc.split('\n').find((l) => l.trim().startsWith('.mc-load {')) ?? '';
    expect(mcLoadLine.length).toBeGreaterThan(0);
    expect(mcLoadLine).not.toContain('var(--grain)');
    expect(mcLoadLine).not.toContain('var(--smoke)');
    for (const html of ['index.html', 'modcar.html']) {
      const h = readFileSync(resolve(ROOT, html), 'utf8');
      expect(h, html).not.toContain('var(--grain)');
      expect(h, html).not.toContain('var(--smoke)');
    }
  });
});

// ============================================================================
// Phase 4: Grinder & Polisher Feel, Capsule SDF, Polish Visuals & Scoped Measure
// ============================================================================
describe('Round 5 · Phase 4: Grinder & Polisher', () => {
  it('grime.ts (STROKE_FRAGMENT) and coat.ts (STRIP_FRAGMENT) implement zero-length-safe uRound capsule SDF', () => {
    const grimeSrc = readFileSync(resolve(ROOT, 'src/game/modcar/grime.ts'), 'utf8');
    const coatSrc = readFileSync(resolve(ROOT, 'src/game/modcar/coat.ts'), 'utf8');
    for (const [label, src] of [
      ['grime.ts', grimeSrc],
      ['coat.ts', coatSrc],
    ] as const) {
      expect(src, `${label} uniform uRound`).toContain('uniform float uRound;');
      expect(src, `${label} uRound branch`).toContain('if (uRound > 0.5)');
      expect(src, `${label} zero-length guard on dir`).toContain('len > 1e-6 ? ab / len : vec3(0.0)');
      expect(src, `${label} zero-length guard on proj`).toContain('len > 1e-6 ? clamp(dot(d, dir), 0.0, len) : 0.0');
      expect(src, `${label} capsule dist`).toContain('length(d - dir * proj)');
      expect(src, `${label} smoothstep falloff`).toContain('1.0 - smoothstep(uHalf - soft, uHalf + soft, dist)');
    }
  });

  it('GRINDER constants use snappy 0.32 s spin-up and 0.28 m circular swath width, and loose.ts partLook reflects polish', () => {
    expect(GRINDER.upS).toBe(0.32);
    expect(GRINDER.width).toBe(0.28);
    expect(spinStep(0, true, 0.32)).toBeCloseTo(1, 5);
    expect(spinStep(0, true, 0.16)).toBeCloseTo(0.5, 5);

    const door = newInstance('door_stock', { cond: 0.35, dirt: 0.1, rust: 0.05 });
    const dull = partLook(door);
    expect(dull.sheen).toBe(0);
    expect(dull.wear ?? 0).toBeGreaterThan(0.5);

    door.polish = 0.85;
    const glossy = partLook(door);
    expect(glossy.sheen).toBeCloseTo(0.85, 5);
    expect(glossy.wear ?? 0).toBeCloseTo((dull.wear ?? 0) * 0.15, 4);
  });

  it('ModGame.stepGrime suppresses un-scoped 20 Hz full GPU measure while toolScrubHit is active (measures scoped single unit at ~4.5 Hz)', () => {
    const measureClean = vi.fn();
    const mask = { key: 'door-1', dirt: 0.5, crust: 0, rust: 0.5, wet: 0 };
    const cleaning = new Map([
      [
        'door-1',
        {
          v: null,
          loose: null,
          owner: 'l:door-1',
          key: 'door-1',
          label: '车门',
          kind: 0 as const,
          units: [{ unit: 0, dirt: 0.5, dirtWas: 100, rust: 0.5, rustWas: 100 }],
          measuredAt: 10.0,
          dirty: true,
          flash: 0,
          flashUnit: -1,
        },
      ],
    ]);

    const game = Object.create(ModGame.prototype) as unknown as Record<string, unknown> & {
      stepGrime(dt: number): void;
    };
    Object.assign(game, {
      grime: {
        get: (k: string) => (k === 'door-1' ? mask : undefined),
        grow: () => {},
        dry: () => {},
      },
      seated: null,
      grimeShowT: 0,
      showDownAt: 0,
      showK: 0,
      leftDown: false,
      time: 10.1, // 0.10 s since last measure: > 0.05 s (20 Hz threshold) but < 0.22 s (4.5 Hz threshold)
      player: {
        held: { kind: 'item', item: newItem('nd_grinder') },
        scrub: null,
        scrubAim: null,
        lookVehicle: null,
      },
      toolScrubHit: {
        key: 'door-1',
        v: null,
        loose: null,
        owner: 'l:door-1',
        inst: null,
        kind: 0,
        label: '车门',
        point: new THREE.Vector3(),
        normal: new THREE.Vector3(0, 1, 0),
        dist: 1,
        glass: false,
      },
      toolScrubActive: true,
      vehicles: [],
      loose: { list: [], setShowHere: () => {}, grimeParts: () => [] },
      cleaning,
      measureOnlyBuf: [-1],
      grimeOwnerOf: () => ({ key: 'door-1', look: { setGrimeFlash: () => {} } }),
      unitOfHit: () => 0,
      measureClean,
      stepCoats: () => {},
      heldThing: { aimSpray: () => {} },
      lookFlashes: [],
      garage: true,
      seamless: false,
      core: { origin: { x: 0, y: 0, z: 0 } },
      flakes: null,
      flakeTickT: 0,
      foley: null,
      warmedScrub: true,
      toolFoleyTimer: 0,
      toolFoleyKind: null,
      scrubLoop: '',
      scrubGain: 0,
      scrubStill: 1,
      readyScrub: () => {},
      stepScrubHud: () => {},
      stepGrimeHud: () => {},
    });

    // At +0.10 s while grinder is actively scrubbing: 20 Hz full un-scoped measure MUST be suppressed!
    game.stepGrime(1 / 60);
    expect(measureClean).not.toHaveBeenCalled();

    // At +0.25 s (> 0.22 s): scoped single-unit measure fires with [0]
    game.time = 10.25;
    game.stepGrime(1 / 60);
    expect(measureClean).toHaveBeenCalledTimes(1);
    expect(measureClean.mock.calls[0][4]).toEqual([0]);
  });
});

// ============================================================================
// Phase 5: 11-Crop Planting Visuals, Root Bounds, Rice Panicles & 3-Bed Guard
// ============================================================================
describe('Round 5 · Phase 5: 11-Crop Planting & 3-Bed Ripe Guard', () => {
  it('validates all 11 CROP_IDS: cabbage bears 1, fruit counts match bears, airy clumps bare/droop=0, root bounds, and Rice panicle heights', () => {
    expect(CROP_IDS).toHaveLength(11);
    expect(CROP_INFO.cabbage.bears).toBe(1);
    expect(CROP_INFO.rice.bears).toBe(3);

    const rootCrops = new Set(['potato', 'onion', 'garlic']);
    for (const id of CROP_IDS) {
      const planned = planCrop(id, 42);
      expect(planned.fruits.length, `${id} fruit count`).toBe(CROP_INFO[id].bears);
      expect(planned.plan.clumps.length, `${id} clumps`).toBeGreaterThan(0);
      for (const cl of planned.plan.clumps) {
        expect(cl.bare, `${id} clump bare`).toBe(true);
        expect(cl.droop, `${id} clump droop`).toBe(0);
      }
      if (rootCrops.has(id)) {
        for (const f of planned.fruits) {
          expect(Math.hypot(f.x, f.z), `${id} root radius`).toBeLessThanOrEqual(0.075);
          expect(f.y, `${id} root y`).toBeGreaterThanOrEqual(0.025);
        }
      }
      if (id === 'rice') {
        for (const f of planned.fruits) {
          expect(f.y, 'rice panicle height').toBeGreaterThanOrEqual(0.34);
        }
        const drawn = drawCrop('rice', 42);
        expect(drawn.bloomStyle.keepRipe).toBeFalsy();
      }
    }
  });

  it('3-bed planter with 1 ripe bed suppresses grabbable() across ALL 3 beds until harvested', () => {
    const garden = new NdGarden();
    const planterItem = newItem(ND_PLANTER);
    const planterLoose = makeLooseItem(planterItem);
    // Sow bed 1 (middle) and ripen it to Stage 4; leave beds 0 and 2 empty
    expect(sow(planterItem, 'cabbage', false, 1)).toBe(true);
    for (let t = 0; t < 2500 && stageOf(planterItem, 1) < 4; t += 20) {
      water(planterItem, 5, 1);
      potStep(planterItem, 20, 1, 1);
    }
    expect(stageOf(planterItem, 1)).toBe(4);
    expect(stageOf(planterItem, 0)).toBe(-1);
    expect(stageOf(planterItem, 2)).toBe(-1);

    const ctx = {
      loose: { rev: 1, list: [planterLoose], touch: () => {}, keepApart: () => {}, cabinLampOf: () => new THREE.Color(0, 0, 0) },
      player: {
        held: null,
        slots: [null, null],
        sel: 0,
        target: null,
        hands: [],
        walker: { x: 0, y: 0, z: 0 },
        eye: { x: 0, y: 1.5, z: 0 },
        dir: { x: 1, y: 0, z: 0 },
        receive: () => 0,
        takeLoose: () => true,
        flashWhy: () => {},
      },
      core: { origin: { x: 0, y: 0, z: 0 }, scene: new THREE.Scene() },
      env: { sky: { daylight: 1 }, state: { wind: 0 } },
      ui: { lang: 'zh', say: () => {}, items: { showDone: () => {} } },
      sound: () => {},
      onTimeSkip: [],
      systems: new Map(),
    } as never;

    garden.init(ctx);
    garden.step(0.05, ctx);

    const devices: GarageDevice[] = [];
    garden.near({ x: 0, z: 0 }, 3, devices);
    const beds = devices.filter((d) => /^nd-garden:[^:]+:b[012]$/.test(d.id));
    expect(beds).toHaveLength(3);
    // All 3 beds suppress pot/planter grabbable() while bed 1 has ripe cabbage!
    for (const b of beds) {
      expect(b.grabbable!(), `${b.id} must not be grabbable while ripe`).toBeNull();
    }

    // Harvest the single ripe cabbage on bed 1 -> all 3 beds become grabbable again!
    const bed1 = beds.find((b) => b.id.endsWith(':b1'))!;
    bed1.use();
    expect(stageOf(planterItem, 1)).toBe(-1);
    for (const b of beds) {
      expect(b.grabbable!(), `${b.id} grabbable after harvest`).not.toBeNull();
    }
  });
});

// ============================================================================
// Phase 6: Repair Kits & 3-Domain Mechanical Wear Architecture
// ============================================================================
describe('Round 5 · Phase 6: Repair Kits & 3-Domain Mechanical Wear', () => {
  it('enforces disjoint INSIDE_CATS ∩ MECHANICAL_CATS = ∅ and accurate isManuallyCleanable across all 13 mechanicals & exterior bodywork', () => {
    expect(MECHANICAL_CATS.size).toBe(13);
    for (const cat of MECHANICAL_CATS) {
      expect(INSIDE_CATS.has(cat), `${cat} must not be in INSIDE_CATS`).toBe(false);
      expect(isMechanicalPart(cat), `${cat} isMechanicalPart`).toBe(true);
      expect(isManuallyCleanable(cat), `${cat} must NOT be manually cleanable`).toBe(false);
    }
    expect(MECHANICAL_CATS.has('rim')).toBe(true);
    expect(isManuallyCleanable('rim_steel13')).toBe(false);
    expect(isManuallyCleanable('tire_road')).toBe(false);
    expect(isManuallyCleanable('eng_i4')).toBe(false);
    expect(isManuallyCleanable('rad_std')).toBe(false);

    // Every exterior bodywork / lighting / glass-bearing category IS manually cleanable
    for (const extCat of ['door', 'hood', 'trunk', 'bumperFront', 'bumperRear', 'mirror', 'headlight', 'taillight', 'roof', 'armor']) {
      expect(isManuallyCleanable(extCat), `${extCat} must be manually cleanable`).toBe(true);
    }
    // Every concrete part in PARTS obeys the 3-domain partition cleanly
    for (const p of PARTS) {
      const inCabin = INSIDE_CATS.has(p.cat);
      const isMech = MECHANICAL_CATS.has(p.cat);
      expect(inCabin && isMech, p.id).toBe(false);
      expect(isManuallyCleanable(p.id), p.id).toBe(!inCabin && !isMech);
    }
  });

  it('mechanicalWearVisual produces visible dirt/crust/rust for damaged radiator/engine/tire/battery and zero when pristine', () => {
    for (const cat of ['radiator', 'engine', 'tire', 'battery'] as const) {
      expect(mechanicalWearVisual(cat, 0)).toEqual({ dirt: 0, rust: 0, crust: 0, wear: 0 });
      const worn = mechanicalWearVisual(cat, 0.75);
      expect(worn.dirt, `${cat} dirt`).toBeGreaterThan(0.4);
      expect(worn.crust, `${cat} crust`).toBeGreaterThan(0.4);
      expect(worn.wear, `${cat} wear`).toBeCloseTo(0.75, 5);
      if (cat === 'tire') {
        expect(worn.rust, 'rubber tire has 0 rust').toBe(0);
      } else {
        expect(worn.rust, `${cat} rust`).toBeGreaterThan(0.2);
      }
    }
  });

  it('mendPart accepts engine/turbo/gearbox, rejects radiator (B8 non-repairable consumable)/door/rim, and refreshes visuals to spotless', () => {
    expect([...ENGINE_KIT_CATS].sort()).toEqual(['engine', 'gearbox', 'turbo']);

    for (const partId of ['eng_i4', 'turbo_small', 'gb_4']) {
      const inst = newInstance(partId, { cond: 0.25, dirt: 0.65, rust: 0.55, crust: 0.6 });
      inst.grime = true;
      inst.polish = 0;
      expect(mendPart(inst, 'engine', 0.5), partId).toBe(true);
      expect(inst.cond, partId).toBeCloseTo(0.75, 4);
      expect(inst.dirt, partId).toBe(0);
      expect(inst.rust, partId).toBe(0);
      expect(inst.crust, partId).toBe(0);
      expect(inst.polish, partId).toBe(1);
      expect(inst.grime, partId).toBe(false);
    }

    // Engine repair kit strictly rejects non-repairable radiators (B8), exterior bodywork, rims, tires & batteries
    for (const badId of ['rad_std', 'door_stock', 'rim_steel13', 'tire_road', 'bat_std']) {
      const inst = newInstance(badId, { cond: 0.25, dirt: 0.6, rust: 0.5 });
      expect(mendPart(inst, 'engine', 0.5), `${badId} rejected`).toBe(false);
      expect(inst.cond).toBeCloseTo(0.25, 4);
      expect(inst.dirt).toBeCloseTo(0.6, 4);
    }

    // Tire repair kit mends flat + tread + visual finish
    const tire = newInstance('tire_road', { cond: 0.2, tread: 0.2, dirt: 0.7, crust: 0.5 });
    tire.flat = true;
    tire.grime = true;
    expect(mendPart(tire, 'tire', 0.5)).toBe(true);
    expect(tire.flat).toBe(false);
    expect(tire.tread).toBeCloseTo(0.7, 4);
    expect(tire.cond).toBeCloseTo(0.7, 4);
    expect(tire.dirt).toBe(0);
    expect(tire.rust).toBe(0);
    expect(tire.crust).toBe(0);
    expect(tire.polish).toBe(1);
    expect(tire.grime).toBe(false);
  });

  it('carMerge encodes cleanable into color.a (0 vs 1) with zero extra vertex attributes, and CarLook.setCleanable(false) clamps uShowHere=0', () => {
    const frame = new THREE.Group();
    const makeBox = (matName: string) => {
      const m = new THREE.MeshStandardMaterial();
      m.name = matName;
      return new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), m);
    };
    const mechMesh = makeBox('steel');
    const bodyMesh = makeBox('paint');
    frame.add(mechMesh, bodyMesh);

    const merged = mergeCarParts(
      [
        { object: mechMesh, id: 1, cleanable: false },
        { object: bodyMesh, id: 2, cleanable: true },
      ],
      frame,
    );

    const steelMerged = merged.children.find((c) => c.name === 'merged:steel') as THREE.Mesh;
    const paintMerged = merged.children.find((c) => c.name === 'merged:paint') as THREE.Mesh;
    expect(steelMerged).toBeDefined();
    expect(paintMerged).toBeDefined();

    // Zero extra vertex attributes beyond standard KEEP set
    const allowed = new Set(['position', 'normal', 'uv', 'color', 'aPaint', 'aWear', 'aPartId']);
    for (const mesh of [steelMerged, paintMerged]) {
      for (const attr of Object.keys(mesh.geometry.attributes)) {
        expect(allowed.has(attr), `unexpected attribute ${attr}`).toBe(true);
      }
      const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      expect(col.itemSize).toBe(4);
    }

    // cleanable: false -> color.a === 0; cleanable: true -> color.a === 1
    const mechCol = steelMerged.geometry.getAttribute('color') as THREE.BufferAttribute;
    const bodyCol = paintMerged.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < mechCol.count; i++) expect(mechCol.getW(i)).toBe(0);
    for (let i = 0; i < bodyCol.count; i++) expect(bodyCol.getW(i)).toBe(1);

    // MergedCar.updatePart flips color.a dynamically without reallocating attributes
    const mc = new MergedCar(frame, [
      { id: 1, object: mechMesh, look: { paint: 0x888888, cleanable: false } },
      { id: 2, object: bodyMesh, look: { paint: 0xaa3322, cleanable: true } },
    ]);
    const mcSteel = mc.group.children.find((c) => c.name === 'merged:steel') as THREE.Mesh;
    expect((mcSteel.geometry.getAttribute('color') as THREE.BufferAttribute).getW(0)).toBe(0);
    mc.updatePart(1, { cleanable: true });
    expect((mcSteel.geometry.getAttribute('color') as THREE.BufferAttribute).getW(0)).toBe(1);
    mc.dispose();

    // CarLook.setCleanable(false) strictly clamps uShowHere = 0 even when setShowHere(true)
    const look = new CarLook({ paint: 0x9e2f22 });
    const mat = look.material('paint');
    look.setShowHere(true);
    expect(mat.uniforms.uShowHere.value).toBe(1);
    look.setCleanable(false);
    expect(mat.uniforms.uShowHere.value).toBe(0);
    look.setShowHere(true);
    expect(mat.uniforms.uShowHere.value).toBe(0);
    look.setCleanable(true);
    expect(mat.uniforms.uShowHere.value).toBe(1);
    look.dispose();

    // Sanity check stockBuild includes mechanical parts cleanly
    const b = stockBuild('sedan');
    fitPart(b, 'engine', newInstance('eng_i4', { cond: 0.3 }));
    expect(isMechanicalPart(b.parts.engine.part)).toBe(true);
  });
});

// ============================================================================
// Phase 5 Surgical Self-Healing: Red-Team Regression Guards
// ============================================================================
describe('Round 5 · Red-Team Regression Fixes', () => {
  it('clamps legacy Round 4 ripe cabbage saves (s.left = 3) cleanly in potOf() & pick() and uproots on index 0 without soft-lock', () => {
    // Case A: potOf() eagerly clamps legacy bitmask s.left = 3 -> 1
    const potA = newItem(ND_POT);
    potA.state = { pot: { crop: 'cabbage', grown: 1800, water: 0.45, left: 3 } };
    expect(potOf(potA).left).toBe(1);
    expect(fruitsLeft(potA)).toEqual([0]);
    expect(pick(potA, 0)).toBe('ing_cabbage');
    expect(potOf(potA).crop).toBeUndefined();
    expect(potOf(potA).water).toBeCloseTo(0.45, 4);
    expect(stageOf(potA)).toBe(-1);

    // Case B: calling pick() directly on an untouched legacy Round 4 save (s.left = 3) still clamps & uproots cleanly
    const potB = newItem(ND_POT);
    potB.state = { pot: { crop: 'cabbage', grown: 1800, water: 0.3, left: 3 } };
    expect(pick(potB, 1)).toBeNull();
    expect(pick(potB, 0)).toBe('ing_cabbage');
    expect(potOf(potB).crop).toBeUndefined();
    expect(potOf(potB).water).toBeCloseTo(0.3, 4);
  });

  it('opening TAB overlay (isUiOverlayOpen === true) immediately stops NdGrinder, hides preview ring & battery bar, and clears toolScrubState', () => {
    const grinder = new NdGrinder(GRINDER_CFG);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const grinderItem = newItem(ND_GRINDER, { state: { charge: 100 } });
    const held: NonNullable<Held> = { kind: 'item', item: grinderItem };
    const scrubStates: Array<{ hit: unknown; active: boolean; mode?: string }> = [];
    const pinCalls: Array<unknown> = [];
    let uiOverlayOpen = false;

    const hit = {
      key: 'door-1',
      v: null,
      loose: null,
      owner: 'l:door-1',
      inst: newInstance('door_stock', { dirt: 0.6, rust: 0.5 }),
      kind: 0 as const,
      label: '车门',
      point: new THREE.Vector3(0, 1, -1),
      normal: new THREE.Vector3(0, 0, 1),
      dist: 1.0,
      glass: false,
    };

    const ctx = {
      seated: null,
      menuOpen: false,
      isModalBlocked: () => false,
      isResting: () => false,
      isUiOverlayOpen: () => uiOverlayOpen,
      core: { origin: { x: 0, y: 0, z: 0 }, scene, camera },
      player: {
        held,
        slots: [held, null],
        sel: 0,
        hands: [] as unknown[],
        eye: { x: 0, y: 1, z: 0 },
        dir: { x: 0, y: 0, z: -1 },
        flashWhy: () => {},
      },
      loose: { rev: 1, list: [], touch: () => {} },
      heldThing: { model: null, pinFor: (spec: unknown) => pinCalls.push(spec) },
      grimeCast: () => hit,
      scrubStroke: () => {},
      scrubEnd: () => {},
      setToolScrubState: (h: unknown, active: boolean, mode?: string) => scrubStates.push({ hit: h, active, mode }),
      addToolFeedback: () => {},
      emitSparks: () => {},
      toolFoley: () => {},
      sound: () => {},
    } as never;

    grinder.init(ctx);
    expect(grinder.hands.press!(held, 'mouse')).toBe(true);
    // Step for 0.4 s so grinder spins up, engages surface, shows ring & battery bar, and reports active scrubState
    for (let i = 0; i < 24; i++) grinder.hands.step!(held, 1 / 60, false);

    const ringObj = scene.getObjectByName('nd-grinder:ring');
    const barObj = scene.getObjectByName('nd-grinder:batteryBar');
    expect(grinder.telemetry().on).toBe(true);
    expect(grinder.spin).toBeGreaterThan(0.5);
    expect(ringObj?.visible).toBe(true);
    expect(barObj?.visible).toBe(true);
    expect(scrubStates[scrubStates.length - 1]).toMatchObject({ hit, active: true, mode: 'grind' });

    // Open TAB overlay -> step() / guardActiveContext() immediately shuts down grinder, hides ring & bar, and clears toolScrubState!
    uiOverlayOpen = true;
    grinder.step(1 / 60, ctx);
    expect(grinder.telemetry().on).toBe(false);
    expect(grinder.spin).toBe(0);
    expect(ringObj?.visible).toBe(false);
    expect(barObj?.visible).toBe(false);
    expect(scrubStates[scrubStates.length - 1]).toEqual({ hit: null, active: false, mode: undefined });
    expect(pinCalls[pinCalls.length - 1]).toBeNull();
    // Pressing mouse while TAB overlay is open is rejected
    expect(grinder.hands.press!(held, 'mouse')).toBe(false);

    grinder.dispose();
  });

  it('NdKits cancels active repair hold & clears kitWork on seated, resting, TAB overlay, and dispose()', () => {
    const kits = new NdKits();
    const eng = newInstance('eng_i4', { cond: 0.35, dirt: 0.6, rust: 0.4 });
    const looseEng = {
      uid: 'loose-eng',
      item: null,
      part: eng,
      tool: null,
      x: 0,
      y: 0,
      z: -1,
      yaw: 0,
      vy: 0,
      resting: true,
      obj: new THREE.Group(),
      radius: 0.3,
      mid: 0.2,
      riding: null,
      device: false,
      shut: false,
    };
    const kitHeld: NonNullable<Held> = { kind: 'item', item: newItem('nd_engine_kit') };
    const kitWorkLog: Array<{ active: boolean; progress: number; kind?: string }> = [];
    const state = { seated: null as unknown, menuOpen: false, modal: false, resting: false, uiOverlay: false };

    const ctx = {
      get seated() {
        return state.seated;
      },
      get menuOpen() {
        return state.menuOpen;
      },
      isModalBlocked: () => state.modal,
      isResting: () => state.resting,
      isUiOverlayOpen: () => state.uiOverlay,
      core: { origin: { x: 0, y: 0, z: 0 } },
      vehicles: [],
      loose: { pick: () => ({ loose: looseEng, dist: 1.0 }), touch: () => {} },
      player: {
        held: kitHeld,
        slots: [kitHeld, null],
        sel: 0,
        hands: [] as unknown[],
        target: { kind: 'loose', loose: looseEng, dist: 1.0 },
        eye: { x: 0, y: 1.2, z: 0 },
        dir: { x: 0, y: 0, z: -1 },
        flashWhy: () => {},
      },
      ui: { say: () => {} },
      sound: () => {},
      setKitWork: (active: boolean, progress: number, kind?: string) => kitWorkLog.push({ active, progress, kind }),
    } as never;

    kits.init(ctx);

    const startHold = () => {
      state.seated = null;
      state.resting = false;
      state.uiOverlay = false;
      expect(kits.kits.press!(kitHeld, 'mouse')).toBe(true);
      kits.kits.step!(kitHeld, 0.2, false);
      expect(kits.kits.ring!(kitHeld)).toBeGreaterThan(0);
      expect(kitWorkLog[kitWorkLog.length - 1].active).toBe(true);
    };

    // 1. Entering a vehicle (seated !== null) cancels active hold via NdKits.step()
    startHold();
    state.seated = { id: 'sedan' };
    kits.step(1 / 60, ctx);
    expect(kits.kits.ring!(kitHeld)).toBe(-1);
    expect(kitWorkLog[kitWorkLog.length - 1]).toEqual({ active: false, progress: 0, kind: undefined });

    // 2. Lying down to rest (isResting === true) cancels active hold via NdKits.step()
    startHold();
    state.resting = true;
    kits.step(1 / 60, ctx);
    expect(kits.kits.ring!(kitHeld)).toBe(-1);
    expect(kitWorkLog[kitWorkLog.length - 1]).toEqual({ active: false, progress: 0, kind: undefined });

    // 3. Opening TAB overlay (isUiOverlayOpen === true) cancels active hold via NdKits.step()
    startHold();
    state.uiOverlay = true;
    kits.step(1 / 60, ctx);
    expect(kits.kits.ring!(kitHeld)).toBe(-1);
    expect(kitWorkLog[kitWorkLog.length - 1]).toEqual({ active: false, progress: 0, kind: undefined });

    // 4. dispose() cancels active hold cleanly
    startHold();
    kits.dispose();
    expect(kits.kits.ring!(kitHeld)).toBe(-1);
    expect(kitWorkLog[kitWorkLog.length - 1]).toEqual({ active: false, progress: 0, kind: undefined });
  });

  it('loose.ts MOVES regex stays synced with assets.ts RIGID for BEANS, and ModPlayer.stepUse cancels on slot switch', () => {
    const looseSrc = readFileSync(resolve(ROOT, 'src/game/modcar/loose.ts'), 'utf8');
    const m = looseSrc.match(/const MOVES = (\/[^/]+\/);/);
    expect(m).not.toBeNull();
    const movesRe = new RegExp(m![1].slice(1, -1));
    expect(movesRe.test('BEANS')).toBe(true);

    const mug = newItem(ND_MUG, { litres: 0.35 });
    const other = newItem('ing_apple');
    const pl = Object.create(ModPlayer.prototype) as unknown as Record<string, unknown> & {
      stepUse(dt: number): void;
      use: unknown;
      progress: number;
    };
    Object.assign(pl, {
      host: {
        ui: { lang: 'zh', say: () => {}, items: { showDone: () => {} } },
        sound: () => {},
        drank: () => {},
        body: newVitals(),
      },
      slots: [
        { kind: 'item', item: mug },
        { kind: 'item', item: other },
      ],
      sel: 1, // switched away from slot 0 mid-sip!
      secondary: false,
      progress: 0.4,
      use: { kind: 'drink', slot: 0, item: mug, t: 0.3, next: 0, drank: 0, sipGoal: 0.12 },
    });
    pl.stepUse(1 / 60);
    expect(pl.use).toBeNull();
    expect(pl.progress).toBe(0);
  });
});
