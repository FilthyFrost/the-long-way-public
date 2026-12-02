/**
 * HPMA Track B: 14 UI Screens x 3 Resolutions (1280x720, 1920x1080, 2560x1440) Pixel Metrology Harness.
 * Plus Workbench 3-Stage Spotlight (1 / 15 / 39 blueprints), Bright/Dark WCAG Canvas Contrast via pngjs,
 * Clean D3D11 GPU FPS Baseline (no recordVideo overhead), and Real-User (non-webdriver) Boot Check.
 *
 * Strictly zero edits to src/. Read-only inspection + standard runtime hooks (`window.__rt`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE_URL = 'http://127.0.0.1:5175/modcar.html';
const RUN_DIR =
  process.argv[2] ||
  'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9';
const OUT_DIR = path.join(RUN_DIR, 'ui_metrology');
const SHOT_DIR = path.join(OUT_DIR, 'screenshots');

const RESOLUTIONS = [
  { tag: '720p', width: 1280, height: 720 },
  { tag: '1080p', width: 1920, height: 1080 },
  { tag: '1440p', width: 2560, height: 1440 },
];

// All 38 learnable blueprints from src/core/modcar/crafting.ts (scraper_1 is open by default = 39 total)
const ALL_BLUEPRINTS = [
  // Ch.1 (3) -> total 4
  'crowbar', 'jerrycan', 'battery',
  // Ch.2 (6) -> total 10
  'roof_rack', 'ladder', 'grinder', 'polisher', 'bat_std', 'rad_std',
  // Ch.3 (8) -> total 18 (first 5 give total 15)
  'cot', 'wall_shelf', 'pegboard', 'tire_kit', 'rain_bucket', 'coffee_machine', 'moto_rack', 'van_bench',
  // Ch.4 (9) -> total 27
  'engine_kit', 'rad_big', 'creel', 'spoon', 'fridge', 'bat_house', 'hitch_ball', 'rod_swift', 'planter',
  // Ch.5 (8) -> total 35
  'charger', 'wheel_road', 'van_recycler', 'roof_solar', 'hob', 'shovel', 'rod_rack', 'rod_pro',
  // Ch.6 (3) + Rare (1) -> total 39
  'metal_detector', 'locker', 'rod_sea', 'rod_heron',
];

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function srgbToLin(c) {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
function relLum(r, g, b) {
  return 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
}
function wcagRatio(l1, l2) {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}
function parseCssColor(str) {
  if (!str) return null;
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/.exec(str);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}

/**
 * Sample background pixels around (bare-text HUD) or inside padding (filled/gradient controls)
 * in the captured PNG to compute accurate WCAG contrast over the live 3D WebGL scene.
 */
function sampleWcagFromPng(pngBuf, probes) {
  const png = PNG.sync.read(pngBuf);
  const { width, height, data } = png;
  const results = [];
  for (const p of probes) {
    const fg = parseCssColor(p.color) || { r: 255, g: 255, b: 255, a: 1 };
    const fgLum = relLum(fg.r, fg.g, fg.b);
    const x0 = Math.max(0, Math.floor(p.x));
    const y0 = Math.max(0, Math.floor(p.y));
    const x1 = Math.min(width - 1, Math.ceil(p.x + p.w));
    const y1 = Math.min(height - 1, Math.ceil(p.y + p.h));
    if (x1 <= x0 || y1 <= y0) continue;
    const bgSamples = [];
    const samplePixel = (x, y) => {
      const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
      const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
      const idx = (cy * width + cx) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      return { r, g, b, lum: relLum(r, g, b) };
    };

    if (p.hasOwnFill) {
      // Filled/gradient control: sample interior padding band inset 4px inside element edges (avoids border & center text glyphs)
      const inX0 = Math.min(x1 - 2, x0 + Math.min(5, Math.floor((x1 - x0) * 0.15)));
      const inX1 = Math.max(inX0 + 1, x1 - Math.min(5, Math.floor((x1 - x0) * 0.15)));
      const inY0 = Math.min(y1 - 2, y0 + Math.min(4, Math.floor((y1 - y0) * 0.18)));
      const inY1 = Math.max(inY0 + 1, y1 - Math.min(4, Math.floor((y1 - y0) * 0.18)));
      const stepX = Math.max(1, Math.floor((inX1 - inX0) / 14));
      const stepY = Math.max(1, Math.floor((inY1 - inY0) / 6));
      for (let x = inX0; x <= inX1; x += stepX) {
        bgSamples.push(samplePixel(x, inY0));
        bgSamples.push(samplePixel(x, inY1));
      }
      for (let y = inY0; y <= inY1; y += stepY) {
        bgSamples.push(samplePixel(inX0, y));
        bgSamples.push(samplePixel(inX1, y));
      }
    } else {
      // Bare text over 3D scene / parent panel: sample halo ring 3px outside glyph box
      const stepX = Math.max(1, Math.floor((x1 - x0) / 14));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 6));
      for (let x = x0; x <= x1; x += stepX) {
        bgSamples.push(samplePixel(x, Math.max(0, y0 - 3)));
        bgSamples.push(samplePixel(x, Math.min(height - 1, y1 + 3)));
      }
      for (let y = y0; y <= y1; y += stepY) {
        bgSamples.push(samplePixel(Math.max(0, x0 - 3), y));
        bgSamples.push(samplePixel(Math.min(width - 1, x1 + 3), y));
      }
    }
    bgSamples.sort((a, b) => a.lum - b.lum);
    const medPix = bgSamples[Math.floor(bgSamples.length / 2)] ?? { r: 0, g: 0, b: 0, lum: 0 };
    const maxPix = bgSamples[Math.floor(bgSamples.length * 0.85)] ?? medPix;
    const minPix = bgSamples[Math.floor(bgSamples.length * 0.15)] ?? medPix;
    const compositeFgLum = (bgPix) => {
      if (fg.a >= 0.99) return fgLum;
      const cr = fg.r * fg.a + bgPix.r * (1 - fg.a);
      const cg = fg.g * fg.a + bgPix.g * (1 - fg.a);
      const cb = fg.b * fg.a + bgPix.b * (1 - fg.a);
      return relLum(cr, cg, cb);
    };
    const rMed = wcagRatio(compositeFgLum(medPix), medPix.lum);
    const rMax = wcagRatio(compositeFgLum(maxPix), maxPix.lum);
    const rMin = wcagRatio(compositeFgLum(minPix), minPix.lum);
    const worstPix = rMax < rMin ? maxPix : minPix;
    const rWorst = Math.min(rMax, rMin);
    results.push({
      label: p.label,
      selector: p.selector,
      text: p.text,
      fgColor: p.color,
      hasOwnFill: p.hasOwnFill,
      samplingMode: p.hasOwnFill ? 'interior_padding' : 'outer_halo',
      medianBgLum: Number(medPix.lum.toFixed(3)),
      worstBgLum: Number(worstPix.lum.toFixed(3)),
      wcagMedian: rMed,
      wcagWorst: rWorst,
      passAA_normal: rMed >= 4.5,
      passAA_large: rMed >= 3.0,
    });
  }
  return results;
}

/**
 * In-page DOM metrology analyzer: measures BOTH CSS fontSize and rendered visual fontSize (accounting for `.mc-ui` transform scale),
 * icon sizes, interactive Fitts hitboxes, clipping, truncation, scroll ratios, and top-level panel overlaps.
 */
async function collectDomMetrology(page, screenMeta) {
  return page.evaluate((meta) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.querySelector('.mc-ui');
    let hudScale = 1;
    if (root) {
      const tf = getComputedStyle(root).transform;
      if (tf && tf !== 'none') {
        const m = /matrix\(([^,]+),/.exec(tf);
        if (m) hudScale = parseFloat(m[1]) || 1;
      }
    }

    const isVisible = (el) => {
      if (!el || el.nodeType !== 1) return false;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };

    const scopeEl = meta.scopeSelector ? document.querySelector(meta.scopeSelector) : root;
    const scopeFound = !!scopeEl && isVisible(scopeEl);
    const scopeRect = scopeFound ? scopeEl.getBoundingClientRect() : null;

    const scanRoot = scopeFound ? scopeEl : root || document.body;

    // 1. Typography scan across visible leaf text elements
    const cssFonts = [];
    const renderedFonts = [];
    const microTexts = [];
    const overflowEls = [];
    const clippedEls = [];
    const textProbes = [];

    const walker = document.createTreeWalker(scanRoot, NodeFilter.SHOW_TEXT);
    const seenEl = new Set();
    let tn;
    while ((tn = walker.nextNode())) {
      const txt = (tn.nodeValue || '').trim();
      if (!txt) continue;
      const el = tn.parentElement;
      if (!el || seenEl.has(el)) continue;
      seenEl.add(el);
      if (!isVisible(el)) continue;
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const inMcUi = !!el.closest('.mc-ui');
      const scale = inMcUi ? hudScale : 1;
      const cssPx = parseFloat(st.fontSize) || 0;
      const renPx = cssPx * scale;
      const pctVh = (renPx / vh) * 100;
      if (cssPx > 0) {
        cssFonts.push(cssPx);
        renderedFonts.push(renPx);
        if (cssPx < 12 || renPx < 12 || pctVh < 0.95) {
          microTexts.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className && typeof el.className === 'string' ? el.className : '').slice(0, 48),
            text: txt.slice(0, 36),
            cssPx: Number(cssPx.toFixed(1)),
            renPx: Number(renPx.toFixed(1)),
            pctVh: Number(pctVh.toFixed(2)),
          });
        }
      }
      // Check text overflow/clipping inside its own box
      const ovX = st.overflowX;
      const ovY = st.overflowY;
      if ((ovX === 'hidden' || ovX === 'clip') && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
        overflowEls.push({
          axis: 'x',
          cls: String(el.className || '').slice(0, 40),
          text: txt.slice(0, 32),
          scrollW: el.scrollWidth,
          clientW: el.clientWidth,
        });
      }
      if ((ovY === 'hidden' || ovY === 'clip') && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0) {
        overflowEls.push({
          axis: 'y',
          cls: String(el.className || '').slice(0, 40),
          text: txt.slice(0, 32),
          scrollH: el.scrollHeight,
          clientH: el.clientHeight,
        });
      }
      // Viewport edge clip check (ignore scrolled-out-of-view items inside scrollable lists)
      const inScrollable = !!el.closest('.list, .kb-scroll, .st-body, .games, .cr-panel');
      if (!inScrollable && (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2)) {
        clippedEls.push({
          cls: String(el.className || '').slice(0, 40),
          text: txt.slice(0, 32),
          rect: { x: Math.round(r.left), y: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) },
        });
      }
    }

    // 2. Icons (<img> and <svg>)
    const iconSizes = [];
    const tinyIcons = [];
    const brokenImgs = [];
    scanRoot.querySelectorAll('img, svg').forEach((el) => {
      if (!isVisible(el)) return;
      const r = el.getBoundingClientRect();
      const dim = Math.min(r.width, r.height);
      // Skip giant full-screen VFX overlays
      if (r.width > vw * 0.6 && r.height > vh * 0.6) return;
      iconSizes.push(Math.round(dim));
      if (dim < 18) {
        tinyIcons.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.className?.baseVal ?? el.className ?? '').slice(0, 40),
          w: Number(r.width.toFixed(1)),
          h: Number(r.height.toFixed(1)),
        });
      }
      if (el.tagName === 'IMG' && (!el.complete || el.naturalWidth === 0)) {
        brokenImgs.push(el.getAttribute('src')?.slice(0, 48) || 'empty');
      }
    });

    // 3. Clickable Fitts's Law hitboxes
    const clickables = [];
    const smallHitboxes = [];
    scanRoot.querySelectorAll('button, input, select, [data-eqslot], [data-pslot], .mc-craft .row, .mc-cargo .r, .mc-menu .btn, .diff-card, .wslot').forEach((el) => {
      if (!isVisible(el)) return;
      const r = el.getBoundingClientRect();
      clickables.push({ w: Math.round(r.width), h: Math.round(r.height) });
      if (r.height < 36 || r.width < 36) {
        smallHitboxes.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.className || '').slice(0, 36),
          text: (el.textContent || '').trim().slice(0, 24),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    });

    // 4. Top-level panel bounding-box overlap detection across ALL visible `.mc-ui` children
    const layerSelectors = [
      { id: 'vitals', sel: '.mc-vit' },
      { id: 'quest', sel: '.mc-list' },
      { id: 'hotbar', sel: '.mc-hot' },
      { id: 'actions', sel: '.mc-bot' },
      { id: 'keys', sel: '.mc-keys' },
      { id: 'aimCard', sel: '.mc-ic.aim' },
      { id: 'heldCard', sel: '.mc-ic.held' },
      { id: 'helpModal', sel: '.mc-help' },
      { id: 'assistModal', sel: '.mc-assist' },
      { id: 'toast', sel: '.mc-toast' },
      { id: 'marker', sel: '.mc-marker' },
      { id: 'workbench', sel: '.mc-craft' },
      { id: 'carPage', sel: '.mc-carpage' },
      { id: 'tabBar', sel: '.mc-tabbar' },
      { id: 'cargoLeft', sel: '.mc-cargo.side-l' },
      { id: 'cargoRight', sel: '.mc-cargo.side-r' },
      { id: 'cargoSingle', sel: '.mc-cargo:not(.side-l):not(.side-r)' },
      { id: 'book', sel: '.kt-book' },
      { id: 'reveal', sel: '.kt-reveal' },
      { id: 'journal', sel: '.fj-book' },
      { id: 'scrub', sel: '.mc-scrub' },
    ];
    const boxes = [];
    for (const l of layerSelectors) {
      const el = document.querySelector(l.sel);
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      boxes.push({ id: l.id, x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height });
    }
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x));
        const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y));
        if (ox > 2 && oy > 2) {
          overlaps.push({
            a: a.id,
            b: b.id,
            overlapW: Math.round(ox),
            overlapH: Math.round(oy),
            areaPx2: Math.round(ox * oy),
          });
        }
      }
    }

    // 5. Scroll containers
    const scrollContainers = [];
    scanRoot.querySelectorAll('.list, .kb-scroll, .st-body, .games, .cr-panel, .mc-help, .mc-assist').forEach((el) => {
      if (!isVisible(el)) return;
      if (el.clientHeight > 0) {
        scrollContainers.push({
          cls: String(el.className || '').slice(0, 36),
          clientH: el.clientHeight,
          scrollH: el.scrollHeight,
          screens: Number((el.scrollHeight / el.clientHeight).toFixed(2)),
          itemCount: el.children.length,
        });
      }
    });

    // 6. Extra custom probes for WCAG contrast sampling (e.g., quest tracker, vitals text, keys, workbench CTA)
    const probeConfigs = meta.wcagProbes || [];
    for (const pc of probeConfigs) {
      const el = document.querySelector(pc.selector);
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const bg = st.backgroundColor;
      const bgImg = st.backgroundImage;
      const bgAlphaMatch = /rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/.exec(bg || '');
      const bgAlpha = bgAlphaMatch ? parseFloat(bgAlphaMatch[1]) : (bg && bg !== 'transparent' ? 1 : 0);
      const hasOwnFill = (bgAlpha > 0.15) || (Boolean(bgImg) && bgImg !== 'none');
      textProbes.push({
        label: pc.label,
        selector: pc.selector,
        text: (el.textContent || '').trim().slice(0, 32),
        color: st.color,
        hasOwnFill,
        x: r.left,
        y: r.top,
        w: r.width,
        h: r.height,
      });
    }

    // Workbench-specific metrics if visible (fixed selectors matching craftUi.ts!)
    let workbenchDetail = null;
    const wb = document.querySelector('.mc-craft');
    if (isVisible(wb)) {
      const list = wb.querySelector('.list');
      const det = wb.querySelector('.det');
      const items = wb.querySelectorAll('.row');
      const tabsEl = wb.querySelector('.tabs');
      const actBtn = wb.querySelector('button.go');
      const leaveBtn = wb.querySelector('button.leave');
      const costSmall = wb.querySelector('.row .nm small');
      const resIcons = [...wb.querySelectorAll('.stock svg, .cost svg')].map((s) => {
        const rr = s.getBoundingClientRect();
        return { w: Math.round(rr.width), h: Math.round(rr.height) };
      });
      const prevEl = wb.querySelector('.det .top img, .det .top .ph');
      const prevRect = prevEl ? prevEl.getBoundingClientRect() : null;
      const itemImg = wb.querySelector('.row img, .row .ph');
      const itemImgRect = itemImg ? itemImg.getBoundingClientRect() : null;
      let detUsedH = 0;
      if (det) {
        for (const ch of det.children) detUsedH += ch.getBoundingClientRect().height;
      }
      const detRect = det ? det.getBoundingClientRect() : null;
      const actCs = actBtn ? getComputedStyle(actBtn) : null;
      const leaveCs = leaveBtn ? getComputedStyle(leaveBtn) : null;
      const smallCs = costSmall ? getComputedStyle(costSmall) : null;
      workbenchDetail = {
        panelRect: (() => {
          const r = wb.getBoundingClientRect();
          return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
        })(),
        recipeCount: items.length,
        hasCategoryTabsRendered: !!tabsEl && isVisible(tabsEl),
        listClientH: list?.clientHeight ?? 0,
        listScrollH: list?.scrollHeight ?? 0,
        listScrollScreens: list && list.clientHeight > 0 ? Number((list.scrollHeight / list.clientHeight).toFixed(2)) : 0,
        listIconRenderedPx: itemImgRect ? `${Math.round(itemImgRect.width)}x${Math.round(itemImgRect.height)}` : 'none',
        previewIconRenderedPx: prevRect ? `${Math.round(prevRect.width)}x${Math.round(prevRect.height)}` : 'none',
        resourceSvgRenderedPx: resIcons,
        actBtnRect: actBtn ? {
          w: Math.round(actBtn.getBoundingClientRect().width),
          h: Math.round(actBtn.getBoundingClientRect().height),
          text: actBtn.textContent?.trim(),
          disabled: actBtn.disabled,
          computedFontPx: Number(parseFloat(actCs.fontSize).toFixed(1)),
          computedFontWeight: actCs.fontWeight,
        } : null,
        leaveBtnRect: leaveBtn ? {
          w: Math.round(leaveBtn.getBoundingClientRect().width),
          h: Math.round(leaveBtn.getBoundingClientRect().height),
          computedFontPx: Number(parseFloat(leaveCs.fontSize).toFixed(1)),
          computedFontWeight: leaveCs.fontWeight,
        } : null,
        costSmallComputed: smallCs ? {
          fontPx: Number(parseFloat(smallCs.fontSize).toFixed(1)),
          fontWeight: smallCs.fontWeight,
        } : null,
        detailHeightPx: detRect ? Math.round(detRect.height) : 0,
        detailUsedRatio: detRect && detRect.height > 0 ? Number((detUsedH / detRect.height).toFixed(2)) : 0,
        unloadedPlaceholders: wb.querySelectorAll('.ph').length,
      };
    }

    const stats = (arr) => {
      if (!arr.length) return { min: 0, median: 0, max: 0, count: 0 };
      const s = [...arr].sort((a, b) => a - b);
      return {
        min: Number(s[0].toFixed(1)),
        median: Number(s[Math.floor(s.length / 2)].toFixed(1)),
        max: Number(s[s.length - 1].toFixed(1)),
        count: s.length,
      };
    };

    const renStats = stats(renderedFonts);
    const cssStats = stats(cssFonts);
    const icoStats = stats(iconSizes);

    return {
      viewport: { vw, vh },
      hudScale: Number(hudScale.toFixed(3)),
      scopeFound,
      scopeRect: scopeRect
        ? { x: Math.round(scopeRect.left), y: Math.round(scopeRect.top), w: Math.round(scopeRect.width), h: Math.round(scopeRect.height) }
        : null,
      cssFontPx: cssStats,
      renderedFontPx: renStats,
      minRenderedPctVh: renStats.min > 0 ? Number(((renStats.min / vh) * 100).toFixed(2)) : 0,
      microTextCount: microTexts.length,
      microTexts: microTexts.slice(0, 12),
      iconPx: icoStats,
      tinyIconCount: tinyIcons.length,
      tinyIcons: tinyIcons.slice(0, 8),
      brokenImgCount: brokenImgs.length,
      clickableCount: clickables.length,
      smallHitboxCount: smallHitboxes.length,
      smallHitboxes: smallHitboxes.slice(0, 10),
      overflowCount: overflowEls.length,
      overflows: overflowEls.slice(0, 8),
      clippedCount: clippedEls.length,
      clipped: clippedEls.slice(0, 8),
      overlapCount: overlaps.length,
      overlaps,
      scrollContainers,
      workbenchDetail,
      textProbes,
    };
  }, screenMeta);
}

async function waitFrames(page, n = 4) {
  await page.evaluate(
    (count) =>
      new Promise((res) => {
        let i = 0;
        const step = () => {
          if (++i >= count) res();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    n,
  );
}

async function captureScreen(page, resTag, id, meta) {
  await waitFrames(page, 6);
  const metrics = await collectDomMetrology(page, meta);
  const shotPath = path.join(SHOT_DIR, resTag, `${id}.png`);
  ensureDir(path.dirname(shotPath));
  const pngBuf = await page.screenshot({ path: shotPath, type: 'png' });
  let wcag = [];
  if (metrics.textProbes && metrics.textProbes.length) {
    wcag = sampleWcagFromPng(pngBuf, metrics.textProbes);
  }
  delete metrics.textProbes;
  const out = { id, module: meta.module, title: meta.title, note: meta.note || '', ...metrics, wcag, screenshot: shotPath };
  console.log(
    `  [${resTag}] ${id.padEnd(26)} found=${out.scopeFound} scale=${out.hudScale} cssFont=${out.cssFontPx.min}/${out.cssFontPx.median}/${out.cssFontPx.max}px renFont=${out.renderedFontPx.min}/${out.renderedFontPx.median}px (${out.minRenderedPctVh}%vh) icons=${out.iconPx.min}/${out.iconPx.median}px hit<36=${out.smallHitboxCount} ovlp=${out.overlapCount} clip=${out.clippedCount}`,
  );
  return out;
}

async function measureCleanGpuFps(page, durationMs = 4500) {
  return page.evaluate(
    (dur) =>
      new Promise((res) => {
        const gaps = [];
        let last = performance.now();
        const start = last;
        let minor = 0;
        let major = 0;
        const tick = (now) => {
          const dt = now - last;
          last = now;
          if (now - start > 300) {
            gaps.push(dt);
            if (dt >= 50) minor++;
            if (dt >= 150) major++;
          }
          if (now - start >= dur) {
            gaps.sort((a, b) => a - b);
            const avg = gaps.reduce((s, x) => s + x, 0) / Math.max(1, gaps.length);
            const p50 = gaps[Math.floor(gaps.length * 0.5)] || 0;
            const p95 = gaps[Math.floor(gaps.length * 0.95)] || 0;
            const p99 = gaps[Math.floor(gaps.length * 0.99)] || 0;
            const max = gaps[gaps.length - 1] || 0;
            res({
              frames: gaps.length,
              avgFps: Number((1000 / Math.max(0.1, avg)).toFixed(1)),
              meanMs: Number(avg.toFixed(2)),
              p50Ms: Number(p50.toFixed(2)),
              p95Ms: Number(p95.toFixed(2)),
              p99Ms: Number(p99.toFixed(2)),
              maxMs: Number(max.toFixed(2)),
              stutters50ms: minor,
              stutters150ms: major,
            });
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
    durationMs,
  );
}

async function runResolution(browser, res) {
  console.log(`\n=== Track B Metrology @ ${res.tag} (${res.width}x${res.height}) ===`);
  const context = await browser.newContext({
    viewport: { width: res.width, height: res.height },
    deviceScaleFactor: 1,
  });
  // Emulate real non-webdriver user ONLY on first check? Wait: if we spoof navigator.webdriver=false,
  // entry.ts opens Title Menu natively AND uses default kit='j5'! Let's verify that cleanly!
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  // Use ?new=1&menu=1&kit=classic so garage has full car parts/tools/wheel/RV AND Title Menu opens natively!
  // (We separately verify pure non-webdriver default URL below!)
  await page.goto(`${BASE_URL}?new=1&menu=1&kit=classic`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__rt && window.__rt.ready), { timeout: 60000 });
  await page.waitForTimeout(800);

  const screens = [];

  // 1. menu.ts — Title Main Menu
  await page.evaluate(() => window.__rt.menu('title', 'main'));
  screens.push(
    await captureScreen(page, res.tag, '01_menu_title', {
      module: 'menu.ts',
      title: '主标题菜单 (Title Main Menu)',
      scopeSelector: '.mc-menu',
      wcagProbes: [
        { label: 'menu_logo', selector: '.mc-menu .logo' },
        { label: 'menu_tag', selector: '.mc-menu .tag' },
        { label: 'menu_primary_btn', selector: '.mc-menu .btn.main' },
      ],
    }),
  );

  // 2. menuCreator.ts — Step 2 Live 3D Character Creator + Step 4 Difficulty
  await page.evaluate(() => {
    window.__rt.menu('title', 'new');
    const c = window.__rt.game.menu.creator;
    c.step = 2;
    c.maxStep = 4;
    window.__rt.game.menu.render();
    window.__rt.game.menu.creator.syncPreview?.();
  });
  await page.waitForTimeout(500);
  screens.push(
    await captureScreen(page, res.tag, '02_menu_creator_3d', {
      module: 'menuCreator.ts',
      title: '3D 捏脸与角色创建 (Step 02)',
      scopeSelector: '.mc-wiz',
      wcagProbes: [
        { label: 'creator_drag_hint', selector: '.cr-drag-hint' },
        { label: 'creator_sec_label', selector: '.cr-sec label' },
      ],
    }),
  );

  await page.evaluate(() => {
    const c = window.__rt.game.menu.creator;
    c.step = 4;
    c.maxStep = 4;
    window.__rt.game.menu.render();
  });
  screens.push(
    await captureScreen(page, res.tag, '02b_menu_creator_diff', {
      module: 'menuCreator.ts',
      title: '新建存档·旅途难度选择 (Step 04)',
      scopeSelector: '.mc-wiz',
    }),
  );

  // 3. menuSettings.ts — Display & Controls
  await page.evaluate(() => {
    window.__rt.menu('title', 'settings');
    window.__rt.game.menu.settingsPanel.tab = 'display';
    window.__rt.game.menu.render();
  });
  screens.push(
    await captureScreen(page, res.tag, '03_menu_settings_display', {
      module: 'menuSettings.ts',
      title: '设置面板·显示与画质',
      scopeSelector: '.mc-settings',
    }),
  );

  await page.evaluate(() => {
    window.__rt.game.menu.settingsPanel.tab = 'controls';
    window.__rt.game.menu.render();
  });
  screens.push(
    await captureScreen(page, res.tag, '03b_menu_settings_controls', {
      module: 'menuSettings.ts',
      title: '设置面板·操控与辅助开关',
      scopeSelector: '.mc-settings',
    }),
  );

  // 4. menuKeys.ts — Keybinds Rebinding
  await page.evaluate(() => window.__rt.menu('title', 'keys'));
  screens.push(
    await captureScreen(page, res.tag, '04_menu_keys', {
      module: 'menuKeys.ts',
      title: '键位自定义编辑器 (27项)',
      scopeSelector: '.mc-kb-card',
    }),
  );

  // Enter gameplay cleanly
  await page.evaluate(() => {
    window.__rt.menu(null);
    window.__rt.game.ui.showHelp(false);
    window.__rt.simulate(0.2);
  });
  await page.waitForTimeout(300);

  // 1b. menu.ts — Pause Menu
  await page.evaluate(() => window.__rt.menu('pause', 'main'));
  screens.push(
    await captureScreen(page, res.tag, '01b_menu_pause', {
      module: 'menu.ts',
      title: '局内暂停菜单 (Pause Menu)',
      scopeSelector: '.mc-menu',
    }),
  );

  await page.evaluate(() => {
    window.__rt.menu(null);
    window.__rt.game.ui.showHelp(false);
    window.__rt.game.input.lockable = false;
  });
  await page.waitForTimeout(250);

  // 5a. ui.ts — F1 Keybinds Overlay over Core HUD
  await page.evaluate(() => {
    window.__rt.game.ui.showHelp(true);
  });
  screens.push(
    await captureScreen(page, res.tag, '05a_ui_f1_help', {
      module: 'ui.ts',
      title: '核心 HUD + F1 按键说明卡',
      scopeSelector: '.mc-ui',
      wcagProbes: [
        { label: 'help_foot', selector: '.mc-help .foot' },
        { label: 'quest_title', selector: '.mc-list h4' },
      ],
    }),
  );

  // 5b. ui.ts — F2 Assist Overlay
  await page.evaluate(() => {
    window.__rt.game.ui.showHelp(false);
    const g = window.__rt.game;
    g.ui.showAssists(g.assistItems());
  });
  screens.push(
    await captureScreen(page, res.tag, '05b_ui_f2_assist', {
      module: 'ui.ts',
      title: '核心 HUD + F2 辅助开关',
      scopeSelector: '.mc-assist',
    }),
  );

  // 5c. ui.ts / carPage.ts — TAB Vehicle Diagnostics (aiming at car + also check overlap)
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.ui.showAssists(null);
    g.selectTabPage('car');
  });
  screens.push(
    await captureScreen(page, res.tag, '05c_tab_carpage', {
      module: 'ui.ts / carPage.ts',
      title: 'TAB 这辆车（车况诊断页）',
      scopeSelector: '.mc-carpage',
    }),
  );

  // 5d. ui.ts / cargoList.ts — TAB Vehicle Cargo Paired Lists (aim at car first so nearCargoVehicle() is true)
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.closeTab();
    window.__rt.aim(0, 'hood', 1.4);
    g.selectTabPage('cargo');
    g.simulate(0.05);
  });
  screens.push(
    await captureScreen(page, res.tag, '05d_tab_cargolist', {
      module: 'ui.ts / cargoList.ts',
      title: 'TAB 车里物资（双栏清单）',
      scopeSelector: '.mc-cargo.side-r',
    }),
  );

  await page.evaluate(() => window.__rt.game.closeTab());

  // 6. vitalsHud.ts — Bright Daylight Outdoors (noon looking at bright sky) vs Dark Night (23:00)
  await page.evaluate(() => {
    window.__rt.stand(10, -4, 0.3, 0.25); // outside garage looking toward bright sky/yard
    window.__rt.setHour(12.5);
    window.__rt.setWeather('clear');
    window.__rt.simulate(0.1);
  });
  screens.push(
    await captureScreen(page, res.tag, '06a_vitals_daylight', {
      module: 'vitalsHud.ts',
      title: '生存 HUD（正午强光背景 WCAG 采样）',
      scopeSelector: '.mc-ui',
      wcagProbes: [
        { label: 'vitals_temp', selector: '.mc-vit .dial .t b' },
        { label: 'vitals_air', selector: '.mc-vit .dial .t i' },
        { label: 'quest_h4_day', selector: '.mc-list h4' },
        { label: 'quest_now_day', selector: '.mc-list .now span' },
      ],
    }),
  );

  await page.evaluate(() => {
    window.__rt.setHour(23.0);
    window.__rt.simulate(0.1);
  });
  screens.push(
    await captureScreen(page, res.tag, '06b_vitals_night', {
      module: 'vitalsHud.ts',
      title: '生存 HUD（午夜暗景背景 WCAG 采样）',
      scopeSelector: '.mc-ui',
      wcagProbes: [
        { label: 'vitals_temp_night', selector: '.mc-vit .dial .t b' },
        { label: 'vitals_air_night', selector: '.mc-vit .dial .t i' },
        { label: 'quest_h4_night', selector: '.mc-list h4' },
        { label: 'quest_now_night', selector: '.mc-list .now span' },
      ],
    }),
  );

  // Restore clear morning daylight
  await page.evaluate(() => {
    window.__rt.setHour(10.0);
    window.__rt.simulate(0.05);
  });

  // 7. hudItems.ts — Expanded Backpack Hotbar (6-slot w/ pack_hike + headlamp + items)
  await page.evaluate(() => {
    const g = window.__rt.game;
    window.__rt.select(0);
    window.__rt.hold('item:pack_hike');
    if (g.player.held?.kind === 'item') {
      g.player.pack = g.player.held.item;
      g.player.slots[0] = null;
      const cap = 2 + (g.player.pack ? 4 : 0);
      while (g.player.slots.length < cap) g.player.slots.push(null);
    }
    window.__rt.hold('item:lamp_std');
    if (g.player.held?.kind === 'item') {
      g.player.lamp = g.player.held.item;
      g.player.slots[0] = null;
    }
    window.__rt.select(0);
    window.__rt.hold('tool:jerrycan', { fuel: 'petrol', litres: 14 });
    window.__rt.select(1);
    window.__rt.hold('tool:scraper', { tier: 1 });
    window.__rt.select(2);
    window.__rt.hold('item:food_fish_can');
    window.__rt.select(3);
    window.__rt.hold('item:drink_water');
    window.__rt.select(4);
    window.__rt.hold('item:med_bandage');
    window.__rt.select(0);
    window.__rt.stand(0, 0, 0, 0);
    window.__rt.simulate(0.1);
  });
  screens.push(
    await captureScreen(page, res.tag, '07_hud_items_backpack', {
      module: 'hudItems.ts',
      title: '背包扩展快捷栏 + 手持物品条 + 右下键位提示',
      scopeSelector: '.mc-ui',
      wcagProbes: [
        { label: 'keys_hint', selector: '.mc-keys div' },
      ],
    }),
  );

  // 8. itemInfo.ts — Full Car Wheel Card & Food Card
  await page.evaluate(() => {
    window.__rt.select(5); // empty slot
    window.__rt.aimLoose('rim_steel13', 1.15);
    window.__rt.simulate(0.1);
  });
  screens.push(
    await captureScreen(page, res.tag, '08a_item_info_wheel', {
      module: 'itemInfo.ts',
      title: '物品属性卡（钢圈13寸·完整汽配卡）',
      scopeSelector: '.mc-ic.aim',
    }),
  );

  await page.evaluate(() => {
    window.__rt.select(2); // food_fish_can in hand, look at empty wall
    window.__rt.stand(-2, -1, 0, -0.1);
    window.__rt.simulate(0.1);
  });
  screens.push(
    await captureScreen(page, res.tag, '08b_item_info_held_food', {
      module: 'itemInfo.ts',
      title: '物品属性卡（手持鲭鱼罐头食物卡）',
      scopeSelector: '.mc-ic.held',
    }),
  );

  // 9. craftUi.ts — WORKBENCH 3-STAGE SPOTLIGHT (1 / 15 / 39 blueprints!)
  // Start generator cleanly (`ws.gen.on = true`), add stock, aim at bench, open workbench
  await page.evaluate(() => {
    const g = window.__rt.game;
    if (g.menu.isOpen) window.__rt.menu(null);
    g.input.lockable = false; // prevent spurious pointerlockchange -> pause menu on offscreen window
    const ws = g.workshop;
    if (ws) {
      ws.gen.on = true;
      ws.gen.tank.fuel.petrol = 10;
    }
    window.__rt.addStock(240, 18);
    window.__rt.aimAt('bench', Math.PI / 2, 1.0);
    window.__rt.simulate(0.15);
    if (ws && !ws.open) {
      ws.openBench();
    }
    if (g.menu.isOpen) window.__rt.menu(null);
    window.__rt.simulate(0.25);
  });
  await page.waitForTimeout(800); // allow thumbnail renderer to settle

  // Stage 1: 1 blueprint (Ch.0 fresh start)
  screens.push(
    await captureScreen(page, res.tag, '09a_craft_wb_01bp', {
      module: 'craftUi.ts',
      title: '工作台 3阶段压测 · Stage 1（1张初始蓝图）',
      scopeSelector: '.mc-craft',
      wcagProbes: [
        { label: 'wb_cta_btn', selector: '.mc-craft button.go' },
        { label: 'wb_cost_small', selector: '.mc-craft .row .nm small' },
        { label: 'wb_foot', selector: '.mc-craft .ft' },
        { label: 'wb_leave_btn', selector: '.mc-craft button.leave' },
      ],
    }),
  );

  // Stage 2: 15 blueprints (Ch.3 mid-game)
  await page.evaluate((ids) => {
    for (const id of ids) window.__rt.learn(id);
    window.__rt.simulate(0.4);
  }, ALL_BLUEPRINTS.slice(0, 14));
  await page.waitForTimeout(1000);
  screens.push(
    await captureScreen(page, res.tag, '09b_craft_wb_15bp', {
      module: 'craftUi.ts',
      title: '工作台 3阶段压测 · Stage 2（15张蓝图·第3章）',
      scopeSelector: '.mc-craft',
      wcagProbes: [
        { label: 'wb_cta_15', selector: '.mc-craft button.go' },
        { label: 'wb_item_small_15', selector: '.mc-craft .row .nm small' },
      ],
    }),
  );

  // Stage 3: 39 blueprints (Ch.6 endgame full catalog)
  await page.evaluate((ids) => {
    for (const id of ids) window.__rt.learn(id);
    window.__rt.simulate(0.5);
  }, ALL_BLUEPRINTS.slice(14));
  await page.waitForTimeout(1500);
  screens.push(
    await captureScreen(page, res.tag, '09c_craft_wb_39bp', {
      module: 'craftUi.ts',
      title: '工作台 3阶段压测 · Stage 3（39张全蓝图·第6章）',
      scopeSelector: '.mc-craft',
      wcagProbes: [
        { label: 'wb_cta_39', selector: '.mc-craft button.go' },
        { label: 'wb_item_small_39', selector: '.mc-craft .row .nm small' },
      ],
    }),
  );

  // Close garage workbench cleanly
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.workshop?.closeBench?.(true);
    if (g.menu.isOpen) window.__rt.menu(null);
    g.input.lockable = false;
    window.__rt.simulate(0.1);
  });

  // 9d. Portable/Vehicle Workbench (nd_workbench via nd-home CargoList) vs Garage Workbench comparison
  await page.evaluate(() => {
    const g = window.__rt.game;
    const nd = g.kernel?.systems?.get?.('nd-home');
    const rv = g.vehicles.find((v) => v.view.frame.id === 'rv') || g.vehicles[0];
    if (nd && rv) {
      window.__rt.select(5);
      window.__rt.hold('item:nd_workbench');
      const held = g.player.held;
      if (held?.kind === 'item') {
        const it = held.item;
        g.player.slots[5] = null;
        const p = rv.view.pose;
        const loose = g.loose.addItem(it, p.x, p.y + 0.6, p.z, 0);
        g.loose.ride(loose, rv);
        window.__rt.stand(p.x + 0.5, p.z + 0.5, 0, 0);
        rv.sys.running = true;
        g.simulate(0.25);
        const probe = typeof nd.probe === 'function' ? nd.probe() : nd.probe;
        const listSrc = probe?.benchList?.(loose.uid) || nd.benchList?.(nd.pieces?.get?.(loose));
        if (listSrc) {
          g.openList(listSrc);
          g.simulate(0.1);
        }
      }
    }
  });
  await page.waitForTimeout(300);
  screens.push(
    await captureScreen(page, res.tag, '09d_van_bench_portable', {
      module: 'v3/nd-home/system.ts (via cargoList.ts)',
      title: '车载便携工作台 (van_bench · 39蓝图对比)',
      scopeSelector: '.mc-cargo:not(.side-l):not(.side-r)',
    }),
  );
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.closeTab?.();
    g.listV = null;
    g.cargoList?.show?.(null);
    window.__rt.simulate(0.05);
  });

  // 10. equipUi.ts — TAB 7-Slot Equipment Screen (with 3D heroine + backpack + headlamp + worn clothes)
  await page.evaluate(() => {
    const g = window.__rt.game;
    if (g.menu.isOpen) window.__rt.menu(null);
    g.input.lockable = false;
    g.selectTabPage('equip');
    g.simulate(0.15);
  });
  await page.waitForTimeout(450);
  screens.push(
    await captureScreen(page, res.tag, '10_equip_ui', {
      module: 'equipUi.ts',
      title: 'TAB 7格人物装备 3D 界面',
      scopeSelector: '.mc-equip',
      wcagProbes: [
        { label: 'equip_empty_lbl', selector: '.mc-eq-lbl' },
        { label: 'equip_tab', selector: '.mc-eq-tabs button.on' },
      ],
    }),
  );

  await page.evaluate(() => {
    const g = window.__rt.game;
    g.closeTab();
    if (g.menu.isOpen) window.__rt.menu(null);
    g.input.lockable = false;
  });

  // 11. bookUi.ts — Cooking Recipe Book (detached from TAB 2026-11-27; measure both .kt-book & active .kt-reveal)
  await page.evaluate(() => {
    const g = window.__rt.game;
    const ks = g.kernel?.systems?.get?.('kitchen');
    if (ks?.bookUi) {
      ks.bookUi.toggle(true);
      ks.bookUi.update();
      ks.bookUi.reveal?.({ dish: 'pan_egg', zh: '煎鸡蛋', stars: 2, food: 36, first: true, perfect: true, more: false });
    }
    g.simulate(0.1);
  });
  await page.waitForTimeout(450);
  screens.push(
    await captureScreen(page, res.tag, '11_book_ui', {
      module: 'v3/kitchen/bookUi.ts',
      title: '料理食谱本 (.kt-book) + 出锅卡片 (.kt-reveal)',
      note: '注：bookUi.ts:116 注明食谱本 TAB/J 入口已于 2026-11-27 移除，仅 .kt-reveal 实机激活；此处通过内部实例验证布局与死DOM残留。',
      scopeSelector: '.kt-book',
    }),
  );

  await page.evaluate(() => {
    const g = window.__rt.game;
    const ks = g.kernel?.systems?.get?.('kitchen');
    ks?.bookUi?.toggle?.(false);
    const rv = document.querySelector('.kt-reveal');
    if (rv) rv.classList.remove('show');
  });

  // 12 & 13. journalUi.ts (Fishing Codex) & journal.ts (Travel Compendium: 车/收藏/照片)
  await page.evaluate(() => {
    const g = window.__rt.game;
    const fs = g.kernel?.systems?.get?.('fishing');
    if (fs?.journal) {
      fs.journal.part = 0;
      fs.journal.toggle(true);
      fs.journal.update();
    }
    g.simulate(0.1);
  });
  await page.waitForTimeout(250);
  screens.push(
    await captureScreen(page, res.tag, '12_journal_fishing', {
      module: 'v3/fishing/journalUi.ts',
      title: '钓鱼图鉴 (.fj-book · 鱼类页)',
      note: '注：journalUi.ts:84 注明图鉴 TAB 入口已于 2026-11-27 移除，此处通过内部实例计量布局与死DOM残留。',
      scopeSelector: '.fj-book',
    }),
  );

  await page.evaluate(() => {
    const g = window.__rt.game;
    const fs = g.kernel?.systems?.get?.('fishing');
    if (fs?.journal) {
      fs.journal.part = 1; // 车 (from journal.ts)
      fs.journal.dirty = true;
      fs.journal.update();
    }
    g.simulate(0.1);
  });
  await page.waitForTimeout(200);
  screens.push(
    await captureScreen(page, res.tag, '13_journal_travel', {
      module: 'journal.ts (via journalUi.ts)',
      title: '旅行图鉴 (.fj-book · 车辆/收藏/照片)',
      note: 'journal.ts 为数据层，经由 journalUi.ts 渲染（TAB入口已移除）。',
      scopeSelector: '.fj-book',
    }),
  );

  await page.evaluate(() => {
    const g = window.__rt.game;
    const fs = g.kernel?.systems?.get?.('fishing');
    fs?.journal?.toggle?.(false);
  });

  // 14. scrubHud.ts — Live Car Wash / Scrubbing HUD
  await page.evaluate(() => {
    const g = window.__rt.game;
    if (g.menu.isOpen) window.__rt.menu(null);
    g.input.lockable = false;
    window.__rt.select(1);
    window.__rt.hold('tool:scraper', { tier: 1 });
    window.__rt.aim(0, 'hood', 1.35);
    window.__rt.simulate(0.1);
    g.mouseDown(0);
    for (let k = 0; k < 20; k++) g.step(1 / 60, 1);
    // Keep mouseDown active while capturing so .mc-scrub and .mc-scrub-cursor remain visible!
    const scEl = document.querySelector('.mc-scrub');
    if (!scEl || getComputedStyle(scEl).display === 'none') {
      g.scrubHud?.show({ x: 640, y: 360 }, { key: 'hood', name: '引擎盖', clean: 0.42, done: false }, { x: 620, y: 360 });
    }
  });
  await page.waitForTimeout(150);
  screens.push(
    await captureScreen(page, res.tag, '14_scrub_hud', {
      module: 'scrubHud.ts',
      title: '擦洗/刮污进度环 HUD (.mc-scrub)',
      scopeSelector: '.mc-scrub',
      wcagProbes: [{ label: 'scrub_name', selector: '.mc-scrub .nm' }],
    }),
  );
  await page.evaluate(() => window.__rt.game.mouseUp(0));

  // Clean GPU FPS Baseline (NO recordVideo!) — garage + outdoor view
  let cleanFps = null;
  if (res.tag === '720p' || res.tag === '1080p') {
    await page.evaluate(() => {
      window.__rt.stand(0, 0, 0, 0);
      window.__rt.simulate(0.2);
    });
    const garageFps = await measureCleanGpuFps(page, 4000);
    await page.evaluate(() => {
      window.__rt.stand(10, -4, 0.3, 0);
      window.__rt.simulate(0.2);
    });
    const outdoorFps = await measureCleanGpuFps(page, 4000);
    cleanFps = { garage: garageFps, outdoor: outdoorFps };
    console.log(
      `  [${res.tag}] Clean GPU Baseline (no video): garage=${garageFps.avgFps}fps (p95=${garageFps.p95Ms}ms, max=${garageFps.maxMs}ms) | outdoor=${outdoorFps.avgFps}fps (p95=${outdoorFps.p95Ms}ms, max=${outdoorFps.maxMs}ms)`,
    );
  }

  await context.close();
  return { resolution: res, screens, cleanFps, consoleErrors };
}

/**
 * Independent scientific check: verify real non-webdriver player fresh boot (`modcar.html` with NO query params)
 * opens Title Menu AND defaults to `kit === 'j5'`.
 */
async function verifyRealPlayerFreshBoot(browser) {
  console.log('\n=== Scientific Verification: Non-Webdriver Real Player Fresh Boot ===');
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });
  const page = await context.newPage();
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__rt && window.__rt.ready), { timeout: 60000 });
  await page.waitForTimeout(600);
  const state = await page.evaluate(() => {
    const g = window.__rt.game;
    return {
      navigatorWebdriver: navigator.webdriver,
      menuOpen: g.menu.isOpen,
      menuMode: g.menu.modeNow,
      menuPage: g.menu.pageNow,
      kit: g.kit,
      vehicleCount: g.vehicles.length,
      vehicles: g.vehicles.map((v) => v.view.frame.id),
    };
  });
  console.log('  Real player fresh boot state:', JSON.stringify(state));
  await context.close();
  return state;
}

/**
 * English (lang='en') UI Overflow & Low-Res (1024x600) + Dynamic Resize Latency Probe.
 */
async function runEnAndLowResEdgeAudit(browser) {
  console.log('\n=== Edge Audit: English (lang=en @ 720p) + Low-Res (1024x600) + Dynamic Resize Spike ===');
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });
  const page = await context.newPage();
  await page.goto(`${BASE_URL}?new=1&menu=1&kit=classic`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__rt && window.__rt.ready), { timeout: 60000 });
  await page.waitForTimeout(600);

  // Switch language to English via game settings API
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.settings.lang = 'en';
    g.applySettings?.(g.settings);
    g.ui.setLang?.('en');
    g.menu.render();
  });
  await page.waitForTimeout(300);

  const enScreens = [];
  await page.evaluate(() => window.__rt.menu('title', 'main'));
  enScreens.push(await captureScreen(page, 'en_720p', 'en_01_menu_title', { module: 'menu.ts (en)', title: 'Title Menu (EN)', scopeSelector: '.mc-menu' }));

  await page.evaluate(() => {
    window.__rt.menu('title', 'settings');
    window.__rt.game.menu.settingsPanel.tab = 'display';
    window.__rt.game.menu.render();
  });
  enScreens.push(await captureScreen(page, 'en_720p', 'en_03_settings_display', { module: 'menuSettings.ts (en)', title: 'Settings Display (EN)', scopeSelector: '.mc-settings' }));

  await page.evaluate(() => window.__rt.menu('title', 'keys'));
  enScreens.push(await captureScreen(page, 'en_720p', 'en_04_menu_keys', { module: 'menuKeys.ts (en)', title: 'Keybinds (EN)', scopeSelector: '.mc-kb-card' }));

  await page.evaluate(() => {
    window.__rt.menu(null);
    window.__rt.simulate(0.15);
    window.__rt.game.input.lockable = false;
    window.__rt.game.ui.setLang?.('en');
    window.__rt.game.ui.showHelp(true);
  });
  await page.waitForTimeout(200);
  enScreens.push(await captureScreen(page, 'en_720p', 'en_05_f1_help', { module: 'ui.ts (en)', title: 'F1 Help (EN)', scopeSelector: '.mc-help' }));

  // Audit CSS `font: ... inherit` invalid shorthand impact on live computed styles
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.ui.showHelp(false);
    g.workshop.gen.on = true;
    g.workshop.gen.tank.fuel.petrol = 10;
    window.__rt.addStock(240, 18);
    window.__rt.aimAt('bench', Math.PI / 2, 1.0);
    window.__rt.simulate(0.1);
    g.workshop.openBench();
    window.__rt.simulate(0.2);
  });
  await page.waitForTimeout(400);
  const cssFontAudit = await page.evaluate(() => {
    const probe = (sel, expected) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { selector: sel, expected, actualFontSize: cs.fontSize, actualFontWeight: cs.fontWeight, actualFontFamily: cs.fontFamily.slice(0, 48) };
    };
    return [
      probe('.mc-craft button.go', '800 16px inherit'),
      probe('.mc-craft button.leave', '700 12.5px inherit'),
      probe('.mc-craft .row .nm small', '400 12px inherit'),
      probe('.mc-craft .det .cost .have', '400 12.5px inherit'),
    ].filter(Boolean);
  });
  console.log('  CSS font shorthand audit:', JSON.stringify(cssFontAudit));

  // Measure live dynamic resize latency (1280x720 -> 1024x600) cleanly with rAF timer
  await page.evaluate(() => {
    window.__rt.game.workshop?.closeBench?.(true);
    window.__rt.simulate(0.1);
    window.__qaResizeMaxDt = 0;
    window.__qaResizeFrames = [];
    let last = performance.now();
    window.__qaResizeRun = true;
    const tick = (now) => {
      const dt = now - last;
      last = now;
      window.__qaResizeFrames.push(Number(dt.toFixed(2)));
      if (dt > window.__qaResizeMaxDt) window.__qaResizeMaxDt = dt;
      if (window.__qaResizeRun) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.waitForTimeout(300);
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.waitForTimeout(700);
  const resizeMetrics = await page.evaluate(() => {
    window.__qaResizeRun = false;
    return {
      maxFrameMs: Number((window.__qaResizeMaxDt || 0).toFixed(2)),
      framesOver50ms: (window.__qaResizeFrames || []).filter((x) => x >= 50),
    };
  });
  console.log('  Dynamic resize 1280x720 -> 1024x600:', JSON.stringify(resizeMetrics));

  // Capture 1024x600 low-res gameplay HUD + F1 help
  await page.evaluate(() => {
    window.__rt.game.ui.showHelp(true);
  });
  const lowResHelp = await captureScreen(page, '600p', 'lowres_f1_help', { module: 'ui.ts (1024x600)', title: '1024x600 F1 Help & HUD', scopeSelector: '.mc-ui' });

  await context.close();
  return { enScreens, cssFontAudit, resizeMetrics, lowResHelp };
}

async function main() {
  ensureDir(OUT_DIR);
  ensureDir(SHOT_DIR);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: false,
    args: [
      '--use-gl=angle',
      '--use-angle=d3d11',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-gpu-vsync',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--window-position=-32000,-32000',
    ],
  });

  try {
    const realPlayerBootCheck = await verifyRealPlayerFreshBoot(browser);
    const byResolution = {};
    for (const res of RESOLUTIONS) {
      byResolution[res.tag] = await runResolution(browser, res);
    }
    const edgeAudit = await runEnAndLowResEdgeAudit(browser);

    const fullReport = {
      generatedAt: new Date().toISOString(),
      baseUrl: BASE_URL,
      resolutions: RESOLUTIONS,
      realPlayerBootCheck,
      results: byResolution,
      edgeAudit,
    };
    const outJson = path.join(OUT_DIR, 'metrology_all.json');
    fs.writeFileSync(outJson, JSON.stringify(fullReport, null, 2), 'utf8');
    console.log(`\nWrote full Track B metrology to: ${outJson}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Track B Metrology FAILED:', err);
  process.exit(1);
});
