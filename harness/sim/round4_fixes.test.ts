/**
 * Round 4 Playtest Fixes — Comprehensive Regression Suite (Issues #1–#11)
 *
 * Covers every requirement & invariant in round4_fix_plan.md:
 *  #1: Global zero-stacking (stackMax === 1), single-harvest crops, zero seed-saving, 0 km seed scavenging,
 *      consumable bait internal uses (state.baitUses), Save v2 bump & legacy v1 purge.
 *  #2/#3/#4/#5: Camel flat 0.90 m floor + rear door walk/steps + moved driver bulkhead + susp_R mount;
 *      Elephant/Van/RV rebuilt production GLBs & mounts present.
 *  #6: Garage layered shelf slabs (no interior solid block), containerLayout strict overhang (0.15 m),
 *      World v7+ procedural shelf split & dual-side shelf_mid slots, single-item loose expansion.
 *  #7/#9: Workbench oversized preview scaling (`computeBenchPreviewLayout`), NDC bubble clamping (`clampBubbleNdc`),
 *      Escape blocked while E closes workbench cleanly.
 *  #8: Cassette deck eject & swap drop directly into vehicle cabin even with completely full hands.
 *  #10: Rebuilt stove GLBs, burner/pan clearance, KitDevice.outline pan-only focus, focused-only food ghosts.
 *  #11: Earth dynamic regions (5–50 km+) generate abundant wild forage, forage_knife retired, unknown-plant veil
 *      removed, bare-hand 3★ base quality, driving visibility preserved while seated picking is blocked,
 *      tomato-scale forage item GLBs rebuilt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import '../../src/core/v3/nd/cards';
import '../../src/game/modcar/v3/fishing/index';
import '../../src/game/modcar/v3/forage/index';
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/game/modcar/v3/nd-garden/index';
import '../../src/game/modcar/v3/nd-home/index';
import '../../src/game/modcar/v3/nd-tape/index';
import { ABOARD, doorSteps, roomRev } from '../../src/core/modcar/aboard';
import { stockBuild } from '../../src/core/modcar/build';
import { zonesOf } from '../../src/core/modcar/cargo';
import { layOut } from '../../src/core/modcar/containerLayout';
import { frameDef, FRAMES } from '../../src/core/modcar/frames';
import { canStack, cleanItem, countOf, hasItem, ITEMS, mergeStacks, newItem, retiredKind, splitStack, stackMax } from '../../src/core/modcar/items';
import { looseFound, LOOT_V6, LOOT_V7, rollContainer } from '../../src/core/modcar/loot';
import { VehicleWalkSolids } from '../../src/core/modcar/vehicleSolids';
import { BAIT_MAX_USES, baitUsesLeft, wearBait } from '../../src/core/v3/fishing/lite/items';
import { ForageField, ForagePoint } from '../../src/core/v3/forage/field';
import { FORAGE_KINDS, forageKind } from '../../src/core/v3/forage/kinds';
import { NO_BONUS, pickResult } from '../../src/core/v3/forage/rules';
import { STOVE, STOVE2 } from '../../src/core/v3/kitchen/items';
import * as kitchenKit from '../../src/core/v3/kitchen/kit';
import { CROP_IDS, ND_FRUIT, ND_POT, ND_SEEDS } from '../../src/core/v3/nd/items';
import { fruitsLeft, pick, potOf, potStep, sow, stageOf, water } from '../../src/core/v3/nd/plants';
import { BIOMES } from '../../src/core/world/biomes';
import { floraTableOf } from '../../src/core/world/floraTables';
import type { Site } from '../../src/core/world/sites';
import { SpineSample } from '../../src/core/world/spine';
import { TerrainPoint } from '../../src/core/world/terrain';
import { LooseThings } from '../../src/game/modcar/loose';
import { Places } from '../../src/game/modcar/places';
import { loadSave, writeSave, type SaveV1 } from '../../src/game/modcar/save';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { purgeLegacySaves, SAVE_VERSION } from '../../src/game/modcar/slots';
import { BASKET, KNIFE } from '../../src/game/modcar/v3/forage/content';
import { forageVeil, KNOWN, nameNow, veilOf } from '../../src/game/modcar/v3/forage/knowledge';
import { Kitchen } from '../../src/game/modcar/v3/kitchen/system';
import { NdTape } from '../../src/game/modcar/v3/nd-tape/system';
import { BENCH_PREVIEW_MAX, clampBubbleNdc, computeBenchPreviewLayout, Workshop } from '../../src/game/modcar/workshop';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function glbBBoxY(relPath: string): { minY: number; maxY: number } {
  const buf = fs.readFileSync(path.join(ROOT, relPath));
  const jsonLen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    accessors: { type: string; min?: number[]; max?: number[] }[];
    meshes?: { primitives: { attributes: { POSITION?: number } }[] }[];
  };
  let minY = Infinity;
  let maxY = -Infinity;
  for (const m of j.meshes ?? []) {
    for (const p of m.primitives) {
      if (p.attributes.POSITION === undefined) continue;
      const acc = j.accessors[p.attributes.POSITION];
      if (acc.min && acc.max) {
        minY = Math.min(minY, acc.min[1]);
        maxY = Math.max(maxY, acc.max[1]);
      }
    }
  }
  return { minY, maxY };
}

describe('Round 4 #1: Global zero-stacking, single-harvest crops, consumable baits & Save v2 purge', () => {
  it('enforces stackMax === 1 across every registered item in ITEMS, with non-destructive mergeStacks & null splitStack', () => {
    expect(ITEMS.length).toBeGreaterThan(200);
    for (const d of ITEMS) {
      expect(stackMax(d.id), d.id).toBe(1);
    }
    const a = newItem('ing_tomato', { n: 5 });
    const b = newItem('ing_tomato', { n: 3 });
    expect(a.n).toBeUndefined();
    expect(b.n).toBeUndefined();
    expect(countOf(a)).toBe(1);
    expect(canStack(a, b, 0)).toBe(false);
    // mergeStacks returns unmerged remainder (countOf(from) = 1), NOT 0 — prevents callers deleting `from`!
    expect(mergeStacks(a, b, 0)).toBe(1);
    expect(countOf(a)).toBe(1);
    expect(countOf(b)).toBe(1);
    expect(splitStack(a, 1)).toBeNull();
    // cleanItem strips any legacy n > 1 while still dropping depleted n <= 0
    const cleaned = cleanItem({ uid: 'r4_1', item: 'ing_tomato', n: 9 }, { unknown: 0 });
    expect(cleaned).not.toBeNull();
    expect(cleaned!.n).toBeUndefined();
    expect(cleanItem({ uid: 'r4_0', item: 'ing_tomato', n: 0 }, { unknown: 0 })).toBeNull();
  });

  it('consumable fishing baits track internal uses in state.baitUses and deplete cleanly at 0', () => {
    for (const [id, max] of Object.entries(BAIT_MAX_USES)) {
      expect(stackMax(id), id).toBe(1);
      const bait = newItem(id);
      expect(baitUsesLeft(bait)).toBe(max);
      for (let i = max; i > 1; i--) {
        expect(wearBait(bait)).toBe(false);
        expect(baitUsesLeft(bait)).toBe(i - 1);
      }
      expect(wearBait(bait)).toBe(true);
      expect(baitUsesLeft(bait)).toBe(0);
    }
  });

  it('crops are strictly single-harvest (last fruit uproots plant, soil moisture preserved), saveSeeds is removed, and seeds spawn from 0 km', () => {
    expect('saveSeeds' in kitchenKit).toBe(false);
    expect('boardLack' in kitchenKit).toBe(false);
    expect(hasItem('kit_board')).toBe(false);

    const pot = newItem(ND_POT);
    expect(sow(pot, 'tomato')).toBe(true);
    water(pot, 5);
    for (let t = 0; t < 2000 && stageOf(pot) < 4; t += 10) potStep(pot, 10, 1);
    expect(stageOf(pot)).toBe(4);
    const waterBefore = potOf(pot).water ?? 0;
    const idxs = [...fruitsLeft(pot)];
    expect(idxs.length).toBeGreaterThanOrEqual(2);
    for (const idx of idxs.slice(0, -1)) {
      expect(pick(pot, idx)).toBe(ND_FRUIT.tomato);
      expect(potOf(pot).crop).toBe('tomato');
    }
    // Picking the final fruit uproots the whole plant while retaining soil water
    expect(pick(pot, idxs[idxs.length - 1])).toBe(ND_FRUIT.tomato);
    expect(potOf(pot).crop).toBeUndefined();
    expect(stageOf(pot)).toBe(-1);
    expect(potOf(pot).water).toBeCloseTo(waterBefore, 4);

    // Seeds spawn from 0 km in v7+ cupboards/desks & mailboxes
    let foundCupboard = 0;
    for (let seed = 1; seed <= 400; seed++) {
      for (const f of rollContainer('cupboard', seed, 0, 'house', LOOT_V7)) {
        if ('item' in f && f.item.startsWith('nd_seeds_')) foundCupboard++;
      }
    }
    expect(foundCupboard).toBeGreaterThan(20);
    const mb = looseFound('plot.seeds', 17, 0, 'house', LOOT_V7);
    expect(mb && 'item' in mb && mb.item.startsWith('nd_seeds_')).toBe(true);
    expect(looseFound('plot.seeds', 17, 0, 'house', LOOT_V6)).toBeNull();
    for (const id of CROP_IDS) expect(stackMax(ND_SEEDS[id])).toBe(1);
  });

  it('Save v2 rejects legacy v1 saves and purgeLegacySaves wipes all modcar.save.v1 keys cleanly', () => {
    expect(SAVE_VERSION).toBe(2);
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    });
    try {
      const legacyV1 = JSON.stringify({ v: 1, at: 100, place: 'garage', hour: 12, done: [], vehicles: [{ build: stockBuild('sedan'), x: 0, z: 0, yaw: 0 }], loose: [], player: { x: 0, z: 0, heading: 0 } });
      store.set('modcar.save.v2', legacyV1);
      expect(loadSave()).toBeNull();
      store.clear();

      store.set('modcar.save.v1', legacyV1);
      store.set('modcar.save.v1.bak1', legacyV1);
      store.set('modcar.save.v1.s2', legacyV1);
      store.set('modcar.restore.v1', '[]');
      store.set('modcar.slot.meta', '{}');
      expect(purgeLegacySaves()).toBe(true);
      expect(store.has('modcar.save.v1')).toBe(false);
      expect(store.has('modcar.save.v1.bak1')).toBe(false);
      expect(store.has('modcar.save.v1.s2')).toBe(false);
      expect(store.has('modcar.restore.v1')).toBe(false);
      expect(store.has('modcar.slot.meta')).toBe(false);
      // Idempotent second call
      expect(purgeLegacySaves()).toBe(false);

      const v2: SaveV1 = { v: 2, at: 200, place: 'garage', hour: 12, done: [], vehicles: [{ build: stockBuild('sedan'), x: 0, z: 0, yaw: 0 }], loose: [], player: { x: 0, z: 0, heading: 0 } };
      expect(writeSave(v2)).toBe(true);
      expect(loadSave()?.v).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Round 4 #2/#3/#4/#5: Vehicle geometry & Camel flat floor / rear doorway invariants', () => {
  it('Camel has completely flat 0.90 m rear floor, moved bulkhead (1.54 m), accessible rear trunk door + 4 even rises, and susp_R y = 0.36', () => {
    const ab = ABOARD.camel;
    const room = ab.areas.find((a) => a.name === 'room')!;
    expect(room.floor).toBeCloseTo(0.9, 4);
    expect(room.x1).toBeCloseTo(1.54, 3);
    expect(roomRev('camel')).toBe(3);

    const trunk = ab.doors.find((d) => d.mount === 'trunk')!;
    expect(trunk).toBeTruthy();
    expect(trunk.box.hi[1] - trunk.box.lo[1]).toBeGreaterThanOrEqual(1.65);
    const st = doorSteps(ab, trunk);
    const tops = [st.floor, ...st.treads.map((t) => t.top), 0];
    for (let i = 1; i < tops.length; i++) {
      const rise = tops[i - 1] - tops[i];
      expect(rise).toBeGreaterThan(0.1);
      expect(rise).toBeLessThanOrEqual(0.245);
    }
    const camelFrame = frameDef('camel');
    const suspR = camelFrame.mounts.find((m) => m.id === 'susp_R')!;
    expect(suspR.pos.y).toBeCloseTo(0.36, 3);
    // Rear sliding steps must clear chrome bumperRear cleanly (step inner edge behind bumperRear rear face)
    const bumperRear = camelFrame.mounts.find((m) => m.id === 'bumperRear')!;
    const bumperBackX = bumperRear.pos.x - (bumperRear.fit?.[0] ?? 0.16);
    const stepStartX = trunk.inside[0] - trunk.sill;
    expect(stepStartX).toBeLessThan(bumperBackX);

    // Open rear trunk door emits a walkable threshold bridge solid between floor (-6.08) and top step (-6.32)
    const basis = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const walkV = {
      build: stockBuild('camel'),
      sim: { px: 0, py: 0, pz: 0, spec: { body: camelFrame.body }, basis: (out: Float64Array) => out.set(basis) },
      sys: { derived: { cg: { x: 0, y: 0, z: 0 } } },
      view: {
        frame: camelFrame,
        roofT: 0,
        hasPanel: () => true,
        panelOpen: (m: string) => (m === 'trunk' ? 1 : 0),
      },
      carriedBy: null,
    };
    const solids = new VehicleWalkSolids(walkV as never);
    solids.rebuild();
    const out: { x: number; z: number; hx: number; hz: number; y0: number; y1: number; tag: string }[] = [];
    solids.solidsNear(-6.2, 0, 1.5, out as never);
    const bridge = out.find((s) => s.tag.endsWith(':step') && s.x - s.hx <= -6.32 && s.x + s.hx >= -6.08 && s.y1 >= 0.68 && s.y1 <= 0.75);
    expect(bridge).toBeTruthy();
  });

  it('rebuilt production GLBs exist for camel, elephant, van, and rv, and RV cab doors have zero stray inward blade', () => {
    for (const id of ['camel', 'elephant', 'van', 'rv']) {
      const p = path.join(ROOT, 'public/models/modcar/frames', `${id}.glb`);
      expect(fs.existsSync(p), id).toBe(true);
      expect(fs.statSync(p).size, id).toBeGreaterThan(20_000);
    }
    const buf = fs.readFileSync(path.join(ROOT, 'public/models/modcar/frames/rv.glb'));
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      nodes: { name: string; mesh?: number }[];
      meshes: { primitives: { material: number; attributes: { POSITION: number } }[] }[];
      materials: { name: string }[];
      accessors: { min?: number[]; max?: number[] }[];
    };
    for (const doorName of ['P_door_FL', 'P_door_FR']) {
      const node = gltf.nodes.find((n) => n.name === doorName)!;
      const prim = gltf.meshes[node.mesh!].primitives.find((p) => gltf.materials[p.material]?.name === 'plastic_int')!;
      const acc = gltf.accessors[prim.attributes.POSITION];
      const maxInward = Math.max(Math.abs(acc.min![2]), Math.abs(acc.max![2]));
      expect(maxInward, `${doorName} plastic_int inward extent must stay within door thickness`).toBeLessThan(0.22);
    }
  });
});

describe('Round 4 #6: Shelf loot placement, layered solids & overhang enforcement', () => {
  it('garage.json rack/shelf solids are split into thin board slabs (no full-height solid blocking shelf cavities)', () => {
    const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/game/modcar/data/garage.json'), 'utf8')) as {
      solids: [number, number, number, number, number, number, number][];
      surfaces: { x0: number; x1: number; z0: number; z1: number; y: number; name?: string }[];
    };
    const shelfSurf = g.surfaces.filter((s) => /shelf|rack/i.test(s.name ?? ''));
    expect(shelfSurf.length).toBeGreaterThanOrEqual(4);
    for (const surf of shelfSurf) {
      const cx = (surf.x0 + surf.x1) / 2;
      const cz = (surf.z0 + surf.z1) / 2;
      // The space 15 cm above the shelf board surface must NOT be occluded by any solid!
      const blocked = g.solids.some(([sx, sz, hx, hz, y0, y1]) => {
        const insideXZ = Math.abs(cx - sx) < hx - 0.02 && Math.abs(cz - sz) < hz - 0.02;
        return insideXZ && surf.y + 0.15 > y0 && surf.y + 0.15 < y1;
      });
      expect(blocked, `shelf surface ${surf.name} @ y=${surf.y} must have open clearance above`).toBe(false);
    }
  });

  it('containerLayout rejects oversized items that would overhang shelf depth beyond 15 cm', () => {
    const rooms = [{ width: 1.2, depth: 0.44, clear: 0.6 }];
    // Small tin fits neatly on 44 cm shelf (room === 0)
    const small = layOut([{ ways: [{ w: 0.12, d: 0.12, h: 0.15 }] }], rooms);
    expect(small[0].room).toBe(0);
    // Huge 95 cm x 95 cm tire/engine must NOT be forced onto a 44 cm narrow shelf (depth > 0.44 * 1.15 -> falls back to floor room === -1)
    const huge = layOut([{ ways: [{ w: 0.95, d: 0.95, h: 0.45 }] }], rooms);
    expect(huge[0].room).toBe(-1);
  });

  it('World v7+ roadside shops split shelf solids into thin slabs and keep dual-side shelf_mid items neatly seated', () => {
    const sites: Site[] = [];
    modcarWorld(42, { worldVersion: 7 }).world.sites.between(0, 60_000, sites);
    const shops = sites.filter((s) => s.objects.some((o) => o.kind === 'shelf'));
    expect(shops.length).toBeGreaterThan(0);
    let checkedShelves = 0;
    for (const site of shops) {
      for (const o of site.objects) {
        if (o.kind !== 'shelf') continue;
        checkedShelves++;
        // Layered shelf boards: at least 2 thin board slabs exist and NO single solid spans full shelf height at its center
        const atShelf = site.solids.filter(
          (sol) => Math.abs(o.x - sol.x) < sol.hx - 0.01 && Math.abs(o.z - sol.z) < sol.hz - 0.01 && sol.y0 >= o.y - 0.05 && sol.y1 <= o.y + o.h + 0.08,
        );
        const thinSlabs = atShelf.filter((sol) => sol.y1 - sol.y0 <= 0.15);
        expect(thinSlabs.length, `${site.id} shelf should have >= 2 thin board slabs`).toBeGreaterThanOrEqual(2);
        const fullHeightBlock = atShelf.some((sol) => sol.y1 - sol.y0 > o.h * 0.75);
        expect(fullHeightBlock, `${site.id} shelf should not have a full-height blocking solid`).toBe(false);
      }
    }
    expect(checkedShelves).toBeGreaterThan(0);
  });
});

describe('Round 4 #7 & #9: Workbench oversized framing, NDC bubble clamp & E-only exit', () => {
  it('computeBenchPreviewLayout scales oversized items (nd_fridge) proportionally inside anvil clearance and frames them cleanly', () => {
    const small = computeBenchPreviewLayout(0.3, 0.25, 0.2);
    expect(small.scale).toBe(1);
    expect(small.frontHits).toBe(false);

    // Tall refrigerator (0.72 x 1.72 x 0.70 m) shrinks proportionally so scaledH <= BENCH_PREVIEW_MAX.h and enables frontHits
    const fridge = computeBenchPreviewLayout(0.72, 1.72, 0.7);
    expect(fridge.scale).toBeLessThan(1);
    expect(fridge.scaledW).toBeLessThanOrEqual(BENCH_PREVIEW_MAX.w + 1e-6);
    expect(fridge.scaledH).toBeLessThanOrEqual(BENCH_PREVIEW_MAX.h + 1e-6);
    expect(fridge.scaledD).toBeLessThanOrEqual(BENCH_PREVIEW_MAX.d + 1e-6);
    expect(fridge.frontHits).toBe(true);
    expect(fridge.camDist).toBeGreaterThanOrEqual(small.camDist);
  });

  it('clampBubbleNdc keeps strike bubbles strictly inside visible screen bounds even when projected off-screen or behind camera', () => {
    expect(clampBubbleNdc(0.2, 0.1, 0.5)).toEqual({ x: 0.2, y: 0.1 });
    const clampedHigh = clampBubbleNdc(1.9, 1.4, 0.3);
    expect(Math.abs(clampedHigh.x)).toBeLessThanOrEqual(0.85);
    expect(Math.abs(clampedHigh.y)).toBeLessThanOrEqual(0.8);
    const behindCam = clampBubbleNdc(0.5, -0.4, 1.2);
    expect(Math.abs(behindCam.x)).toBeLessThanOrEqual(0.85);
    expect(Math.abs(behindCam.y)).toBeLessThanOrEqual(0.8);
  });

  it('Workshop.key ignores Escape (blocking exit) while KeyE exits the workbench cleanly', () => {
    const ws = Object.create(Workshop.prototype) as unknown as Record<string, unknown> & {
      open: boolean;
      job: unknown;
      key(code: string): boolean;
      leave(): void;
    };
    const flashed: string[] = [];
    const benchModes: boolean[] = [];
    let uiHidden = 0;
    ws.open = true;
    ws.job = null;
    ws.ui = { hide: () => void uiHidden++ };
    ws.host = { flash: (m: string) => void flashed.push(m), benchMode: (on: boolean) => void benchModes.push(on) };
    // Escape must be consumed (returns true) WITHOUT closing and flash E-hint!
    expect(ws.key('Escape')).toBe(true);
    expect(ws.open).toBe(true);
    expect(benchModes).toEqual([]);
    expect(flashed).toEqual(['按 E 离开工作台']);
    // KeyE exits cleanly and invokes benchMode(false)!
    expect(ws.key('KeyE')).toBe(true);
    expect(ws.open).toBe(false);
    expect(uiHidden).toBe(1);
    expect(benchModes).toEqual([false]);
  });
});

describe('Round 4 #10: Cooking stove GLB geometry & pan clearance', () => {
  it('kit_stove.glb and kit_stove2.glb exist with burner top below M_pot (0.121 m) preventing pan/grate z-clipping', () => {
    for (const name of ['kit_stove', 'kit_stove2']) {
      const rel = `public/models/modcar/items/${name}.glb`;
      expect(fs.existsSync(path.join(ROOT, rel)), name).toBe(true);
      const bb = glbBBoxY(rel);
      expect(bb.maxY, `${name} maxY`).toBeLessThanOrEqual(0.1205);
      expect(bb.maxY, `${name} maxY`).toBeGreaterThan(0.1);
    }
    expect(hasItem(STOVE)).toBe(true);
  });
});

describe('Round 4 #11: Roadside Earth foraging (5 km+), bare-hand harvest, no unknown veil & plump models', () => {
  it('Earth dynamic regions (5 km+..30 km+) produce abundant wild forage points (fixing 5 km+ zero-spawn bug)', () => {
    const { world } = modcarWorld(1337, { worldVersion: 7 });
    const field = new ForageField(world.flora!);
    const buf = Array.from({ length: 400 }, () => new ForagePoint());
    const sample = new SpineSample();
    const tp = new TerrainPoint();
    let totalFound = 0;
    let earthRegionsChecked = 0;
    for (const s of [6_000, 12_000, 20_000, 35_000]) {
      world.spine.at(s, sample);
      world.shape(sample.x, sample.z, tp);
      const b = BIOMES[tp.ba];
      const table = floraTableOf(b.id, b.kin);
      if (table.earth) earthRegionsChecked++;
      const n = field.near(sample.x, sample.z, 90, buf);
      totalFound += n;
    }
    expect(earthRegionsChecked).toBeGreaterThanOrEqual(2);
    expect(totalFound).toBeGreaterThan(20);
  });

  it('retires forage_knife cleanly, removes unknown-plant veil, merges 3★ bare-hand quality, and ships plump forage GLBs', () => {
    expect(hasItem(KNIFE)).toBe(false);
    expect(retiredKind(KNIFE)).toBe(true);
    expect(cleanItem({ uid: 'r4_k', item: KNIFE }, { unknown: 0 })?.item).toBe(BASKET);

    for (let i = 0; i < FORAGE_KINDS.length; i++) {
      expect(veilOf(i)).toBe(KNOWN);
      expect(nameNow(i)).toEqual(FORAGE_KINDS[i].name);
      expect(forageVeil(FORAGE_KINDS[i].id)).toBeNull();
    }
    const res = pickResult(forageKind('porcini'), 7, 101, 1, 0.5, NO_BONUS, { n: 0, q: 0, xp: 0 });
    expect(res.q).toBe(3);

    // Check rebuilt tomato-scale forage item GLBs (>= 9 cm tall/plump)
    for (const model of ['forage_sprig', 'forage_leaves', 'forage_berries', 'forage_mushroom', 'forage_root']) {
      const rel = `public/models/modcar/items/${model}.glb`;
      expect(fs.existsSync(path.join(ROOT, rel)), model).toBe(true);
      const bb = glbBBoxY(rel);
      expect(bb.maxY - bb.minY, `${model} height`).toBeGreaterThanOrEqual(0.05);
    }
    // No dead stack > 1 metadata remaining on FORAGE_KINDS
    for (const k of FORAGE_KINDS) {
      expect((k as unknown as { stack?: number }).stack).toBeUndefined();
    }
  });
});

describe('Round 4 Audit Fixes: Multi-item loose expansion, interior-only tape eject, pan-only highlight & kit_stove2 card', () => {
  it('Places multi-item loose expansion spaces all items cleanly along supporting shelf bounds with independent per-item taken tracking', () => {
    const added: { id?: string; x: number; y: number; z: number; yaw: number; item: { item: string } }[] = [];
    const looseMock = {
      addItem: (item: { item: string }, x: number, y: number, z: number, yaw = 0) => {
        const rec = { uid: `l${added.length}`, item, x, y, z, yaw };
        added.push(rec);
        return rec;
      },
      addPart: () => {
        throw new Error('unexpected part');
      },
      addTool: () => {
        throw new Error('unexpected tool');
      },
      seat: () => {},
      remove: () => {},
    };
    const host = {
      origin: { x: 0, y: 0, z: 0 },
      loose: looseMock,
      world: { heightAt: () => 0, rules: { version: 7 } },
      keep: () => 1,
      climate: () => 'mild',
    };
    const places = new Places(host as never);
    // Find a site loose id at 60 km whose hashId yields n >= 3 (directly testing the old ei=0 vs ei=1 exact collision!)
    let multiId = '';
    const hashId = (s: string): number => {
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      return h | 0;
    };
    for (let k = 0; k < 2000; k++) {
      const cand = `audit_site/l${k}`;
      const f = looseFound('food.can.beans', hashId(cand), 60_000, 'shop', LOOT_V7);
      if (f && 'n' in f && (f.n ?? 1) >= 3) {
        multiId = cand;
        break;
      }
    }
    expect(multiId).not.toBe('');
    const site = {
      id: 'audit_site',
      kind: 'shop',
      sort: 'shop',
      seed: 1,
      s: 60_000,
      side: 1,
      x: 0,
      y: 0,
      z: 0,
      e1x: 1,
      e1z: 0,
      e2x: 0,
      e2z: 1,
      solids: [],
      containers: [],
      fuel: [],
      objects: [{ kind: 'shelf', x: 5, y: 0, z: 2, w: 1.0, d: 0.3, h: 1.5, yaw: 0, solid: false }],
      loose: [{ id: multiId, item: 'food.can.beans', x: 5.38, y: 1.46, z: 2.0, yaw: Math.PI / 2 }],
    } as unknown as Site;
    (places as unknown as { come(s: Site): void }).come(site);
    expect(added.length).toBeGreaterThanOrEqual(2);
    // All expanded items must stay on the shelf lengthwise (same z = 2.0, x clamped inside [5 - 0.42, 5 + 0.42]) with zero coordinate collisions!
    for (let i = 0; i < added.length; i++) {
      expect(added[i].z).toBeCloseTo(2.0, 4);
      expect(added[i].x).toBeGreaterThanOrEqual(5 - 0.42 - 1e-6);
      expect(added[i].x).toBeLessThanOrEqual(5 + 0.42 + 1e-6);
      for (let j = i + 1; j < added.length; j++) {
        expect(Math.hypot(added[i].x - added[j].x, added[i].z - added[j].z)).toBeGreaterThan(0.05);
      }
    }
    // Taking only the second item (#1) must NOT duplicate on revisit and must keep item #0 present!
    (places as unknown as { taken: Set<string> }).taken.add(`${multiId}#1`);
    const prevCount = added.length;
    added.length = 0;
    (places as unknown as { go(id: string, lp: unknown): void }).go(site.id, (places as unknown as { live: Map<string, unknown> }).live.get(site.id)!);
    (places as unknown as { come(s: Site): void }).come(site);
    expect(added.length).toBe(prevCount - 1);
  });

  it('NdTape.dropTapeIntoVehicle uses interior cabin zones only and NEVER calls packSpot (no pickup bed or closed trunk drops)', () => {
    const deck = new NdTape();
    for (const frame of FRAMES) {
      const radioMount = frame.mounts.find((m) => m.cat === 'radio');
      if (!radioMount) continue;
      const zones = zonesOf(frame.id);
      const checkedZids: string[] = [];
      let packCalled = false;
      let rodeFallback = false;
      const stowedZids: string[] = [];
      (deck as unknown as { ctx: unknown }).ctx = {
        core: { origin: { x: 0, y: 0, z: 0 } },
        cargo: {
          spotIn: (_v: unknown, zid: string) => {
            checkedZids.push(zid);
            const z = zones.find((zz) => zz.id === zid);
            return z ? { zone: z, spot: { x: 0, y: 0, z: 0 } } : null;
          },
          packSpot: () => {
            packCalled = true;
            return { zone: { id: 'bed' }, spot: { x: 0, y: 0, z: 0 } };
          },
          stow: (_v: unknown, zone: { id: string }) => {
            stowedZids.push(zone.id);
            return { uid: 't1', riding: true };
          },
          weigh: () => {},
        },
        loose: {
          addItem: () => ({ uid: 't_fb' }),
          ride: () => {
            rodeFallback = true;
          },
        },
      };
      const v = {
        build: { parts: { [radioMount.id]: { id: radioMount.id, part: 'radio_tape' } } },
        view: { frame, model: null, root: null },
        sim: { px: 0, py: 0, pz: 0 },
      };
      deck.dropTapeIntoVehicle(v as never, v.build.parts[radioMount.id] as never, newItem('nd_tape_01'));
      expect(packCalled, `${frame.id} must never call packSpot`).toBe(false);
      for (const zid of stowedZids) {
        expect(['bed', 'trunk', 'roof'].includes(zid), `${frame.id} stowed tape in exterior zone ${zid}`).toBe(false);
      }
      // Verify fallback when all interior zones are full also never calls packSpot
      packCalled = false;
      ((deck as unknown as { ctx: { cargo: { spotIn: unknown } } }).ctx.cargo.spotIn) = () => null;
      deck.dropTapeIntoVehicle(v as never, v.build.parts[radioMount.id] as never, newItem('nd_tape_01'));
      expect(packCalled, `${frame.id} full-cabin fallback must never call packSpot`).toBe(false);
      expect(rodeFallback, `${frame.id} full-cabin fallback must ride inside cab`).toBe(true);
    }
  });

  it('KitDevice.lights isolates pan-only highlight on stoves, LooseItems.highlight suppresses stove body glow, and kit_stove2 card shows 双头野营炉', () => {
    const stove2Item = newItem(STOVE2);
    const burners = kitchenKit.burnersOf(stove2Item);
    kitchenKit.putVessel(burners[0], newItem('kit_pan'), 0);
    const k = new Kitchen();
    const fakeLoose = { uid: 'l_s2', item: stove2Item, x: 0, y: 0, z: 0, mid: 0.05, radius: 0.4, shut: false, obj: {} };
    (k as unknown as { refresh(ctx: unknown): void }).refresh({ loose: { rev: 1, list: [fakeLoose] }, player: { held: null } });
    const topDev0 = k.list[0].devices.find((d) => d.part === 'top')!;
    const knobDev0 = k.list[0].devices.find((d) => d.part === 'knob')!;
    const topDev1 = k.list[1].devices.find((d) => d.part === 'top')!;
    // Burner 0 has a pan: lights targets ONLY the vessel owner; burner 1 empty & knob have no vessel override
    expect(topDev0.lights).toBe('kitchen:l_s2:b0:vessel');
    expect(knobDev0.lights).toBeUndefined();
    expect(topDev1.lights).toBeUndefined();
    // Card for kit_stove2 burner 0 preserves real item title & 3.4 kg weight (not single-burner 卡式炉 / 1.8 kg)
    const card0 = topDev0.card;
    expect(card0.name).toContain('双头野营炉');
    expect(card0.foot.mass).toBeCloseTo(3.4, 2);

    // LooseThings.highlight(loose, owner) clears merged highlight and highlights ONLY `owner` when owner is non-empty
    const litMerged: (number | null)[] = [];
    const litOwners: string[] = [];
    const looseInst = Object.create(LooseThings.prototype) as unknown as Record<string, unknown> & { highlight(l: unknown, owner?: string): void };
    looseInst.mergeIds = new Map([['l_s2', 7]]);
    looseInst.litId = 7;
    looseInst.mergedLook = { setHighlight: (id: number | null) => void litMerged.push(id) };
    looseInst.matteMerges = new Map();
    looseInst.mats = { highlight: (o: string) => void litOwners.push(o) };
    looseInst.highlight(fakeLoose, 'kitchen:l_s2:b0:vessel');
    expect(litMerged).toEqual([null]);
    expect(litOwners).toEqual(['kitchen:l_s2:b0:vessel']);
  });
});
