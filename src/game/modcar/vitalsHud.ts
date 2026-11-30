/**
 * The body on screen, as the HUD looked on 2026-11-24 — the look the player chose to keep (docs/V3/plan/finish.md
 * §十八, "界面恢复") — in the HUD's cartoon frame, top left: a round dial with the body's temperature in its middle
 * and a small mark round its top for the air's; life (green) round its left half, where health is the half's length:
 * what is lost of health is the end of that half, grey and dashed, with a small mark for what took it (a stomach, a
 * snowflake, a sun) blinking while it is being taken; stamina (blue) round its right half. Beside it three tiles — food,
 * water, energy — each with a bar along its foot, red when low; under them the states, each with its icon. Over the
 * whole view: the edges darken as stamina runs out, flash red when hurt, frost over when one is cold, glow when one is
 * hot, and dim for a moment now and then when one is sleepy.
 */
import { deathCapOf, EFFECT_ZH, feels, has, healthOf, sleepy, type HealthLoss, type Vitals } from '../../core/modcar/vitals';
import { MATERIAL_IDS, MATERIALS, type Material } from '../../core/modcar/items';
import { BUFFS, type ActiveBuff } from '../../core/v3/cooking/buffs';
import type { BuffId } from '../../core/v3/cooking/types';
import { materialIcon } from './craftUi';

const CSS = `
.mc-vit { position: absolute; left: 22px; top: 20px; display: flex; align-items: flex-start; gap: 10px; z-index: 2; pointer-events: none; color: #fff; }
.mc-vit .dial { position: relative; width: 96px; height: 96px; border-radius: 50% !important; padding: 0; box-sizing: border-box; }
.mc-vit .dial svg.ring { position: absolute; inset: -9px; width: calc(100% + 18px); height: calc(100% + 18px); overflow: visible; }
.mc-vit .dial svg.ring path.hp-glow { opacity: 0; filter: drop-shadow(0 0 6px rgba(96, 255, 148, 0.95)); will-change: opacity; pointer-events: none; }
.mc-vit .dial.is-healing svg.ring path.hp-glow { animation: mc-hp-shimmer 0.95s ease-in-out infinite alternate; }
.mc-vit .dial .heal-aura { position: absolute; inset: -10px; border-radius: 50%; pointer-events: none; opacity: 0; border: 2.5px solid rgba(110, 255, 158, 0.72); box-shadow: 0 0 18px rgba(80, 240, 132, 0.65), inset 0 0 12px rgba(80, 240, 132, 0.35); will-change: transform, opacity; }
.mc-vit .dial.is-healing .heal-aura { animation: mc-heal-aura 1.1s ease-in-out infinite alternate; }
.mc-vit .dial .heal-ticks { position: absolute; inset: -14px; pointer-events: none; overflow: visible; }
.mc-vit .dial .heal-ticks i { position: absolute; font-style: normal; font: 900 15px/1 var(--key-font); color: #8fffaa; text-shadow: 0 1px 2px rgba(10, 32, 16, 0.95), 0 0 8px rgba(72, 245, 130, 0.85); opacity: 0; will-change: transform, opacity; }
.mc-vit .dial .heal-ticks i:nth-child(1) { left: -4px; top: 68px; }
.mc-vit .dial .heal-ticks i:nth-child(2) { left: 8px; top: 34px; }
.mc-vit .dial .heal-ticks i:nth-child(3) { left: 26px; top: 82px; }
.mc-vit .dial .heal-ticks i:nth-child(4) { left: 22px; top: 14px; }
.mc-vit .dial.is-healing .heal-ticks i { animation: mc-heal-rise 1.4s ease-out infinite; }
.mc-vit .dial.is-healing .heal-ticks i:nth-child(2) { animation-delay: 0.35s; }
.mc-vit .dial.is-healing .heal-ticks i:nth-child(3) { animation-delay: 0.7s; }
.mc-vit .dial.is-healing .heal-ticks i:nth-child(4) { animation-delay: 1.05s; }
@keyframes mc-hp-shimmer { from { opacity: 0.22; } to { opacity: 0.92; } }
@keyframes mc-heal-aura { from { opacity: 0.32; transform: scale(0.985); } to { opacity: 0.88; transform: scale(1.035); } }
@keyframes mc-heal-rise { 0% { opacity: 0; transform: translate3d(0, 8px, 0) scale(0.75); } 22% { opacity: 1; transform: translate3d(0, 0, 0) scale(1.05); } 100% { opacity: 0; transform: translate3d(0, -22px, 0) scale(0.95); } }
.mc-vit .dial .t { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; }
.mc-vit .dial .t .tr-row { display: inline-flex; align-items: baseline; gap: 1px; }
.mc-vit .dial .t b { font: 800 24px var(--key-font); letter-spacing: -0.02em; text-shadow: var(--say-shadow); }
.mc-vit .dial .t em.tr { font-style: normal; font: 900 10px/1 var(--key-font); letter-spacing: -1px; margin-left: 1px; }
.mc-vit .dial .t em.tr.up1 { color: #ffba66; }
.mc-vit .dial .t em.tr.up2 { color: #ff5b3e; text-shadow: 0 0 6px rgba(255,90,50,0.85); }
.mc-vit .dial .t em.tr.dn1 { color: #9adfff; }
.mc-vit .dial .t em.tr.dn2 { color: #4ec2ff; text-shadow: 0 0 6px rgba(80,196,255,0.85); }
.mc-vit .dial .t i { font-style: normal; font-size: 11px; color: var(--tx-2); margin-top: 2px; }
.mc-vit .dial .t i.cold { color: #8fd0ff; }
.mc-vit .dial .t i.hot { color: #ffc98a; }
.mc-vit .dial .t .env-b { display: inline-flex; align-items: center; justify-content: center; margin-top: 2px; height: 13px; color: rgba(255,255,255,0.78); }
.mc-vit .dial .t .env-b svg { width: 13px; height: 13px; display: block; }
.mc-vit .dial .t .env-b.sun { color: #ffba42; filter: drop-shadow(0 0 4px rgba(255,150,40,0.75)); }
.mc-vit .dial .t .env-b.ac { color: #7be2ff; }
.mc-vit .dial .t .env-b.shade { color: #c8e6cf; }
.mc-vit .dial .t .env-b.cold { color: #8fd8ff; filter: drop-shadow(0 0 4px rgba(120,210,255,0.75)); }
.mc-vit .dial.is-hot { box-shadow: 0 0 0 2.5px rgba(255,112,56,0.9), 0 0 18px rgba(255,88,36,0.72), inset 0 0 14px rgba(255,120,48,0.34); animation: mc-dial-hot 0.9s ease-in-out infinite alternate; }
.mc-vit .dial.is-heat .t .env-b { animation: mc-icon-shake 0.24s ease-in-out infinite; }
.mc-vit .dial.is-cold { box-shadow: 0 0 0 2.5px rgba(132,216,255,0.92), 0 0 18px rgba(96,196,255,0.72), inset 0 0 14px rgba(168,232,255,0.36); animation: mc-dial-cold 1.1s ease-in-out infinite alternate; }
.mc-vit .dial.is-hypo .t .env-b { animation: mc-icon-shake 0.18s ease-in-out infinite; }
@keyframes mc-dial-hot { from { box-shadow: 0 0 0 2px rgba(255,112,56,0.7), 0 0 12px rgba(255,88,36,0.48), inset 0 0 8px rgba(255,120,48,0.22); } to { box-shadow: 0 0 0 3px rgba(255,140,62,0.98), 0 0 24px rgba(255,76,30,0.85), inset 0 0 16px rgba(255,130,52,0.42); } }
@keyframes mc-dial-cold { from { box-shadow: 0 0 0 2px rgba(132,216,255,0.7), 0 0 12px rgba(96,196,255,0.48), inset 0 0 8px rgba(168,232,255,0.24); } to { box-shadow: 0 0 0 3px rgba(180,236,255,0.98), 0 0 22px rgba(108,208,255,0.85), inset 0 0 16px rgba(190,240,255,0.45); } }
@keyframes mc-icon-shake { 0% { transform: translate3d(-1px, 0, 0); } 50% { transform: translate3d(1px, -0.5px, 0); } 100% { transform: translate3d(-1px, 0.5px, 0); } }
.mc-vit .dial .why { position: absolute; width: 15px; height: 15px; margin: -7.5px 0 0 -7.5px; color: #f2efe8; display: none; filter: drop-shadow(0 0 1.5px rgba(23,18,15,0.95)); }
.mc-vit .dial .why svg { display: block; width: 15px; height: 15px; }
.mc-vit .sap { animation: mc-vit-sap 0.7s steps(2, jump-none) infinite; }
@keyframes mc-vit-sap { from { opacity: 1; } to { opacity: 0.25; } }
.mc-vit .side { display: flex; flex-direction: column; gap: 7px; padding-top: 2px; }
.mc-vit .tiles { display: flex; gap: 7px; }
.mc-vit .tile { width: 50px; height: 48px; padding: 0 !important; display: flex; align-items: flex-start; justify-content: center; position: relative; overflow: hidden; border-radius: 12px !important; }
.mc-vit .tile svg { width: 24px; height: 24px; margin-top: 6px; }
.mc-vit .tile .b { position: absolute; left: 7px; right: 7px; bottom: 6px; height: 6px; border-radius: 3px; background: rgba(255,255,255,0.14); overflow: hidden; }
.mc-vit .tile .b i { display: block; height: 100%; border-radius: 3px; transition: width 0.3s; }
.mc-vit .tile[data-k="food"] .b i { background: #f0b43a; }
.mc-vit .tile[data-k="water"] .b i { background: #4f9cf2; }
.mc-vit .tile[data-k="energy"] .b i { background: #b48cf2; }
.mc-vit .tile.low .b i { background: #ff6b5a !important; }
.mc-vit .tile.low svg { stroke: #ff8f80; }
.mc-vit .fx { display: flex; flex-wrap: wrap; gap: 5px; max-width: 290px; }
.mc-vit .fx span { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px 2px 6px; border-radius: 9px; font-size: 12px; font-weight: 700; background: rgba(23,18,15,0.82); box-shadow: 0 0 0 1.5px rgba(239,230,211,0.55); white-space: nowrap; }
.mc-vit .fx span svg { width: 14px; height: 14px; flex: none; }
.mc-vit .fx span b { font-family: var(--key-font); font-size: 11px; opacity: 0.92; margin-left: 1px; }
.mc-vit .fx span.sleep { color: #d4bfff; }
.mc-vit .fx span.bad { color: #ffb0a6; }
.mc-vit .fx span.good { color: #a9ef9a; }
.mc-vit .fx span.cold { color: #a8dcff; }
.mc-vit .fx span.hot { color: #ffc98a; }
.mc-vit .buffs { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; max-width: 290px; }
.mc-vit .mc-bf { position: relative; width: 42px; height: 42px; border-radius: 50%; background: radial-gradient(circle at 32% 28%, rgba(44,40,36,0.92), rgba(16,13,11,0.92)); box-shadow: 0 3px 10px rgba(0,0,0,0.58), 0 0 0 1.8px rgba(23,18,15,0.95), 0 0 12px var(--bglow, rgba(255,255,255,0.18)); display: flex; align-items: center; justify-content: center; color: var(--bc, #fff); animation: mc-bf-in 0.34s cubic-bezier(0.2, 1.38, 0.4, 1); }
.mc-vit .mc-bf svg.cd { position: absolute; inset: -1px; width: 44px; height: 44px; transform: rotate(-90deg); overflow: visible; }
.mc-vit .mc-bf svg.cd .cd-bg { fill: none; stroke: rgba(255,255,255,0.14); stroke-width: 3.4; }
.mc-vit .mc-bf svg.cd .cd-arc { fill: none; stroke: var(--bc, #fff); stroke-width: 3.5; stroke-linecap: round; filter: drop-shadow(0 0 3px var(--bc, #fff)); transition: stroke-dashoffset 0.14s linear; }
.mc-vit .mc-bf svg.ic { position: relative; width: 21px; height: 21px; z-index: 1; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.85)) drop-shadow(0 0 4px var(--bglow, transparent)); }
.mc-vit .mc-bf.exp { animation: mc-vit-exp 0.55s ease-in-out infinite alternate; }
@keyframes mc-bf-in { from { transform: scale(0.55); opacity: 0.2; } to { transform: scale(1); opacity: 1; } }
@keyframes mc-vit-exp { from { opacity: 1; transform: scale(1); } to { opacity: 0.46; transform: scale(0.93); } }
.mc-fx { position: absolute; inset: 0; pointer-events: none; z-index: 1; overflow: hidden; }
.mc-fx .vig { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 52%, rgba(12,8,6,0.85) 100%); opacity: 0; transition: opacity 0.4s; }
.mc-fx .hurt { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(160,10,0,0) 45%, rgba(170,20,10,0.65) 100%); opacity: 0; }
.mc-fx .frost { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(220,240,255,0) 48%, rgba(168,224,255,0.52) 84%, rgba(214,242,255,0.86) 100%); opacity: 0; transition: opacity 0.45s; will-change: opacity; }
.mc-fx .glow { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(255,190,90,0) 46%, rgba(255,134,48,0.42) 82%, rgba(255,88,32,0.76) 100%); opacity: 0; transition: opacity 0.45s; will-change: opacity; }
.mc-fx .doze { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(10,8,14,0.35) 20%, rgba(6,4,10,0.96) 100%); opacity: 0; }
/* GPU-composited Minecraft-style sleep eyelids & golden dawn glow: zero layout reflow, driven by --lid & --dawn */
.mc-lids { position: absolute; inset: 0; pointer-events: none; overflow: hidden; --lid: 0; --dawn: 0; }
.mc-lids .lid-dim { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(4,4,9,0.88) 0%, rgba(2,2,6,0.99) 70%, #010104 100%); opacity: var(--lid); will-change: opacity; }
.mc-lids .lid-t, .mc-lids .lid-b { position: absolute; left: -6%; right: -6%; height: 58%; opacity: clamp(0, calc(var(--lid) * 3.5), 1); will-change: transform, opacity; }
.mc-lids .lid-t { top: 0; border-radius: 0 0 50% 50% / 0 0 18% 18%; background: linear-gradient(180deg, #020205 0%, #05050b 78%, rgba(8,8,16,0.92) 93%, rgba(8,8,16,0) 100%); transform: translate3d(0, calc((var(--lid) - 1) * 100%), 0); }
.mc-lids .lid-b { bottom: 0; border-radius: 50% 50% 0 0 / 18% 18% 0 0; background: linear-gradient(0deg, #020205 0%, #05050b 78%, rgba(8,8,16,0.92) 93%, rgba(8,8,16,0) 100%); transform: translate3d(0, calc((1 - var(--lid)) * 100%), 0); }
.mc-lids .lid-dawn { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 42%, rgba(255,228,150,0.68) 0%, rgba(255,184,84,0.36) 52%, rgba(255,148,54,0.12) 100%); opacity: var(--dawn); will-change: opacity; }
/* GPU-composited peripheral superpower VFX: 0 layout cost, center 65% crystal clear, decays smoothly to 0 via --bv */
.mc-buff-vfx { position: absolute; inset: 0; pointer-events: none; --bv: 0; }
.mc-buff-vfx .bv-layer { position: absolute; inset: 0; opacity: 0; will-change: opacity, transform; transition: opacity 0.28s ease; }
.mc-buff-vfx .bv-layer svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.mc-buff-vfx[data-buff="speed"] .bv-speed { opacity: var(--bv); }
.mc-buff-vfx[data-buff="sturdy"] .bv-sturdy { opacity: var(--bv); }
.mc-buff-vfx[data-buff="warm"] .bv-warm { opacity: var(--bv); }
.mc-buff-vfx[data-buff="cool"] .bv-cool { opacity: var(--bv); }
.mc-buff-vfx[data-buff="hearty"] .bv-hearty { opacity: var(--bv); }
.mc-buff-vfx[data-buff="lucky"] .bv-lucky { opacity: var(--bv); }
.mc-buff-vfx .bv-speed { background: radial-gradient(ellipse at 50% 50%, rgba(255,224,80,0) 56%, rgba(255,222,90,0.22) 86%, rgba(255,244,170,0.42) 100%); }
.mc-buff-vfx .bv-speed svg.s1 { animation: bv-speed-a 0.16s steps(2, jump-none) infinite; }
.mc-buff-vfx .bv-speed svg.s2 { animation: bv-speed-b 0.21s steps(2, jump-none) infinite; }
@keyframes bv-speed-a { from { transform: scale(1.0); opacity: 0.92; } to { transform: scale(1.028); opacity: 0.52; } }
@keyframes bv-speed-b { from { transform: scale(1.032); opacity: 0.45; } to { transform: scale(0.995); opacity: 0.88; } }
.mc-buff-vfx .bv-sturdy { background: radial-gradient(ellipse at 50% 50%, rgba(255,150,60,0) 50%, rgba(255,148,54,0.32) 82%, rgba(255,112,26,0.64) 100%); }
.mc-buff-vfx .bv-sturdy svg { animation: bv-sturdy-pulse 1.1s ease-in-out infinite alternate; }
@keyframes bv-sturdy-pulse { from { transform: scale(1.0); opacity: 0.85; } to { transform: scale(1.016); opacity: 1; } }
.mc-buff-vfx .bv-warm { background: radial-gradient(ellipse at 50% 50%, rgba(255,120,40,0) 50%, rgba(255,110,48,0.3) 82%, rgba(255,82,36,0.58) 100%); }
.mc-buff-vfx .bv-warm svg { animation: bv-warm-rise 1.9s ease-in-out infinite alternate; }
@keyframes bv-warm-rise { from { transform: translateY(6px); opacity: 0.78; } to { transform: translateY(-6px); opacity: 1; } }
.mc-buff-vfx .bv-cool { background: radial-gradient(ellipse at 50% 50%, rgba(110,224,255,0) 48%, rgba(110,222,255,0.32) 82%, rgba(168,244,255,0.62) 100%); }
.mc-buff-vfx .bv-cool svg { animation: bv-cool-breathe 2.2s ease-in-out infinite alternate; }
@keyframes bv-cool-breathe { from { transform: scale(1.0); opacity: 0.76; } to { transform: scale(1.015); opacity: 1; } }
.mc-buff-vfx .bv-hearty { background: radial-gradient(ellipse at 50% 50%, rgba(120,235,120,0) 54%, rgba(115,232,115,0.2) 84%, rgba(92,216,110,0.44) 100%); }
.mc-buff-vfx .bv-hearty svg { animation: bv-hearty-pulse 2.0s ease-in-out infinite alternate; }
@keyframes bv-hearty-pulse { from { transform: scale(1.0); opacity: 0.68; } to { transform: scale(1.014); opacity: 0.96; } }
.mc-buff-vfx .bv-lucky { background: radial-gradient(ellipse at 50% 50%, rgba(110,245,190,0) 56%, rgba(110,242,188,0.2) 86%, rgba(245,222,110,0.38) 100%); }
.mc-buff-vfx .bv-lucky svg { animation: bv-lucky-twinkle 1.6s ease-in-out infinite alternate; }
@keyframes bv-lucky-twinkle { from { transform: scale(0.995); opacity: 0.65; } to { transform: scale(1.018); opacity: 1; } }
`;

const ICON = {
  energy: '<path d="M15.5 3.5a8.5 8.5 0 1 0 5 14.6A7.5 7.5 0 0 1 15.5 3.5z" /><path d="M17.5 8.5h3l-3 3.5h3" />',
  food: '<path d="M3 11h18a9 9 0 0 1-18 0z" /><path d="M8 7c0-2 1.6-2 1.6-4M12.5 7c0-2 1.6-2 1.6-4" />',
  water: '<path d="M12 3c3.5 4.6 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.5-6.4 6-11z" />',
};

/** the small icons (drawn in the line of the tiles' own): the states', and what took health */
const SICK = '<path d="M8 4c-2 3 2 4 0 7s-4 6 1 8M15 4c-2 3 2 4 0 7s-4 6 1 8" />';
const SNOW = '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" />';
const SUN = '<circle cx="12" cy="12" r="4" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />';
const ROOF = '<path d="M3 12l9-7 9 7M6 10.5V19h12v-8.5" />';
const RESTED = '<path d="M15.5 3.5a8.5 8.5 0 1 0 5 14.6A7.5 7.5 0 0 1 15.5 3.5z" />';
const PILL_IC = '<rect x="5" y="9" width="14" height="6" rx="3" transform="rotate(-35 12 12)" /><path d="M10.5 10.5l3 3" />';
const FX_ICON: Record<string, string> = {
  sick: SICK,
  cold: SNOW,
  hot: SUN,
  hurt: '<rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-38 12 12)" /><path d="M10.6 10.6l2.8 2.8" />',
  wet: '<path d="M12 4c3 4 5 6.6 5 9.4a5 5 0 0 1-10 0C7 10.6 9 8 12 4z" />',
  meal: '<path d="M3 11h18a9 9 0 0 1-18 0z" /><path d="M8 7c0-2 1.6-2 1.6-4M12.5 7c0-2 1.6-2 1.6-4" />',
  drunk: '<path d="M7 3h10l-1 7a4 4 0 0 1-8 0zM12 14v6M8.5 20.5h7" />',
  sleepy: '<path d="M4 7h6l-6 7h6M13 12h6l-6 7h6" />',
};
const BUFF_ICON: Record<BuffId, string> = {
  speed: '<path d="M13.5 2L5 13h6.2L9.8 22 19 10.5h-6.2z" fill="currentColor" fill-opacity="0.24" /><path d="M2.5 8.5h4M1.8 12h3.2" />',
  sturdy: '<path d="M4.5 9.5h2.2v5H4.5zM17.3 9.5h2.2v5h-2.2zM7 12h10M2.6 10.7v2.6M21.4 10.7v2.6M7.2 6.8v10.4M16.8 6.8v10.4" /><path d="M10 6l2-2.4L14 6" />',
  warm: '<path d="M12 2.2c2.8 3.4 5.8 5.9 5.8 10.2a5.8 5.8 0 0 1-11.6 0c0-2.6 1.2-4.8 2.9-6.6 0 2 1 3.1 1.8 3.4 0-2.9.1-4.8 1.1-7z" fill="currentColor" fill-opacity="0.22" /><path d="M12 18.2a2.4 2.4 0 0 1-2.4-2.4c0-1.4 1.1-2.5 2.4-3.6 1.3 1.1 2.4 2.2 2.4 3.6a2.4 2.4 0 0 1-2.4 2.4z" />',
  cool: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6" /><path d="M9.8 4.4L12 6.6l2.2-2.2M9.8 19.6L12 17.4l2.2 2.2M4.8 10.2L7.4 9.4l-.8-2.6M19.2 13.8l-2.6.8.8 2.6" />',
  hearty: '<path d="M3.5 12.2h17a8.5 8.5 0 0 1-17 0z" fill="currentColor" fill-opacity="0.2" /><path d="M8.5 8.2c0-1.7 1.3-2 1.3-3.8M12 7.5c0-1.7 1.3-2 1.3-3.8M15.5 8.2c0-1.7 1.3-2 1.3-3.8" />',
  lucky: '<path d="M12 11.4c-1.4-2.8-5.4-2.8-5.4.6 0 2.6 3.2 2.6 5.4 0 2.2 2.6 5.4 2.6 5.4 0 0-3.4-4-3.4-5.4-.6z" fill="currentColor" fill-opacity="0.22" /><path d="M12 11.4c-2.8-1.4-2.8-5.4.6-5.4 2.6 0 2.6 3.2 0 5.4 2.6 2.2 2.6 5.4 0 5.4-3.4 0-3.4-4-.6-5.4z" fill="currentColor" fill-opacity="0.22" /><path d="M12 16.5c0 2.2-.8 4-2.2 5" />',
};
const BUFF_RING_R = 19;
const BUFF_RING_C = 2 * Math.PI * BUFF_RING_R;

/** Generate crisp radial comic/anime speed-line wedges strictly outside central 65% viewport */
function buildSpeedLinesSvg(offsetDeg: number, count: number): string {
  const cx = 960;
  const cy = 540;
  const outer = 1280;
  const paths: string[] = [];
  for (let i = 0; i < count; i++) {
    const deg = offsetDeg + (i * 360) / count + ((i * 37) % 7) - 3;
    const rad = (deg * Math.PI) / 180;
    const inner = 590 + ((i * 53) % 175);
    const halfW = 0.0045 + ((i * 19) % 5) * 0.0014;
    const x0 = cx + Math.cos(rad) * inner;
    const y0 = cy + Math.sin(rad) * inner * 0.62;
    const x1 = cx + Math.cos(rad - halfW) * outer;
    const y1 = cy + Math.sin(rad - halfW) * outer * 0.68;
    const x2 = cx + Math.cos(rad + halfW) * outer;
    const y2 = cy + Math.sin(rad + halfW) * outer * 0.68;
    const gold = i % 3 === 0 ? 'rgba(255,226,92,0.58)' : 'rgba(255,252,232,0.52)';
    paths.push(`<polygon points="${x0.toFixed(0)},${y0.toFixed(0)} ${x1.toFixed(0)},${y1.toFixed(0)} ${x2.toFixed(0)},${y2.toFixed(0)}" fill="${gold}"/>`);
  }
  return `<svg class="${offsetDeg === 0 ? 's1' : 's2'}" viewBox="0 0 1920 1080" preserveAspectRatio="none">${paths.join('')}</svg>`;
}

/** Build all 6 GPU-composited peripheral superpower VFX layers once at HUD init */
function buildBuffVfxHtml(): string {
  const speedHtml = `${buildSpeedLinesSvg(0, 28)}${buildSpeedLinesSvg(6.4, 24)}`;
  const sturdyHtml = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none">
    <g stroke="#ffb042" stroke-linecap="round" fill="none">
      <path d="M22 230V24H250M1898 230V24H1670M22 850V1056H250M1898 850V1056H1670" stroke-width="11" stroke-opacity="0.78"/>
      <path d="M56 180V56H190M1864 180V56H1730M56 900V1024H190M1864 900V1024H1730" stroke-width="4" stroke-opacity="0.62"/>
      <path d="M46 730L46 400M84 820L84 530M126 890L126 650M1874 730L1874 400M1836 820L1836 530M1794 890L1794 650" stroke-width="6.5" stroke-opacity="0.58" stroke-dasharray="90 50"/>
      <path d="M88 360l30-38 30 38M1772 360l30-38 30 38" stroke-width="6.5" stroke-opacity="0.68"/>
    </g>
  </svg>`;
  const warmHtml = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none">
    <g fill="#ffaa55">
      <circle cx="95" cy="910" r="6" opacity="0.72"/><circle cx="190" cy="985" r="4" opacity="0.6"/>
      <circle cx="320" cy="1025" r="5" opacity="0.55"/><circle cx="1640" cy="1010" r="5" opacity="0.58"/>
      <circle cx="1760" cy="940" r="6" opacity="0.7"/><circle cx="1845" cy="835" r="4.5" opacity="0.62"/>
      <circle cx="72" cy="640" r="4.5" opacity="0.52"/><circle cx="1855" cy="590" r="4.5" opacity="0.52"/>
      <circle cx="145" cy="160" r="4" opacity="0.42"/><circle cx="1790" cy="145" r="4" opacity="0.42"/>
    </g>
    <g stroke="#ff8248" stroke-width="3" stroke-opacity="0.34" fill="none" stroke-linecap="round">
      <path d="M58 960q16-42 0-84M140 1015q-14-36 0-72M1862 950q-16-42 0-84M1785 1020q14-36 0-72"/>
    </g>
  </svg>`;
  const coolHtml = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none">
    <g stroke="#d8f8ff" stroke-linecap="round" fill="none" stroke-opacity="0.78">
      <path d="M18 18l148 148M76 18l-22 60M18 76l60-22M122 66l-18 50M66 122l50-18" stroke-width="5"/>
      <path d="M1902 18l-148 148M1844 18l22 60M1902 76l-60-22M1798 66l18 50M1854 122l-50-18" stroke-width="5"/>
      <path d="M18 1062l148-148M76 1062l-22-60M18 1004l60 22M122 1014l-18-50M66 958l50 18" stroke-width="5"/>
      <path d="M1902 1062l-148-148M1844 1062l22-60M1902 1004l-60 22M1798 1014l18-50M1854 958l-50 18" stroke-width="5"/>
    </g>
  </svg>`;
  const heartyHtml = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none">
    <g stroke="#8ff594" stroke-width="3.5" stroke-opacity="0.36" fill="none" stroke-linecap="round">
      <path d="M36 320c0-180 68-284 260-284M1884 320c0-180-68-284-260-284M36 760c0 180 68 284 260 284M1884 760c0 180-68 284-260 284"/>
    </g>
  </svg>`;
  const star4 = (x: number, y: number, r: number, col: string): string =>
    `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="${col}"/>`;
  const luckyHtml = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none">${[
    star4(110, 140, 22, 'rgba(255,232,120,0.72)'),
    star4(235, 86, 13, 'rgba(110,245,190,0.68)'),
    star4(1810, 150, 22, 'rgba(255,232,120,0.72)'),
    star4(1690, 92, 14, 'rgba(110,245,190,0.68)'),
    star4(95, 520, 16, 'rgba(110,245,190,0.62)'),
    star4(1825, 550, 16, 'rgba(110,245,190,0.62)'),
    star4(130, 930, 20, 'rgba(255,232,120,0.68)'),
    star4(270, 990, 13, 'rgba(110,245,190,0.62)'),
    star4(1790, 925, 20, 'rgba(255,232,120,0.68)'),
    star4(1655, 990, 13, 'rgba(110,245,190,0.62)'),
  ].join('')}</svg>`;
  return `<div class="mc-buff-vfx" data-buff=""><div class="bv-layer bv-speed">${speedHtml}</div><div class="bv-layer bv-sturdy">${sturdyHtml}</div><div class="bv-layer bv-warm">${warmHtml}</div><div class="bv-layer bv-cool">${coolHtml}</div><div class="bv-layer bv-hearty">${heartyHtml}</div><div class="bv-layer bv-lucky">${luckyHtml}</div></div>`;
}
const WHY_ICON: Record<HealthLoss, string> = { sick: SICK, cold: SNOW, heat: SUN, poison: SICK };
const svg = (p: string, w = 2.2): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round">${p}</svg>`;

/** an arc of a circle (svg path), angles in degrees from the top, clockwise */
function arc(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const p = (a: number): string => {
    const t = ((a - 90) * Math.PI) / 180;
    return `${(cx + r * Math.cos(t)).toFixed(2)} ${(cy + r * Math.sin(t)).toFixed(2)}`;
  };
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M ${p(a0)} A ${r} ${r} 0 ${large} ${a1 > a0 ? 1 : 0} ${p(a1)}`;
}

/** life's half of the ring: from the bottom (190°) up the left to the top (350°); health is how far of it there is */
const LIFE_A0 = 190;
const LIFE_SPAN = 160;

type Need = 'food' | 'water';

export interface ThermalHudState {
  tempRate: number;
  sunLoadC: number;
  inAcCab: boolean;
  sheltered: boolean;
}

export class VitalsHud {
  private readonly el: HTMLDivElement;
  private readonly fx: HTMLDivElement;
  private readonly dial: HTMLElement;
  private readonly hp: SVGPathElement;
  private readonly hpGlow: SVGPathElement;
  private readonly lost: SVGPathElement;
  private readonly dscar: SVGPathElement;
  private readonly st: SVGPathElement;
  private readonly needle: SVGGElement;
  private readonly why: HTMLElement;
  private readonly temp: HTMLElement;
  private readonly trend: HTMLElement;
  private readonly unit: HTMLElement;
  private readonly envBadge: HTMLElement;
  private readonly tiles: Record<Need, HTMLElement>;
  private lastEnvBadge = '';
  private readonly fxList: HTMLDivElement;
  private readonly buffRow: HTMLDivElement;
  private readonly buffNodes = new Map<BuffId, { el: HTMLDivElement; arc: SVGCircleElement; lastOff: number; exp: boolean }>();
  private readonly buffVfx: HTMLDivElement;
  private readonly lids: HTMLDivElement;
  private lastVfxBuff = '';
  private lastVfxVal = '';
  private lastTopSeq = -1;
  private vfxBurstT = 0;
  private lastLid = 0;
  private lastDawn = 0;
  private restHealing = false;
  private lastHealing = false;
  private lastHpVal = -1;
  private lastHpD = '';
  private healHoldT = 0;
  private readonly vig: HTMLDivElement;
  private readonly hurtEl: HTMLDivElement;
  private readonly frost: HTMLDivElement;
  private readonly glow: HTMLDivElement;
  private readonly doze: HTMLDivElement;
  /** sleepy: till the next moment the view dims, and how far into one it is */
  private dozeIn = 12;
  private dozeT = -1;
  private hurtT = 0;
  /** health was taken: the grey end blinks this long (s) */
  private sapT = 0;
  private lastFx = '';
  private lastWhy = '';

  constructor(root: HTMLElement) {
    if (!document.getElementById('mc-vit-css')) {
      const st = document.createElement('style');
      st.id = 'mc-vit-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    this.fx = document.createElement('div');
    this.fx.className = 'mc-fx';
    this.fx.innerHTML = `${buildBuffVfxHtml()}<div class="vig"></div><div class="hurt"></div><div class="frost"></div><div class="glow"></div><div class="doze"></div><div class="mc-lids"><div class="lid-dim"></div><div class="lid-t"></div><div class="lid-b"></div><div class="lid-dawn"></div></div>`;
    root.appendChild(this.fx);
    this.buffVfx = this.fx.querySelector('.mc-buff-vfx')!;
    this.lids = this.fx.querySelector('.mc-lids')!;
    this.vig = this.fx.querySelector('.vig')!;
    this.hurtEl = this.fx.querySelector('.hurt')!;
    this.frost = this.fx.querySelector('.frost')!;
    this.glow = this.fx.querySelector('.glow')!;
    this.doze = this.fx.querySelector('.doze')!;
    this.el = document.createElement('div');
    this.el.className = 'mc-vit';
    const tile = (k: Need, title: string): string =>
      `<div class="tile mc-frame" data-k="${k}" title="${title}"><div class="b"><i></i></div><svg viewBox="0 0 24 24" fill="none" stroke="#f2efe8" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">${ICON[k]}</svg></div>`;
    // the ring: 114 across (the dial's 96 and 9 round it); life from the bottom up the left, stamina up the right
    this.el.innerHTML = `
      <div class="dial mc-frame" title="生命和健康、体力、体温">
        <div class="heal-aura"></div>
        <svg class="ring" viewBox="0 0 114 114">
          <path d="${arc(57, 57, 52, 190, 350)}" stroke="rgba(0,0,0,0.55)" stroke-width="7" fill="none" stroke-linecap="round" />
          <path d="${arc(57, 57, 52, 170, 10)}" stroke="rgba(0,0,0,0.55)" stroke-width="7" fill="none" stroke-linecap="round" />
          <path class="dscar" stroke="rgba(196,52,52,0.88)" stroke-width="5" stroke-dasharray="2 2.2" fill="none" />
          <path class="lost" stroke="rgba(239,230,211,0.5)" stroke-width="5" stroke-dasharray="3 2.5" fill="none" />
          <path class="hp-glow" stroke="#8fffaa" stroke-width="8.5" fill="none" stroke-linecap="round" />
          <path class="hp" stroke="#55cf6a" stroke-width="5" fill="none" stroke-linecap="round" />
          <path class="st" stroke="#4f9cf2" stroke-width="5" fill="none" stroke-linecap="round" />
          <g class="nd"><path d="M57 2 l-4.5 -7 h9 z" fill="#f2efe8" stroke="#17120f" stroke-width="1.5" /></g>
        </svg>
        <div class="heal-ticks"><i>+</i><i>+</i><i>+</i><i>+</i></div>
        <div class="t"><div class="tr-row"><b>37.5</b><em class="tr"></em></div><i>°C</i><span class="env-b"></span></div>
        <span class="why"></span>
      </div>
      <div class="side">
        <div class="tiles">${tile('food', '饱食')}${tile('water', '口渴')}</div>
        <div class="buffs"></div>
        <div class="fx"></div>
      </div>`;
    root.appendChild(this.el);
    this.dial = this.el.querySelector('.dial')!;
    this.hp = this.el.querySelector('path.hp')!;
    this.hpGlow = this.el.querySelector('path.hp-glow')!;
    this.lost = this.el.querySelector('path.lost')!;
    this.dscar = this.el.querySelector('path.dscar')!;
    this.st = this.el.querySelector('path.st')!;
    this.needle = this.el.querySelector('g.nd')!;
    this.why = this.el.querySelector('.why')!;
    this.temp = this.el.querySelector('.t b')!;
    this.trend = this.el.querySelector('.t em.tr')!;
    this.unit = this.el.querySelector('.t i')!;
    this.envBadge = this.el.querySelector('.t .env-b')!;
    const q = (k: string): HTMLElement => this.el.querySelector(`[data-k="${k}"]`)!;
    this.tiles = { food: q('food'), water: q('water') };
    this.buffRow = this.el.querySelector('.buffs')!;
    this.fxList = this.el.querySelector('.fx')!;
  }

  show(on: boolean): void {
    this.el.style.display = on ? '' : 'none';
    this.fx.style.display = on ? '' : 'none';
  }

  /** Drive dual-eyelid sleep blackout (--lid), golden dawn bloom (--dawn), and daytime rapid-heal HP glow (.is-healing) */
  setRestFx(fx: { lid: number; dawn: number; healing: boolean }): void {
    const lid = fx.lid <= 1e-3 ? 0 : fx.lid >= 1 - 1e-3 ? 1 : fx.lid;
    const dawn = fx.dawn <= 1e-3 ? 0 : fx.dawn >= 1 - 1e-3 ? 1 : fx.dawn;
    if (Math.abs(lid - this.lastLid) > 1e-3 || (lid === 0 && this.lastLid !== 0) || (lid === 1 && this.lastLid !== 1)) {
      this.lastLid = lid;
      const v = lid === 0 ? '0' : lid === 1 ? '1' : lid.toFixed(3);
      this.lids.style.setProperty('--lid', v);
      this.lids.dataset.lid = v;
    }
    if (Math.abs(dawn - this.lastDawn) > 1e-3 || (dawn === 0 && this.lastDawn !== 0) || (dawn === 1 && this.lastDawn !== 1)) {
      this.lastDawn = dawn;
      const v = dawn === 0 ? '0' : dawn === 1 ? '1' : dawn.toFixed(3);
      this.lids.style.setProperty('--dawn', v);
      this.lids.dataset.dawn = v;
    }
    const want = !!fx.healing;
    if (this.restHealing && !want) this.healHoldT = 0;
    this.restHealing = want;
    const eff = this.restHealing || this.healHoldT > 0;
    if (eff !== this.lastHealing) {
      this.lastHealing = eff;
      this.dial.classList.toggle('is-healing', eff);
      this.dial.dataset.healing = eff ? '1' : '0';
    }
  }

  /** a blow: the view's edges flash red */
  hurt(): void {
    this.hurtT = 0.45;
  }

  /** health was taken: the ring's grey end blinks */
  sap(): void {
    this.sapT = 1.6;
  }

  /** draw the body as it is; ambientC = the air round one; buffs: active timed buffs; thermal: sun/AC/trend telemetry */
  update(v: Vitals, ambientC: number, dt: number, buffs: readonly Readonly<ActiveBuff>[] = [], thermal?: ThermalHudState): void {
    // life up the left from the bottom: lit as far as hp, pale dashed [cap..deathCap], crimson dashed [deathCap..100]
    const dCap = Math.max(0, Math.min(100, deathCapOf(v)));
    const cap = Math.max(0, Math.min(dCap, healthOf(v)));
    const hp = Math.max(0, Math.min(cap, v.hp));
    const st = Math.max(0, Math.min(1, v.stamina / 100));
    const capA = LIFE_A0 + (LIFE_SPAN * cap) / 100;
    const dCapA = LIFE_A0 + (LIFE_SPAN * dCap) / 100;
    const hpD = hp > 0.5 ? arc(57, 57, 52, LIFE_A0, LIFE_A0 + (LIFE_SPAN * hp) / 100) : '';
    if (hpD !== this.lastHpD) {
      this.lastHpD = hpD;
      this.hp.setAttribute('d', hpD);
      this.hpGlow.setAttribute('d', hpD);
    }
    this.lost.setAttribute('d', dCap - cap > 0.5 ? arc(57, 57, 52, capA, dCapA) : '');
    this.dscar.setAttribute('d', dCap < 99.5 ? arc(57, 57, 52, dCapA, LIFE_A0 + LIFE_SPAN) : '');
    this.st.setAttribute('d', st > 0.005 ? arc(57, 57, 52, 170, 170 - 160 * st) : '');
    this.hp.setAttribute('stroke', hp < 20 ? '#ff6b5a' : '#55cf6a');
    if (this.lastHpVal >= 0 && dt > 0) {
      if (hp - this.lastHpVal > 4 * dt) this.healHoldT = 0.45;
      else if (this.healHoldT > 0) this.healHoldT = Math.max(0, this.healHoldT - dt);
    }
    this.lastHpVal = hp;
    const healing = this.restHealing || this.healHoldT > 0;
    if (healing !== this.lastHealing) {
      this.lastHealing = healing;
      this.dial.classList.toggle('is-healing', healing);
      this.dial.dataset.healing = healing ? '1' : '0';
    }
    // (what the scripts read: life, acute cap, permanent deathCap)
    this.dial.dataset.hp = hp.toFixed(1);
    this.dial.dataset.cap = cap.toFixed(1);
    this.dial.dataset.deathCap = dCap.toFixed(1);
    const ill = has(v, 'sick1') || has(v, 'sick2');
    this.sapT = Math.max(0, this.sapT - dt);
    const taking = this.sapT > 0 || (cap < dCap && (ill || has(v, 'hypo') || has(v, 'heat')));
    this.lost.classList.toggle('sap', taking);
    const why = dCap - cap >= 0.5 && v.capWhy ? v.capWhy : '';
    if (why !== this.lastWhy) {
      this.lastWhy = why;
      this.why.innerHTML = why ? svg(WHY_ICON[why], 2.6) : '';
      this.why.style.display = why ? 'block' : 'none';
      this.dial.dataset.why = why;
    }
    if (why) {
      // (inside the ring, where the grey begins)
      const t = ((capA - 90) * Math.PI) / 180;
      this.why.style.left = `${(57 + 39 * Math.cos(t) - 9).toFixed(1)}px`;
      this.why.style.top = `${(57 + 39 * Math.sin(t) - 9).toFixed(1)}px`;
      this.why.classList.toggle('sap', taking);
    }
    // the air's mark round the top: −30 °C at −60°, +40 °C at +60°
    const a = Math.max(-60, Math.min(60, ((ambientC + 30) / 70) * 120 - 60));
    this.needle.setAttribute('transform', `rotate(${a.toFixed(1)} 57 57)`);
    this.temp.textContent = v.temp.toFixed(1);
    // Live body temp trend arrow (▲/▲▲ orange-red, ▼/▼▼ ice-blue)
    const rate = thermal?.tempRate ?? 0;
    const trText = rate > 0.06 ? '▲▲' : rate > 0.008 ? '▲' : rate < -0.06 ? '▼▼' : rate < -0.008 ? '▼' : '';
    const trCls = rate > 0.06 ? 'tr up2' : rate > 0.008 ? 'tr up1' : rate < -0.06 ? 'tr dn2' : rate < -0.008 ? 'tr dn1' : 'tr';
    if (this.trend.textContent !== trText) this.trend.textContent = trText;
    if (this.trend.className !== trCls) this.trend.className = trCls;
    this.dial.dataset.tempRate = rate.toFixed(3);
    this.dial.dataset.sun = (thermal?.sunLoadC ?? 0).toFixed(1);
    // Sun / AC / shade / frost mini-badge inside dial
    const isColdDial = v.temp < 34.5 || has(v, 'hypo');
    const isHotDial = !isColdDial && (v.temp > 38.3 || has(v, 'heat'));
    this.dial.classList.toggle('is-hot', isHotDial);
    this.dial.classList.toggle('is-heat', has(v, 'heat'));
    this.dial.classList.toggle('is-cold', isColdDial);
    this.dial.classList.toggle('is-hypo', has(v, 'hypo'));
    const envKind = has(v, 'hypo') || v.temp < 34.5 ? 'cold' : (thermal?.sunLoadC ?? 0) > 2 ? 'sun' : thermal?.inAcCab ? 'ac' : thermal?.sheltered ? 'shade' : '';
    if (envKind !== this.lastEnvBadge) {
      this.lastEnvBadge = envKind;
      this.envBadge.className = envKind ? `env-b ${envKind}` : 'env-b';
      this.envBadge.innerHTML =
        envKind === 'sun' ? svg(SUN, 2.3) : envKind === 'cold' ? svg(SNOW, 2.3) : envKind === 'ac' ? svg(SNOW, 2.1) : envKind === 'shade' ? svg(ROOF, 2.2) : '';
    }
    const feel = feels(v);
    const cold = v.temp < 35;
    const hot = !cold && (feel === 'heat' || v.temp > 38.3);
    this.unit.className = cold ? 'cold' : hot ? 'hot' : '';
    this.unit.textContent = cold ? '°C 好冷' : hot ? '°C 好热' : '°C';
    // the needs: a tile each, always there
    const need = (k: Need, value: number, low: boolean): void => {
      const el = this.tiles[k];
      (el.firstElementChild!.firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(100, value)).toFixed(0)}%`;
      el.classList.toggle('low', low);
    };
    need('food', v.food, v.food < 20);
    need('water', v.water, v.water < 20);
    // Superpower circular icon medallions with radial cooldown rings (zero text, zero per-frame DOM rebuilds!)
    let topBuff: Readonly<ActiveBuff> | null = null;
    for (let i = 0; i < buffs.length; i++) {
      const bf = buffs[i];
      if (!topBuff || bf.seq > topBuff.seq) topBuff = bf;
      const meta = BUFFS[bf.id];
      if (!meta) continue;
      let node = this.buffNodes.get(bf.id);
      if (!node) {
        const el = document.createElement('div');
        el.className = `mc-bf buff-${bf.id}`;
        el.dataset.buff = bf.id;
        el.title = `${meta.name.zh}：${meta.blurb.zh}`;
        el.style.setProperty('--bc', meta.color);
        el.style.setProperty('--bglow', `${meta.color}55`);
        el.innerHTML = `<svg class="cd" viewBox="0 0 44 44"><circle class="cd-bg" cx="22" cy="22" r="${BUFF_RING_R}"/><circle class="cd-arc" cx="22" cy="22" r="${BUFF_RING_R}" stroke-dasharray="${BUFF_RING_C.toFixed(2)}" stroke-dashoffset="0"/></svg><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round">${BUFF_ICON[bf.id]}</svg>`;
        this.buffRow.appendChild(el);
        node = { el, arc: el.querySelector('.cd-arc')!, lastOff: -1, exp: false };
        this.buffNodes.set(bf.id, node);
      }
      const total = Math.max(0.5, bf.total || bf.left);
      const pct = Math.max(0, Math.min(1, bf.left / total));
      const off = Math.round(BUFF_RING_C * (1 - pct) * 4) / 4;
      if (off !== node.lastOff) {
        node.lastOff = off;
        node.arc.setAttribute('stroke-dashoffset', off.toFixed(2));
        node.el.dataset.pct = Math.round(pct * 100).toString();
      }
      const exp = bf.left <= 5;
      if (exp !== node.exp) {
        node.exp = exp;
        node.el.classList.toggle('exp', exp);
      }
    }
    for (const [id, node] of this.buffNodes) {
      if (!buffs.some((b) => b.id === id)) {
        node.el.remove();
        this.buffNodes.delete(id);
      }
    }
    // Peripheral screen-edge superpower VFX: always shows the most recently triggered/refreshed buff, decaying smoothly to 0
    if (topBuff) {
      if (topBuff.seq !== this.lastTopSeq) {
        this.lastTopSeq = topBuff.seq;
        this.vfxBurstT = 0.35;
      }
      if (this.vfxBurstT > 0) this.vfxBurstT = Math.max(0, this.vfxBurstT - dt);
      const total = Math.max(0.5, topBuff.total || topBuff.left);
      const frac = Math.max(0, Math.min(1, topBuff.left / total));
      const decay = Math.pow(frac, 0.72);
      const burst = this.vfxBurstT > 0 ? 0.14 * (this.vfxBurstT / 0.35) : 0;
      const val = Math.min(1, decay + burst).toFixed(2);
      if (topBuff.id !== this.lastVfxBuff) {
        this.lastVfxBuff = topBuff.id;
        this.buffVfx.dataset.buff = topBuff.id;
      }
      if (val !== this.lastVfxVal) {
        this.lastVfxVal = val;
        this.buffVfx.style.setProperty('--bv', val);
      }
    } else if (this.lastVfxBuff !== '') {
      this.lastVfxBuff = '';
      this.lastVfxVal = '0';
      this.lastTopSeq = -1;
      this.buffVfx.dataset.buff = '';
      this.buffVfx.style.setProperty('--bv', '0');
    }
    // Body status chips (negative / thermal states only; buffs use the circular icon cooldown rings above)
    const fx: [string, string, string, string][] = [];
    if (ill) fx.push([FX_ICON.sick, 'bad', has(v, 'sick2') ? EFFECT_ZH.sick2 : EFFECT_ZH.sick1, 'sick']);
    if (feel === 'chilly' || feel === 'frozen') fx.push([FX_ICON.cold, feel === 'frozen' ? 'bad' : 'cold', feel === 'frozen' ? EFFECT_ZH.hypo : '有点冷', feel]);
    if (feel === 'warm' || feel === 'heat') fx.push([FX_ICON.hot, feel === 'heat' ? 'bad' : 'hot', feel === 'heat' ? EFFECT_ZH.heat : '有点热', feel]);
    if (has(v, 'hurt')) fx.push([FX_ICON.hurt, 'bad', EFFECT_ZH.hurt, 'hurt']);
    if (has(v, 'pain')) fx.push([PILL_IC, 'good', EFFECT_ZH.pain, 'pain']);
    if (has(v, 'rested')) fx.push([RESTED, 'good', EFFECT_ZH.rested, 'rested']);
    if (has(v, 'wet')) fx.push([FX_ICON.wet, 'cold', EFFECT_ZH.wet, 'wet']);
    if (has(v, 'drunk')) fx.push([FX_ICON.drunk, 'bad', EFFECT_ZH.drunk, 'drunk']);
    let key = '';
    for (let i = 0; i < fx.length; i++) key += (i ? ',' : '') + fx[i][3];
    if (key !== this.lastFx) {
      this.lastFx = key;
      this.fxList.innerHTML = fx.map(([icon, tone, html]) => `<span class="${tone}">${svg(icon)}${html}</span>`).join('');
    }
    // (sleep mechanic removed: doze overlay stays hidden)
    if (this.doze.style.opacity !== '0') this.doze.style.opacity = '0';
    void sleepy;
    void this.dozeIn;
    void this.dozeT;
    // over the view: tired, hurt, cold (34.5 -> 28 °C), hot (38.5 -> 42 °C pulsing heatwave)
    this.vig.style.opacity = v.stamina < 35 ? ((35 - v.stamina) / 35 * 0.9).toFixed(2) : '0';
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.hurtEl.style.opacity = (this.hurtT > 0 ? (this.hurtT / 0.45) * 0.9 : hp < 20 ? 0.25 + 0.12 * Math.sin(performance.now() / 260) : 0).toFixed(2);
    this.frost.style.opacity = v.temp < 34.5 ? Math.min(1, (34.5 - v.temp) / 6.5).toFixed(2) : '0';
    const hotFrac = v.temp > 38.5 ? Math.min(1, (v.temp - 38.5) / 3.5) : 0;
    const hotPulse = hotFrac > 0 ? 0.85 + 0.15 * Math.sin(performance.now() / 320) : 0;
    this.glow.style.opacity = (hotFrac * hotPulse).toFixed(2);
  }
}

const DEATH_CSS = `
.mc-death { position: absolute; inset: 0; z-index: 7; display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at 50% 45%, rgba(40,6,4,0.55), rgba(8,4,3,0.92)); opacity: 0; transition: opacity 1.2s; pointer-events: none; }
.mc-death.on { opacity: 1; pointer-events: auto; }
.mc-death .card { width: 420px; padding: 18px 20px 16px; color: #fff; }
.mc-death h2 { margin: 0 0 4px; font-size: 26px; }
.mc-death .why { color: var(--tx-2); font-size: 14px; margin-bottom: 12px; }
.mc-death .pts { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.mc-death button { display: flex; justify-content: space-between; width: 100%; padding: 8px 12px; border: 2.5px solid var(--ink); border-radius: 10px; background: #f6f2ea; color: var(--ink); box-shadow: 0 3px 0 var(--ink); font: 700 14px inherit; cursor: pointer; }
.mc-death button:hover { background: #e9c14a; }
.mc-death button.alt { background: rgba(255,255,255,0.1); color: #fff; border-color: rgba(239,230,211,0.6); box-shadow: none; }
.mc-death .none { color: var(--tx-2); font-size: 13px; margin-bottom: 10px; }
`;

/** after one dies: why, and where to go on from (the restore points), or from the beginning */
export class DeathCard {
  private readonly el: HTMLDivElement;
  open = false;

  constructor(root: HTMLElement) {
    if (!document.getElementById('mc-death-css')) {
      const st = document.createElement('style');
      st.id = 'mc-death-css';
      st.textContent = DEATH_CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement('div');
    this.el.className = 'mc-death';
    root.appendChild(this.el);
  }

  /** show it: the cause, the points (label, when), what each button does */
  show(why: string, points: { label: string; ago: string }[], pick: (i: number) => void, fresh: () => void): void {
    this.open = true;
    const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    this.el.innerHTML = `<div class="card mc-frame"><h2>你倒下了</h2><div class="why">${esc(why)}</div>${
      points.length ? `<div class="pts">${points.map((p, i) => `<button data-i="${i}"><span>${esc(p.label)}</span><span>${esc(p.ago)}</span></button>`).join('')}</div>` : '<div class="none">还没有恢复点（每五分钟存一个）。</div>'
    }<button class="alt" data-fresh="1"><span>回主界面</span><span>新游戏、别的存档在那里</span></button></div>`;
    this.el.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => pick(Number((b as HTMLElement).dataset.i))));
    this.el.querySelector('button[data-fresh]')?.addEventListener('click', () => fresh());
    // (a frame later, so the fade runs)
    requestAnimationFrame(() => this.el.classList.add('on'));
  }

  hide(): void {
    this.open = false;
    this.el.classList.remove('on');
    this.el.innerHTML = '';
  }
}

const MAT_CSS = `
.mc-mats { position: absolute; left: 24px; top: 134px; display: flex; flex-direction: column; gap: 5px; pointer-events: none; z-index: 2; }
.mc-mats .m { display: flex; align-items: center; gap: 7px; padding: 4px 12px 4px 7px; border-radius: 12px; font: 700 15px var(--key-font); color: #fff; transition: opacity 0.45s, transform 0.45s; }
.mc-mats .m svg { width: 22px; height: 22px; }
.mc-mats .m i { font-style: normal; font-weight: 400; color: var(--tx-2); font-size: 13px; }
.mc-mats .m.gain b { color: #a9ef9a; }
.mc-mats .m.spend b { color: #ffb0a6; }
.mc-mats .m.out { opacity: 0; transform: translateX(-12px); }
`;

/**
 * The materials as they change (Arctic Drive's popup): under the dial, a line for each that came in or went
 * out — how much, and how much there is now — fading after a few seconds.
 */
export class MaterialsHud {
  private readonly el: HTMLDivElement;
  private readonly lines = new Map<string, { el: HTMLDivElement; n: number; timer: number }>();

  constructor(root: HTMLElement) {
    if (!document.getElementById('mc-mats-css')) {
      const st = document.createElement('style');
      st.id = 'mc-mats-css';
      st.textContent = MAT_CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement('div');
    this.el.className = 'mc-mats';
    root.appendChild(this.el);
  }

  show(delta: Partial<Record<Material, number>>, stock: Record<Material, number>): void {
    for (const m of MATERIAL_IDS) {
      const d = delta[m] ?? 0;
      if (!d) continue;
      let line = this.lines.get(m);
      if (!line || Math.sign(line.n) !== Math.sign(d)) {
        line?.el.remove();
        const el = document.createElement('div');
        el.className = 'm mc-frame';
        this.el.appendChild(el);
        line = { el, n: 0, timer: 0 };
        this.lines.set(m, line);
      }
      line.n += d;
      line.el.className = `m mc-frame ${line.n > 0 ? 'gain' : 'spend'}`;
      line.el.innerHTML = `${materialIcon(m)}<b>${line.n > 0 ? '+' : ''}${line.n}</b> ${MATERIALS[m].name.zh}<i>共 ${stock[m]}</i>`;
      window.clearTimeout(line.timer);
      const l = line;
      l.timer = window.setTimeout(() => {
        l.el.classList.add('out');
        window.setTimeout(() => {
          l.el.remove();
          if (this.lines.get(m) === l) this.lines.delete(m);
        }, 480);
      }, 2600);
    }
  }
}
