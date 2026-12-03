/**
 * The few words on screen while working on a vehicle (docs/MODCAR.md §5): the mark in the middle and its
 * progress ring, the item cards, the hotbar and the keys (hudItems.ts), the vehicle's own messages, the
 * garage's checklist (as a quest in the top right corner), the key card and the loading card. (What the vehicle
 * reads is on its own instruments in the cab: cluster.ts — no readings in the corner of the screen.)
 *
 * Plain DOM over the canvas, laid out and coloured as Arctic Drive's HUD is (dark smoky glass, white words
 * with a shadow where they stand on the scene), in a cartoon frame: a cream rim, an ink line round it and a
 * hard shadow under (.mc-frame). Drawn for a 1280 × 720 window and scaled with the window, so the words
 * keep their share of the screen on a bigger one.
 */
import type { Text } from '../../core/modcar/types';
import { getActiveKeybinds, KeybindManager, type BindActionId } from '../keybinds';
import { ASSIST_KEY_NAMES } from './assists';
import { BRAND_LOGO_CSS, brandLogoSvg, LOGO_ZH_SVG } from './brandLogo';
import { ItemHud } from './hudItems';
import { dict } from './i18n';
import type { Gauges } from './kernel/heldUse';
import type { Lang, ReticleStyle } from './settings';
import { playUiSfx } from './uiAudio';

/** the arcs beside the mark: a circle's (radius ARC_R) span between y 12 and 108 of a 64 × 120 box, its centre off to
 * the side by ARC_D; the half-angle it spans */
const ARC_R = 62;
const ARC_D = Math.sqrt(ARC_R * ARC_R - 48 * 48);
const ARC_HALF = Math.atan2(48, ARC_D);

/** the cartoon frame round every panel: Arctic Drive's dark smoky glass inside a cream rim, an ink line round that and a hard shadow under */
const SMOKE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='640'%3E%3Cfilter id='a'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.0125' numOctaves='3' seed='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.11 -0.02'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23a)'/%3E%3C/svg%3E")`;
const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.07 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E")`;

const CSS = `
.mc-ui { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; transform-origin: 0 0; pointer-events: none; z-index: 5; color: #fff;
  font-family: "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;
  --ink: #17120f; --rim: #efe6d3; --tx-2: #c9c6c0; --tx-3: #8d8a85; --rule: rgba(255,255,255,0.16); --track: #4e4d4c; --gold: #e9c14a;
  --key-font: "Bahnschrift","Arial",sans-serif;
  --smoke: ${SMOKE}; --grain: ${GRAIN};
  --say-shadow: 0 1px 2px rgba(0,0,0,0.85), 0 0 6px rgba(0,0,0,0.45); }
.mc-frame { box-sizing: border-box; border-radius: 14px; background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(22,21,20,0.9), rgba(30,29,28,0.86)); border: 3px solid var(--rim); box-shadow: 0 0 0 2.5px var(--ink), 0 6px 0 1px rgba(10,8,6,0.55); }
.mc-mark { position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px 0 0 -3px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1.5px rgba(0,0,0,0.5); }
.mc-mark.cross { width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 0; background: transparent; box-shadow: none; }
.mc-mark.cross::before, .mc-mark.cross::after { content: ''; position: absolute; background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,0.55); }
.mc-mark.cross::before { left: 7px; top: 0; width: 2px; height: 16px; }
.mc-mark.cross::after { left: 0; top: 7px; width: 16px; height: 2px; }
.mc-mark.off { opacity: 0; }
.mc-ring { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; filter: drop-shadow(0 1px 1px rgba(0,0,0,0.5)); }
/* the two arcs round either side of the mark (a held thing's: a fish's stamina, the line's strain — docs/V3/plan/fishing-feel.md
   §4): a dark track with the HUD's cream rim, filled from its foot in the thing's colour, the marks across it, an icon inside;
   low in the view, as DREADMOOR's are, so the fish out on the water stands clear above them (§7) */
.mc-gauge { position: absolute; top: 50%; width: 64px; height: 120px; margin-top: 86px; overflow: visible; filter: drop-shadow(0 1px 1.5px rgba(0,0,0,0.6)); }
.mc-gauge.l { left: calc(50% - 98px); }
.mc-gauge.r { left: calc(50% + 34px); }
.mc-gauge .rim { fill: none; stroke: rgba(239,230,211,0.62); stroke-width: 12; stroke-linecap: round; }
.mc-gauge .trk { fill: none; stroke: rgba(20,18,16,0.78); stroke-width: 9; stroke-linecap: round; }
.mc-gauge .val { fill: none; stroke-width: 6; stroke-linecap: round; }
.mc-gauge .tick { fill: none; stroke: rgba(239,230,211,0.9); stroke-width: 12; }
.mc-gauge .zone { fill: none; stroke-width: 9; opacity: 0.85; }
.mc-gauge .ico { fill: var(--rim); stroke: var(--rim); }
.mc-gauge.blink .val { animation: mc-blink 0.5s ease-in-out infinite alternate; }
/* the words under each gauge: what is on the line (left), what to do now (right) */
.mc-glabel { position: absolute; top: calc(50% + 212px); white-space: nowrap; font-size: 14px; font-weight: 700; text-shadow: var(--say-shadow); }
.mc-glabel.l { right: calc(50% + 38px); text-align: right; }
.mc-glabel.r { left: calc(50% + 38px); }
.mc-glabel b { color: var(--gold); }
/* a dial's needle over its bands (the line's strain where it is now, as DREADMOOR's has it): from the icon to a bead on the arc */
.mc-gauge .ndl { stroke: #fff; stroke-width: 2.4; stroke-linecap: round; }
.mc-gauge .bead { fill: #fff; stroke: var(--ink); stroke-width: 1.8; }
.mc-gauge.blink .bead, .mc-gauge.blink .ndl { animation: mc-blink 0.3s steps(2) infinite; }
/* the way to pull (docs/V3/plan/fishing-feel.md §7): chevrons out on that side and its key — nudging while idle, gold
   while the pull is working, red and flashing the wrong way */
.mc-pull { position: absolute; top: calc(50% + 126px); display: none; white-space: nowrap; font-weight: 900; color: var(--rim); text-shadow: 0 0 2px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9), 0 0 8px rgba(0,0,0,0.55); font-family: var(--key-font); line-height: 1; }
.mc-pull.l { right: calc(50% + 100px); }
.mc-pull.r { left: calc(50% + 100px); }
.mc-pull .chev { font-size: 30px; letter-spacing: -5px; vertical-align: middle; }
.mc-pull.l .chev { padding-right: 9px; }
.mc-pull.r .chev { padding-left: 4px; }
.mc-pull .k { display: inline-block; background: rgba(20,18,16,0.6); box-shadow: 0 0 0 1.5px rgba(0,0,0,0.7); font-size: 17px; font-family: "Arial Black","Arial",sans-serif; min-width: 13px; text-align: center; padding: 3px 5px 2px; border: 2px solid currentColor; border-radius: 5px; vertical-align: middle; margin: 0 4px; }
.mc-pull.l.idle { animation: mc-nudge-l 0.8s ease-in-out infinite; }
.mc-pull.r.idle { animation: mc-nudge-r 0.8s ease-in-out infinite; }
.mc-pull.good { color: var(--gold); }
.mc-pull.l.good { animation: mc-nudge-l 0.36s ease-in-out infinite; }
.mc-pull.r.good { animation: mc-nudge-r 0.36s ease-in-out infinite; }
.mc-pull.bad { color: #ff6b5a; animation: mc-flash 0.3s steps(2) infinite; }
@keyframes mc-nudge-l { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(-8px); } }
@keyframes mc-nudge-r { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(8px); } }
@keyframes mc-flash { 50% { opacity: 0.25; } }
/* between the arcs' feet: how far off the fish is */
.mc-gnote { position: absolute; left: 50%; top: calc(50% + 174px); transform: translateX(-50%); white-space: nowrap; font-size: 12px; font-weight: 700; color: var(--tx-2); text-shadow: var(--say-shadow); }
.mc-gnote b { color: #fff; font-size: 17px; font-family: var(--key-font); margin-right: 2px; }
/* (and whether it is being brought in, green, or running out, red) */
.mc-gnote i { font-style: normal; font-size: 12px; font-weight: 900; margin-left: 4px; }
.mc-gnote i.in { color: #7fd16b; }
.mc-gnote i.out { color: #ff6b5a; }
@keyframes mc-blink { from { opacity: 1; } to { opacity: 0.25; } }
.mc-word { position: absolute; left: 50%; top: calc(50% + 30px); transform: translateX(-50%); white-space: nowrap; font-size: 17px; font-weight: 700; text-shadow: var(--say-shadow); }
.mc-word b { color: var(--gold); }
.mc-word small { color: var(--tx-2); margin-left: 6px; font-size: 13px; font-weight: 400; }
/* the name of a scenic stretch as one drives into it (docs/V3/nodes/P3-1-journey-world.md): the name, a gold rule, the line under it */
.mc-place { position: absolute; left: 50%; top: 13%; transform: translateX(-50%); padding: 18px 90px 20px; text-align: center; white-space: nowrap; opacity: 0; transition: opacity 1.4s ease; text-shadow: 0 2px 3px rgba(0,0,0,0.8), 0 0 16px rgba(0,0,0,0.5); background: radial-gradient(closest-side, rgba(12,10,8,0.42), rgba(12,10,8,0.18) 62%, transparent); }
.mc-place b { display: block; font-size: 50px; line-height: 1.1; font-weight: 800; letter-spacing: 0.16em; padding-left: 0.16em; }
.mc-place i { display: block; width: 240px; height: 2px; margin: 9px auto 8px; background: linear-gradient(90deg, transparent, var(--gold) 30%, var(--gold) 70%, transparent); box-shadow: 0 1px 2px rgba(0,0,0,0.5); }
.mc-place small { display: block; font-size: 18px; font-weight: 700; letter-spacing: 0.3em; padding-left: 0.3em; color: #f4ecdb; text-shadow: 0 1px 2px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.7); }
/* Minecraft-style centered big-title temporary banner (sleep / dawn / rapid-heal / blueprint unlock): GPU-composited transform + opacity only */
.mc-banner { position: absolute; left: 50%; top: 30%; transform: translate(-50%, -50%) scale(0.86); padding: 14px 48px; text-align: center; white-space: nowrap; opacity: 0; will-change: transform, opacity; transition: opacity 0.26s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1); pointer-events: none; z-index: 6; background: radial-gradient(closest-side, rgba(12,10,8,0.48), rgba(12,10,8,0.16) 66%, transparent); }
.mc-banner.on { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.mc-banner .t { font-size: 40px; font-weight: 800; line-height: 1.16; letter-spacing: 0.12em; padding-left: 0.12em; color: #fff; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 18px rgba(0,0,0,0.55); }
.mc-banner .s { margin-top: 6px; font-size: 16px; font-weight: 700; letter-spacing: 0.18em; padding-left: 0.18em; color: #efe6d3; text-shadow: 0 1px 3px rgba(0,0,0,0.92), 0 0 10px rgba(0,0,0,0.65); }
.mc-banner.sleep .t { color: #dce8ff; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 20px rgba(108,158,255,0.55); }
.mc-banner.dawn .t { color: #ffe08a; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 22px rgba(255,198,84,0.65); }
.mc-banner.heal .t { color: #7ef7b2; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 20px rgba(62,226,136,0.6); }
.mc-banner.bp .t { color: #8fd8ff; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 20px rgba(72,172,255,0.6); }
.mc-banner.warn .t { color: #ffab7a; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 20px rgba(255,120,76,0.55); }
.mc-banner.info .t { color: #f6eedc; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 0 18px rgba(233,193,74,0.45); }
.mc-toast { position: absolute; left: 50%; top: 9%; transform: translateX(-50%); padding: 8px 20px; white-space: nowrap; font-size: 16px; font-weight: 700; transition: opacity 0.4s; pointer-events: none; z-index: 12; }
.mc-ui.mc-menu-on .mc-toast { top: auto; bottom: 32px; z-index: 16; padding: 10px 26px; border-radius: 12px; border: 2.5px solid var(--rim); background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(24,22,20,0.95), rgba(32,29,25,0.92)); box-shadow: 0 0 0 2.5px var(--ink), 0 5px 0 rgba(10,8,6,0.58); font-size: 16px; font-weight: 700; letter-spacing: 0.06em; color: #f6e7c1; }
.mc-ui.mc-bench-on > :not(.mc-craft):not(.mc-ws):not(.mc-toast):not(.mc-bot) { visibility: hidden !important; }
.mc-list { position: absolute; right: 30px; top: 22px; width: 320px; text-align: right; text-shadow: var(--say-shadow); }
.mc-list h4 { margin: 0; padding-bottom: 7px; font-size: 19px; font-weight: 700; background: linear-gradient(90deg, transparent, rgba(255,255,255,0.75)) left bottom / 100% 1.5px no-repeat; }
.mc-list .now { display: flex; justify-content: flex-end; align-items: center; gap: 9px; margin-top: 8px; font-size: 16px; }
.mc-list .ring { position: relative; flex: none; width: 32px; height: 32px; box-sizing: border-box; border-radius: 50%; border: 2.5px solid var(--rim); box-shadow: 0 0 0 2px var(--ink); text-shadow: none; }
.mc-list .ring b { position: absolute; inset: 4px; border-radius: 50%; background: rgba(20,18,16,0.95); font-size: 9.5px; font-weight: 700; line-height: 19px; text-align: center; }
@keyframes mc-blink { 50% { opacity: 0.35; } }
.mc-fade { position: absolute; z-index: 5; inset: 0; background: #0b0a09; opacity: 0; transition: opacity 0.6s; }
.mc-help, .mc-assist { position: absolute; z-index: 4; left: 50%; top: 50%; transform: translate(-50%, -50%); max-height: calc(100% - 32px); overflow-y: auto; pointer-events: auto; font-size: 14.5px; line-height: 1.55; scrollbar-width: thin; scrollbar-color: rgba(233,193,74,0.52) rgba(18,16,14,0.35); }
.mc-help::-webkit-scrollbar, .mc-assist::-webkit-scrollbar { width: 6px; }
.mc-help::-webkit-scrollbar-track, .mc-assist::-webkit-scrollbar-track { background: rgba(18,16,14,0.35); border-radius: 3px; }
.mc-help::-webkit-scrollbar-thumb, .mc-assist::-webkit-scrollbar-thumb { background: rgba(233,193,74,0.52); border-radius: 3px; }
.mc-help { width: min(660px, calc(100% - 32px)); padding: 14px 22px 12px; }
.mc-assist { width: min(450px, calc(100% - 32px)); padding: 16px 22px 12px; }
.mc-help h3, .mc-assist h3 { margin: 0 0 3px; font-size: 21px; font-weight: 700; }
.mc-help .lead { color: var(--tx-2); margin-bottom: 4px; }
.mc-help h5 { margin: 12px 0 4px; padding-bottom: 5px; border-bottom: 1px solid var(--rule); font-size: 13.5px; font-weight: 400; color: var(--tx-2); }
.mc-help table { width: 100%; border-collapse: collapse; }
.mc-help td { padding: 3px 0; vertical-align: top; }
.mc-help td.k { width: 172px; white-space: nowrap; font-weight: 700; }
.mc-help td.v { color: #ece9e3; }
.mc-help td.v b { color: var(--gold); }
.mc-help td.k b, .mc-help .foot b, .mc-assist b.k { display: inline-flex; align-items: center; justify-content: center; min-width: 23px; height: 23px; margin-right: 3px; padding: 0 6px; box-sizing: border-box; border-radius: 7px; background: #f6f2ea; color: var(--ink); border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink); font: 700 13px/1 var(--key-font); vertical-align: middle; }
.mc-help .foot, .mc-assist .foot { margin-top: 12px; padding-top: 9px; border-top: 1px solid var(--rule); color: var(--tx-2); font-size: 13px; text-align: center; }
.mc-assist .row { display: flex; gap: 10px; align-items: center; padding: 6px 8px; margin: 0 -8px; border-radius: 8px; cursor: pointer; user-select: none; transition: background 0.12s; }
.mc-assist .row:hover { background: rgba(255,255,255,0.1); }
.mc-assist span.on, .mc-assist span.off { min-width: 30px; padding: 0 8px; border-radius: 999px; font-size: 13px; font-weight: 700; line-height: 21px; text-align: center; }
.mc-assist span.on { background: #f2efe8; color: var(--ink); }
.mc-assist span.off { background: rgba(255,255,255,0.09); color: var(--tx-3); }
${BRAND_LOGO_CSS}
@keyframes load-breathe { 0%, 100% { opacity: 0.64; } 50% { opacity: 0.96; } }
@keyframes load-glow { 0%, 100% { opacity: 0.72; transform: translate(50%, -50%) scale(0.95); } 50% { opacity: 1; transform: translate(50%, -50%) scale(1.18); } }
.mc-load { --u: clamp(0.7px, min(100vw / 1280, 100vh / 720), 3px); position: fixed; z-index: 20; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff7e9; font-family: "Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif; background: radial-gradient(ellipse 66% 52% at 50% 44%, rgba(233, 193, 74, 0.08) 0%, rgba(255, 247, 233, 0.025) 40%, transparent 72%), ${GRAIN}, ${SMOKE} 0 0 / 1600px 1600px, #161412; opacity: 1; transition: opacity 0.65s ease; user-select: none; }
.mc-load .box { width: min(calc(620 * var(--u)), calc(100vw - 48px)); text-align: center; }
.mc-load h2.logo-stage { margin: 0 auto calc(20 * var(--u)); width: min(calc(520 * var(--u)), 94%); filter: drop-shadow(0 calc(6 * var(--u)) calc(24 * var(--u)) rgba(0, 0, 0, 0.56)); }
.mc-load h2.logo-stage.is-en { width: min(calc(390 * var(--u)), 86%); margin-bottom: calc(16 * var(--u)); }
.mc-load .sub { color: rgba(255, 247, 233, 0.76); font-size: calc(17.5 * var(--u)); font-weight: 400; letter-spacing: calc(4.8 * var(--u)); padding-left: calc(4.8 * var(--u)); margin-bottom: calc(34 * var(--u)); text-shadow: 0 calc(2 * var(--u)) calc(12 * var(--u)) rgba(0, 0, 0, 0.5); }
.mc-load .bar { position: relative; box-sizing: border-box; width: min(calc(376 * var(--u)), 80%); height: calc(3 * var(--u)); margin: 0 auto; padding: 0; border-radius: calc(999 * var(--u)); overflow: visible; background: rgba(255, 247, 233, 0.16); border: none; box-shadow: none; }
.mc-load .bar i { position: relative; display: block; height: 100%; width: 4%; border-radius: calc(999 * var(--u)); background: linear-gradient(90deg, rgba(255, 247, 233, 0.42) 0%, #fff7e9 72%, #f3d77c 100%); box-shadow: 0 0 calc(10 * var(--u)) rgba(243, 215, 124, 0.45); transition: width 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
.mc-load .bar i::after { content: ''; position: absolute; right: 0; top: 50%; width: calc(7 * var(--u)); height: calc(7 * var(--u)); border-radius: 50%; background: #fff7e9; box-shadow: 0 0 calc(12 * var(--u)) #f3d77c, 0 0 calc(4 * var(--u)) #fff7e9; animation: load-glow 2.2s ease-in-out infinite; }
.mc-load .what { margin-top: calc(18 * var(--u)); color: rgba(255, 247, 233, 0.72); font-size: calc(15 * var(--u)); letter-spacing: calc(2.4 * var(--u)); padding-left: calc(2.4 * var(--u)); animation: load-breathe 2.6s ease-in-out infinite; }
.mc-pause { position: absolute; z-index: 4; left: 50%; top: 64%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 8px 18px; border-radius: 999px; white-space: nowrap; font-size: 16px; font-weight: 700; }
.mc-pause b { display: inline-flex; align-items: center; justify-content: center; min-width: 23px; height: 23px; padding: 0 6px; box-sizing: border-box; border-radius: 7px; background: #f6f2ea; color: var(--ink); border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink); font: 700 13px/1 var(--key-font); }
.mc-pause i { font-style: normal; color: var(--tx-3); font-weight: 400; }
.mc-marker { position: absolute; z-index: 3; transform: translate(-50%, -100%); display: flex; flex-direction: column; align-items: center; gap: 4px; white-space: nowrap; font-size: 18px; font-weight: 800; pointer-events: none; }
.mc-marker span { padding: 4px 11px; border-radius: 999px; background: rgba(23, 18, 15, 0.88); border: 2px solid #f2c84b; box-shadow: 0 3px 0 rgba(10, 8, 6, 0.65), 0 0 12px rgba(242, 200, 75, 0.35); color: #fff8e2; letter-spacing: 0.02em; text-shadow: 0 1px 0 #17120f; }
.mc-marker svg { width: 34px; height: 38px; filter: drop-shadow(0 3px 0 rgba(10,8,6,0.65)) drop-shadow(0 0 8px rgba(242, 200, 75, 0.45)); animation: mc-bob 1.35s ease-in-out infinite; }
.mc-marker.edge span { border-color: #fff3c4; background: rgba(28, 22, 16, 0.94); }
.mc-marker.edge svg path.f { fill: #ffdf6e; }
.mc-marker.dim { opacity: 0.55; }
.mc-marker.dim span { background: rgba(23, 18, 15, 0.72); border-style: dashed; border-color: rgba(242, 200, 75, 0.7); }
@keyframes mc-bob { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-7px) scale(1.06); } }
`;

const escHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Build the F1 Help overlay dynamically from active keybinds and language. */
export function buildHelpHtml(kb: KeybindManager, lang: Lang = 'zh'): string {
  const k = (id: BindActionId): string => `<b>${escHtml(kb.label(id, lang))}</b>`;
  const w = k('moveForward');
  const a = k('moveLeft');
  const s = k('moveBack');
  const d = k('moveRight');
  const sh = k('sprint');
  const sp = k('jump');
  const cr = k('crouch');
  const e = k('useSecondary');
  const q = k('dropExit');
  const r = k('place');
  const f = k('emptyLiquid');
  const v = k('cameraView');
  const tab = k('inventoryTab');
  const dw = k('throttle');
  const ds = k('brakeReverse');
  const da = k('steerLeft');
  const dd = k('steerRight');
  const hb = k('handbrake');
  const ign = k('ignition');
  const lt = k('lights');
  const wp = k('wipers');
  const cl = k('cabinLight');
  const hn = k('horn');
  const f1 = k('helpToggle');
  const f2 = k('assistsToggle');
  const esc = k('pauseMenu');
  if (lang === 'en') {
    return `<h3>Controls</h3>
<h5>Mouse</h5><table>
<tr><td class="k">LMB</td><td class="v">Pick · Open · Use · Sit</td></tr>
<tr><td class="k">Hold LMB</td><td class="v">Install · Remove · Repair · Paint · Pour</td></tr>
<tr><td class="k">Hold RMB</td><td class="v">Zoom (Free-rotate while placing)</td></tr>
<tr><td class="k">Wheel</td><td class="v">Hotbar · Volume · Pour dir · Place distance / nozzle</td></tr>
</table>
<h5>On Foot</h5><table>
<tr><td class="k">${w}${a}${s}${d} · ${sh} · ${sp} · ${cr}</td><td class="v">Move · Sprint · Jump · Crouch</td></tr>
<tr><td class="k">${e} / Hold ${e}</td><td class="v">Eat · Drink · Light · Photo · Wear · Pull generator · Detach</td></tr>
<tr><td class="k">${q} · ${r}</td><td class="v">Stow / Drop / Throw · Place (${q} ${e} 90°)</td></tr>
<tr><td class="k">${f} / Hold ${f}</td><td class="v">Eject vinyl · Empty container liquid</td></tr>
<tr><td class="k"><b>1</b>–<b>8</b> · ${v} · ${tab}</td><td class="v">Hotbar · Camera · Gear</td></tr>
</table>
<h5>Driving</h5><table>
<tr><td class="k">${dw} ${ds} · ${da} ${dd} · ${hb}</td><td class="v">Throttle / Brake · Steer · Handbrake</td></tr>
<tr><td class="k">${ign} · ${lt} · ${wp} · ${cl}</td><td class="v">Ignition · Lights · Wipers · Cabin light</td></tr>
<tr><td class="k">${hn} · ${v} · Hold ${q}</td><td class="v">Horn · Camera · Exit vehicle</td></tr>
</table>
<div class="foot">Click to resume · ${f1} Controls · ${f2} Assists · ${esc} Menu</div>`;
  }
  return `<h3>按键</h3>
<h5>鼠标</h5><table>
<tr><td class="k">左键</td><td class="v">拿 · 开 · 用 · 坐</td></tr>
<tr><td class="k">长按左键</td><td class="v">装 · 拆零件 · 修 · 喷 · 刮 · 倒/抽液</td></tr>
<tr><td class="k">按住右键</td><td class="v">放大视野（摆放时自由转）</td></tr>
<tr><td class="k">滚轮</td><td class="v">换格 · 调音量 · 切倒/抽方向 · 调距离 / 喷嘴</td></tr>
</table>
<h5>键盘</h5><table>
<tr><td class="k">${w}${a}${s}${d} · ${sh} · ${sp} · ${cr}</td><td class="v">走 · 切冲刺 · 跳 · 蹲</td></tr>
<tr><td class="k">${e} / 长按 ${e}</td><td class="v">吃 · 喝 · 手电 · 拍照 · 穿脱 · 拉发电机 · 拆门 / 收电器</td></tr>
<tr><td class="k">${q} · ${r}</td><td class="v">收纳进容器 / 轻抛 / 长按投掷 · 摆放（${q} ${e} 转 90°）</td></tr>
<tr><td class="k">${f} / 长按 ${f}</td><td class="v">取出唱片 · 倒空手中容器液体</td></tr>
<tr><td class="k"><b>1</b>–<b>8</b> · ${v} · ${tab}</td><td class="v">快捷栏 · 换视角 · 人物装备</td></tr>
</table>
<h5>开车</h5><table>
<tr><td class="k">${dw} ${ds} · ${da} ${dd} · ${hb}</td><td class="v">油门 / 刹车倒车 · 转向 · 切换手刹</td></tr>
<tr><td class="k">${ign} · ${lt} · ${wp} · ${cl}</td><td class="v">点火开关 · 车灯（近/远/关）· 雨刷 · 车内灯</td></tr>
<tr><td class="k">${hn} · ${v} · 长按 ${q}</td><td class="v">喇叭 · 换视角 · 下车</td></tr>
</table>
<div class="foot">点击开始 · ${f1} 按键 · ${f2} 辅助 · ${esc} 菜单</div>`;
}

/** the keys (docs/MODCAR.md §5.1), as the help card shows them: a key and a word (docs/V3/plan/prompts.md §五) */
export const HELP = buildHelpHtml(new KeybindManager(false), 'zh');

/** the marker's flag: a gold pennant on a pole, in the cartoon ink */
const FLAG = '<svg viewBox="0 0 22 26"><path d="M5 24.5V2.5" stroke="#17120f" stroke-width="3.2" stroke-linecap="round" fill="none" /><path d="M5 24.5V2.5" stroke="#efe6d3" stroke-width="1.4" stroke-linecap="round" fill="none" /><path class="f" d="M6 3h13l-3.6 4.6L19 12.2H6z" fill="#e9c14a" stroke="#17120f" stroke-width="2.2" stroke-linejoin="round" /></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}

export class ModUI {
  readonly root: HTMLDivElement;
  private readonly mark: HTMLDivElement;
  private readonly ring: SVGSVGElement;
  private readonly arc: SVGCircleElement;
  private readonly word: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly place: HTMLDivElement;
  private placeT = 0;
  private readonly banner: HTMLDivElement;
  private readonly bannerTitle: HTMLDivElement;
  private readonly bannerSub: HTMLDivElement;
  private bannerT = 0;
  private readonly list: HTMLDivElement;
  private readonly fade: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly pause: HTMLDivElement;
  private readonly marker: HTMLDivElement;
  private readonly assist: HTMLDivElement;
  private readonly load: HTMLDivElement;
  /** the item cards, the hotbar, the keys (hudItems.ts) */
  readonly items: ItemHud;
  /** Optional click handler for toggling an assist row by mouse click inside the F2 overlay. */
  onAssistToggle: ((index: number) => void) | null = null;
  private toastT = 0;
  /** the HUD's scale: the window against the 1280 × 720 it is drawn for */
  private scale = 1;
  private userHudScale = 1;
  private menuOpenFlag = false;
  private reticleStyle: ReticleStyle = 'dot';
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private lastAssistItems: { label: string; on: boolean }[] | null = null;
  private lastMarker = '';
  private lastWord = '';
  private readonly gauge: { el: SVGSVGElement; val: SVGPathElement; ticks: SVGGElement; ico: SVGGElement; ndl: SVGLineElement; bead: SVGCircleElement; label: HTMLDivElement; key: string }[] = [];
  /** the way to pull (an arrow out on either side) and the note between the arcs */
  private readonly pullCue: HTMLDivElement[] = [];
  private pullKey = '';
  private gnote!: HTMLDivElement;
  private gnoteKey = '';
  private gaugeSaid = false;
  private lastList = '';
  lang: Lang = 'zh';

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = el('div', 'mc-ui', document.body);
    this.fitScreen();
    window.addEventListener('resize', () => this.fitScreen());
    this.mark = el('div', 'mc-mark', this.root);
    const ns = 'http://www.w3.org/2000/svg';
    this.ring = document.createElementNS(ns, 'svg');
    this.ring.setAttribute('class', 'mc-ring');
    this.ring.setAttribute('viewBox', '0 0 46 46');
    const bg = document.createElementNS(ns, 'circle');
    for (const [k, v] of Object.entries({ cx: '23', cy: '23', r: '18', fill: 'none', stroke: 'rgba(20,18,16,0.7)', 'stroke-width': '5' })) bg.setAttribute(k, v);
    this.arc = document.createElementNS(ns, 'circle');
    for (const [k, v] of Object.entries({ cx: '23', cy: '23', r: '18', fill: 'none', stroke: '#f2efe8', 'stroke-width': '4', 'stroke-linecap': 'round', transform: 'rotate(-90 23 23)', 'stroke-dasharray': '113.1', 'stroke-dashoffset': '113.1' })) this.arc.setAttribute(k, v);
    this.ring.appendChild(bg);
    this.ring.appendChild(this.arc);
    this.root.appendChild(this.ring);
    // the two arcs beside the mark: the left bulging left (a fish inside it), the right bulging right (a reel inside it)
    for (const side of ['l', 'r']) {
      const g = document.createElementNS(ns, 'svg');
      g.setAttribute('class', `mc-gauge ${side}`);
      g.setAttribute('viewBox', '0 0 64 120');
      g.style.display = 'none';
      const d = side === 'l' ? 'M 50.8 108 A 62 62 0 0 1 50.8 12' : 'M 13.2 108 A 62 62 0 0 0 13.2 12';
      const path = (cls: string): SVGPathElement => {
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('class', cls);
        p.setAttribute('d', d);
        p.setAttribute('pathLength', '100');
        g.appendChild(p);
        return p;
      };
      path('rim');
      path('trk');
      const ticks = document.createElementNS(ns, 'g');
      g.appendChild(ticks);
      const val = path('val');
      const ico = document.createElementNS(ns, 'g');
      ico.setAttribute('class', 'ico');
      ico.innerHTML =
        side === 'l'
          ? '<path d="M 41 60 Q 47 52.5 56 60 Q 47 67.5 41 60 Z M 41.5 60 L 35 55 L 35 65 Z" stroke-width="0.6"/>'
          : '<circle cx="22" cy="60" r="6" fill="none" stroke-width="2.2"/><circle cx="22" cy="60" r="1.8"/><path d="M 22 60 L 28.5 53.5" stroke-width="2.2" fill="none"/>';
      g.appendChild(ico);
      // (a dial's needle: from the icon out to a bead on the arc)
      const ndl = document.createElementNS(ns, 'line');
      ndl.setAttribute('class', 'ndl');
      const bead = document.createElementNS(ns, 'circle');
      bead.setAttribute('class', 'bead');
      bead.setAttribute('r', '5.2');
      ndl.style.display = bead.style.display = 'none';
      g.appendChild(ndl);
      g.appendChild(bead);
      this.root.appendChild(g);
      const label = el('div', `mc-glabel ${side}`, this.root);
      label.style.display = 'none';
      this.gauge.push({ el: g, val, ticks, ico, ndl, bead, label, key: '' });
      const cue = el('div', `mc-pull ${side}`, this.root);
      this.pullCue.push(cue);
    }
    this.gnote = el('div', 'mc-gnote', this.root);
    this.gnote.style.display = 'none';
    this.word = el('div', 'mc-word', this.root);
    this.items = new ItemHud(this.root);
    this.toast = el('div', 'mc-toast mc-frame', this.root);
    this.place = el('div', 'mc-place', this.root);
    this.banner = el('div', 'mc-banner info', this.root);
    this.bannerTitle = el('div', 't', this.banner);
    this.bannerSub = el('div', 's', this.banner);
    this.list = el('div', 'mc-list', this.root);
    this.marker = el('div', 'mc-marker', this.root);
    this.pause = el('div', 'mc-pause mc-frame', this.root);
    this.help = el('div', 'mc-help mc-frame', this.root);
    this.assist = el('div', 'mc-assist mc-frame', this.root);
    this.assist.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement | null)?.closest('.row[data-idx]') as HTMLElement | null;
      if (!row) return;
      e.stopPropagation();
      const idx = Number(row.dataset.idx);
      if (Number.isInteger(idx) && idx >= 0) this.onAssistToggle?.(idx);
    });
    this.fade = el('div', 'mc-fade', this.root);
    const existingLoad = typeof document.getElementById === 'function' ? (document.getElementById('mc-load') as HTMLDivElement | null) : null;
    if (existingLoad) {
      this.load = existingLoad;
    } else {
      this.load = el('div', 'mc-load', document.body);
      this.load.id = 'mc-load';
      this.load.innerHTML = `<div class="box"><h2 class="logo-stage" data-load-logo><span class="sr-only">驶向风的那头</span>${LOGO_ZH_SVG}</h2><div class="sub">前方三百公里，再无修理厂</div><div class="bar"><i></i></div><div class="what">正在把零件搬进车库……</div></div>`;
      this.load.style.display = 'none';
    }
    this.refreshKeyPrompts(getActiveKeybinds());
    getActiveKeybinds().onChange(() => this.refreshKeyPrompts(getActiveKeybinds()));
    for (const e of [this.word, this.toast, this.list, this.marker, this.pause, this.help, this.assist]) e.style.display = 'none';
    this.ring.style.display = 'none';
  }

  t(text: Text): string {
    return text[this.lang];
  }

  /** the HUD's scale (window px per HUD px): a point of the window over it is in HUD px */
  get hudScale(): number {
    return this.scale;
  }

  /** Set gameplay HUD scale multiplier (0.8..1.25). Suppressed while menu overlays are open so panels never clip. */
  setHudScale(k: number): void {
    const next = Math.max(0.8, Math.min(1.25, Number.isFinite(k) ? k : 1));
    if (Math.abs(next - this.userHudScale) < 1e-4) return;
    this.userHudScale = next;
    this.fitScreen();
  }

  /** Inform ModUI whether the full-screen menu is open (keeps menu scale viewport-exact regardless of user HUD scale). */
  setMenuOpen(open: boolean): void {
    if (this.menuOpenFlag === open) return;
    this.menuOpenFlag = open;
    this.fitScreen();
  }

  /** Configure center reticle visual style ('dot' | 'cross' | 'off'). */
  setReticleStyle(style: ReticleStyle): void {
    this.reticleStyle = style;
    this.mark.classList.toggle('cross', style === 'cross');
    this.mark.classList.toggle('off', style === 'off');
  }

  /** Switch UI language live and refresh all static HUD overlays + keycap prompts. */
  setLang(lang: Lang): void {
    if (this.lang === lang) return;
    this.lang = lang;
    const d = dict(lang);
    const logoWrap = this.load.querySelector('[data-load-logo]') as HTMLElement | null;
    if (logoWrap) {
      logoWrap.classList.toggle('is-en', lang === 'en');
      logoWrap.innerHTML = `<span class="sr-only">${escHtml(d.title)}</span>${brandLogoSvg(lang)}`;
    } else {
      const h2 = this.load.querySelector('h2');
      if (h2) h2.textContent = d.title;
    }
    const sub = this.load.querySelector('.sub');
    if (sub) sub.textContent = d.subtitle;
    this.refreshKeyPrompts(getActiveKeybinds());
  }

  /** Rebuild F1 help, pause pill, assists footer, and invalidate item HUD keycap caches immediately. */
  refreshKeyPrompts(kb: KeybindManager = getActiveKeybinds()): void {
    this.help.innerHTML = buildHelpHtml(kb, this.lang);
    const f1 = escHtml(kb.label('helpToggle', this.lang));
    this.pause.innerHTML =
      this.lang === 'en' ? `Click to resume <i>·</i> <b>${f1}</b> Controls` : `点击画面继续 <i>·</i> <b>${f1}</b> 按键`;
    if (this.lastAssistItems && this.assist.style.display !== 'none') {
      this.showAssists(this.lastAssistItems);
    }
    this.items.invalidateKeys();
  }

  /** the HUD drawn for 1280 × 720 and scaled to the window (never below 0.7 or above 3) */
  private fitScreen(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const base = Math.min(3, Math.max(0.7, Math.min(w / 1280, h / 720)));
    const s = this.menuOpenFlag ? base : Math.min(3, Math.max(0.65, base * this.userHudScale));
    this.scale = s;
    this.root.style.width = `${w / s}px`;
    this.root.style.height = `${h / s}px`;
    this.root.style.transform = s === 1 ? '' : `scale(${s})`;
  }

  /** the mark, the word under it ("装上 <b>V8</b>"), and the progress ring (−1 = none) in its colour (absent: the usual white; a rod's line under strain: gold, then red) */
  prompt(show: boolean, html: string, ring: number, colour?: string): void {
    this.mark.style.display = show && this.reticleStyle !== 'off' ? '' : 'none';
    // (the bars beside the mark are a held thing's, said each frame after the mark: gauges(); not said since the last frame, gone)
    if (!this.gaugeSaid) this.gauges(null);
    this.gaugeSaid = false;
    if (html !== this.lastWord) {
      this.word.innerHTML = html;
      this.lastWord = html;
    }
    this.word.style.display = show && html ? '' : 'none';
    const on = show && ring >= 0;
    this.ring.style.display = on ? '' : 'none';
    if (on) this.arc.setAttribute('stroke-dashoffset', String(113.1 * (1 - Math.min(1, ring))));
    const c = colour ?? '#f2efe8';
    if (c !== this.ringColour) {
      this.ringColour = c;
      this.arc.setAttribute('stroke', c);
    }
  }

  private ringColour = '#f2efe8';

  /** the two slim bars beside the mark, left and right (null: none), the way to pull and the note; said each frame after prompt() */
  gauges(g: Gauges | null): void {
    this.gaugeSaid = !!g;
    // the way to pull: an arrow out on that side with its key
    const pull = g?.pull ?? null;
    const pk = pull ? `${pull.side}|${pull.state}|${pull.key}` : '';
    if (pk !== this.pullKey) {
      this.pullKey = pk;
      for (let i = 0; i < 2; i++) {
        const cue = this.pullCue[i];
        const on = !!pull && (i === 0 ? pull.side < 0 : pull.side > 0);
        cue.style.display = on ? 'block' : 'none';
        if (!on || !pull) continue;
        cue.className = `mc-pull ${i === 0 ? 'l' : 'r'} ${pull.state}`;
        cue.innerHTML = i === 0 ? `<span class="chev">❮❮❮</span><span class="k">${pull.key}</span>` : `<span class="k">${pull.key}</span><span class="chev">❯❯❯</span>`;
      }
    }
    const note = g?.note ?? '';
    if (note !== this.gnoteKey) {
      this.gnoteKey = note;
      this.gnote.innerHTML = note;
      this.gnote.style.display = note ? '' : 'none';
    }
    const two = [g?.left ?? null, g?.right ?? null];
    for (let i = 0; i < 2; i++) {
      const v = two[i];
      const slot = this.gauge[i];
      if (!slot) continue;
      if (!v) {
        if (slot.key !== '') {
          slot.key = '';
          slot.el.style.display = 'none';
          slot.label.style.display = 'none';
        }
        continue;
      }
      const pct = Math.round(Math.max(0, Math.min(1, v.value)) * (v.needle ? 400 : 200)) / (v.needle ? 4 : 2);
      const zones = v.zones?.map((z) => `${z.from}-${z.to}-${z.colour}`).join(',') ?? '';
      const key = `${pct}|${v.colour}|${v.blink ? 1 : 0}|${v.ticks?.join(',') ?? ''}~${zones}|${v.icon ?? ''}|${v.label ?? ''}|${v.needle ? 1 : 0}`;
      if (key === slot.key) continue;
      const was = slot.key;
      slot.key = key;
      slot.el.style.display = '';
      // (the arc's length is 100: so much of it drawn from its foot; a dial: no fill, the needle at the value)
      slot.val.style.strokeDasharray = pct > 0 && !v.needle ? `${pct} 200` : '0 200';
      // (nothing to fill: no dot of its round end left at the foot to be taken for a second mark)
      slot.val.style.display = pct > 0 && !v.needle ? '' : 'none';
      slot.val.style.stroke = v.colour;
      slot.ndl.style.display = slot.bead.style.display = v.needle ? '' : 'none';
      if (v.needle) {
        // (the arc's circle: its centre off to the left of the right box, to the right of the left one; the foot at +ARC_HALF)
        const right = i === 1;
        const cx = right ? 13.2 - ARC_D : 50.8 + ARC_D;
        const a = right ? ARC_HALF - (pct / 100) * 2 * ARC_HALF : Math.PI - ARC_HALF + (pct / 100) * 2 * ARC_HALF;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        slot.ndl.setAttribute('x1', (cx + (ARC_R - 14) * c).toFixed(2));
        slot.ndl.setAttribute('y1', (60 + (ARC_R - 14) * sn).toFixed(2));
        slot.ndl.setAttribute('x2', (cx + (ARC_R - 4) * c).toFixed(2));
        slot.ndl.setAttribute('y2', (60 + (ARC_R - 4) * sn).toFixed(2));
        slot.bead.setAttribute('cx', (cx + ARC_R * c).toFixed(2));
        slot.bead.setAttribute('cy', (60 + ARC_R * sn).toFixed(2));
        slot.bead.style.fill = v.colour;
      }
      slot.el.classList.toggle('blink', !!v.blink);
      slot.ico.style.fill = slot.ico.style.stroke = v.icon ?? '';
      if (v.label) {
        if (slot.label.innerHTML !== v.label) slot.label.innerHTML = v.label;
        slot.label.style.display = '';
      } else slot.label.style.display = 'none';
      const ticks = `${v.ticks?.join(',') ?? ''}~${zones}`;
      if (was.split('|')[3] !== ticks || was === '') {
        slot.ticks.innerHTML = '';
        const d = slot.el.querySelector('path')?.getAttribute('d') ?? '';
        // (the track's bands under the fill: where the strain turns gold, then red)
        for (const z of v.zones ?? []) {
          const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          p.setAttribute('class', 'zone');
          p.setAttribute('d', d);
          p.setAttribute('pathLength', '100');
          p.style.stroke = z.colour;
          p.style.strokeDasharray = `0 ${z.from * 100} ${Math.max(0, (z.to - z.from) * 100)} 200`;
          slot.ticks.appendChild(p);
        }
        for (const t of v.ticks ?? []) {
          const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          p.setAttribute('class', 'tick');
          p.setAttribute('d', d);
          p.setAttribute('pathLength', '100');
          p.style.strokeDasharray = `0 ${Math.max(0, t * 100 - 0.7)} 1.4 200`;
          slot.ticks.appendChild(p);
        }
      }
    }
  }

  /** the line at the top taken down now (what it said is over: a fish is out of the water) */
  hush(): void {
    this.toastT = 0;
    this.toast.style.opacity = '0';
  }

  say(text: string, seconds = 3.5): void {
    this.toast.textContent = text;
    this.toast.style.display = '';
    this.toast.style.opacity = '1';
    this.toastT = seconds;
  }

  /** the name of the scenic stretch one drives into, and the line under it (北烛原 · 极光冻原), for some seconds before it fades */
  showPlace(name: string, tag: string, seconds = 5.5): void {
    this.place.innerHTML = `<b>${name}</b><i></i><small>${tag}</small>`;
    this.place.style.opacity = '1';
    this.placeT = seconds;
  }

  /** Minecraft-style centered big-title temporary banner (zero per-frame innerHTML/reflow) */
  showBanner(title: string, sub = '', tone: 'sleep' | 'dawn' | 'heal' | 'bp' | 'warn' | 'info' = 'info', sec = 1.15): void {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.bannerSub.style.display = sub ? '' : 'none';
    this.banner.className = `mc-banner ${tone} on`;
    this.bannerT = Math.max(0.2, sec);
  }

  /** is a place's name on the screen (or fading) */
  get placeShown(): boolean {
    return this.placeT > 0;
  }

  showList(title: string | null, items: { text: string; done: boolean; now: boolean }[]): void {
    if (!title) {
      this.list.style.display = 'none';
      this.items.topRight = 0;
      this.lastList = '';
      return;
    }
    const key = title + JSON.stringify(items);
    this.list.style.display = '';
    if (key === this.lastList) return;
    this.lastList = key;
    const done = items.filter((i) => i.done).length;
    const now = items.find((i) => i.now) ?? items.find((i) => !i.done);
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    this.list.innerHTML =
      `<h4>${title}</h4><div class="now"><span>${now ? now.text : '全部完成'}</span>` +
      `<span class="ring" style="background: conic-gradient(#8ad46a 0 ${pct}%, rgba(20,18,16,0.88) ${pct}% 100%)"><b>${pct}%</b></span></div>`;
    // (the held card keeps below it)
    this.items.topRight = this.list.offsetTop + this.list.offsetHeight;
  }

  /** the assists (F2): their names and whether each is on; null = hide */
  showAssists(items: { label: string; on: boolean }[] | null): void {
    const was = this.assist.style.display !== 'none';
    this.lastAssistItems = items;
    if (!items) {
      this.assist.style.display = 'none';
      if (was) playUiSfx('ui_close');
      return;
    }
    const f2 = escHtml(getActiveKeybinds().label('assistsToggle', this.lang));
    this.assist.style.display = '';
    if (!was) playUiSfx('ui_open');
    this.assist.innerHTML =
      (this.lang === 'en' ? '<h3>Driving Assists</h3>' : '<h3>辅助开关</h3>') +
      items
        .map(
          (it, i) =>
            `<div class="row" data-idx="${i}"><b class="k">${ASSIST_KEY_NAMES[i] ?? '·'}</b><span class="${it.on ? 'on' : 'off'}">${it.on ? (this.lang === 'en' ? 'ON' : '开') : this.lang === 'en' ? 'OFF' : '关'}</span>${it.label}</div>`,
        )
        .join('') +
      (this.lang === 'en'
        ? `<div class="foot">Click row or press key · ESC / ${f2} Close</div>`
        : `<div class="foot">点击条目或按数字键切换 · ESC / ${f2} 关闭</div>`);
  }

  get assistsShown(): boolean {
    return this.assist.style.display !== 'none';
  }

  /** the loading card: 0…1 of the way (with optional status line), or null to fade it out */
  showLoading(f: number | null, label?: string): void {
    if (this.loadTimer) {
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
    }
    if (f === null) {
      if (this.load.style.display === 'none') return;
      this.load.style.pointerEvents = 'none';
      this.load.style.opacity = '0';
      this.loadTimer = setTimeout(() => {
        this.load.style.display = 'none';
        this.loadTimer = null;
      }, 650);
      return;
    }
    this.load.style.display = 'flex';
    this.load.style.pointerEvents = 'auto';
    this.load.style.opacity = '1';
    const bar = this.load.querySelector('.bar i') as HTMLElement | null;
    if (bar) bar.style.width = `${(Math.min(1, Math.max(0, f)) * 100).toFixed(0)}%`;
    if (label !== undefined) {
      const what = this.load.querySelector('.what');
      if (what) what.textContent = label;
    }
  }

  /** Hide the loading overlay instantaneously (used by headless screenshot harnesses). */
  hideLoadingImmediate(): void {
    if (this.loadTimer) {
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
    }
    this.load.style.opacity = '0';
    this.load.style.display = 'none';
    this.load.style.pointerEvents = 'none';
  }

  /** the key card (at the start, and on F1) */
  showHelp(on: boolean): void {
    const was = this.help.style.display !== 'none';
    this.help.style.display = on ? '' : 'none';
    if (was !== on) playUiSfx(on ? 'ui_open' : 'ui_close');
  }

  get helpShown(): boolean {
    return this.help.style.display !== 'none';
  }

  /** the line that says the game waits for a click (the mouse let go) */
  showPause(on: boolean): void {
    this.pause.style.display = on ? '' : 'none';
  }

  /**
   * The next thing to go for (the checklist's step): a small bobbing diamond over it with a word, at
   * screen pixels; edge = it is off screen and the marker sits at the edge on its side. null = none.
   */
  showMarker(m: { x: number; y: number; text: string; edge: boolean; dim?: boolean } | null): void {
    if (!m) {
      this.marker.style.display = 'none';
      return;
    }
    this.marker.style.display = '';
    const lw = window.innerWidth / this.scale;
    const lh = window.innerHeight / this.scale;
    const key = `${m.text}|${m.edge}|${!!m.dim}`;
    if (key !== this.lastMarker) {
      this.lastMarker = key;
      this.marker.className = `mc-marker${m.edge ? ' edge' : ''}${m.dim ? ' dim' : ''}`;
      this.marker.innerHTML = `${m.text ? `<span>${m.text}</span>` : ''}${FLAG}`;
    }
    // Dynamic safe padding in logical HUD px so the centered pill + flag never clip off any of the 4 edges
    const halfW = Math.max(92, Math.ceil((this.marker.offsetWidth || 168) * 0.5) + 12);
    const fullH = Math.max(82, Math.ceil(this.marker.offsetHeight || 74) + 14);
    const padRight = m.edge && this.items.rightCardShown ? 376 + halfW : halfW;
    let x = Math.min(lw - padRight, Math.max(halfW, m.x / this.scale));
    let y = Math.min(lh - 24, Math.max(fullH, m.y / this.scale));
    // (held at the edge of the screen: below the quest in the top right corner, not over it)
    if (m.edge && this.items.topRight > 0 && x > lw - 390) y = Math.max(y, this.items.topRight + fullH + 8);
    this.marker.style.left = `${x.toFixed(0)}px`;
    this.marker.style.top = `${y.toFixed(0)}px`;
  }

  /** 0 = clear … 1 = black (the garage door to the road) */
  setFade(v: number): void {
    this.fade.style.opacity = String(v);
  }

  update(dt: number): void {
    this.items.update(dt);
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.toast.style.opacity = '0';
    }
    if (this.placeT > 0) {
      this.placeT -= dt;
      if (this.placeT <= 0) this.place.style.opacity = '0';
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) {
        this.bannerT = 0;
        this.banner.classList.remove('on');
      }
    }
  }
}
