// Real-GPU Playwright E2E verification & screenshot capture for all 6 Round 5 Polish phases:
//   SHOTS_GPU=1 node harness/shots/round5_verify.mjs
//
// Saves 10 crisp screenshots into loop/shots/round5/ and asserts 0 console/page/frame errors.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launchBrowser, openGame, startServer } from './lib.mjs';

const out = path.join(ROOT, 'loop/shots/round5');
fs.mkdirSync(out, { recursive: true });

const { server, url } = await startServer();
const browser = await launchBrowser();
let bad = 0;
const fail = (why) => {
  bad++;
  console.log('FAIL', why);
};
const ok = (cond, why) => (cond ? console.log('ok  ', why) : fail(why));

const allErrors = [];
const trackErrors = (page, tag) => {
  page.on('pageerror', (e) => allErrors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') allErrors.push(`[${tag}] console.error: ${m.text()}`);
  });
};

const stepSecs = (page, seconds, fps = 30) =>
  page.evaluate(
    ({ seconds, fps }) => {
      const g = window.__rt.game;
      const dt = 1 / fps;
      for (let t = 0; t < seconds; t += dt) g.step(dt, 1);
      g.simulate(0);
    },
    { seconds, fps },
  );

const pressE = async (page, holdSeconds = 0.05) => {
  await page.keyboard.down('KeyE');
  await page.evaluate((holdSeconds) => {
    const g = window.__rt.game;
    const dt = 1 / 60;
    for (let t = 0; t < Math.max(dt, holdSeconds); t += dt) g.step(dt, 1);
  }, holdSeconds);
  await page.keyboard.up('KeyE');
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.step(1 / 60, 1);
    g.simulate(0);
  });
};

const waitWorldAndRender = async (page) => {
  await page.evaluate(async () => {
    const g = window.__rt.game;
    g.ui.showHelp(false);
    if (g.worldView) {
      for (let i = 0; i < 250 && g.worldView.pending > 0; i++) {
        g.worldView.update(g.player.walker.x, g.player.walker.z, 40);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await g.loose.settled();
    g.simulate(0.05);
    window.__rt.render();
    window.__rt.render();
  });
};

const takeShot = async (page, filename) => {
  await page.evaluate(() => {
    window.__rt.game.ui.showHelp(false);
    window.__rt.render();
  });
  await page.screenshot({ path: path.join(out, filename) });
  console.log('shot', filename);
};

try {
  // ==========================================================================
  // 1. Phase 3: Loading Screen Responsive Scaling (1920x1080 + 1280x720)
  // ==========================================================================
  {
    const ctx1080 = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const p1080 = await ctx1080.newPage();
    trackErrors(p1080, 'load1080');
    await p1080.goto(`${url}/modcar.html?menu=1&world=8`, { waitUntil: 'domcontentloaded' });
    const m1080 = await p1080.evaluate(() => {
      const el = document.getElementById('mc-load');
      const box = el?.querySelector('.box');
      const bar = el?.querySelector('.bar');
      // Measure computed --u in exact CSS pixels via a temporary zero-layout probe
      let uPx = NaN;
      if (el) {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--u);height:0;';
        el.appendChild(probe);
        uPx = parseFloat(getComputedStyle(probe).width);
        probe.remove();
      }
      const boxR = box?.getBoundingClientRect();
      const barR = bar?.getBoundingClientRect();
      return {
        hasBoot: !!document.getElementById('boot'),
        hasMcLoad: !!el,
        uPx,
        boxW: boxR?.width ?? 0,
        barH: barR?.height ?? 0,
        visible: !!el && getComputedStyle(el).display !== 'none' && Number(getComputedStyle(el).opacity) > 0.5,
      };
    });
    ok(
      !m1080.hasBoot &&
        m1080.hasMcLoad &&
        m1080.visible &&
        Math.abs(m1080.uPx - 1.5) < 0.05 &&
        Math.abs(m1080.boxW - 660) < 3 &&
        Math.abs(m1080.barH - 27) < 1.5,
      `01_loading_1080p: --u=1.5px, .box~660px, .bar~27px, zero #boot (${JSON.stringify(m1080)})`,
    );
    await p1080.screenshot({ path: path.join(out, '01_loading_1080p.png') });
    console.log('shot 01_loading_1080p.png');
    await ctx1080.close();

    // Also verify 1280x720 baseline scaling (--u === 1px, .box ~ 440px, .bar ~ 18px)
    const ctx720 = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const p720 = await ctx720.newPage();
    trackErrors(p720, 'load720');
    await p720.goto(`${url}/modcar.html?menu=1&world=8`, { waitUntil: 'domcontentloaded' });
    const m720 = await p720.evaluate(() => {
      const el = document.getElementById('mc-load');
      const box = el?.querySelector('.box');
      const bar = el?.querySelector('.bar');
      let uPx = NaN;
      if (el) {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--u);height:0;';
        el.appendChild(probe);
        uPx = parseFloat(getComputedStyle(probe).width);
        probe.remove();
      }
      return {
        hasBoot: !!document.getElementById('boot'),
        uPx,
        boxW: box?.getBoundingClientRect().width ?? 0,
        barH: bar?.getBoundingClientRect().height ?? 0,
      };
    });
    ok(
      !m720.hasBoot && Math.abs(m720.uPx - 1.0) < 0.05 && Math.abs(m720.boxW - 440) < 3 && Math.abs(m720.barH - 18) < 1.5,
      `1280x720 loading screen baseline scaling verified (${JSON.stringify(m720)})`,
    );
    await ctx720.close();
  }

  // ==========================================================================
  // 2. Garage Session: Phase 1 (Coffee), Phase 2 (Drink HUD), Phase 4 (Grinder)
  // ==========================================================================
  {
    const { page, errors } = await openGame(
      browser,
      `${url}/modcar.html?shot=1&world=8&seed=7&start=garage&build=stock:sedan&time=11.5&weather=clear`,
      { width: 1280, height: 720 },
    );
    trackErrors(page, 'garage');

    // Turn on garage generator + overhead lights + open garage doors for bright well-lit garage
    await page.evaluate(() => {
      const g = window.__rt.game;
      g.ui.showHelp(false);
      if (g.workshop?.gen) {
        g.workshop.gen.tank.fuel.petrol = 15;
        g.workshop.gen.on = true;
      }
      if (g.garage) {
        g.garage.lampsOn = true;
        if (!g.garage.doorsOpen()) g.garage.toggleDoors();
      }
      g.simulate(1.2);
    });

    // ---- Phase 1: Spawn nd_coffee_machine on a clean table inside sunlit garage
    const coffeeSetup = await page.evaluate(async () => {
      const g = window.__rt.game;
      const I = await import('/src/core/modcar/items.ts');
      const N = await import('/src/core/v3/nd/items.ts');
      // Place a sturdy table near the open sunlit garage bay (clear of the sedan at carSpot)
      const tx = 3.2;
      const tz = -3.1;
      const tbl = g.loose.addItem(I.newItem(N.ND_TABLE), tx, 0, tz, 0);
      tbl.resting = true;
      // Place coffee machine cleanly on top of the table facing +X/+Z toward garage center
      const mach = g.loose.addItem(I.newItem(N.ND_COFFEE_MACHINE), tx, 0.785, tz, Math.PI * 0.65);
      mach.resting = true;
      g.simulate(0.4);
      await g.loose.settled();
      g.simulate(0.3);
      return { uid: mach.uid, x: mach.x, y: mach.y, z: mach.z };
    });
    await page.waitForTimeout(400);
    await stepSecs(page, 0.4);

    // Aim directly at forehead red switch while empty (missing beans + pot) -> press E -> dynamic toast & ZERO pickup
    const swPart = await page.evaluate((uid) => window.__rt.game.systems.harness('nd-coffee', 'partAt', uid, 'switch'), coffeeSetup.uid);
    const swAim = await page.evaluate(
      ({ a }) => window.__rt.aimPoint(a.x, a.y, a.z, a.from, 0.62),
      { a: swPart },
    );
    await stepSecs(page, 0.15);
    await pressE(page, 0.05);
    const emptySwitchCheck = await page.evaluate(() => ({
      target: window.__rt.player?.telemetry?.()?.target ?? window.__rt.game.player.telemetry().target,
      held: window.__rt.game.player.telemetry().held,
      toast: document.querySelector('.mc-toast')?.textContent?.trim() ?? '',
    }));
    ok(
      swAim.includes(':switch') &&
        emptySwitchCheck.held === '' &&
        emptySwitchCheck.toast.includes('咖啡豆') &&
        emptySwitchCheck.toast.includes('咖啡壶'),
      `Coffee E-switch empty press shows dynamic missing-item toast & zero pickup (aim=${swAim}, ${JSON.stringify(emptySwitchCheck)})`,
    );

    // Pour beans via real hopper hold with nd_coffee_pack, then look at hopper so lid opens showing BEANS + front red I/O switch!
    const hopPart = await page.evaluate((uid) => window.__rt.game.systems.harness('nd-coffee', 'partAt', uid, 'hopper'), coffeeSetup.uid);
    await page.evaluate(() => window.__rt.hold('item:nd_coffee_pack'));
    await page.evaluate(({ a }) => window.__rt.aimPoint(a.x, a.y, a.z, a.from + 0.25, 0.62), { a: hopPart });
    await page.evaluate(() => window.__rt.useFor(1.2));
    await stepSecs(page, 0.2);

    // Frame crisp front-3/4 close-up looking at hopper so lid swings open showing BEANS AND front red I/O switch
    await page.evaluate(
      ({ a }) => {
        const g = window.__rt.game;
        g.player.slots[g.player.sel] = null;
        window.__rt.aimPoint(a.x, a.y - 0.03, a.z, a.from + 0.16, 0.56);
      },
      { a: hopPart },
    );
    await stepSecs(page, 0.55);
    const lidCheck = await page.evaluate((uid) => ({
      looked: window.__rt.game.systems.harness('nd-coffee', 'looked', uid),
      tel: window.__rt.game.systems.get('nd-coffee').telemetry().machines.find((m) => m.uid === uid),
    }), coffeeSetup.uid);
    ok(
      lidCheck.looked === true && lidCheck.tel?.fill > 0.9,
      `Coffee hopper filled with beans & lid open on hover (${JSON.stringify(lidCheck)})`,
    );
    await takeShot(page, '02_coffee_front_switch.png');

    // LMB-dock glass coffee_pot directly onto 'cup'
    const cupPart = await page.evaluate((uid) => window.__rt.game.systems.harness('nd-coffee', 'partAt', uid, 'cup'), coffeeSetup.uid);
    await page.evaluate(() => window.__rt.hold('item:coffee_pot', { litres: 0 }));
    await page.evaluate(({ a }) => window.__rt.aimPoint(a.x, a.y, a.z, a.from, 0.64), { a: cupPart });
    await page.evaluate(() => window.__rt.press());
    await page.waitForTimeout(300);
    await stepSecs(page, 0.3);

    const dockedCheck = await page.evaluate((uid) => ({
      held: window.__rt.game.player.telemetry().held,
      tel: window.__rt.game.systems.get('nd-coffee').telemetry().machines.find((m) => m.uid === uid),
    }), coffeeSetup.uid);
    ok(
      dockedCheck.held === '' && dockedCheck.tel?.cup?.item === 'coffee_pot',
      `Direct LMB docked glass coffee_pot cleanly (${JSON.stringify(dockedCheck)})`,
    );

    // Aim at forehead red switch & press E -> brewing starts!
    await page.evaluate(({ a }) => window.__rt.aimPoint(a.x, a.y, a.z, a.from, 0.62), { a: swPart });
    await stepSecs(page, 0.1);
    await pressE(page, 0.05);

    const brewStartCheck = await page.evaluate((uid) => {
      const m = window.__rt.game.systems.get('nd-coffee').telemetry().machines.find((x) => x.uid === uid);
      return m;
    }, coffeeSetup.uid);
    ok(brewStartCheck?.brew !== null && brewStartCheck?.lack === 'busy', `E on switch started waterless brew (${JSON.stringify(brewStartCheck)})`);

    // Step past 7.5 s brew into active pouring (~8.2 s total) so steam, LED, stream & rising coffee column are ALL visible!
    await stepSecs(page, 8.15, 30);
    // Stand at a crisp front-3/4 angle showing the pouring dark stream, rising glass pot, glowing LED, forehead switch & curling steam!
    await page.evaluate(
      ({ a }) => {
        window.__rt.aimPoint(a.x, a.y + 0.05, a.z, a.from + 0.54, 0.72);
      },
      { a: cupPart },
    );
    await stepSecs(page, 0.35, 30);
    const pourCheck = await page.evaluate((uid) => {
      const sys = window.__rt.game.systems.get('nd-coffee');
      const tel = sys.telemetry().machines.find((x) => x.uid === uid);
      const unit = [...sys.units.values()].find((u) => u.l.uid === uid);
      const visibleSteam = unit?.steam ? unit.steam.filter((p) => p.mesh.visible).length : 0;
      return {
        litres: tel?.cup?.litres ?? 0,
        pour: tel?.pour ?? null,
        visibleSteam,
        streamVis: !!unit?.stream?.visible,
        glowVis: !!unit?.glow?.visible,
      };
    }, coffeeSetup.uid);
    ok(
      pourCheck.litres > 0.1 && pourCheck.visibleSteam > 0,
      `Coffee brewing/pouring active with rising liquid & visible steam (${JSON.stringify(pourCheck)})`,
    );
    await takeShot(page, '03_coffee_brewing_steam.png');

    // ---- Phase 2: Hold nd_mug with 0.35 L coffee -> right HUD shows 喝咖啡 above 倒空 (F), tap E commits ~0.12 L sip
    await page.evaluate(() => {
      const g = window.__rt.game;
      window.__rt.stand(0.2, -2.0, -Math.PI * 0.25, -0.05);
      window.__rt.hold('item:nd_mug', { litres: 0.35 });
      g.simulate(0.3);
      window.__rt.render();
    });
    const hudCheck = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.mc-keys > div')].map((el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '');
      return {
        rows,
        drinkIdx: rows.findIndex((r) => r.includes('喝咖啡')),
        dumpIdx: rows.findIndex((r) => r.includes('倒空')),
      };
    });
    ok(
      hudCheck.drinkIdx === 0 && hudCheck.dumpIdx > hudCheck.drinkIdx,
      `04_drink_coffee_hud: right HUD displays 喝咖啡 at index 0 above 倒空 (${JSON.stringify(hudCheck)})`,
    );
    await takeShot(page, '04_drink_coffee_hud.png');

    // Quick-tap E (single brief tap, then let min-sip animation complete) -> commits ~0.12 L!
    await pressE(page, 0.04);
    await stepSecs(page, 2.2, 60);
    const afterSip = await page.evaluate(() => {
      const h = window.__rt.game.player.held;
      return { litres: h?.kind === 'item' ? h.item.litres : -1, using: !!window.__rt.game.player.use };
    });
    ok(
      !afterSip.using && Math.abs(afterSip.litres - 0.23) < 0.03,
      `Quick-tap E committed ~0.12 L sip cleanly (remaining=${afterSip.litres.toFixed(3)} L, using=${afterSip.using})`,
    );

    // ---- Phase 4: Grinder sparks, smooth circular swath, preview ring, ScrubHud & diegetic battery bar
    await page.evaluate(() => {
      const g = window.__rt.game;
      const v = g.vehicles[0];
      // Make front-left door & body heavily dirty + crusty + rusty so circular swath & spark cascade pop dramatically!
      v.build.dirt = 0.85;
      v.build.crust = 0.75;
      v.build.rust = 0.85;
      const door = v.build.parts.door_FL;
      if (door) {
        door.dirt = 0.9;
        door.crust = 0.85;
        door.rust = 0.9;
        door.cond = 0.45;
      }
      v.view.refresh();
      window.__rt.hold('item:nd_grinder');
      window.__rt.aim(0, 'door_FL', 1.15);
      g.simulate(0.35);
    });

    // Hold LMB and gently sweep a short smooth arc across the dirty/rusty door so circular swath + sparks + ScrubHud are active!
    await page.evaluate(() => {
      const g = window.__rt.game;
      g.mouseDown(0);
      const dt = 1 / 60;
      const yaw0 = g.input.lookYaw;
      for (let i = 0; i < 62; i++) {
        if (i >= 24 && i <= 54) g.input.lookYaw = yaw0 + ((i - 24) / 30) * 0.16;
        g.step(dt, 1);
      }
      window.__rt.render();
    });

    const grindCheck = await page.evaluate(() => {
      const g = window.__rt.game;
      const gr = g.systems.get('nd-grinder');
      const tel = gr.telemetry();
      const ringObj = g.core.scene.getObjectByName('nd-grinder:ring');
      const barObj = g.core.scene.getObjectByName('nd-grinder:batteryBar');
      const scrubEl = document.querySelector('.mc-scrub');
      const scrubVis = !!scrubEl && getComputedStyle(scrubEl).display !== 'none' && Number(getComputedStyle(scrubEl).opacity || 1) > 0;
      const liveSparks = g.sparks?.live ?? 0;
      return {
        on: tel.on,
        spin: tel.spin,
        onSurface: tel.on_surface,
        strokes: tel.strokes,
        liveSparks,
        ringVisible: !!ringObj?.visible,
        barVisible: !!barObj?.visible,
        scrubVis,
        scrubText: scrubEl?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      };
    });
    ok(
      grindCheck.on &&
        grindCheck.onSurface &&
        grindCheck.strokes > 5 &&
        grindCheck.liveSparks > 0 &&
        grindCheck.ringVisible &&
        grindCheck.barVisible &&
        grindCheck.scrubVis,
      `05_grinder_sparks_swath: active grind with sparks, circular swath, preview ring, battery bar & ScrubHud (${JSON.stringify(grindCheck)})`,
    );
    await takeShot(page, '05_grinder_sparks_swath.png');

    // Release grinder cleanly
    await page.evaluate(() => {
      window.__rt.game.mouseUp(0);
      window.__rt.simulate(0.1);
    });

    const gErr = await page.evaluate(() => window.__rt.lastError);
    ok(!gErr, `Garage session zero runtime frame errors (lastError=${JSON.stringify(gErr)})`);
    for (const e of errors) allErrors.push(`[garage] ${e}`);
    await page.context().close();
  }

  // ==========================================================================
  // 3. Daylight Outdoor Session: Phase 5 (11 Crops) + Phase 6 (Kits & Mechanical Wear)
  // ==========================================================================
  {
    const { page, errors } = await openGame(
      browser,
      `${url}/modcar.html?shot=1&world=8&seed=7&start=road&build=stock:sedan&s=200&time=11.5&weather=clear`,
      { width: 1280, height: 720 },
    );
    trackErrors(page, 'daylight');
    await page.evaluate(() => {
      window.__rt.exit();
      window.__rt.simulate(0.3);
    });
    await waitWorldAndRender(page);

    // ---- Phase 5: ALL 11 golden crops at Stage 4 across 5 clay pots + 2 3-bed wooden planters in bright daylight
    const gardenInfo = await page.evaluate(async () => {
      const g = window.__rt.game;
      const I = await import('/src/core/modcar/items.ts');
      const N = await import('/src/core/v3/nd/items.ts');
      const P = await import('/src/core/v3/nd/plants.ts');
      const SP = await import('/src/core/world/spine.ts');
      const st = new SP.SpineSample();
      const sBase = g.roadS + 14;
      g.world.spine.at(sBase, st);
      const fx = Math.cos(st.phi);
      const fz = Math.sin(st.phi);
      const rx = -Math.sin(st.phi);
      const rz = Math.cos(st.phi);
      const pt = (along, across) => {
        const x = st.x + fx * along + rx * across;
        const z = st.z + fz * along + rz * across;
        return { x, y: g.world.heightAt(x, z), z };
      };

      const spawned = [];
      // Back row: 5 tall/vine clay pots (tomato, chili, apple, lemon, watermelon)
      const potCrops = ['tomato', 'chili', 'apple', 'lemon', 'watermelon'];
      potCrops.forEach((crop, i) => {
        const p = pt(1.55, (i - 2) * 0.72);
        const it = I.newItem(N.ND_POT);
        P.sow(it, crop);
        for (let t = 0; t < 2600 && P.stageOf(it) < 4; t += 30) {
          P.water(it, 5);
          P.potStep(it, 30, 1);
        }
        const l = g.loose.addItem(it, p.x, p.y, p.z, st.phi + Math.PI);
        l.resting = true;
        spawned.push({ kind: 'pot', uid: l.uid, crops: [crop], x: p.x, y: p.y, z: p.z });
      });

      // Front row: 2 three-bed wooden planters covering all 6 remaining crops: [potato, onion, garlic] and [cabbage, lettuce, rice]
      const planterSets = [
        ['potato', 'onion', 'garlic'],
        ['cabbage', 'lettuce', 'rice'],
      ];
      planterSets.forEach((set, idx) => {
        const p = pt(0.55, idx === 0 ? -0.78 : 0.78);
        const it = I.newItem(N.ND_PLANTER);
        set.forEach((crop, bed) => {
          P.sow(it, crop, false, bed);
          for (let t = 0; t < 2600 && P.stageOf(it, bed) < 4; t += 30) {
            P.water(it, 5, bed);
            P.potStep(it, 30, 1, bed);
          }
        });
        // Rotate planter so its 3 beds run cleanly across the camera view (along right vector)
        const l = g.loose.addItem(it, p.x, p.y, p.z, st.phi + Math.PI * 0.5);
        l.resting = true;
        spawned.push({ kind: 'planter', uid: l.uid, crops: set, x: p.x, y: p.y, z: p.z });
      });

      g.simulate(0.4);
      await g.loose.settled();
      return { spawned, origin: { x: st.x, z: st.z, phi: st.phi, fx, fz, rx, rz } };
    });

    // Wait for all 11 fruit GLB models to finish async load & pop-in animation
    await page.waitForTimeout(1000);
    await stepSecs(page, 1.2, 30);

    // Wide hero shot of ALL 11 golden crops across clay pots & 3-bed planters in bright daylight
    await page.evaluate(({ origin }) => {
      const g = window.__rt.game;
      g.player.slots[g.player.sel] = null;
      const cx = origin.x + origin.fx * 1.05;
      const cz = origin.z + origin.fz * 1.05;
      const cy = g.world.heightAt(cx, cz) + 0.36;
      const sx = origin.x - origin.fx * 1.45;
      const sz = origin.z - origin.fz * 1.45;
      window.__rt.stand(sx, sz, origin.phi, -0.36);
      const { yaw, pitch } = g.player.walker.lookAt(cx, cy, cz);
      g.input.lookYaw = yaw;
      g.input.lookPitch = pitch;
      g.simulate(0.15);
    }, gardenInfo);
    await takeShot(page, '06_garden_11crops.png');

    // Close-up on ripe fruit with single-fruit outline active + verify clicking ripe pot harvests fruit instead of grabbing pot
    const tomatoPot = gardenInfo.spawned.find((s) => s.crops[0] === 'tomato');
    const fruitTarget = await page.evaluate(
      ({ uid, phi }) => {
        const g = window.__rt.game;
        const H = (fn, ...a) => g.systems.harness('nd-garden', fn, ...a);
        // Prefer an upper fruit (f1/f2) for a crisp front-3/4 framing without steep downward pitch
        const fPos = H('fruitAt', uid, 1) ?? H('fruitAt', uid, 2) ?? H('fruitAt', uid, 0);
        if (!fPos) return null;
        let hit = '';
        for (const [da, dist] of [
          [Math.PI, 0.82],
          [Math.PI + 0.45, 0.82],
          [Math.PI - 0.45, 0.82],
          [0, 0.82],
          [Math.PI * 0.5, 0.82],
          [-Math.PI * 0.5, 0.82],
        ]) {
          hit = window.__rt.aimPoint(fPos.x, fPos.y, fPos.z, phi + da, dist);
          if (hit.startsWith(`device:nd-garden:${uid}:f`)) break;
        }
        g.simulate(0.1);
        const outlineObj = g.player.outlineTarget?.root ?? null;
        const potLoose = g.loose.list.find((l) => l.uid === uid);
        return {
          hit,
          hasOutline: !!outlineObj,
          outlineIsSingleFruit: !!outlineObj && outlineObj !== potLoose?.obj,
        };
      },
      { uid: tomatoPot.uid, phi: gardenInfo.origin.phi },
    );
    ok(
      fruitTarget && fruitTarget.hit.includes(':f') && fruitTarget.hasOutline && fruitTarget.outlineIsSingleFruit,
      `07_garden_closeups: single-fruit outline isolates exact fruit mesh (${JSON.stringify(fruitTarget)})`,
    );
    await takeShot(page, '07_garden_closeups.png');

    // Click LMB on ripe pot/fruit -> harvests ing_tomato into hand while pot stays on ground!
    const harvestCheck = await page.evaluate((uid) => {
      window.__rt.press();
      const g = window.__rt.game;
      g.simulate(0.15);
      return {
        held: g.player.telemetry().held,
        potStillOnGround: g.loose.list.some((l) => l.uid === uid),
      };
    }, tomatoPot.uid);
    ok(
      harvestCheck.held === 'item:ing_tomato' && harvestCheck.potStillOnGround,
      `Clicking ripe pot harvests ing_tomato instead of grabbing pot (${JSON.stringify(harvestCheck)})`,
    );

    // ---- Phase 6a: Side-by-side well-lit lineup of rebuilt kits + rolled bandage
    const kitAnchor = await page.evaluate(async () => {
      const g = window.__rt.game;
      const I = await import('/src/core/modcar/items.ts');
      const N = await import('/src/core/v3/nd/items.ts');
      const SP = await import('/src/core/world/spine.ts');
      g.player.slots[g.player.sel] = null;
      const st = new SP.SpineSample();
      g.world.spine.at(g.roadS + 26, st);
      const fx = Math.cos(st.phi);
      const fz = Math.sin(st.phi);
      const rx = -Math.sin(st.phi);
      const rz = Math.cos(st.phi);
      const gy = g.world.heightAt(st.x, st.z);

      // Two farmhouse tables (local Z span [-0.55, +0.55] = 1.10 m long, top y = 0.762) placed flush end-to-end along rx
      // so all 5 sculpted items rest solidly on a continuous 2.20 m wooden counter with zero gap!
      const tL = g.loose.addItem(I.newItem(N.ND_TABLE), st.x - rx * 0.56, gy, st.z - rz * 0.56, -st.phi);
      const tR = g.loose.addItem(I.newItem(N.ND_TABLE), st.x + rx * 0.56, gy, st.z + rz * 0.56, -st.phi);
      tL.resting = true;
      tR.resting = true;
      const topY = gy + 0.764;

      const kits = ['nd_charger', 'nd_first_aid', 'nd_tire_kit', 'nd_engine_kit', 'med_bandage'];
      const offsets = [-0.82, -0.40, 0.02, 0.44, 0.80];
      kits.forEach((id, i) => {
        const kx = st.x + rx * offsets[i];
        const kz = st.z + rz * offsets[i];
        // Face slightly toward viewer so sculpted emblems, clamps, cross, gear+wrench & rolled bandage are crystal clear
        const l = g.loose.addItem(I.newItem(id), kx, topY, kz, st.phi + Math.PI - 0.25);
        l.resting = true;
      });
      g.simulate(0.4);
      await g.loose.settled();
      return { x: st.x, y: topY, z: st.z, phi: st.phi, fx, fz };
    });
    await page.waitForTimeout(800);
    await stepSecs(page, 0.4, 30);
    await page.evaluate(({ x, y, z, phi, fx, fz }) => {
      const g = window.__rt.game;
      const sx = x - fx * 1.42;
      const sz = z - fz * 1.42;
      window.__rt.stand(sx, sz, phi, -0.25);
      // Look slightly above the kits so crosshair doesn't open an item card over med_bandage on the right
      const { yaw, pitch } = g.player.walker.lookAt(x, y + 0.36, z);
      g.input.lookYaw = yaw;
      g.input.lookPitch = pitch;
      g.simulate(0.15);
    }, kitAnchor);
    await takeShot(page, '08_kits_lineup.png');

    // ---- Phase 6b: Mechanical Wear Before -> After Repair (grimeCast rejects mechanicals, NO orange uGrimeShow, spotless after repair!)
    const mechBefore = await page.evaluate(async () => {
      const g = window.__rt.game;
      const P = await import('/src/core/modcar/parts.ts');
      const v = g.vehicles[0];
      // Park the car cleanly with engine OFF & handbrake set before opening the hood for mechanical maintenance
      v.sys.running = false;
      v.sys.handbrake = true;
      v.sim.vx = 0;
      v.sim.vz = 0;
      // Ensure clean exterior bodywork so the heavily worn mechanicals contrast sharply and test grimeCast cleanly
      v.build.dirt = 0;
      v.build.crust = 0;
      v.build.rust = 0;
      for (const [mId, inst] of Object.entries(v.build.parts)) {
        if (P.isManuallyCleanable(inst.part)) {
          inst.dirt = 0;
          inst.crust = 0;
          inst.rust = 0;
        }
        void mId;
      }
      // Open hood wide for clear view of engine & radiator
      v.view.setPanelOpen('hood', true);
      g.panelOpened(v, 'hood', true);

      // Heavily wear engine, radiator, front-left rim & tire (cond = 0.25) with realistic mechanical wear visuals
      const wearPart = (inst, cat) => {
        if (!inst) return;
        inst.cond = 0.25;
        if (cat === 'tire') inst.tread = 0.25;
        const vis = P.mechanicalWearVisual(cat, 0.75);
        inst.dirt = vis.dirt;
        inst.rust = vis.rust;
        inst.crust = vis.crust;
        inst.polish = 0;
      };
      wearPart(v.build.parts.engine, 'engine');
      wearPart(v.build.parts.radiator, 'radiator');
      wearPart(v.build.parts.hub_FL, 'rim');
      wearPart(v.build.parts.hub_FL?.sub?.tire, 'tire');
      v.view.refresh();
      g.simulate(0.6);

      // Verify grimeCast rejects mechanical parts (engine, radiator, hub_FL tire & rim)
      const V3 = g.core.camera.position.constructor;
      const checkGrimeReject = (mountId) => {
        window.__rt.aim(0, mountId, 1.35);
        const o = g.core.origin;
        const eye = g.player.eye;
        const dir = g.player.dir;
        const hit = g.grimeCast(
          new V3(eye.x - o.x, eye.y - o.y, eye.z - o.z),
          new V3(dir.x, dir.y, dir.z).normalize(),
          2.6,
        );
        // Ensure hit does NOT target the mechanical part itself
        return !hit || !hit.owner.includes(mountId);
      };
      const rejectsEngine = checkGrimeReject('engine');
      const rejectsRadiator = checkGrimeReject('radiator');
      const rejectsWheel = checkGrimeReject('hub_FL');

      // Hold nd_grinder so uGrimeShow ramps up (>0), then verify mechanical CarLooks keep uShowHere === 0 (zero orange grime overlay!)
      window.__rt.hold('item:nd_grinder');
      window.__rt.aim(0, 'hub_FL', 1.45);
      for (let i = 0; i < 40; i++) g.step(1 / 30, 1);
      const mechOwners = ['m:engine', 'm:radiator', 'w:0', 'w:0+tire'];
      const mechShowValues = {};
      for (const owner of mechOwners) {
        const lk = v.view.mats.lookOf(owner);
        const sampleMat = lk?.materials?.[0];
        mechShowValues[owner] = sampleMat?.uniforms?.uShowHere?.value ?? 0;
      }

      // Compute deterministic close 3/4 front-left showcase camera showing BOTH open engine bay (engine+radiator) AND front-left wheel (tire+rim)
      const b = new Float64Array(9);
      v.sim.basis(b);
      const fx = b[0];
      const fz = b[2];
      const rx = b[6];
      const rz = b[8];
      const targetX = v.sim.px + fx * 1.42 - rx * 0.38;
      const targetY = v.sim.py + 0.56;
      const targetZ = v.sim.pz + fz * 1.42 - rz * 0.38;
      const camX = v.sim.px + fx * 2.22 - rx * 1.65;
      const camZ = v.sim.pz + fz * 2.22 - rz * 1.65;
      return {
        rejectsEngine,
        rejectsRadiator,
        rejectsWheel,
        mechShowValues,
        cam: { camX, camZ, targetX, targetY, targetZ },
        before: {
          eng: { dirt: v.build.parts.engine.dirt, rust: v.build.parts.engine.rust, crust: v.build.parts.engine.crust },
          rad: { dirt: v.build.parts.radiator.dirt, rust: v.build.parts.radiator.rust, crust: v.build.parts.radiator.crust },
          tire: { dirt: v.build.parts.hub_FL.sub.tire.dirt, rust: v.build.parts.hub_FL.sub.tire.rust, crust: v.build.parts.hub_FL.sub.tire.crust },
          rim: { dirt: v.build.parts.hub_FL.dirt, rust: v.build.parts.hub_FL.rust, crust: v.build.parts.hub_FL.crust },
        },
      };
    });
    ok(
      mechBefore.rejectsEngine &&
        mechBefore.rejectsRadiator &&
        mechBefore.rejectsWheel &&
        Object.values(mechBefore.mechShowValues).every((v) => v === 0),
      `Mechanicals rejected by grimeCast & uShowHere===0 with grinder held (${JSON.stringify({ rejects: [mechBefore.rejectsEngine, mechBefore.rejectsRadiator, mechBefore.rejectsWheel], show: mechBefore.mechShowValues })})`,
    );

    // Frame Before shot (empty hands so held tool doesn't block the worn engine bay & wheel)
    await page.evaluate(({ cam }) => {
      const g = window.__rt.game;
      g.player.slots[g.player.sel] = null;
      window.__rt.stand(cam.camX, cam.camZ, 0, 0);
      const { yaw, pitch } = g.player.walker.lookAt(cam.targetX, cam.targetY, cam.targetZ);
      g.input.lookYaw = yaw;
      g.input.lookPitch = pitch;
      g.simulate(0.15);
    }, mechBefore);
    await takeShot(page, '09_mech_before_repair.png');

    // Now repair engine, radiator, and tire (+ companion rim!) using real nd_engine_kit & nd_tire_kit!
    const mechAfter = await page.evaluate(() => {
      const g = window.__rt.game;
      const v = g.vehicles[0];
      const snap = (p) => ({ cond: p.cond, dirt: p.dirt, rust: p.rust, crust: p.crust });
      const repairMount = (kitId, mountId) => {
        window.__rt.hold(`item:${kitId}`);
        window.__rt.aim(0, mountId, 1.4);
        g.mouseDown(0);
        for (let i = 0; i < 120 && g.player.held !== null; i++) g.step(1 / 60, 1);
        g.mouseUp(0);
      };
      // Capture exact post-repair spotless state on the exact frame each kit completes
      repairMount('nd_engine_kit', 'engine');
      const engImmediate = snap(v.build.parts.engine);
      repairMount('nd_engine_kit', 'radiator');
      const radImmediate = snap(v.build.parts.radiator);
      repairMount('nd_tire_kit', 'hub_FL');
      const tireImmediate = snap(v.build.parts.hub_FL.sub.tire);
      const rimImmediate = snap(v.build.parts.hub_FL);
      v.view.refresh();
      window.__rt.simulate(0.35);
      return {
        immediate: { eng: engImmediate, rad: radImmediate, tire: tireImmediate, rim: rimImmediate },
        settled: {
          eng: snap(v.build.parts.engine),
          rad: snap(v.build.parts.radiator),
          tire: snap(v.build.parts.hub_FL.sub.tire),
          rim: snap(v.build.parts.hub_FL),
        },
      };
    });
    const exactSpotless = (x) => x.dirt === 0 && x.rust === 0 && x.crust === 0;
    const staysClean = (x) => x.dirt < 1e-4 && x.rust < 1e-4 && x.crust < 1e-4;
    ok(
      exactSpotless(mechAfter.immediate.eng) &&
        exactSpotless(mechAfter.immediate.rad) &&
        exactSpotless(mechAfter.immediate.tire) &&
        exactSpotless(mechAfter.immediate.rim) &&
        staysClean(mechAfter.settled.eng) &&
        staysClean(mechAfter.settled.rad) &&
        staysClean(mechAfter.settled.tire) &&
        staysClean(mechAfter.settled.rim) &&
        mechAfter.immediate.eng.cond >= 0.74 &&
        mechAfter.immediate.rad.cond >= 0.74 &&
        mechAfter.immediate.tire.cond >= 0.74,
      `Repair kits restored engine, radiator, tire AND companion rim to spotless dirt=rust=crust=0 (${JSON.stringify(mechAfter)})`,
    );

    // Frame After shot from the EXACT same camera pose!
    await page.evaluate(({ cam }) => {
      const g = window.__rt.game;
      g.player.slots[g.player.sel] = null;
      window.__rt.stand(cam.camX, cam.camZ, 0, 0);
      const { yaw, pitch } = g.player.walker.lookAt(cam.targetX, cam.targetY, cam.targetZ);
      g.input.lookYaw = yaw;
      g.input.lookPitch = pitch;
      g.simulate(0.15);
    }, mechBefore);
    await takeShot(page, '10_mech_after_repair.png');

    const dErr = await page.evaluate(() => window.__rt.lastError);
    ok(!dErr, `Daylight session zero runtime frame errors (lastError=${JSON.stringify(dErr)})`);
    for (const e of errors) allErrors.push(`[daylight] ${e}`);
    await page.context().close();
  }

  const realErrors = allErrors.filter((e) => !/favicon|net::ERR_ABORTED/.test(e));
  ok(realErrors.length === 0, `Zero console/page errors across all sessions (${realErrors.join(' | ')})`);
} catch (e) {
  fail(e.stack ?? e.message);
} finally {
  await browser.close();
  await server.close();
}

console.log(bad ? `round5_verify: ${bad} FAILED` : 'round5_verify: ALL PASSED');
process.exit(bad ? 1 : 0);
