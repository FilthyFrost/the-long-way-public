import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { newInstance, stockBuild } from '../../src/core/modcar/build';
import { derive } from '../../src/core/modcar/derive';
import { FRAMES } from '../../src/core/modcar/frames';
import { newItem } from '../../src/core/modcar/items';
import { PARTS } from '../../src/core/modcar/parts';
import { RECIPES } from '../../src/core/modcar/crafting';
import { recordVolOf, stateWords, stepRecordVol } from '../../src/core/v3/appliances/appliances';
import { VINYLS } from '../../src/core/v3/nd/vinyls';
import { mergeRigid } from '../../src/game/modcar/assets';
import { DEFAULT_ASSISTS } from '../../src/game/modcar/assists';
import { craftCategoryOf } from '../../src/game/modcar/craftUi';
import { partCard, vehicleCard } from '../../src/game/modcar/itemInfo';
import { buildHelpHtml } from '../../src/game/modcar/ui';
import { KeybindManager } from '../../src/game/keybinds';
import { evalGeneratorCapPose } from '../../src/game/modcar/workshop';
import { FISH_ARCHIVE_FILES, FishAudio, type FishSound } from '../../src/game/modcar/v3/fishing/sounds';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('QA Polish & User Feature Directives', () => {
  it('generator cap 2-phase unscrew & side-rest pose obeys physical kinematics and clamps edge inputs', () => {
    const p0 = evalGeneratorCapPose(0);
    expect(p0).toEqual({ dx: 0, dy: 0, dz: 0, spinY: 0, tiltX: 0 });

    const pMidSpin = evalGeneratorCapPose(0.275);
    expect(pMidSpin.spinY).toBeGreaterThan(Math.PI);
    expect(pMidSpin.spinY).toBeLessThan(Math.PI * 5);
    expect(pMidSpin.dy).toBeGreaterThan(0.005);
    expect(pMidSpin.dz).toBe(0);
    expect(pMidSpin.tiltX).toBe(0);

    const pEndSpin = evalGeneratorCapPose(0.55);
    expect(pEndSpin.spinY).toBeCloseTo(Math.PI * 5, 4);
    expect(pEndSpin.dy).toBeCloseTo(0.032, 4);
    expect(pEndSpin.dz).toBeCloseTo(0, 5);
    expect(pEndSpin.tiltX).toBeCloseTo(0, 5);

    const pMidArc = evalGeneratorCapPose(0.775);
    expect(pMidArc.dy).toBeGreaterThan(0.032); // parabolic lift clears spout lip
    expect(pMidArc.dz).toBeGreaterThan(0.02);
    expect(pMidArc.tiltX).toBeGreaterThan(0.3);

    const pOpen = evalGeneratorCapPose(1);
    expect(pOpen.dy).toBeCloseTo(0.0075, 4);
    expect(pOpen.dz).toBeCloseTo(0.075, 4);
    expect(pOpen.spinY).toBeCloseTo(Math.PI * 5, 4);
    expect(pOpen.tiltX).toBeCloseTo(Math.PI * 0.5, 4);

    // Clamping boundary values
    expect(evalGeneratorCapPose(-10)).toEqual(p0);
    expect(evalGeneratorCapPose(10)).toEqual(pOpen);
  });

  it('mergeRigid preserves all workshop machine mover nodes (CAP, CORD, SWITCH, LAMP, NEEDLE, ROTOR_A/B) even when sharing materials', () => {
    const root = new THREE.Group();
    const trim = new THREE.MeshStandardMaterial({ name: 'trim' });
    const chrome = new THREE.MeshStandardMaterial({ name: 'chrome' });
    const emit = new THREE.MeshStandardMaterial({ name: 'emit' });

    // Static body pieces sharing trim & chrome materials (mirrors generator.glb & recycler.glb)
    const part = new THREE.Group();
    part.name = 'PART';
    const bodyA = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), trim);
    const bodyB = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), trim);
    const bodyC = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), chrome);
    part.add(bodyA, bodyB, bodyC);
    root.add(part);

    const moverSpecs: Array<[string, THREE.Material]> = [
      ['CAP', trim],
      ['CORD', trim],
      ['SWITCH', chrome],
      ['LAMP', emit],
      ['NEEDLE', trim],
      ['ROTOR_A', chrome],
      ['ROTOR_B', chrome],
    ];
    for (const [name, mat] of moverSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), mat);
      m.name = name;
      root.add(m);
    }

    mergeRigid(root);

    // Every workshop mover must survive as a distinct scene node with geometry intact
    for (const [name] of moverSpecs) {
      const found = root.getObjectByName(name) as THREE.Mesh | undefined;
      expect(found, `mover ${name} was erroneously merged`).toBeDefined();
      expect(found!.isMesh).toBe(true);
      expect(found!.geometry.getAttribute('position').count).toBeGreaterThan(0);
    }
    // Static duplicate trim meshes on PART should still be merged
    expect(root.getObjectByName('merged:trim')).toBeDefined();
  });

  it('simplified vehicle cards and wheel assembly cards strip verbose specs while keeping value bars & alerts', () => {
    for (const frame of FRAMES) {
      const build = stockBuild(frame.id);
      const card = vehicleCard({ build, sys: { derived: derive(build) }, view: { frame } } as never);
      const allText = [card.name, card.cat, card.blurb, ...card.rows.map((r) => `${r.label} ${r.value}`), ...card.badges.map((b) => b.text)].join(' ');
      expect(allText).not.toMatch(/kW|最高速度|每百公里|离地间隙|百公里加速|刹停距离/);
      expect(card.rows.length).toBe(0);
      if (frame.mounts.some((m) => m.cat === 'fuelTank')) {
        expect(card.bars.length, frame.id).toBeGreaterThanOrEqual(2);
      }
    }

    const rimDef = PARTS.find((p) => p.rim && p.rim.tire)!;
    const tireDef = PARTS.find((p) => p.tire)!;
    const rim = newInstance(rimDef.id);
    rim.sub.tire = newInstance(tireDef.id);
    const wheel = partCard(rim);
    expect(wheel.cat).toBe('车轮 · 钢圈');
    expect(wheel.cat).not.toContain('车轮 · 车轮');
    expect(wheel.rows.map((r) => r.label)).not.toContain('轮圈尺寸');
    expect(wheel.rows.map((r) => r.label)).not.toContain('宽度');
    expect(wheel.bars.some((b) => b.label === '胎纹')).toBe(true);
  });

  it('record player volume steps cleanly across 0..15 with persistence and stateWords display', () => {
    const inst = newItem('junk_record');
    expect(recordVolOf(inst)).toBe(10);
    // Wheel up (delta < 0) => louder
    expect(stepRecordVol(inst, -100)).toBe(11);
    expect(inst.state?.app?.vol).toBe(11);
    for (let i = 0; i < 20; i++) stepRecordVol(inst, -100);
    expect(recordVolOf(inst)).toBe(15);
    // Wheel down (delta > 0) => quieter down to 0 mute
    for (let i = 0; i < 25; i++) stepRecordVol(inst, 100);
    expect(recordVolOf(inst)).toBe(0);

    inst.state = {
      ...inst.state,
      app: { on: true, vol: 12, vinyl: { uid: 'v1', item: VINYLS[0].id } },
    };
    const words = stateWords(inst, () => '公路摇滚');
    expect(words).toContain('音量 80%');
  });

  it('3A fishing audio has ZERO synthesizer code and all 23 cue groups / 52 MP3 recordings exist & are registered', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/game/modcar/v3/fishing/sounds.ts'), 'utf8');
    expect(src).not.toContain('createOscillator');
    expect(src).not.toContain('1103515245'); // old LCG white-noise synth

    const cuesJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/audio-archive/__cues.json'), 'utf8')) as {
      cues: Record<string, Array<{ file: string; dur: number }>>;
      loud: Record<string, { rms: number; max: number; dur: number }>;
    };

    const cueKeys = Object.keys(FISH_ARCHIVE_FILES) as Array<keyof typeof FISH_ARCHIVE_FILES>;
    expect(cueKeys.length).toBe(23);
    let totalFiles = 0;
    for (const cue of cueKeys) {
      const entries = cuesJson.cues[cue];
      expect(entries, `missing ${cue} in __cues.json`).toBeDefined();
      expect(entries.length).toBeGreaterThanOrEqual(1);
      for (const e of entries) {
        totalFiles++;
        expect(e.dur, `${e.file} dur`).toBeGreaterThan(0.08);
        const abs = path.join(ROOT, 'public/audio-archive', e.file);
        expect(fs.existsSync(abs), `missing MP3 on disk: ${e.file}`).toBe(true);
        expect(fs.statSync(abs).size, `${e.file} size`).toBeGreaterThan(1500);
        expect(cuesJson.loud[e.file]?.rms ?? 0, `${e.file} rms`).toBeGreaterThan(0.01);
      }
    }
    expect(totalFiles).toBe(52);

    // Null-context safety for all 18 events, landed tiers, and continuous loop updates
    const fa = new FishAudio();
    const events: FishSound[] = [
      'cast', 'plop', 'nibble', 'bite', 'strike', 'tell', 'snap', 'splash', 'jump',
      'coin', 'click', 'miss', 'zap', 'junk', 'sky', 'thrash', 'slap', 'catch',
    ];
    for (const ev of events) expect(() => fa.play(ev, 0.8)).not.toThrow();
    for (let tier = 0; tier <= 5; tier++) expect(() => fa.landed(tier, tier === 5)).not.toThrow();
    expect(() => fa.update(0.016, 0.85, 0.7, 0.5)).not.toThrow();
    expect(() => fa.dispose()).not.toThrow();
  });

  it('workbench categories partition all 39 blueprints cleanly and zero invalid CSS font:...inherit shorthands remain', () => {
    const counts: Record<string, number> = { tool: 0, car: 0, home: 0, fish: 0 };
    for (const r of RECIPES) {
      const cat = craftCategoryOf(r);
      expect(cat in counts, `${r.id} -> ${cat}`).toBe(true);
      counts[cat]++;
    }
    expect(counts.tool + counts.car + counts.home + counts.fish).toBe(RECIPES.length);
    for (const [k, n] of Object.entries(counts)) {
      expect(n, `category ${k}`).toBeGreaterThan(0);
      expect(n, `category ${k} compact`).toBeLessThanOrEqual(12);
    }

    // Regression guard for ISS-025: zero invalid `font: <weight> <size> inherit` across modcar
    const modcarDir = path.join(ROOT, 'src/game/modcar');
    const files = fs.readdirSync(modcarDir).filter((f) => f.endsWith('.ts'));
    for (const f of files) {
      const text = fs.readFileSync(path.join(modcarDir, f), 'utf8');
      expect(text, `invalid CSS font shorthand in ${f}`).not.toMatch(/font:\s*\d+\s+\d+(?:\.\d+)?px(?:\/[\d.]+)?\s+inherit\s*;/);
    }
  });

  it('assists default enables part comparison and F1 help reflects pure TAB player equipment screen', () => {
    expect(DEFAULT_ASSISTS.compare).toBe(true);
    const zh = buildHelpHtml(new KeybindManager(false), 'zh');
    expect(zh).toContain('人物装备');
    expect(zh).not.toContain('车辆 / 穿戴');
  });
});
