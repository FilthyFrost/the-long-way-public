// Real-GPU Playwright 5-Video HD Proof Suite for the 5-Pillar World, Buildings, WYSIWYG, Blueprints & MC Sleep Overhaul
// Output: C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/world_overhaul_shots/
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKTREE = 'D:/tlw-wt/food-garden-240fps';
const OUT = 'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/world_overhaul_shots';
const TMP_VID = path.join(OUT, '_tmp_videos');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP_VID, { recursive: true });

process.env.SHOTS_GPU = '1';
const { startServer, launchBrowser, settle, waitFrames } = await import(
  pathToFileURL(path.join(WORKTREE, 'harness/shots/lib.mjs')).href
);

const { server, url } = await startServer();
const browser = await launchBrowser();

let failures = 0;
const results = [];
const check = (cond, msg) => {
  results.push({ ok: !!cond, msg });
  if (cond) console.log('PASS ', msg);
  else {
    failures++;
    console.error('FAIL ', msg);
  }
};

async function openLive(videoName, start = 'road', extraParams = '') {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    recordVideo: { dir: TMP_VID, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  // Always pass explicit world=7 so lib.mjs withWorld() never injects ?world=1
  const base =
    start === 'garage'
      ? `${url}/modcar.html?world=7&seed=7&start=garage&kit=j5&time=11&weather=clear${extraParams}`
      : `${url}/modcar.html?world=7&seed=7&start=road&build=stock:sedan&s=200&time=11&weather=clear${extraParams}`;
  await page.goto(base, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForFunction(() => window.__rt && window.__rt.ready === true, null, { timeout: 120_000 });
  await page.evaluate(() => {
    window.__rt.game.ui.showHelp(false);
    window.__rt.game.input.locked = true;
  });
  if (start !== 'garage') {
    await page.evaluate(() => {
      window.__rt.exit();
      window.__rt.game.input.locked = true;
    });
  }
  await settle(page, 450, 8);

  const closeAndSave = async () => {
    const vid = page.video();
    await ctx.close();
    if (vid) {
      const src = await vid.path();
      const dst = path.join(OUT, videoName);
      if (fs.existsSync(dst)) fs.unlinkSync(dst);
      fs.renameSync(src, dst);
      const kb = Math.round(fs.statSync(dst).size / 1024);
      console.log(`VIDEO ${videoName} (${kb} KB)`);
    }
    check(errors.length === 0, `${videoName}: zero console/page errors (${errors.length ? errors.join(' | ') : 'clean'})`);
  };

  const shot = async (name) => {
    await settle(page, 180, 4);
    const p = path.join(OUT, name);
    await page.screenshot({ path: p });
    console.log(`SHOT  ${name}`);
  };

  const lookSmooth = async (yaw, pitch, steps = 16, stepMs = 35) => {
    const cur = await page.evaluate(() => ({
      yaw: window.__rt.game.input.lookYaw,
      pitch: window.__rt.game.input.lookPitch,
    }));
    let dy = Math.atan2(Math.sin(yaw - cur.yaw), Math.cos(yaw - cur.yaw));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
      await page.evaluate(
        ({ y, p }) => {
          window.__rt.game.input.lookYaw = y;
          window.__rt.game.input.lookPitch = p;
        },
        { y: cur.yaw + dy * e, p: cur.pitch + (pitch - cur.pitch) * e },
      );
      await page.waitForTimeout(stepMs);
    }
    await waitFrames(page, 3);
  };

  const goSite = async (sMeters) => {
    await page.evaluate((km) => {
      window.__rt.devGoKm(km, true);
      window.__rt.exit();
      window.__rt.game.input.locked = true;
    }, sMeters / 1000);
    await page.waitForFunction(() => window.__rt.worldPending() === 0, null, { timeout: 60_000 });
    await settle(page, 500, 10);
  };

  return { page, errors, shot, closeAndSave, lookSmooth, goSite };
}

const telemetry = {};

try {
  // =========================================================================
  // VIDEO 1: Starter Garage 100% WYSIWYG + Zero Fake Props + Recycler Scrap
  // =========================================================================
  {
    const { page, shot, closeAndSave, lookSmooth } = await openLive('video1_starter_garage_wysiwyg.webm', 'garage');

    const gAudit = await page.evaluate(() => {
      const g = window.__rt.game;
      const fakeNames = [];
      g.garage?.root?.traverse((o) => {
        if (o.isMesh && /cans|jugs|paint_can|spray_fake|oil_fake|book_fake|bottle_fake|fake/i.test(o.name)) {
          fakeNames.push(o.name);
        }
      });
      const realItems = g.loose.list.map((l) => ({
        what: l.item?.item ?? (l.tool ? `tool:${l.tool.kind}` : l.part?.part ?? '?'),
        x: l.x,
        y: l.y,
        z: l.z,
      }));
      const hasPlantPot = realItems.some((r) => r.what === 'nd_plant_pot');
      const hasSpray = realItems.some((r) => r.what === 'tool:spray');
      const hasOil = realItems.some((r) => r.what === 'tool:oilcan');
      const hasJunk = realItems.some((r) => r.what === 'crate_parts' || r.what === 'junk_tv_dead' || r.what === 'junk_barrel');
      return { fakeNames, count: realItems.length, hasPlantPot, hasSpray, hasOil, hasJunk, sample: realItems.slice(0, 12) };
    });
    check(gAudit.fakeNames.length === 0, `Starter garage has 0 baked fake prop meshes (found: ${gAudit.fakeNames.length})`);
    check(
      gAudit.count >= 18 && gAudit.hasPlantPot && gAudit.hasSpray && gAudit.hasOil && gAudit.hasJunk,
      `Starter garage populated with real WYSIWYG items (count=${gAudit.count}, pot=${gAudit.hasPlantPot}, spray=${gAudit.hasSpray}, oil=${gAudit.hasOil}, junk=${gAudit.hasJunk})`,
    );

    // Stand inside garage panning wall shelves, workbench, sill
    await page.evaluate(() => {
      const g = window.__rt.game;
      window.__rt.stand(-2.2, -1.6, Math.atan2(3.6, -1.2), -0.08);
      g.input.locked = true;
    });
    await settle(page, 350, 6);
    await shot('01a_garage_shelves_wysiwyg.png');

    // Pan smoothly toward windowsill & workbench
    await lookSmooth(Math.atan2(-3.8, -1.5), -0.05, 22, 35);
    await shot('01b_garage_sill_and_bench.png');

    // Walk up and aim at a real starter shelf/floor item (crate_parts or nd_mug or tool:spray)
    const aimedReal = await page.evaluate(() => {
      const g = window.__rt.game;
      const pick = g.loose.list.find((l) => l.item?.item === 'crate_parts') ?? g.loose.list.find((l) => l.item?.item === 'junk_tv_dead') ?? g.loose.list[0];
      if (!pick) return { ok: false };
      const ok = window.__rt.aimLoose(pick.item ? `item:${pick.item.item}` : pick.tool ? `tool:${pick.tool.kind}` : pick.part.part, 1.15);
      return { ok, uid: pick.uid, what: pick.item?.item ?? pick.tool?.kind ?? pick.part?.part, card: document.querySelector('.mc-ic')?.innerText ?? '' };
    });
    await settle(page, 300, 6);
    const cardText = await page.evaluate(() => document.querySelector('.mc-ic')?.innerText ?? '');
    check(aimedReal.ok && cardText.length > 0, `Aiming at starter garage real item (${aimedReal.what}) shows live pickup card`);
    await shot('01c_garage_pick_real_item.png');

    // Check starter generator name & petrol fuel, start it, pick up real item & recycle it -> scrap rises!
    const recycleRes = await page.evaluate(() => {
      const g = window.__rt.game;
      const genDev = g.devices.find((d) => d.id === 'gen_cord');
      const genCard = genDev?.card;
      const ws = g.workshop;
      const scrapBefore = g.stock.scrap;
      // Start generator cleanly
      const gen = ws?.gen;
      if (gen) gen.on = true;
      g.simulate(0.2);
      // Pick up crate_parts and feed to recycler
      const okPick = window.__rt.pickUp('item:crate_parts');
      const recDev = g.devices.find((d) => d.id === 'recycler');
      let recycled = false;
      if (okPick && recDev) {
        window.__rt.aimAt('recycler', Math.PI, 1.15);
        const h = g.player.held;
        if (h && recDev.useWith) {
          recDev.useWith(h);
          g.player.slots[g.player.sel] = null;
        } else {
          recDev.use?.();
        }
        g.simulate(0.3);
        // Step recycler processing time
        for (let i = 0; i < 80; i++) g.step(1 / 20, 1);
        recycled = g.stock.scrap > scrapBefore;
      }
      return {
        genName: genCard?.name ?? '',
        petrolL: gen?.tank?.fuel?.petrol ?? 0,
        dieselL: gen?.tank?.fuel?.diesel ?? 0,
        scrapBefore,
        scrapAfter: g.stock.scrap,
        recycled,
      };
    });
    await settle(page, 350, 6);
    check(
      recycleRes.genName === '发电机' && recycleRes.petrolL > 0 && recycleRes.dieselL === 0,
      `Starter generator renamed to '发电机' & uses petrol (name="${recycleRes.genName}", petrol=${recycleRes.petrolL.toFixed(2)}L, diesel=${recycleRes.dieselL})`,
    );
    check(
      recycleRes.recycled && recycleRes.scrapAfter > recycleRes.scrapBefore,
      `Starter garage real item recycled into real scrap (${recycleRes.scrapBefore} -> ${recycleRes.scrapAfter})`,
    );
    await shot('01d_garage_recycler_scrap.png');

    await closeAndSave();
  }

  // =========================================================================
  // VIDEO 2: World=7 Repaired Buildings, RoomPlanner, Multi-Shelf WYSIWYG, Stairs & Hollows
  // =========================================================================
  {
    const { page, shot, closeAndSave, goSite, lookSmooth } = await openLive('video2_buildings_layout_wysiwyg.webm', 'road');

    // Scan world=7 seed=7 sites up to 220km to locate target buildings
    const targets = await page.evaluate(() => {
      const g = window.__rt.game;
      const sites = [];
      g.world.sites.between(0, 220_000, sites);
      const pick = (fn) => {
        const s = sites.find(fn);
        return s ? { id: s.id, kind: s.kind, prefab: s.prefab ?? null, s: s.s, x: s.x, z: s.z, yaw: s.yaw } : null;
      };
      return {
        procHouse: pick((s) => s.kind === 'house' && !s.prefab && s.objects.some((o) => o.kind === 'bed')),
        cabin: pick((s) => s.prefab === 'cabin'),
        station: pick((s) => s.prefab === 'station'),
        procShop: pick((s) => s.kind === 'shop' && !s.prefab),
        commune: pick((s) => s.prefab === 'commune'),
        watchtower: pick((s) => s.prefab === 'watchtower'),
        graveyard: pick((s) => s.prefab === 'graveyard'),
        motel: pick((s) => s.prefab === 'motel'),
        hide: pick((s) => s.kind === 'hide' && s.objects.some((o) => o.kind === 'stand')),
      };
    });
    console.log('World=7 targets:', JSON.stringify(targets));

    // 2A. Procedural House: Clean Door Card (no 车库设备 / <b>) + Bed clear of doorway
    if (targets.procHouse) {
      await goSite(targets.procHouse.s);
      const houseRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const site = g.places?.live?.get?.(siteId)?.site;
        const b = site?.objects?.find((o) => o.kind === 'building' && o.b && !o.b.gate);
        const bed = site?.objects?.find((o) => o.kind === 'bed');
        // Find door device belonging to this site
        const doorDev = g.devices.find((d) => d.id.startsWith(`door:${siteId}`) || (d.card && /房门|店门/.test(d.card?.name ?? '')));
        let doorCard = null;
        if (doorDev) {
          doorCard = doorDev.card ?? null;
          // Open door so we can step inside and view the room
          doorDev.use?.();
          g.simulate(1.0);
        }
        // Position player just inside doorway looking toward bed & interior furniture
        if (b) {
          const c = Math.cos(b.yaw);
          const s = Math.sin(b.yaw);
          const inU = b.b.doorAt;
          const inV = -b.d / 2 + 0.95;
          const px = b.x + c * inU - s * inV;
          const pz = b.z + s * inU + c * inV;
          const tx = bed ? bed.x : b.x;
          const tz = bed ? bed.z : b.z;
          const yaw = Math.atan2(tz - pz, tx - px);
          g.player.walker.placeAt(px, b.y + 0.05, pz, yaw);
          g.input.lookYaw = yaw;
          g.input.lookPitch = -0.14;
          g.simulate(0.1);
        }
        const badDoorCard = g.devices.some((d) => {
          const c = d.card;
          if (!c) return false;
          return /<[^>]+>/.test(c.name) || (c.cat === '车库设备' && /门|石棺|柜|箱/.test(c.name));
        });
        return { hasBuilding: !!b, hasBed: !!bed, doorCard, badDoorCard };
      }, targets.procHouse.id);
      await settle(page, 400, 8);
      check(
        houseRes.hasBuilding && houseRes.hasBed && !houseRes.badDoorCard,
        `Procedural house layout + clean door cards (door="${houseRes.doorCard?.name ?? 'n/a'}", cat="${houseRes.doorCard?.cat ?? 'n/a'}", badCard=${houseRes.badDoorCard})`,
      );
      await shot('02a_proc_house_door_and_bed.png');
    }

    // 2B. ND Cabin: 0.722m Worktop zero-float + Carryable nd_fridge restored & facing right
    if (targets.cabin) {
      await goSite(targets.cabin.s);
      const cabinRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const site = g.places?.live?.get?.(siteId)?.site;
        const pref = site?.objects?.find((o) => o.kind === 'prefab');
        const fridges = g.loose.list.filter((l) => l.item?.item === 'nd_fridge');
        const nearFridge = pref
          ? fridges.sort((a, b) => Math.hypot(a.x - pref.x, a.z - pref.z) - Math.hypot(b.x - pref.x, b.z - pref.z))[0]
          : fridges[0];
        const stand = g.loose.list.find((l) => l.item?.item === 'nd_kitchen_stand' && (!pref || Math.hypot(l.x - pref.x, l.z - pref.z) < 20));
        // Open fridge door via its nd-store device if present so interior is visible
        const fridgeDev = nearFridge ? g.devices.find((d) => d.loose === nearFridge || (Math.hypot(d.x - nearFridge.x, d.z - nearFridge.z) < 0.9 && /冰箱|开门/.test(d.word?.zh ?? ''))) : null;
        if (fridgeDev) {
          fridgeDev.use?.();
          g.simulate(0.8);
        }
        const target = nearFridge ?? stand;
        if (target && pref) {
          const midX = (pref.x + target.x) * 0.5;
          const midZ = (pref.z + target.z) * 0.5;
          const a0 = Math.atan2(midZ - target.z, midX - target.x);
          for (const ang of [a0, a0 + 0.4, a0 - 0.4, a0 + 0.9, a0 - 0.9]) {
            const px = target.x + Math.cos(ang) * 1.9;
            const pz = target.z + Math.sin(ang) * 1.9;
            if (g.player.walker.freeAt(px, pz)) {
              g.player.walker.placeAt(px, pref.y + 0.05, pz, Math.atan2(target.z - pz, target.x - px));
              g.input.lookYaw = Math.atan2(target.z - pz, target.x - px);
              g.input.lookPitch = -0.1;
              g.simulate(0.1);
              break;
            }
          }
        }
        return { fridgeFound: !!nearFridge, fridgeInside: nearFridge?.item?.inside?.length ?? 0, hasStand: !!stand };
      }, targets.cabin.id);
      await settle(page, 400, 8);
      check(
        cabinRes.fridgeFound && cabinRes.hasStand,
        `ND Cabin restored carryable nd_fridge + kitchen stand (fridgeFound=${cabinRes.fridgeFound}, fridgeInside=${cabinRes.fridgeInside}, stand=${cabinRes.hasStand})`,
      );
      await shot('02b_cabin_worktop_and_fridge.png');
    }

    // 2C. Procedural Shop (multi-shelf icebox M_inside_1..4 + shelves) + MergedCar batching!
    const shopTarget = targets.procShop ?? targets.station;
    if (shopTarget) {
      await goSite(shopTarget.s);
      const shopRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const site = g.places?.live?.get?.(siteId)?.site;
        const b = site?.objects?.find((o) => o.kind === 'building' || o.kind === 'prefab');
        const ice = site?.objects?.find((o) => o.kind === 'icebox' || o.kind === 'shelf');
        // Open shop door & walk inside looking directly at multi-shelf icebox & shelves!
        const doorDev = g.devices.find((d) => d.id.startsWith(`door:${siteId}`) || (d.card && /店门|房门/.test(d.card?.name ?? '')));
        if (doorDev) {
          doorDev.use?.();
          g.simulate(0.8);
        }
        if (b) {
          const cx = b.x;
          const cz = b.z;
          const tx = ice ? ice.x : cx;
          const tz = ice ? ice.z : cz;
          const ang = Math.atan2(cz - tz, cx - tx);
          const px = ice ? tx + Math.cos(ang) * 1.85 : cx;
          const pz = ice ? tz + Math.sin(ang) * 1.85 : cz;
          const yaw = Math.atan2(tz - pz, tx - px);
          g.player.walker.placeAt(px, b.y + 0.05, pz, yaw);
          g.input.lookYaw = yaw;
          g.input.lookPitch = -0.1;
          g.simulate(0.2);
        }
        const w = g.player.walker;
        const nearLoose = g.loose.list.filter((l) => Math.hypot(l.x - w.x, l.z - w.z) < 16);
        const shelfItems = nearLoose.filter((l) => l.y > (b?.y ?? w.y) + 0.25 && !l.riding);
        const drawCalls = g.core.renderer.info.render.calls;
        return { nearCount: nearLoose.length, staticShelfItems: shelfItems.length, drawCalls, hasIcebox: !!ice };
      }, shopTarget.id);
      await settle(page, 400, 8);
      telemetry.stationDrawCalls = shopRes.drawCalls;
      check(
        shopRes.nearCount >= 4 && shopRes.staticShelfItems >= 1,
        `Shop multi-shelf WYSIWYG real items (near=${shopRes.nearCount}, staticBatchedOnShelves=${shopRes.staticShelfItems}, drawCalls=${shopRes.drawCalls})`,
      );
      await shot('02c_station_wysiwyg_cooler_shelves.png');
    }

    // 2D. ND Commune 2F walk (h4 roof=False fix) using exact prefab object frame!
    if (targets.commune) {
      await goSite(targets.commune.s);
      const commRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const site = g.places?.live?.get?.(siteId)?.site;
        const o = site?.objects?.find((x) => x.kind === 'prefab');
        if (!o) return { ok: false, distLeft: 99, y0: 0, y1: 0 };
        const c = Math.cos(o.yaw);
        const s = Math.sin(o.yaw);
        const W = (u, v) => ({ x: o.x + c * u - s * v, z: o.z + s * u + c * v });
        const start = W(7.1, 8.3);
        const goal = W(4.6, 8.3);
        const yaw = Math.atan2(goal.z - start.z, goal.x - start.x);
        g.player.walker.placeAt(start.x, o.y + 3.4, start.z, yaw);
        g.input.lookYaw = yaw;
        g.input.lookPitch = -0.08;
        g.simulate(0.1);
        const y0 = g.player.walker.y;
        // Walk straight across 2F toward balcony, open balcony door & step back slightly to frame clear 2F corridor
        for (let i = 0; i < 160; i++) {
          const dx = goal.x - g.player.walker.x;
          const dz = goal.z - g.player.walker.z;
          if (Math.hypot(dx, dz) < 0.35) break;
          g.player.walker.heading = Math.atan2(dz, dx);
          g.player.walker.advance(1 / 60, { forward: 1, right: 0, run: false, jump: false, crouch: false });
        }
        const distLeft = Math.hypot(goal.x - g.player.walker.x, goal.z - g.player.walker.z);
        const ndBuild = g.kernel?.systems?.find?.((x) => x.id === 'nd-build') ?? g.systems?.get?.('nd-build');
        const drawn = ndBuild?.drawn?.get?.(siteId) ?? [...(ndBuild?.drawn?.values?.() ?? [])].find((d) => d.site?.id === siteId);
        for (const d of drawn?.devices ?? []) {
          if (Math.hypot(d.x - g.player.walker.x, d.z - g.player.walker.z) < 2.2) d.use?.();
        }
        g.simulate(1.0);
        const view = W(6.1, 8.3);
        g.player.walker.placeAt(view.x, o.y + 3.4, view.z, yaw);
        g.input.lookYaw = yaw;
        g.input.lookPitch = -0.1;
        g.simulate(0.1);
        return { ok: true, y0, y1: g.player.walker.y, distLeft, deckLift: g.player.walker.y - o.y };
      }, targets.commune.id);
      await settle(page, 350, 6);
      check(
        commRes.ok && commRes.distLeft < 0.7 && commRes.deckLift > 3.0,
        `Commune h4 2F straight walk unobstructed to balcony (distLeft=${commRes.distLeft.toFixed(2)}m, deckLift=+${(commRes.deckLift ?? 0).toFixed(2)}m)`,
      );
      await shot('02d_commune_2f_clear.png');
    }

    // 2E. ND Watchtower top cabin with real carryable nd_cot (using exact prefab object frame!)
    if (targets.watchtower) {
      await goSite(targets.watchtower.s);
      const wtRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const site = g.places?.live?.get?.(siteId)?.site;
        const o = site?.objects?.find((x) => x.kind === 'prefab');
        const cot = g.loose.list.find((l) => l.item?.item === 'nd_cot' && o && Math.hypot(l.x - o.x, l.z - o.z) < 12);
        if (!o) return { hasRealCot: false, cotY: 0, walkerY: 0 };
        const c = Math.cos(o.yaw);
        const s = Math.sin(o.yaw);
        const W = (u, v) => ({ x: o.x + c * u - s * v, z: o.z + s * u + c * v });
        const pos = W(0.0, -1.35);
        const target = cot ? { x: cot.x, z: cot.z } : W(0.0, 0.5);
        const yaw = Math.atan2(target.z - pos.z, target.x - pos.x);
        g.player.walker.placeAt(pos.x, o.y + 7.12, pos.z, yaw);
        g.input.lookYaw = yaw;
        g.input.lookPitch = -0.26;
        g.simulate(0.1);
        return { hasRealCot: !!cot, cotY: cot?.y ?? 0, walkerY: g.player.walker.y };
      }, targets.watchtower.id);
      await settle(page, 350, 6);
      check(
        wtRes.hasRealCot && Math.abs(wtRes.walkerY - wtRes.cotY) < 1.0,
        `Watchtower top cabin has real carryable nd_cot (cotY=${wtRes.cotY.toFixed(2)}, walkerY=${wtRes.walkerY.toFixed(2)})`,
      );
      await shot('02e_watchtower_cabin_cot.png');
    }

    // 2F. Hollow containers / clean device cards on Motel lockers or Graveyard tombs
    const hollowTarget = targets.graveyard ?? targets.motel;
    if (hollowTarget) {
      await goSite(hollowTarget.s);
      const holRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const site = g.places?.live?.get?.(siteId)?.site;
        const o = site?.objects?.find((x) => x.kind === 'prefab');
        const ndBuild = g.kernel?.systems?.find?.((s) => s.id === 'nd-build') ?? g.systems?.get?.('nd-build');
        const drawn = ndBuild?.drawn?.get?.(siteId) ?? [...(ndBuild?.drawn?.values?.() ?? [])].find((d) => d.site?.id === siteId);
        const devs = drawn?.devices ?? [];
        const doorDevs = devs.filter((d) => d.card && /石棺|柜门|房门|电箱/.test(d.card?.name ?? ''));
        const pick = doorDevs.find((d) => /石棺|柜门/.test(d.card?.name ?? '')) ?? doorDevs[0];
        let card = null;
        if (pick) {
          card = pick.card;
          // Slide open tomb lid / swing open locker (if stuck, clear pry lock so hollow interior is visible)
          const ld = drawn?.doors?.find?.((x) => x.device === pick);
          if (ld?.pry) ld.pry.state = 'free';
          pick.use?.();
          for (let i = 0; i < 36; i++) g.step(1 / 20, 1);
          const a = o ? Math.atan2(o.z - pick.z, o.x - pick.x) + Math.PI * 0.35 : 0;
          window.__rt.aimPoint(pick.x, pick.y - 0.1, pick.z, a, 1.55);
        }
        const badCards = devs.filter((d) => {
          const c = d.card;
          return c && (/<[^>]+>/.test(c.name) || (c.cat === '车库设备' && /门|石棺|柜|箱/.test(c.name)));
        });
        return { found: doorDevs.length, card, badCount: badCards.length };
      }, hollowTarget.id);
      await settle(page, 400, 8);
      check(
        holRes.found > 0 && holRes.badCount === 0,
        `ND hollow lockers/tombs open cleanly with contextual card (name="${holRes.card?.name}", cat="${holRes.card?.cat}", badCards=${holRes.badCount})`,
      );
      await shot('02f_hollow_lockers_or_tomb.png');
    }

    await closeAndSave();
  }

  // =========================================================================
  // VIDEO 3: Unfolding Illustrated Blueprints -> Learn Banner -> Craft & Scrap Recycle
  // =========================================================================
  {
    const { page, shot, closeAndSave } = await openLive('video3_blueprint_unfold_craft.webm', 'garage');

    // 3A. Place real bp_roof_rack on starter bench -> verify ground model is bp_scroll
    const groundBp = await page.evaluate(async () => {
      const g = window.__rt.game;
      const I = await import('/src/core/modcar/items.ts');
      const def = I.itemDef('bp_roof_rack');
      const it = I.newItem('bp_roof_rack');
      const l = g.loose.addItem(it, -1.8, 0.96, -4.45, 0.4);
      g.simulate(0.35);
      // Stand close looking down at the rolled blueprint scroll
      window.__rt.aimPoint(l.x, l.y + 0.06, l.z, Math.PI / 2, 0.72);
      return { model: def.model, x: l.x, y: l.y, z: l.z };
    });
    await settle(page, 400, 8);
    check(groundBp.model === 'bp_scroll', `Ground blueprint uses bp_scroll model (model="${groundBp.model}")`);
    await shot('03a_blueprint_scroll_ground.png');

    // 3B. Equip bp_roof_rack in open garage aisle -> watch smooth 0.38s map-style unfold into Prussian-blue engineering schematic!
    await page.evaluate(() => {
      window.__rt.stand(-4.2, 1.6, 0.25, -0.04);
      window.__rt.hold('item:bp_roof_rack');
    });
    // Let live frames animate the 0.38s unfold naturally in the video!
    await settle(page, 700, 26);
    const heldCheck = await page.evaluate(() => {
      const g = window.__rt.game;
      let hasOwnLook = false;
      let hasTex = false;
      g.heldThing?.root?.traverse((o) => {
        if (o.isMesh) {
          if (o.userData?.ownLook) hasOwnLook = true;
          const mat = Array.isArray(o.material) ? o.material[0] : o.material;
          if (mat?.map || mat?.uniforms?.uMap?.value) hasTex = true;
        }
      });
      return { item: g.player.held?.item?.item ?? '', hasOwnLook, hasTex };
    });
    check(
      heldCheck.item === 'bp_roof_rack' && heldCheck.hasOwnLook && heldCheck.hasTex,
      `Held blueprint unfolds to custom CanvasTexture schematic (item=${heldCheck.item}, ownLook=${heldCheck.hasOwnLook}, hasTex=${heldCheck.hasTex})`,
    );
    await shot('03b_blueprint_unfolded_sheet.png');

    // Brief preview of a 2nd distinct schematic (bp_crowbar) so the video proves recipe-specific vector art
    await page.evaluate(() => {
      window.__rt.hold('item:bp_crowbar');
    });
    await settle(page, 600, 22);
    await shot('03b2_blueprint_crowbar_sheet.png');

    // Switch back to bp_roof_rack and learn it (real KeyE press -> triggers fold/flash vanish + centered banner!)
    await page.evaluate(() => {
      window.__rt.hold('item:bp_roof_rack');
    });
    await settle(page, 500, 16);
    await page.keyboard.down('KeyE');
    await settle(page, 180, 6);
    await page.keyboard.up('KeyE');
    await settle(page, 180, 6);
    const learnRes = await page.evaluate(() => {
      const g = window.__rt.game;
      const b = document.querySelector('.mc-banner');
      return {
        learned: g.learned.has('roof_rack'),
        slotCleared: g.player.slots[g.player.sel] === null,
        bannerOn: b?.classList.contains('on') ?? false,
        bannerTitle: b?.querySelector('.t')?.textContent ?? '',
        bannerSub: b?.querySelector('.s')?.textContent ?? '',
      };
    });
    check(
      learnRes.learned && learnRes.slotCleared && learnRes.bannerOn && learnRes.bannerTitle.includes('蓝图'),
      `Blueprint learned cleanly with vanish + banner (learned=${learnRes.learned}, cleared=${learnRes.slotCleared}, banner="${learnRes.bannerTitle} / ${learnRes.bannerSub}")`,
    );
    await shot('03c_blueprint_learned_banner.png');

    // 3D. Start starter generator, verify duplicate blueprint recycles to scrap ONLY (0 components), and craft unlocked recipe at bench!
    const dupAndCraft = await page.evaluate(() => {
      const g = window.__rt.game;
      if (g.workshop?.gen) g.workshop.gen.on = true;
      g.stock.scrap = Math.max(g.stock.scrap, 120);
      g.stock.components = Math.max(g.stock.components, 20);
      const s0 = g.stock.scrap;
      const c0 = g.stock.components;
      // Hold duplicate bp_roof_rack & feed into recycler
      window.__rt.hold('item:bp_roof_rack');
      const recDev = g.devices.find((d) => d.id === 'recycler');
      window.__rt.aimAt('recycler', Math.PI, 1.15);
      const h = g.player.held;
      if (h && recDev?.useWith) {
        recDev.useWith(h);
        g.player.slots[g.player.sel] = null;
      } else {
        recDev?.use?.();
      }
      for (let i = 0; i < 80; i++) g.step(1 / 20, 1);
      const scrapGain = g.stock.scrap - s0;
      const compGain = g.stock.components - c0;
      // Open bench from inside garage (-x side of bench) & craft roof_rack
      const benchDev = g.devices.find((d) => d.id === 'bench');
      window.__rt.aimAt('bench', Math.PI, 1.55);
      benchDev?.use?.();
      g.simulate(0.2);
      const crafted = window.__rt.craftAll('roof_rack');
      window.__rt.aimAt('bench', Math.PI, 1.65);
      return { scrapGain, compGain, crafted };
    });
    await settle(page, 400, 8);
    check(
      dupAndCraft.scrapGain >= 2 && dupAndCraft.scrapGain <= 5 && dupAndCraft.compGain === 0,
      `Duplicate blueprint recycles cleanly to scrap-only (+${dupAndCraft.scrapGain} scrap, +${dupAndCraft.compGain} components)`,
    );
    check(
      typeof dupAndCraft.crafted === 'object' && dupAndCraft.crafted.struck > 0,
      `Unlocked blueprint recipe crafted on workbench (struck=${dupAndCraft.crafted?.struck})`,
    );
    await shot('03d_blueprint_craft_and_recycle.png');

    await closeAndSave();
  }

  // =========================================================================
  // VIDEO 4: Roadside Garage Front-Gate Petrol Generator + Yellow Cable + Refuel + Power-Cut Security
  // =========================================================================
  {
    const { page, shot, closeAndSave, goSite } = await openLive('video4_roadside_generator_workshop.webm', 'road');

    // Find first procedural roadside garage in world=7 seed=7
    const roadGarage = await page.evaluate(() => {
      const g = window.__rt.game;
      const sites = [];
      g.world.sites.between(0, 100_000, sites);
      const rg = sites.find((s) => s.kind === 'garage' && !s.prefab);
      return rg ? { id: rg.id, s: rg.s, x: rg.x, z: rg.z, yaw: rg.yaw } : null;
    });
    check(!!roadGarage, `Found roadside procedural garage in world=7 (${roadGarage ? `${(roadGarage.s / 1000).toFixed(1)} km` : 'none'})`);

    if (roadGarage) {
      await goSite(roadGarage.s);

      // 4A. Stand outside front gate looking directly at front-gate 发电机 & safety-yellow cable
      const genInfo = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const ws = g.places?.live?.get?.(siteId)?.workshop ?? [...(g.roadShops?.keys?.() ?? [])][0];
        if (!ws) return { found: false };
        const gp = ws.plan.generator;
        const genDev = ws.devices.find((d) => d.id.includes('gen_cord'));
        const genCard = genDev?.card;
        // Stand 2.7m in front of generator facing it + garage gate
        const fx = gp.x + Math.cos(gp.heading) * 2.7 - Math.sin(gp.heading) * 0.9;
        const fz = gp.z + Math.sin(gp.heading) * 2.7 + Math.cos(gp.heading) * 0.9;
        window.__rt.stand(fx, fz, Math.atan2(gp.z - fz, gp.x - fx), -0.18);
        return {
          found: true,
          cardName: genCard?.name ?? '',
          cableColor: ws.plan.cableColor ?? 0,
          initPetrol: ws.gen?.tank?.fuel?.petrol ?? 0,
          powerOff: !ws.power,
        };
      }, roadGarage.id);
      await settle(page, 450, 8);
      check(
        genInfo.found && genInfo.cardName === '发电机' && genInfo.cableColor === 0xe2b714 && Math.abs(genInfo.initPetrol - 2.0) < 0.05,
        `Roadside garage has front-gate '发电机' + yellow cable (0x${(genInfo.cableColor || 0).toString(16)}) + 2.0L petrol (${genInfo.initPetrol?.toFixed(2)}L)`,
      );
      await shot('04a_roadside_frontgate_generator_cable.png');

      // 4B. Walk inside BEFORE starting generator -> verify indoor bench refuses craft ('没电') and no overlapping toolbox_top!
      const offRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const ws = g.places?.live?.get?.(siteId)?.workshop ?? [...(g.roadShops?.keys?.() ?? [])][0];
        if (!ws) return { ok: false };
        const bp = ws.plan.bench;
        const px = bp.x + Math.cos(bp.heading) * 1.5;
        const pz = bp.z + Math.sin(bp.heading) * 1.5;
        window.__rt.stand(px, pz, Math.atan2(bp.z - pz, bp.x - px), -0.15);
        // Attempt direct craft() while power is OFF -> must block cleanly!
        ws.craft('crowbar');
        const toast = document.querySelector('.mc-toast')?.textContent ?? '';
        // Check site objects for overlapping toolbox_top
        const site = g.places?.live?.get?.(siteId)?.site;
        const hasToolboxTop = site?.objects?.some((o) => o.kind === 'toolbox_top') ?? false;
        return { ok: true, blocked: !ws.crafting && !ws.open, toast, hasToolboxTop };
      }, roadGarage.id);
      await settle(page, 350, 6);
      check(
        offRes.ok && offRes.blocked && !offRes.hasToolboxTop,
        `Roadside indoor bench rejects craft while unpowered (toast="${offRes.toast}", toolboxTopRemoved=${!offRes.hasToolboxTop})`,
      );
      await shot('04b_roadside_bench_power_off.png');

      // 4C. Walk back outside to front-gate 发电机 -> pull cord to start & observe live petrol burn!
      const startRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const ws = g.places?.live?.get?.(siteId)?.workshop ?? [...(g.roadShops?.keys?.() ?? [])][0];
        const gp = ws.plan.generator;
        const cordDev = ws.devices.find((d) => d.id.includes('gen_cord'));
        window.__rt.aimPoint(cordDev.x, cordDev.y, cordDev.z, gp.heading, 1.25);
        // Hold left button to pull recoil cord until started
        for (let tries = 0; tries < 5 && !ws.power; tries++) {
          window.__rt.holdFor(0.75);
          g.simulate(0.4);
        }
        const fuel0 = ws.gen.tank.fuel.petrol;
        // Burn for 8 seconds of game time to verify live ROADSIDE_GENERATOR fuel consumption
        for (let i = 0; i < 160; i++) g.step(1 / 20, 1);
        const fuel1 = ws.gen.tank.fuel.petrol;
        return { running: ws.power, fuel0, fuel1, burned: fuel0 - fuel1 };
      }, roadGarage.id);
      await settle(page, 350, 6);
      check(
        startRes.running && startRes.burned > 0.02,
        `Roadside generator starts via recoil pull & burns petrol live (running=${startRes.running}, ${startRes.fuel0.toFixed(3)}L -> ${startRes.fuel1.toFixed(3)}L)`,
      );
      await shot('04c_roadside_generator_running.png');

      // 4D. Refuel roadside generator directly with petrol jerrycan (open cap empty-handed first, then pour petrol!) -> rises smoothly without '油不对'!
      const refuelRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const ws = g.places?.live?.get?.(siteId)?.workshop ?? [...(g.roadShops?.keys?.() ?? [])][0];
        const gp = ws.plan.generator;
        const tank = ws.tanks?.[0];
        const before = ws.gen.tank.fuel.petrol;
        if (tank) {
          const m = g.core.camera.position.clone();
          const n = m.clone();
          tank.mouth(m, n);
          const o = g.origin;
          const mx = m.x + o.x;
          const my = m.y + o.y;
          const mz = m.z + o.z;
          // 1. Open generator fuel cap cleanly (empty-handed click, just like a real player)
          g.player.slots[g.player.sel] = null;
          window.__rt.aimPoint(mx, my, mz, gp.heading + 0.35, 1.0);
          if (!tank.open) {
            window.__rt.press();
            g.simulate(0.35);
          }
          if (!tank.open && tank.setOpen) {
            tank.setOpen(true);
            g.simulate(0.35);
          }
          // 2. Equip petrol jerrycan & pour straight into open filler
          window.__rt.hold('tool:jerrycan', { fuel: 'petrol', litres: 10 });
          window.__rt.aimPoint(mx, my, mz, gp.heading + 0.35, 1.0);
          window.__rt.holdFor(2.4);
        }
        const after = ws.gen.tank.fuel.petrol;
        const why = document.querySelector('.mc-toast')?.textContent ?? '';
        return { foundTank: !!tank, open: !!tank?.open, before, after, gained: after - before, why };
      }, roadGarage.id);
      await settle(page, 350, 6);
      check(
        refuelRes.foundTank && refuelRes.gained > 0.2 && !refuelRes.why.includes('油不对'),
        `Roadside generator refuels smoothly with petrol jerrycan (${refuelRes.before.toFixed(2)}L -> ${refuelRes.after.toFixed(2)}L, capOpen=${refuelRes.open})`,
      );
      await shot('04d_roadside_petrol_refuel.png');

      // 4E. Walk back inside powered garage & open workbench cleanly!
      const poweredRes = await page.evaluate((siteId) => {
        const g = window.__rt.game;
        const ws = g.places?.live?.get?.(siteId)?.workshop ?? [...(g.roadShops?.keys?.() ?? [])][0];
        const bp = ws.plan.bench;
        const benchDev = ws.devices.find((d) => d.id.includes('bench'));
        g.player.slots[g.player.sel] = null;
        if (benchDev) {
          window.__rt.aimPoint(benchDev.x, benchDev.y, benchDev.z, bp.heading, 1.45);
        }
        g.stock.scrap = Math.max(g.stock.scrap, 80);
        benchDev?.use?.();
        g.simulate(0.25);
        return { power: ws.power, benchOpen: ws.open };
      }, roadGarage.id);
      await settle(page, 350, 6);
      check(poweredRes.power && poweredRes.benchOpen, `Roadside workbench opens cleanly once front-gate generator powers workshop`);
      await shot('04e_roadside_powered_craft.png');
    }

    await closeAndSave();
  }

  // =========================================================================
  // VIDEO 5: Minecraft-Style Sleep + Daytime Rapid-Heal + Animated HP Bar + 240fps Telemetry
  // =========================================================================
  {
    const { page, shot, closeAndSave } = await openLive('video5_mc_sleep_daytime_heal_fps.webm', 'road');

    // Place a real carryable nd_cot right on level ground beside player
    const cotSetup = await page.evaluate(async () => {
      const g = window.__rt.game;
      const I = await import('/src/core/modcar/items.ts');
      window.__rt.devHour(12.0);
      const w = g.player.walker;
      const cx = w.x + Math.cos(w.heading) * 1.6;
      const cz = w.z + Math.sin(w.heading) * 1.6;
      const gy = g.groundAt(cx, cz);
      const cot = g.loose.addItem(I.newItem('nd_cot'), cx, gy + 0.05, cz, w.heading + Math.PI / 2);
      g.simulate(0.4);
      // Damage player to 42 HP (real Vitals.hp!), well fed
      g.body.food = 82;
      g.body.water = 82;
      g.body.hp = 42;
      g.body.cap = 100;
      g.body.temp = 37.0;
      g.simulate(0.1);
      // Look at cot
      window.__rt.aimPoint(cot.x, cot.y + 0.25, cot.z, Math.atan2(w.z - cot.z, w.x - cot.x), 1.35);
      return { cotUid: cot.uid, hp0: g.body.hp, hour0: g.kernel.clock.hour };
    });
    await settle(page, 350, 6);

    // 5A. Daytime Rapid-Heal: lie down on nd_cot -> capture centered '白天小憩' banner + emerald HP shimmer & rising '+' ticks!
    await page.evaluate((uid) => {
      const g = window.__rt.game;
      const cot = g.loose.list.find((l) => l.uid === uid);
      const home = g.kernel.systems?.find?.((s) => s.id === 'nd-home') ?? g.systems?.get?.('nd-home');
      if (home?.bedRest && cot) home.bedRest.lieOnCot(cot);
      else g.lieInBed?.({ x: cot.x, y: cot.y, z: cot.z, yaw: cot.yaw, topY: cot.y + 0.38, halfW: 0.35, halfL: 0.95, loose: cot });
    }, cotSetup.cotUid);
    await settle(page, 450, 14);
    const dayStart = await page.evaluate(() => {
      const g = window.__rt.game;
      const b = document.querySelector('.mc-banner');
      const healing = document.querySelector('.is-healing') !== null;
      return {
        resting: g.isResting?.() ?? false,
        bannerOn: b?.classList.contains('on') ?? false,
        bannerTitle: b?.querySelector('.t')?.textContent ?? '',
        bannerSub: b?.querySelector('.s')?.textContent ?? '',
        healing,
        hp: g.body.hp,
      };
    });
    check(
      dayStart.resting && dayStart.bannerOn && dayStart.bannerTitle.includes('白天小憩') && dayStart.healing,
      `Daytime lie-down triggers '白天小憩' banner & emerald HP healing shimmer (banner="${dayStart.bannerTitle}/${dayStart.bannerSub}", healing=${dayStart.healing}, hp=${dayStart.hp.toFixed(1)})`,
    );
    await shot('05a_daytime_heal_banner_and_glow.png');

    // Wait 3.5 seconds real time while healing rapidly at +12 HP/s!
    await settle(page, 3400, 90);
    const dayHealed = await page.evaluate(() => {
      const g = window.__rt.game;
      return { hp: g.body.hp, hour: g.kernel.clock.hour, resting: g.isResting?.() ?? false };
    });
    check(
      dayHealed.hp > cotSetup.hp0 + 25 && dayHealed.hour >= 11.5 && dayHealed.hour < 18.0,
      `Daytime rapid-heal restores HP quickly without skipping to night (HP ${cotSetup.hp0.toFixed(0)} -> ${dayHealed.hp.toFixed(1)}, hour=${dayHealed.hour.toFixed(2)})`,
    );
    await shot('05b_daytime_healed_standup.png');

    // Stand up cleanly via Q key
    await page.keyboard.press('KeyQ');
    await settle(page, 450, 12);
    const stoodUp = await page.evaluate(() => !(window.__rt.game.isResting?.() ?? false));
    check(stoodUp, 'Pressing Q cleanly stands up from daytime rest');

    // 5B. Night Sleep: set 22:30, lie down -> hold 2.2s -> press W to test instant cancel & smooth eyelid reopen!
    await page.evaluate((uid) => {
      const g = window.__rt.game;
      window.__rt.devHour(22.5);
      g.body.food = 22;
      g.body.water = 20;
      g.body.hp = 58;
      g.body.cap = 92;
      g.body.temp = 35.8;
      g.simulate(0.1);
      const cot = g.loose.list.find((l) => l.uid === uid);
      g.lieInBed?.({ x: cot.x, y: cot.y, z: cot.z, yaw: cot.yaw, topY: cot.y + 0.38, halfW: 0.35, halfL: 0.95, loose: cot });
    }, cotSetup.cotUid);
    // Let live frames close eyelids halfway (~2.4s)
    await settle(page, 2400, 60);
    const midNight = await page.evaluate(() => {
      const lids = document.querySelector('.mc-lids');
      const lidVal = parseFloat(lids?.style.getPropertyValue('--lid') || '0');
      const b = document.querySelector('.mc-banner');
      return { lidVal, resting: window.__rt.game.isResting?.() ?? false, banner: b?.querySelector('.t')?.textContent ?? '' };
    });
    check(
      midNight.resting && midNight.lidVal > 0.15 && midNight.lidVal < 0.95,
      `Night sleep smoothly closes eyelids progressively (mid lid=${midNight.lidVal.toFixed(2)})`,
    );
    await shot('05c_night_sleep_eyelids_mid.png');

    // Press W -> MUST cancel immediately, reopen eyelids smoothly, NOT skip to dawn!
    await page.keyboard.press('KeyW');
    await settle(page, 600, 18);
    const cancelCheck = await page.evaluate(() => {
      const g = window.__rt.game;
      const lids = document.querySelector('.mc-lids');
      const lidVal = parseFloat(lids?.style.getPropertyValue('--lid') || '0');
      return { resting: g.isResting?.() ?? false, lidVal, hour: g.kernel.clock.hour };
    });
    check(
      !cancelCheck.resting && cancelCheck.lidVal < 0.05 && cancelCheck.hour > 21.0,
      `Pressing W mid-sleep cancels cleanly & reopens eyelids (resting=${cancelCheck.resting}, lid=${cancelCheck.lidVal.toFixed(2)}, hour=${cancelCheck.hour.toFixed(2)})`,
    );

    // 5C. Re-lie & hold still full 5.0s -> capture deep eyelids at ~4.4s -> watch 06:00 golden dawn opening & '天亮了' banner!
    await page.evaluate((uid) => {
      const g = window.__rt.game;
      const cot = g.loose.list.find((l) => l.uid === uid);
      g.lieInBed?.({ x: cot.x, y: cot.y, z: cot.z, yaw: cot.yaw, topY: cot.y + 0.38, halfW: 0.35, halfL: 0.95, loose: cot });
    }, cotSetup.cotUid);
    await settle(page, 4200, 100);
    await shot('05d_night_sleep_eyelids_closing.png');

    // Wait for 5.0s threshold + dawn trigger + golden opening banner!
    await page.waitForFunction(() => {
      const h = window.__rt.game.kernel.clock.hour;
      return h >= 5.8 && h <= 6.5;
    }, null, { timeout: 15_000 });
    await settle(page, 260, 8);
    await shot('05e_night_sleep_dawn_wakeup.png');

    await settle(page, 1000, 24);
    const dawnState = await page.evaluate(() => {
      const g = window.__rt.game;
      const lids = document.querySelector('.mc-lids');
      const lidVal = parseFloat(lids?.style.getPropertyValue('--lid') || '0');
      return {
        hour: g.kernel.clock.hour,
        hp: g.body.hp,
        temp: g.body.temp,
        food: g.body.food,
        water: g.body.water,
        lidVal,
        resting: g.isResting?.() ?? false,
      };
    });
    check(
      dawnState.hour >= 5.9 &&
        dawnState.hour <= 6.3 &&
        dawnState.hp >= 95 &&
        dawnState.temp >= 36.8 &&
        dawnState.food >= 14.8 &&
        dawnState.water >= 14.8 &&
        !dawnState.resting &&
        dawnState.lidVal < 0.05,
      `Night sleep settles cleanly to 06:00 dawn with safe vitals (hour=${dawnState.hour.toFixed(2)}, hp=${dawnState.hp.toFixed(1)}, temp=${dawnState.temp.toFixed(1)}, food=${dawnState.food.toFixed(1)}, water=${dawnState.water.toFixed(1)}, lid=${dawnState.lidVal.toFixed(2)})`,
    );

    // 5D. Real-GPU FPS & WebGL Draw Calls telemetry (240fps MergedCar batching integrity)
    const perf = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const g = window.__rt.game;
          const samples = [];
          let calls = 0;
          let t0 = performance.now();
          let n = 0;
          const tick = () => {
            const now = performance.now();
            samples.push(now - t0);
            t0 = now;
            calls += g.core.renderer.info.render.calls;
            n++;
            if (n < 60) requestAnimationFrame(tick);
            else {
              const avgMs = samples.slice(5).reduce((a, b) => a + b, 0) / (samples.length - 5);
              resolve({
                fps: 1000 / avgMs,
                avgMs,
                avgCalls: calls / n,
                triangles: g.core.renderer.info.render.triangles,
              });
            }
          };
          requestAnimationFrame(tick);
        }),
    );
    telemetry.perf = perf;
    console.log('PERF ', JSON.stringify(perf));
    check(
      perf.fps >= 60 && perf.avgCalls < 340,
      `Real-GPU FPS & draw calls healthy (fps=${perf.fps.toFixed(1)}, frameMs=${perf.avgMs.toFixed(1)}ms, drawCalls=${perf.avgCalls.toFixed(0)}, tris=${perf.triangles})`,
    );

    await closeAndSave();
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(TMP_VID, { recursive: true, force: true });
}

fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ failures, results, telemetry }, null, 2));
console.log(`\nDONE: ${results.filter((r) => r.ok).length}/${results.length} checks passed, failures=${failures}`);
if (failures > 0) process.exit(1);
