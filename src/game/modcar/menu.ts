/**
 * Warm Hand-Drawn Cel-Ink Main Menu, Pause Menu, Full-Width Settings (incl. canonical Keybinds tab)
 * / Load / Credits & 4-Step New Game Creator Orchestrator (A3):
 *  - Signature warm cel-ink aesthetic: dark smoky charcoal-brown surfaces, 12-14px rounded frames,
 *    cream `#efe6d3` rim + `#17120f` ink outline + grounded cartoon drop shadow, warm honey-gold
 *    `#e9c14a` / `#f3d77c` & vintage parchment `#f6f2ea` highlights, rounded parchment keycaps,
 *    golden sliders & scrollbars, large legible 14.5-16px typography, >=36px hitboxes across controls.
 *  - Option A full-width subpages: hides the left main-menu column when entering Settings,
 *    Load Save, or Credits (keeping Pause -> Resume accessible in the subpage header bar).
 *  - Zero mouse-hover SFX; deliberate keyboard (↑↓ / W S) nav + click/confirm/back/tab/toggle/slider/chime SFX.
 */
import { difficultyOf, type Difficulty } from '../../core/modcar/difficulty';
import { formatDistance } from '../../core/modcar/units';
import type { CreatorPose, PreviewWear } from '../character/inGame';
import type { CharacterLook } from '../character/looks';
import { brandLogoSvg, LOGO_FLOURISH_SVG } from './brandLogo';
import { dict, formatDifficultyBadge } from './i18n';
import type { CreatorCamPreset } from './menuCamera';
import { MenuCreator, type NewGameConfig, type WizardStep } from './menuCreator';
import type { MenuKeys } from './menuKeys';
import { MenuSettings, type SettingsTab } from './menuSettings';
import type { Lang, Settings } from './settings';
import { SLOTS, type SlotMeta } from './slots';
import { playUiSfx, uiAudio } from './uiAudio';

export type MenuMode = 'title' | 'pause';
export type MenuPage = 'main' | 'new' | 'load' | 'settings' | 'credits';

/** Backward-compatible NewGame config passed to `host.begin(difficulty, cfg)`. */
export type NewGame = Partial<NewGameConfig> & {
  slot: number;
  skin: number;
  helmet: number;
  seed: number | null;
};

/** A save slot card summary. */
export interface SlotCard {
  i: number;
  active: boolean;
  has: boolean;
  meta: SlotMeta | null;
}

/** Callbacks provided by ModGame to the Menu shell. */
export interface MenuHost {
  canResume(): boolean;
  resumeLine(): string;
  resume(): void;
  begin(d: Difficulty, o?: NewGame): void;
  slots?(): SlotCard[];
  loadSlot?(i: number): void;
  deleteSlot?(i: number): void;
  exportSlot?(i: number): void;
  importSlot?(i: number, text: string): string | null;
  toTitle?(): void;
  isFullscreen?(): boolean;
  toggleFullscreen?(): void;
  endsGame(): boolean;
  settings(): Settings;
  /** Apply and persist settings (called on Apply / Save & Exit / Title quick toggles). */
  setSettings(s: Settings): void;
  /** Apply settings live for preview without saving to localStorage yet. */
  previewSettings?(s: Settings): void;
  playTestChime?(): void;
  assists(): { label: string; on: boolean }[];
  toggleAssist(i: number): void;
  unstick?(): { car: boolean; bed: boolean };
  unstickCar?(): void;
  backToBed?(): void;
  /** Live 3D showcase callbacks. */
  currentLook?(): CharacterLook;
  onMenuPageChange?(info: {
    open: boolean;
    mode: MenuMode;
    page: MenuPage;
    wizardStep?: WizardStep;
  }): void;
  onCreatorPreview?(opts: {
    step: WizardStep;
    look: CharacterLook;
    camPreset: CreatorCamPreset;
    pose: CreatorPose;
    previewWear: PreviewWear;
  }): void;
  onCreatorDrag?(dx: number, dy: number): void;
  onCreatorZoom?(deltaY: number): void;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const CSS = `
.mc-ui.mc-menu-on > :not(.mc-menu):not(.mc-toast) { visibility: hidden !important; }
.mc-menu {
  position: absolute; z-index: 8; inset: 0; pointer-events: auto;
  display: flex; align-items: stretch; user-select: none; color: #fffbf2;
  background: linear-gradient(90deg, rgba(14,12,10,0.82) 0, rgba(14,12,10,0.52) 30%, rgba(14,12,10,0.08) 56%, transparent 74%);
}
.mc-menu.pause { background: rgba(14,12,10,0.58); }
.mc-menu.full { background: rgba(12,10,8,0.68); }
.mc-menu.wiz-open { background: radial-gradient(circle at 42% 48%, transparent 32%, rgba(12,10,8,0.48) 100%); }
.mc-menu.stage-clear { background: linear-gradient(90deg, transparent 0%, transparent 62%, rgba(12,10,8,0.42) 100%); }

/* Shared Warm Hand-Drawn Cel-Ink Panel Surfaces (.mc-frame lineage) */
.ad-panel, .ad-page, .ad-modal {
  box-sizing: border-box;
  border-radius: 14px;
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(22,21,20,0.92), rgba(30,29,28,0.88));
  border: 3px solid var(--rim);
  box-shadow: 0 0 0 2.5px var(--ink), 0 6px 0 1px rgba(10,8,6,0.55);
}
.ad-panel {
  border-width: 2.5px;
}

/* Warm Breadcrumb & Back [ESC] Parchment Keycap */
.ad-crumb { display: flex; align-items: baseline; gap: 11px; min-width: 0; }
.ad-crumb .dim { font-size: 24px; font-weight: 600; letter-spacing: 0.08em; color: rgba(239,230,211,0.58); }
.ad-crumb .sep { font-size: 22px; color: rgba(233,193,74,0.54); }
.ad-crumb h3 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: 0.06em; color: #ffffff; text-shadow: 0 2px 0 rgba(10,8,6,0.68); }

.ad-back {
  appearance: none; display: inline-flex; align-items: center; gap: 11px;
  min-height: 46px; padding: 7px 12px 7px 18px; border-radius: 10px;
  border: 2px solid rgba(239,230,211,0.54); background: rgba(22,20,18,0.86);
  box-shadow: 0 0 0 1.5px var(--ink), 0 3px 0 rgba(10,8,6,0.65);
  color: var(--rim); font-weight: 700; font-size: 16.5px; letter-spacing: 0.08em; line-height: 1.1; font-family: inherit;
  cursor: pointer; transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.ad-back:hover { border-color: var(--gold); background: rgba(40,34,24,0.92); color: #ffffff; }
.ad-back b {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 38px; height: 30px; padding: 0 8px; box-sizing: border-box;
  border-radius: 7px; background: #f6f2ea; color: var(--ink);
  border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink);
  font-weight: 800; font-size: 14.5px; line-height: 1; font-family: var(--key-font), "Arial", sans-serif;
}

/* Minimalist Left Title / Pause Column (Literary Editorial Brand Logo) */
.mc-menu .col { width: 472px; flex: none; padding: 34px 0 68px 56px; display: flex; flex-direction: column; box-sizing: border-box; }
.mc-menu .logo {
  color: #fff7e9;
  filter: drop-shadow(0 3px 10px rgba(8,6,4,0.74)) drop-shadow(0 0 22px rgba(0,0,0,0.44));
}
.mc-menu .logo.art-zh { width: 388px; margin-bottom: 6px; }
.mc-menu .logo.art-en { width: 288px; margin-bottom: 4px; }
.mc-menu .logo.pause-art {
  font-family: "Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif;
  font-size: 46px; font-weight: 500; letter-spacing: 0.22em; line-height: 1.1;
  color: #fff7e9;
  text-shadow: 0 3px 12px rgba(8,6,4,0.72), 0 0 22px rgba(0,0,0,0.45);
}
.mc-menu .logo.pause-art .brand-flourish { display: block; width: 196px; height: auto; margin: 10px 0 8px; opacity: 0.92; }
.mc-menu .tag {
  color: rgba(255, 247, 233, 0.88);
  font-family: "Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif;
  font-size: 16.5px; font-weight: 400; letter-spacing: 0.24em;
  text-shadow: 0 2px 8px rgba(0,0,0,0.86), 0 1px 2px rgba(0,0,0,0.95);
  margin: 4px 0 22px;
}

.mc-menu .btn {
  position: relative; display: flex; align-items: center; justify-content: space-between; box-sizing: border-box;
  width: 344px; min-height: 60px; margin: 0 0 11px; padding: 13px 22px; text-align: left; cursor: pointer;
  border-radius: 12px; border: 2.5px solid var(--rim);
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(24,22,20,0.92), rgba(32,30,27,0.88));
  box-shadow: 0 0 0 2.5px var(--ink), 0 5px 0 1px rgba(10,8,6,0.55);
  font-weight: 700; font-size: 20px; line-height: 1.2; letter-spacing: 0.06em; font-family: "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;
  color: #fffbf2; transition: transform 0.12s, border-color 0.12s, background 0.12s, color 0.12s;
}
.mc-menu .btn .b-tx { display: block; }
.mc-menu .btn small { display: block; margin-top: 5px; font-size: 15px; font-weight: 500; color: var(--tx-2); letter-spacing: 0.02em; }
.mc-menu .btn .b-cnt {
  font-weight: 700; font-size: 15px; line-height: 1; font-family: var(--key-font), "Arial", sans-serif;
  padding: 5px 11px; border-radius: 999px; border: 1.5px solid rgba(239,230,211,0.34);
  background: rgba(255,255,255,0.10); color: var(--rim);
}
.mc-menu .btn:hover, .mc-menu .btn.sel, .mc-menu .btn.kbd-sel {
  transform: translateX(6px);
  border-color: var(--gold);
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(44,37,24,0.95), rgba(30,26,20,0.91));
  color: #ffffff;
}
.mc-menu .btn:hover::before, .mc-menu .btn.sel::before, .mc-menu .btn.kbd-sel::before {
  content: ''; position: absolute; left: -18px; top: 50%; margin-top: -7px;
  border: 7px solid transparent; border-left: 9px solid var(--gold);
  filter: drop-shadow(0 1px 0 var(--ink));
}
.mc-menu .btn.main {
  min-height: 66px;
  border-color: #f3d77c;
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(84,64,30,0.96), rgba(48,37,20,0.93));
  color: #ffffff;
}
.mc-menu .btn.main:hover, .mc-menu .btn.main.sel, .mc-menu .btn.main.kbd-sel {
  border-color: #ffe38e;
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(102,78,36,0.97), rgba(60,46,24,0.94));
}
/* A3: Guarantee at most one gold-bordered button in the menu column across hover, active page (.sel), keyboard nav (.kbd-nav), and primary CTA (.main) */
.mc-menu .col:not(.kbd-nav):has(.btn:hover) .btn.main:not(:hover),
.mc-menu .col:not(.kbd-nav):has(.btn.sel) .btn.main:not(.sel):not(:hover),
.mc-menu .col:not(.kbd-nav):has(.btn:hover) .btn.sel:not(:hover),
.mc-menu .col.kbd-nav .btn:not(.kbd-sel),
.mc-menu .col.kbd-nav .btn:hover:not(.kbd-sel),
.mc-menu .col.kbd-nav .btn.main:not(.kbd-sel),
.mc-menu .col.kbd-nav .btn.sel:not(.kbd-sel) { border-color: var(--rim); transform: none; }
.mc-menu .col:not(.kbd-nav):has(.btn:hover) .btn.sel:not(:hover)::before,
.mc-menu .col.kbd-nav .btn:hover:not(.kbd-sel)::before,
.mc-menu .col.kbd-nav .btn.sel:not(.kbd-sel)::before { content: none; }
.mc-menu .btn.small { min-height: 50px; padding: 11px 22px; font-size: 17px; font-weight: 600; margin-bottom: 10px; }
.mc-menu .out { margin: 16px 0 8px; color: var(--tx-2); font-size: 15px; letter-spacing: 0.14em; text-shadow: var(--say-shadow); }

/* Bottom Title Bar */
.mc-botbar { position: absolute; left: 58px; right: 40px; bottom: 20px; display: flex; align-items: center; justify-content: space-between; pointer-events: none; z-index: 3; }
.mc-botbar .bot-l, .mc-botbar .bot-r { display: flex; align-items: center; gap: 12px; pointer-events: auto; }
.mc-botbar .bot-btn {
  appearance: none; min-height: 44px; min-width: 92px; border-radius: 999px;
  border: 2px solid rgba(239,230,211,0.56); background: rgba(22,20,18,0.86);
  box-shadow: 0 0 0 2px var(--ink), 0 3px 0 rgba(10,8,6,0.65);
  color: var(--rim); padding: 8px 18px; font-weight: 700; font-size: 15.5px; line-height: 1.1; font-family: inherit;
  cursor: pointer; transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.mc-botbar .bot-btn:hover { border-color: var(--gold); background: rgba(40,34,24,0.92); color: #ffffff; }
.mc-botbar .bot-btn.muted { border-color: #ff9c8e; color: #ffb3a8; }
.mc-botbar .bot-hint {
  display: inline-flex; align-items: center; gap: 9px; padding: 7px 16px; border-radius: 999px;
  background: rgba(20,18,16,0.82); border: 2px solid rgba(239,230,211,0.38);
  box-shadow: 0 0 0 1.5px var(--ink), 0 3px 0 rgba(10,8,6,0.55);
  font-size: 15.5px; font-weight: 600; color: #efe8dc; text-shadow: var(--say-shadow);
}
.mc-botbar .bot-hint kbd {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 28px; height: 28px; padding: 0 8px; border-radius: 7px;
  background: #f6f2ea; color: var(--ink); border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink);
  font-weight: 800; font-size: 14.5px; line-height: 1; font-family: var(--key-font), "Arial", sans-serif;
  text-shadow: none;
}

/* Shared Warm Cel-Ink Action Buttons (.mc-pill) */
.mc-pill {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 46px; min-width: 88px; padding: 10px 24px; border-radius: 10px;
  border: 2.5px solid var(--ink); background: #f6f2ea; color: var(--ink);
  box-shadow: 0 3px 0 var(--ink);
  font-weight: 800; font-size: 16.5px; line-height: 1.15; letter-spacing: 0.05em;
  font-family: "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif;
  cursor: pointer; transition: transform 0.1s, filter 0.12s, border-color 0.12s, background 0.12s, color 0.12s; white-space: nowrap;
}
.mc-pill:hover { transform: translateY(-1px); filter: brightness(1.04); }
.mc-pill:active { transform: translateY(1px); box-shadow: 0 1px 0 var(--ink); }
.mc-pill.primary {
  border: 2.5px solid var(--ink);
  background: linear-gradient(180deg, #f3d77c 0%, #e9c14a 56%, #d9a737 100%);
  color: var(--ink);
  box-shadow: 0 3px 0 var(--ink);
}
.mc-pill.primary.dirty {
  background: linear-gradient(180deg, #ffe285 0%, #f3c94e 100%);
  box-shadow: 0 3px 0 var(--ink), 0 0 14px rgba(233,193,74,0.48);
}
.mc-pill.primary.big { min-height: 52px; padding: 12px 34px; font-size: 18px; letter-spacing: 0.12em; }
.mc-pill.ghost {
  background: rgba(24,22,20,0.86); color: var(--rim);
  border: 2px solid rgba(239,230,211,0.54);
  box-shadow: 0 0 0 1.5px var(--ink), 0 3px 0 rgba(10,8,6,0.68);
}
.mc-pill.ghost:hover { border-color: var(--gold); color: #ffffff; background: rgba(40,34,24,0.92); }
.mc-pill.warn {
  background: linear-gradient(180deg, #e06a58, #c44a39);
  border: 2.5px solid var(--ink); color: #ffffff;
  box-shadow: 0 3px 0 var(--ink);
}
.mc-pill.warn:hover { filter: brightness(1.08); }

/* Page Area */
.mc-menu .page { flex: 1; display: flex; align-items: center; justify-content: center; padding: 14px 28px; box-sizing: border-box; min-width: 0; }
.mc-menu.wiz-open .page { padding: 0; width: 100%; }

/* Full-Width Warm Cel-Ink Load Save & Credits + Golden Rounded Scrollbars */
.mc-menu .card { width: min(1120px, 100%); max-height: min(684px, calc(100% - 8px)); display: flex; flex-direction: column; padding: 20px 30px 16px; }
.mc-menu .card-hd { display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1.5px solid rgba(239,230,211,0.20); }
.mc-menu .games, .st-main, .kb-scroll, .cr-panel { scrollbar-width: thin; scrollbar-color: rgba(233,193,74,0.58) rgba(18,16,14,0.38); }
.mc-menu .games::-webkit-scrollbar, .st-main::-webkit-scrollbar, .kb-scroll::-webkit-scrollbar, .cr-panel::-webkit-scrollbar { width: 8px; }
.mc-menu .games::-webkit-scrollbar-track, .st-main::-webkit-scrollbar-track, .kb-scroll::-webkit-scrollbar-track, .cr-panel::-webkit-scrollbar-track { background: rgba(14,12,10,0.52); border-radius: 999px; }
.mc-menu .games::-webkit-scrollbar-thumb, .st-main::-webkit-scrollbar-thumb, .kb-scroll::-webkit-scrollbar-thumb, .cr-panel::-webkit-scrollbar-thumb { background: rgba(233,193,74,0.74); border-radius: 999px; border: 1px solid rgba(23,18,15,0.55); }
.mc-menu .games::-webkit-scrollbar-thumb:hover, .st-main::-webkit-scrollbar-thumb:hover, .kb-scroll::-webkit-scrollbar-thumb:hover, .cr-panel::-webkit-scrollbar-thumb:hover { background: rgba(243,215,124,0.95); }

.mc-menu .games { display: flex; flex-direction: column; gap: 12px; overflow-y: auto; padding-right: 6px; }
.mc-menu .game {
  display: flex; gap: 20px; align-items: center; padding: 16px 20px;
  border-radius: 12px; background: rgba(239,230,211,0.045);
  border: 2px solid rgba(239,230,211,0.22);
}
.mc-menu .game.on { border-color: var(--gold); background: rgba(233,193,74,0.11); }
.mc-menu .game .pic { flex: none; width: 168px; height: 94px; border-radius: 8px; background: rgba(0,0,0,0.48) center/cover no-repeat; display: flex; align-items: center; justify-content: center; color: var(--tx-3); font-size: 15px; border: 2px solid rgba(239,230,211,0.22); }
.mc-menu .game .txt { flex: 1; min-width: 0; font-size: 16px; line-height: 1.6; color: var(--tx-2); }
.mc-menu .game .txt b { display: flex; align-items: center; gap: 10px; font-size: 20px; color: #ffffff; margin-bottom: 4px; }
.mc-menu .game .txt .tag-b { font-size: 14.5px; padding: 3px 10px; border-radius: 999px; border: 1.5px solid rgba(233,193,74,0.52); background: rgba(233,193,74,0.16); color: #f3d77c; font-weight: 700; }
.mc-menu .game .do { flex: none; display: flex; flex-wrap: wrap; gap: 9px; justify-content: flex-end; max-width: 390px; }
.mc-menu .game .do button {
  appearance: none; min-height: 44px; min-width: 74px; border-radius: 9px;
  border: 2px solid rgba(239,230,211,0.36); padding: 8px 16px; cursor: pointer;
  background: rgba(239,230,211,0.08); color: var(--rim); font-weight: 700; font-size: 15.5px; line-height: 1.1; font-family: inherit;
  transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.mc-menu .game .do button:hover { border-color: var(--gold); background: rgba(233,193,74,0.14); color: #ffffff; }
.mc-menu .game .do button.go { background: #f6f2ea; color: var(--ink); border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink); }
.mc-menu .game .do button.go:hover { background: var(--gold); color: var(--ink); }
.mc-menu .game .do button.del.armed { background: #cf5c4c; border-color: var(--ink); color: #ffffff; box-shadow: 0 2px 0 var(--ink); }
.mc-menu .card-ft { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; padding-top: 12px; border-top: 1.5px solid rgba(239,230,211,0.20); }
.mc-menu .note { color: #f3d77c; font-size: 16px; font-weight: 600; }

.mc-menu .credits { width: min(840px, 100%); padding: 26px 34px 22px; font-size: 17px; line-height: 1.8; color: #f2ece0; }
.mc-menu .credits h5 { margin: 18px 0 6px; color: var(--gold); font-size: 18px; letter-spacing: 0.08em; border-left: 3.5px solid var(--gold); padding-left: 12px; }
.mc-menu .credits p { margin: 5px 0; color: var(--tx-2); }

/* Warm Hand-Drawn Cel-Ink Full-Width 4-Tab Settings Panel (Roomy Scrollable Single-Column) */
.mc-settings {
  position: relative;
  width: min(1224px, 100%);
  height: min(692px, calc(100% - 6px));
  display: flex; flex-direction: column;
  padding: 14px 28px 12px;
}
.st-hd { flex: none; display: flex; flex-direction: column; gap: 9px; padding-bottom: 10px; border-bottom: 1.5px solid rgba(239,230,211,0.20); }
.st-hd-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.st-hd-right { display: flex; align-items: center; gap: 18px; }
.st-tabs { display: flex; align-items: center; gap: 10px; }
.st-qhint {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  min-width: 34px; width: auto; height: 32px; padding: 0 8px; box-sizing: border-box; white-space: nowrap;
  border-radius: 7px; background: #f6f2ea; color: var(--ink);
  border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink);
  font-weight: 800; font-size: 15px; line-height: 1; font-family: var(--key-font), "Arial", sans-serif;
}
.st-tab {
  appearance: none; box-sizing: border-box; min-height: 46px; padding: 8px 24px;
  border: 2px solid rgba(239,230,211,0.30); border-radius: 10px;
  background: rgba(239,230,211,0.06); color: rgba(239,230,211,0.78);
  font-weight: 700; font-size: 17px; letter-spacing: 0.05em; line-height: 1.1; font-family: inherit;
  cursor: pointer; transition: color 0.12s, background 0.12s, border-color 0.12s, box-shadow 0.12s;
}
.st-tab:hover { color: #ffffff; border-color: rgba(239,230,211,0.62); background: rgba(239,230,211,0.12); }
.st-tab.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); box-shadow: 0 3px 0 var(--ink); font-weight: 800; }

.st-vram { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; min-width: 196px; }
.st-vram-l { font-size: 15.5px; color: var(--tx-2); }
.st-vram-l b { color: #ffffff; font-family: var(--key-font), "Arial", sans-serif; font-size: 16px; }
.st-vram-bar { width: 196px; height: 10px; border-radius: 999px; background: rgba(10,8,6,0.58); border: 1.5px solid rgba(239,230,211,0.32); overflow: hidden; }
.st-vram-bar i { display: block; height: 100%; border-radius: 999px; transition: width 0.16s ease; }
.st-vram-bar i.low { background: #8be39a; }
.st-vram-bar i.mid { background: #e9c14a; }
.st-vram-bar i.high { background: #ff7868; }

.st-body { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 10px 0 6px; overflow: hidden; }
.st-split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 316px; gap: 26px; }
.st-main { min-height: 0; overflow-y: auto; padding-right: 12px; }

/* Right Context Explanation Pane */
.st-aside {
  border-left: 1.5px solid rgba(239,230,211,0.20);
  padding: 12px 4px 12px 24px;
  display: flex; flex-direction: column; gap: 12px;
}
.st-aside-k { font-size: 15px; font-weight: 800; letter-spacing: 0.14em; color: var(--gold); text-transform: uppercase; }
.st-aside-t { font-size: 23px; font-weight: 800; color: #ffffff; padding-bottom: 12px; border-bottom: 1.5px solid rgba(239,230,211,0.22); }
.st-tip { font-size: 17px; line-height: 1.75; color: rgba(239,230,211,0.90); }

/* Settings Rows, Section Headers, Warm Hand-Drawn Segmented Controls & Golden Sliders */
.st-list { display: flex; flex-direction: column; padding-bottom: 8px; }
.st-sec-h {
  margin: 22px 0 4px; padding: 4px 0 8px;
  border-bottom: 1.5px solid rgba(239,230,211,0.24);
  font-size: 16px; font-weight: 800; letter-spacing: 0.14em; color: var(--gold);
}
.st-sec-h:first-child { margin-top: 0; }
.st-row {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  min-height: 60px; padding: 8px 14px; box-sizing: border-box;
  border-bottom: 1px solid rgba(239,230,211,0.12); border-radius: 10px;
  font-size: 18px; transition: background 0.1s;
}
.st-row:hover { background: rgba(233,193,74,0.08); }
.st-row label { color: #f8f3e8; font-weight: 600; flex: none; }
.st-assist-row label { flex: 1; min-width: 0; }

.st-seg { display: inline-flex; gap: 7px; flex-wrap: nowrap; justify-content: flex-end; }
.st-seg.compact { gap: 5px; }
.st-seg button, .st-tog {
  appearance: none; box-sizing: border-box; min-height: 44px; min-width: 64px; border-radius: 9px;
  border: 2px solid rgba(239,230,211,0.34);
  padding: 8px 18px; cursor: pointer;
  background: rgba(239,230,211,0.06); color: rgba(239,230,211,0.84);
  font-weight: 700; font-size: 16.5px; line-height: 1.1; font-family: inherit;
  transition: border-color 0.1s, background 0.1s, color 0.1s, box-shadow 0.1s;
}
.st-seg.compact button { min-height: 44px; min-width: 54px; padding: 8px 12px; font-size: 16px; white-space: nowrap; }
.st-seg button:hover, .st-tog:hover { color: #ffffff; border-color: rgba(239,230,211,0.68); background: rgba(239,230,211,0.13); }
.st-seg button.on, .st-tog.on {
  background: #f6f2ea; color: var(--ink);
  border: 2px solid var(--ink); box-shadow: 0 2px 0 var(--ink);
  font-weight: 800;
}
.st-tog { min-width: 78px; }

.st-rng { display: flex; align-items: center; gap: 14px; flex: 1; max-width: 350px; justify-content: flex-end; }
.st-rng input[type=range] {
  -webkit-appearance: none; appearance: none;
  flex: 1; height: 42px; margin: 0; padding: 0; background: transparent; cursor: pointer;
}
.st-rng input[type=range]::-webkit-slider-runnable-track {
  height: 10px; border-radius: 999px;
  border: 1.5px solid rgba(239,230,211,0.34);
  background: linear-gradient(90deg, #d9a737 0%, #f3d77c var(--pct, 50%), rgba(16,13,10,0.72) var(--pct, 50%));
}
.st-rng input[type=range]::-webkit-slider-thumb {
  -webkit-appearance: none; appearance: none;
  width: 22px; height: 22px; margin-top: -7.5px; border-radius: 999px;
  background: #f6f2ea; border: 2.5px solid var(--ink);
  box-shadow: 0 2px 0 var(--ink);
  transition: transform 0.1s, background 0.1s;
}
.st-rng input[type=range]:hover::-webkit-slider-thumb { background: #fff9e6; transform: scale(1.06); }
.st-rng input[type=range]::-moz-range-track {
  height: 10px; border-radius: 999px;
  border: 1.5px solid rgba(239,230,211,0.34);
  background: linear-gradient(90deg, #d9a737 0%, #f3d77c var(--pct, 50%), rgba(16,13,10,0.72) var(--pct, 50%));
}
.st-rng input[type=range]::-moz-range-thumb {
  width: 22px; height: 22px; border-radius: 999px;
  background: #f6f2ea; border: 2.5px solid var(--ink);
  box-shadow: 0 2px 0 var(--ink);
}
.st-val { width: 60px; text-align: right; color: var(--rim); font-weight: 700; font-size: 16.5px; line-height: 1; font-family: var(--key-font), "Arial", sans-serif; font-variant-numeric: tabular-nums; }
.st-chime-row { margin-top: 20px; display: flex; justify-content: flex-end; }

.st-ft { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1.5px solid rgba(239,230,211,0.20); }
.st-acts { display: flex; align-items: center; gap: 12px; flex: none; }
.st-modal-bg { position: absolute; inset: 0; z-index: 12; background: rgba(10,8,6,0.74); border-radius: 11px; display: flex; align-items: center; justify-content: center; }
.st-modal { padding: 28px 36px 24px; text-align: center; min-width: 420px; }
.st-modal h4 { margin: 0 0 20px; font-size: 22px; font-weight: 800; color: #ffffff; }
.st-modal-acts { display: flex; gap: 12px; justify-content: center; }

/* Embedded Warm Cel-Ink Keybind Editor (Settings -> Keybinds, Roomy Scrollable 2-Column, .kb-all exact 36px single-line) */
.kb-embed { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.kb-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 8px 6px 0; }
.kb-grp { margin-bottom: 18px; }
.kb-gh { font-size: 16px; font-weight: 800; letter-spacing: 0.14em; color: var(--gold); margin: 6px 0 10px; padding-bottom: 6px; border-bottom: 1.5px solid rgba(239,230,211,0.22); }
.kb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
.kb-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  min-height: 58px; padding: 6px 16px; box-sizing: border-box;
  border-radius: 10px; background: rgba(239,230,211,0.045);
  border: 1.5px solid rgba(239,230,211,0.14);
}
.kb-row:hover { background: rgba(233,193,74,0.07); border-color: rgba(239,230,211,0.26); }
.kb-row.listen { border-color: var(--gold); background: rgba(233,193,74,0.16); }
.kb-name { font-size: 17.5px; font-weight: 600; color: #f8f3e8; }
.kb-ctrl { display: flex; align-items: center; gap: 9px; }
.kb-pad {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 50px; height: 30px; padding: 0 10px; border-radius: 999px;
  border: 1.5px solid rgba(239,230,211,0.30); background: rgba(14,12,10,0.48);
  color: var(--rim); font-weight: 700; font-size: 14.5px; line-height: 1;
  font-family: var(--key-font), "Arial", sans-serif; letter-spacing: 0.02em;
}
.kb-lock { font-size: 16px; opacity: 0.85; }
.kb-cap {
  appearance: none; min-width: 104px; height: 42px; padding: 0 14px; border-radius: 8px;
  border: 2px solid var(--ink); background: #f6f2ea; color: var(--ink);
  box-shadow: 0 2px 0 var(--ink);
  font-weight: 800; font-size: 16px; line-height: 1; font-family: var(--key-font), "Arial", sans-serif;
  cursor: pointer; transition: background 0.1s;
}
.kb-cap:hover:not(:disabled) { background: #fff9ec; }
.kb-cap.mod { background: #fbe18d; border-color: var(--ink); }
.kb-cap.listen { background: var(--gold); box-shadow: 0 2px 0 var(--ink), 0 0 0 3px rgba(233,193,74,0.45); }
.kb-row.locked .kb-cap { background: rgba(239,230,211,0.10); color: var(--tx-2); border-color: rgba(239,230,211,0.32); box-shadow: none; cursor: not-allowed; }
.kb-rst {
  appearance: none; width: 42px; height: 42px; border-radius: 8px;
  border: 2px solid rgba(239,230,211,0.38); background: rgba(239,230,211,0.07);
  color: var(--rim); font-size: 18px; cursor: pointer; padding: 0;
  transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.kb-rst:hover:not(:disabled) { border-color: var(--gold); background: rgba(233,193,74,0.16); color: #ffffff; }
.kb-rst.def { opacity: 0.44; cursor: default; }
.kb-rst-sp { width: 42px; height: 42px; }
.kb-bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; padding-top: 10px; border-top: 1.5px solid rgba(239,230,211,0.20); }
.kb-toast { flex: 1; min-width: 0; font-size: 16px; color: #f3d77c; font-weight: 700; }
.kb-toast.muted { color: var(--tx-2); font-weight: 500; }
.kb-toast.warn { color: #ff8e7d; }
.kb-all {
  appearance: none; display: inline-flex; align-items: center; justify-content: center;
  flex: none; white-space: nowrap; box-sizing: border-box;
  height: 36px; min-height: 36px; max-height: 36px; min-width: 126px;
  border: 2px solid rgba(239,230,211,0.44); background: rgba(239,230,211,0.08);
  color: var(--rim); border-radius: 9px; padding: 0 16px;
  font-weight: 700; font-size: 15px; line-height: 1; font-family: inherit; cursor: pointer;
  transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.kb-all:hover { border-color: var(--gold); background: rgba(233,193,74,0.16); color: #ffffff; }

/* 4-Step New Game Wizard & Live 3D Character Creator (Warm Cel-Ink Style, Roomy Fonts) */
.mc-wiz { position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; pointer-events: none; }
.wiz-top { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 16px 30px 8px; pointer-events: none; z-index: 4; }
.wiz-exit, .wiz-steps { pointer-events: auto; }
.wiz-sp { width: 118px; }
.wiz-steps { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 14px; }
.wiz-step {
  appearance: none; min-height: 44px; min-width: 94px; border: 2px solid transparent;
  background: transparent; color: rgba(239,230,211,0.56);
  font-weight: 700; font-size: 16px; line-height: 1.1; font-family: inherit; padding: 7px 18px; border-radius: 9px; cursor: default;
  transition: color 0.12s, background 0.12s, border-color 0.12s;
}
.wiz-step.done { color: var(--rim); cursor: pointer; }
.wiz-step.done:hover { color: #ffffff; background: rgba(239,230,211,0.10); }
.wiz-step.on { background: var(--gold); color: var(--ink); border-color: var(--ink); box-shadow: 0 2px 0 var(--ink); font-weight: 800; }
.wiz-sep { color: rgba(239,230,211,0.34); font-size: 16px; }

.wiz-center { flex: 1; display: flex; align-items: center; justify-content: center; padding: 10px 36px 26px; pointer-events: none; }
.wslot-list { width: min(940px, 100%); display: flex; flex-direction: column; gap: 13px; pointer-events: auto; }
.wslot { display: flex; align-items: center; gap: 18px; padding: 15px 22px; cursor: pointer; transition: transform 0.12s, border-color 0.12s, background 0.12s; }
.wslot:hover { transform: translateX(4px); border-color: var(--gold); }
.wslot.on { border-color: var(--gold); background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(58,46,24,0.94), rgba(30,26,20,0.92)); }
.wslot-id { width: 90px; flex: none; font-weight: 800; font-size: 16px; line-height: 1.2; font-family: var(--key-font), "Arial", sans-serif; color: var(--gold); letter-spacing: 0.06em; }
.wslot-pic { width: 140px; height: 78px; flex: none; border-radius: 8px; background: rgba(0,0,0,0.48) center/cover no-repeat; border: 2px solid rgba(239,230,211,0.22); display: flex; align-items: center; justify-content: center; font-size: 15px; color: var(--tx-3); }
.wslot-meta { flex: 1; min-width: 0; }
.wslot-nm { font-size: 20px; font-weight: 800; display: flex; align-items: center; gap: 10px; color: #ffffff; }
.wslot-badge { font-size: 14.5px; padding: 3px 10px; border-radius: 999px; border: 1.5px solid rgba(233,193,74,0.52); background: rgba(233,193,74,0.16); color: #f3d77c; }
.wslot-sub { font-size: 15.5px; color: var(--tx-2); margin-top: 3px; }
.wslot-warn { font-size: 15px; color: #ff9c8e; margin-top: 3px; }
.wslot-acts { display: flex; align-items: center; gap: 10px; flex: none; }
.wslot-del { appearance: none; min-height: 44px; min-width: 74px; border-radius: 9px; border: 2px solid rgba(239,230,211,0.34); background: rgba(239,230,211,0.07); color: var(--rim); padding: 8px 16px; font-weight: 700; font-size: 15.5px; line-height: 1; font-family: inherit; cursor: pointer; }
.wslot-del:hover { border-color: var(--gold); color: #ffffff; }
.wslot-del.arm { background: #cf5c4c; color: #ffffff; border-color: var(--ink); box-shadow: 0 2px 0 var(--ink); }

/* Step 02 & 03: Live 3D Stage (Left 60%+) + Warm Cel-Ink Right Panel */
.cr-wrap { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; padding: 6px 30px 20px; pointer-events: none; gap: 20px; }
.cr-stage { position: relative; flex: 1; height: 100%; pointer-events: auto; cursor: grab; display: flex; flex-direction: column; justify-content: flex-end; align-items: flex-start; padding-bottom: 6px; }
.cr-stage.dragging { cursor: grabbing; }
.cr-drag-hint { font-size: 15.5px; font-weight: 600; color: rgba(239,230,211,0.88); text-shadow: var(--say-shadow); margin: 0 0 11px 4px; pointer-events: none; }
.cr-dock { display: flex; flex-wrap: wrap; gap: 11px; pointer-events: auto; }
.cr-pills { display: inline-flex; gap: 5px; padding: 5px; border-radius: 12px; }
.cr-pills button {
  appearance: none; min-height: 44px; min-width: 62px; border: 2px solid transparent;
  background: transparent; color: rgba(239,230,211,0.82);
  border-radius: 8px; padding: 7px 16px; font-weight: 700; font-size: 15.5px; line-height: 1.1; font-family: inherit; cursor: pointer;
  transition: color 0.12s, background 0.12s, border-color 0.12s;
}
.cr-pills button:hover { color: #ffffff; background: rgba(239,230,211,0.10); }
.cr-pills button.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); box-shadow: 0 2px 0 var(--ink); font-weight: 800; }

.cr-panel { width: 442px; flex: none; max-height: 100%; overflow-y: auto; padding: 18px 22px 18px; pointer-events: auto; display: flex; flex-direction: column; gap: 14px; box-sizing: border-box; }
.cr-sec label { display: flex; align-items: baseline; justify-content: space-between; font-size: 17px; font-weight: 700; color: #f8f3e8; margin-bottom: 9px; }
.cr-sec label em { font-style: normal; font-weight: 600; font-size: 15.5px; color: var(--gold); }
.cr-sw { display: flex; flex-wrap: wrap; gap: 6px; }
.cr-dot, .cr-hel, .cr-vis {
  appearance: none; padding: 0; cursor: pointer; box-sizing: border-box; border-radius: 8px;
  border: 2.5px solid var(--ink); box-shadow: 0 0 0 1.5px rgba(239,230,211,0.38); transition: transform 0.1s, box-shadow 0.1s;
}
.cr-dot { width: 42px; height: 42px; }
.cr-hel { width: 42px; height: 42px; }
.cr-vis { width: 64px; height: 40px; }
.cr-dot:hover, .cr-hel:hover, .cr-vis:hover { transform: scale(1.05); box-shadow: 0 0 0 2px var(--rim); }
.cr-dot.on, .cr-hel.on, .cr-vis.on { border: 2.5px solid var(--ink); box-shadow: 0 0 0 1.5px #f6f2ea, 0 0 0 3.5px var(--gold); transform: scale(1.03); }
.cr-segs { display: flex; gap: 8px; }
.cr-seg {
  flex: 1; min-height: 44px; appearance: none; border-radius: 9px;
  border: 2px solid rgba(239,230,211,0.32);
  background: rgba(239,230,211,0.06); color: rgba(239,230,211,0.84);
  padding: 7px 12px; font-weight: 700; font-size: 15.5px; line-height: 1.1; font-family: inherit; cursor: pointer;
  transition: color 0.12s, background 0.12s, border-color 0.12s;
}
.cr-seg:hover { color: #ffffff; border-color: rgba(239,230,211,0.66); background: rgba(239,230,211,0.12); }
.cr-seg.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); box-shadow: 0 2px 0 var(--ink); font-weight: 800; }
.cr-acts { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; padding-top: 14px; border-top: 1.5px solid rgba(239,230,211,0.20); flex-wrap: nowrap; }
.cr-acts .mc-pill { min-height: 44px; padding: 8px 16px; font-size: 15.5px; flex-shrink: 0; }

/* Step 03 · Driver Profile */
.cr-name-panel { width: 442px; gap: 18px; padding: 24px 26px; }
.nm-hd { display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; border-bottom: 1.5px solid rgba(239,230,211,0.20); }
.nm-hd h3 { margin: 0; font-size: 25px; font-weight: 800; color: #ffffff; }
.nm-chip { display: inline-flex; align-items: center; gap: 9px; padding: 6px 12px; border-radius: 999px; border: 1.5px solid rgba(239,230,211,0.32); background: rgba(239,230,211,0.08); }
.nm-chip .d { width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid var(--ink); }
.nm-chip .h { position: relative; width: 22px; height: 22px; border-radius: 6px 6px 4px 4px; border: 1.5px solid var(--ink); overflow: hidden; }
.nm-chip .h i { position: absolute; left: 50%; top: 0; bottom: 0; width: 4px; margin-left: -2px; }
.nm-lbl { display: flex; justify-content: space-between; font-size: 16.5px; color: var(--rim); margin-bottom: 9px; font-weight: 600; }
.nm-lbl em { font-style: normal; font-family: var(--key-font), "Arial", sans-serif; color: var(--gold); }
.nm-inp-row { display: flex; gap: 10px; }
.nm-inp {
  flex: 1; min-height: 50px; padding: 10px 16px; border-radius: 10px; box-sizing: border-box;
  border: 2px solid rgba(239,230,211,0.45); background: rgba(14,12,10,0.62);
  color: #ffffff; font-weight: 700; font-size: 18px; line-height: 1.2; font-family: inherit; outline: none;
}
.nm-inp:focus { border-color: var(--gold); }
.nm-inp.err { border-color: #ff7868; }
.nm-dice {
  appearance: none; width: 50px; height: 50px; border-radius: 10px;
  border: 2px solid var(--ink); background: #f6f2ea; box-shadow: 0 2px 0 var(--ink);
  color: var(--ink); font-size: 22px; cursor: pointer;
}
.nm-dice:hover { background: var(--gold); }
.nm-err { min-height: 22px; margin-top: 7px; font-size: 15px; color: #ff8e7d; font-weight: 700; }
.nm-seed-tog { appearance: none; min-height: 40px; border: none; background: transparent; color: var(--tx-2); font-weight: 600; font-size: 15.5px; line-height: 1.2; font-family: inherit; cursor: pointer; padding: 4px 0; }
.nm-seed-tog:hover { color: var(--rim); }
.nm-seed-box { margin-top: 9px; display: flex; align-items: center; gap: 12px; }
.nm-seed-box input { width: 170px; min-height: 42px; padding: 7px 12px; box-sizing: border-box; border-radius: 8px; border: 2px solid rgba(239,230,211,0.38); background: rgba(14,12,10,0.62); color: #ffffff; font-weight: 700; font-size: 16px; line-height: 1.2; font-family: var(--key-font), "Arial", sans-serif; outline: none; }
.nm-seed-box input:focus { border-color: var(--gold); }
.nm-seed-box span { font-size: 15px; color: var(--tx-3); }

/* Step 04 · 3 Difficulty Cards */
.diff-wrap { width: min(1000px, 100%); pointer-events: auto; display: flex; flex-direction: column; gap: 22px; }
.diff-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
.diff-card {
  padding: 26px 26px; cursor: pointer; display: flex; flex-direction: column; gap: 16px;
  transition: transform 0.12s, border-color 0.12s, background 0.12s;
}
.diff-card:hover { transform: translateY(-3px); border-color: var(--gold); }
.diff-card.on {
  border-color: var(--gold);
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(72,56,28,0.95), rgba(36,30,22,0.93));
}
.diff-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.diff-hd h4 { margin: 0; font-size: 25px; font-weight: 800; color: #ffffff; }
.diff-rec { font-size: 14.5px; font-weight: 800; padding: 3px 11px; border-radius: 999px; background: var(--gold); color: var(--ink); border: 1.5px solid var(--ink); }
.diff-tag { font-size: 16.5px; color: var(--tx-2); line-height: 1.55; min-height: 52px; }
.diff-bars { display: flex; flex-direction: column; gap: 12px; padding-top: 12px; border-top: 1.5px solid rgba(239,230,211,0.18); }
.diff-bar { display: flex; align-items: center; justify-content: space-between; font-size: 16.5px; color: var(--rim); }
.wiz-pips { display: inline-flex; gap: 5px; }
.wiz-pips i { display: block; width: 22px; height: 10px; border-radius: 999px; background: rgba(239,230,211,0.14); border: 1.5px solid rgba(239,230,211,0.24); }
.wiz-pips i.on { background: var(--gold); border-color: var(--ink); }
.diff-ft { display: flex; align-items: center; justify-content: space-between; }
`;

export class MainMenu {
  private readonly el: HTMLDivElement;
  private mode: MenuMode = 'title';
  private page: MenuPage = 'main';
  private openNow = false;
  private armed = -1;
  private note = '';
  private into = -1;
  private kbdIdx = -1;
  private pendingNav: (() => void) | null = null;
  private readonly file: HTMLInputElement;
  readonly creator: MenuCreator;
  readonly settingsPanel: MenuSettings;

  /** Canonical embedded Keybinds panel inside Settings -> Keybinds (backward-compatible getter). */
  get keysPanel(): MenuKeys {
    return this.settingsPanel.keys;
  }

  constructor(
    root: HTMLElement,
    private readonly host: MenuHost,
  ) {
    if (!document.getElementById('mc-menu-css')) {
      const style = document.createElement('style');
      style.id = 'mc-menu-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    this.el = document.createElement('div');
    this.el.className = 'mc-menu';
    this.el.style.display = 'none';
    root.appendChild(this.el);

    this.creator = new MenuCreator({
      lang: () => this.lang(),
      slots: () => this.host.slots?.() ?? [],
      deleteSlot: this.host.deleteSlot ? (i) => this.host.deleteSlot?.(i) : undefined,
      onSyncPreview: (opts) => {
        this.host.onCreatorPreview?.(opts);
        this.notifyPageChange();
      },
      onOrbitDrag: (dx, dy) => this.host.onCreatorDrag?.(dx, dy),
      onOrbitZoom: (dy) => this.host.onCreatorZoom?.(dy),
      onBegin: (cfg) => this.host.begin(cfg.difficulty, cfg),
      onCancel: () => this.show('main'),
      onRedraw: () => this.render(),
    });

    this.settingsPanel = new MenuSettings({
      settings: () => this.host.settings(),
      previewSettings: (s) => (this.host.previewSettings ?? this.host.setSettings)(s),
      commitSettings: (s) => this.host.setSettings(s),
      playTestChime: () => this.host.playTestChime?.(),
      isFullscreen: this.host.isFullscreen ? () => !!this.host.isFullscreen?.() : undefined,
      toggleFullscreen: this.host.toggleFullscreen ? () => this.host.toggleFullscreen?.() : undefined,
      assists: () => this.host.assists(),
      toggleAssist: (i) => this.host.toggleAssist(i),
      onClose: () => {
        const next = this.pendingNav;
        this.pendingNav = null;
        if (next) next();
        else this.show('main');
      },
      onCancelModal: () => {
        this.pendingNav = null;
      },
      onRedraw: () => this.render(),
    });

    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    const clearKbdNav = (target: HTMLElement | null): void => {
      if (this.kbdIdx < 0 || !target?.closest?.('.col .btn')) return;
      // Silently hand highlight from keyboard to hovered button (zero hover SFX, single gold border)
      this.kbdIdx = -1;
      this.el.querySelector('.col')?.classList.remove('kbd-nav');
      this.el.querySelectorAll('.col .btn.kbd-sel').forEach((b) => b.classList.remove('kbd-sel'));
    };
    this.el.addEventListener('mouseover', (e) => {
      const target = e.target as HTMLElement | null;
      clearKbdNav(target);
      if (this.page === 'settings' && target) this.settingsPanel.handleMouseOver(target, this.el);
    });
    this.el.addEventListener('mousemove', (e) => {
      if (this.kbdIdx >= 0) clearKbdNav(e.target as HTMLElement | null);
    });

    this.file = document.createElement('input');
    this.file.type = 'file';
    this.file.accept = '.json,application/json';
    this.file.style.display = 'none';
    root.appendChild(this.file);
    this.file.addEventListener('change', () => {
      const f = this.file.files?.[0];
      const i = this.into;
      this.file.value = '';
      if (!f || i < 0) return;
      void f.text().then((text) => {
        const d = dict(this.lang());
        const why = this.host.importSlot?.(i, text) ?? '读不进来';
        this.note = why ?? d.slotImported(i);
        playUiSfx(why ? 'ui_error' : 'ui_confirm');
        if (this.page === 'load') this.render();
      });
    });

    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.openNow) return;
        // 1. Keybind capture & Settings shortcuts take top priority (even over Escape while recording)
        if (this.page === 'settings' && this.settingsPanel.handleKeyDown(e)) return;

        // 2. Escape navigation
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (this.page === 'settings') {
            this.settingsPanel.requestClose();
            return;
          }
          if (this.page === 'new') {
            this.creator.handleBack();
            return;
          }
          if (this.page !== 'main') {
            playUiSfx('ui_back');
            this.show('main');
            return;
          }
          if (this.mode === 'pause') this.resume();
          return;
        }

        // 3. Keyboard navigation on main Title / Pause column (ArrowUp / ArrowDown / W / S / Enter)
        if (this.page === 'main') {
          if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'KeyS' || e.code === 'KeyW') {
            e.preventDefault();
            e.stopImmediatePropagation();
            const btns = [...this.el.querySelectorAll<HTMLElement>('.col .btn')];
            if (btns.length) {
              const dir = e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : -1;
              if (this.kbdIdx < 0) {
                const mainIdx = btns.findIndex((b) => b.classList.contains('main'));
                this.kbdIdx = mainIdx >= 0 ? (mainIdx + dir + btns.length) % btns.length : dir > 0 ? 0 : btns.length - 1;
              } else {
                this.kbdIdx = (this.kbdIdx + dir + btns.length) % btns.length;
              }
              this.el.querySelector('.col')?.classList.add('kbd-nav');
              btns.forEach((b, i) => b.classList.toggle('kbd-sel', i === this.kbdIdx));
              uiAudio.unlock();
              playUiSfx('ui_hover');
            }
            return;
          }
          if (e.code === 'Enter' && !e.repeat) {
            const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
            if (activeTag === 'BUTTON') return;
            const btns = [...this.el.querySelectorAll<HTMLElement>('.col .btn')];
            const chosen = this.kbdIdx >= 0 && this.kbdIdx < btns.length ? btns[this.kbdIdx] : btns[0];
            if (chosen) {
              e.preventDefault();
              e.stopImmediatePropagation();
              chosen.click();
            }
            return;
          }
        }

        // 4. Enter advance inside New Game Wizard
        if (e.code === 'Enter' && this.page === 'new') {
          const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
          if (activeTag === 'BUTTON') return;
          e.preventDefault();
          e.stopImmediatePropagation();
          this.creator.handleEnter();
        }
      },
      true,
    );
  }

  private lang(): Lang {
    return this.page === 'settings' ? this.settingsPanel.draft.lang : this.host.settings().lang;
  }

  get isOpen(): boolean {
    return this.openNow;
  }

  get modeNow(): MenuMode {
    return this.mode;
  }

  get pageNow(): MenuPage {
    return this.page;
  }

  get isListeningKey(): boolean {
    return this.page === 'settings' && this.settingsPanel.isListeningKey;
  }

  open(mode: MenuMode): void {
    this.mode = mode;
    this.openNow = true;
    this.el.style.display = '';
    this.el.parentElement?.classList.add('mc-menu-on');
    this.el.classList.toggle('pause', mode === 'pause');
    this.show('main');
  }

  close(): void {
    this.openNow = false;
    this.settingsPanel.keys.cancel();
    this.el.style.display = 'none';
    this.el.parentElement?.classList.remove('mc-menu-on');
    this.notifyPageChange();
  }

  show(page: MenuPage | 'keys', settingsTab?: SettingsTab): void {
    // A3: Redirect legacy 'keys' entry directly to canonical Settings -> Keybinds tab
    if (page === 'keys') {
      this.show('settings', 'keys');
      return;
    }
    if (page === 'settings' && this.page === 'settings') {
      if (settingsTab) this.settingsPanel.setTab(settingsTab);
      return;
    }
    if (page !== this.page) {
      this.armed = -1;
      this.kbdIdx = -1;
      this.pendingNav = null;
      if (page !== 'load') this.note = '';
      this.settingsPanel.keys.cancel();
      this.settingsPanel.keys.clearToast();
    }
    this.page = page;
    if (page === 'new') {
      this.creator.open(this.host.currentLook?.());
    } else if (page === 'settings') {
      this.settingsPanel.open(settingsTab ?? 'display');
    }
    this.notifyPageChange();
    this.render();
  }

  /** Set difficulty programmatically (used by `__rt.menu` test hook). */
  choose(d?: Difficulty): void {
    if (!d) return;
    this.creator.difficulty = difficultyOf(d);
    if (this.page === 'new') this.render();
  }

  /** Set New Game fields programmatically (backward compatible with `menu.setNew`). */
  setNew(o: Partial<NewGame>): void {
    this.creator.patch(o);
  }

  private notifyPageChange(): void {
    this.host.onMenuPageChange?.({
      open: this.openNow,
      mode: this.mode,
      page: this.page,
      ...(this.page === 'new' ? { wizardStep: this.creator.step } : {}),
    });
  }

  private render(): void {
    if (!this.openNow) return;
    const isWizard = this.page === 'new';
    const isFullSubpage = this.page !== 'main';
    const isStageClear = isWizard && (this.creator.step === 2 || this.creator.step === 3);
    this.el.classList.toggle('pause', this.mode === 'pause' && !isFullSubpage);
    this.el.classList.toggle('full', isFullSubpage && !isWizard);
    this.el.classList.toggle('wiz-open', isWizard);
    this.el.classList.toggle('stage-clear', isStageClear);

    if (isWizard) {
      this.el.innerHTML = `<div class="page">${this.creator.renderHtml()}</div>`;
      this.creator.bindStage(this.el);
      return;
    }

    if (isFullSubpage) {
      this.el.innerHTML = `<div class="page">${this.pageHtml()}</div>`;
      return;
    }

    const bot = this.mode === 'title' ? this.bottomBar() : '';
    this.el.innerHTML = this.column() + `<div class="page"></div>` + bot;
  }

  private resume(): void {
    playUiSfx(this.mode === 'pause' ? 'ui_close' : 'ui_confirm');
    this.close();
    this.host.resume();
  }

  private column(): string {
    const h = this.host;
    const lang = this.lang();
    const d = dict(lang);
    const allSlots = h.slots?.() ?? [];
    const usedCount = allSlots.filter((c) => c.has).length;
    const isMain = this.page === 'main';

    const cont = h.canResume()
      ? `<div class="btn${isMain ? ' main' : ''}" data-act="resume"><span class="b-tx">${esc(this.mode === 'pause' ? d.resume : d.continueGame)}${this.mode === 'title' ? `<small>${esc(h.resumeLine())}</small>` : ''}</span></div>`
      : '';

    const primaryStack =
      this.mode === 'pause' && h.toTitle
        ? `<div class="btn" data-act="title"><span class="b-tx">${esc(d.saveToTitle)}</span></div>`
        : `<div class="btn${isMain && !h.canResume() ? ' main' : ''}" data-act="new"><span class="b-tx">${esc(d.newGame)}</span></div>` +
          (h.slots
            ? `<div class="btn" data-act="load"><span class="b-tx">${esc(d.loadGame)}</span><span class="b-cnt">${usedCount}/${SLOTS}</span></div>`
            : '');

    const logoHtml =
      this.mode === 'pause'
        ? `<div class="logo pause-art">${esc(d.paused)}${LOGO_FLOURISH_SVG}</div>`
        : `<div class="logo ${lang === 'en' ? 'art-en' : 'art-zh'}"><span class="sr-only">${esc(d.title)}</span>${brandLogoSvg(lang)}</div>`;

    return (
      `<div class="col">` +
      logoHtml +
      `<div class="tag">${esc(this.mode === 'pause' ? h.resumeLine() : d.tagline)}</div>` +
      cont +
      primaryStack +
      `<div class="btn" data-act="settings"><span class="b-tx">${esc(d.settings)}</span></div>` +
      (this.mode === 'title' ? `<div class="btn small" data-act="credits"><span class="b-tx">${esc(d.credits)}</span></div>` : '') +
      this.wayOut(d) +
      `</div>`
    );
  }

  private bottomBar(): string {
    const s = this.host.settings();
    const d = dict(s.lang);
    const muted = s.muted || s.volume <= 0.001;
    const isPad = s.glyphMode === 'pad';
    return (
      `<div class="mc-botbar">` +
      `<div class="bot-l">` +
      `<button type="button" class="bot-btn" data-quick="lang">${s.lang === 'zh' ? '中 / EN' : 'EN / 中'}</button>` +
      `<button type="button" class="bot-btn${muted ? ' muted' : ''}" data-quick="mute">${muted ? `🔇 ${esc(d.muted)}` : `🔊 ${esc(d.soundOn)}`}</button>` +
      `</div>` +
      `<div class="bot-r">` +
      `<span class="bot-hint"><kbd>${isPad ? 'LS' : '↑↓'}</kbd> ${esc(d.hintNav)}</span>` +
      `<span class="bot-hint"><kbd>${isPad ? 'A' : 'Enter'}</kbd> ${esc(d.hintConfirm)}</span>` +
      `</div></div>`
    );
  }

  private wayOut(d: ReturnType<typeof dict>): string {
    const u = this.mode === 'pause' ? this.host.unstick?.() : undefined;
    if (!u || !u.car) return '';
    return `<div class="out">${esc(d.stuckPrompt)}</div><div class="btn small" data-act="unstick"><span class="b-tx">${esc(d.unstickCar)}</span></div>`;
  }

  private pageHtml(): string {
    const lang = this.lang();
    const d = dict(lang);
    const isPause = this.mode === 'pause';

    if (this.page === 'settings') return this.settingsPanel.renderHtml(isPause);

    if (this.page === 'load') {
      const all = this.host.slots?.() ?? [];
      const rows = all
        .map((c) => {
          const m = c.meta;
          const pic = m?.shot
            ? `<div class="pic" style="background-image:url('${esc(m.shot)}')"></div>`
            : `<div class="pic">${esc(c.has ? d.slotNoShot : d.slotEmpty)}</div>`;
          const headTitle = m?.name ? `${d.slotTitle(c.i)} · ${m.name}` : d.slotTitle(c.i);
          const diffLbl = m?.difficulty ? formatDifficultyBadge(m.difficulty, lang) : '';
          const badges =
            (c.active && c.has ? `<span class="tag-b">${esc(d.slotActive)}</span>` : '') +
            (diffLbl ? `<span class="tag-b">${esc(diffLbl)}</span>` : '');
          const txt = c.has
            ? `<b>${esc(headTitle)}${badges}</b>${esc(this.metaLine(m, lang))}<br>${m ? esc(this.metaMore(m, lang)) : ''}`
            : `<b>${esc(d.slotTitle(c.i))}</b>${esc(d.slotEmpty)}`;
          const acts = c.has
            ? `<button type="button" class="go" data-load="${c.i}">${esc(c.active ? d.slotContinue : d.slotLoad)}</button>` +
              `<button type="button" data-exp="${c.i}">${esc(d.slotExport)}</button>` +
              `<button type="button" data-imp="${c.i}">${esc(d.slotImport)}</button>` +
              `<button type="button" class="del${this.armed === c.i ? ' armed' : ''}" data-del="${c.i}">${esc(this.armed === c.i ? d.slotDeleteArm : d.slotDelete)}</button>`
            : `<button type="button" data-imp="${c.i}">${esc(d.slotImport)}</button>`;
          return `<div class="game${c.active && c.has ? ' on' : ''}">${pic}<div class="txt">${txt}</div><div class="do">${acts}</div></div>`;
        })
        .join('');
      return (
        `<div class="card ad-page">` +
        `<div class="card-hd"><div class="ad-crumb"><span class="dim">${esc(d.title)}</span><span class="sep">/</span><h3>${esc(d.loadGame)}</h3></div></div>` +
        `<div class="games">${rows}</div>` +
        `<div class="card-ft"><span class="note">${esc(this.note)}</span><button type="button" class="ad-back" data-act="main"><span>${esc(d.back)}</span><b>ESC</b></button></div>` +
        `</div>`
      );
    }

    if (this.page === 'credits') {
      const creditTitle = lang === 'en' ? 'Drive Where the Wind Goes' : `${d.title} · Drive Where the Wind Goes`;
      return (
        `<div class="credits ad-page">` +
        `<div class="card-hd"><div class="ad-crumb"><span class="dim">${esc(d.title)}</span><span class="sep">/</span><h3>${esc(d.credits)}</h3></div></div>` +
        `<h5>${esc(creditTitle)}</h5><p>${lang === 'en' ? 'One driver, one bare chassis, one endless road ahead.' : '一个人，一副车架，一条一直往前的路。'}</p>` +
        `<h5>${lang === 'en' ? 'Third-Party & Acknowledgements' : '致谢与第三方许可'}</h5>` +
        `<p>Painted Valley (Patch, MIT) · Quaternius Universal Animation Library 1 & 2 (CC0 1.0)</p>` +
        `<p>Engine Simulator (Ange Yaghi, MIT) · three.js (MIT) · Cormorant &amp; Noto Serif SC (SIL OFL 1.1)</p>` +
        `<p>THIRD-PARTY-NOTICES.md · public/audio/LICENSES.md</p>` +
        `<div class="card-ft"><span></span><button type="button" class="ad-back" data-act="main"><span>${esc(d.back)}</span><b>ESC</b></button></div></div>`
      );
    }

    return '';
  }

  private onClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;

    // 1. Settings panel actions (includes embedded Keybinds tab)
    if (this.page === 'settings' && this.settingsPanel.handleClick(target)) return;

    // 2. New Game Wizard actions
    if (this.page === 'new') {
      const beginBtn = target.closest('[data-act="begin"]');
      if (beginBtn) {
        this.creator.submit();
        return;
      }
      if (this.creator.handleClick(target)) return;
    }

    // 4. Title quick toggles (Language & Mute)
    const quick = target.closest('[data-quick]') as HTMLElement | null;
    if (quick) {
      const cur = this.host.settings();
      if (quick.dataset.quick === 'lang') {
        playUiSfx('ui_click');
        this.host.setSettings({ ...cur, lang: cur.lang === 'zh' ? 'en' : 'zh' });
      } else if (quick.dataset.quick === 'mute') {
        const willMute = !(cur.muted || cur.volume <= 0.001);
        if (willMute) playUiSfx('ui_toggle_off');
        this.host.setSettings({ ...cur, muted: willMute, volume: !willMute && cur.volume <= 0.001 ? 0.85 : cur.volume });
        if (!willMute) playUiSfx('ui_toggle_on');
      }
      this.render();
      return;
    }

    // 5. Navigation & Slot Management
    const t = target.closest('[data-act],[data-load],[data-exp],[data-imp],[data-del]') as HTMLElement | null;
    if (!t) return;
    const act = t.dataset.act;
    const guardDirtySettings = (go: () => void): boolean => {
      if (this.page === 'settings' && this.settingsPanel.isDirty) {
        this.pendingNav = go;
        this.settingsPanel.requestClose();
        return true;
      }
      return false;
    };
    if (act === 'resume') {
      if (guardDirtySettings(() => this.resume())) return;
      this.resume();
    } else if (act === 'keys') {
      playUiSfx('ui_click');
      this.show('settings', 'keys');
    } else if (act === 'new' || act === 'settings' || act === 'main' || act === 'load' || act === 'credits') {
      if (act !== 'settings' && guardDirtySettings(() => this.show(act))) return;
      playUiSfx(act === 'main' ? 'ui_back' : act === 'new' ? 'ui_confirm' : 'ui_click');
      this.show(act);
    } else if (act === 'begin') {
      this.creator.submit();
    } else if (act === 'title') {
      if (guardDirtySettings(() => this.host.toTitle?.())) return;
      playUiSfx('ui_confirm');
      this.host.toTitle?.();
    } else if (act === 'unstick' || act === 'bed') {
      const go = (): void => {
        this.resume();
        if (act === 'unstick') this.host.unstickCar?.();
        else this.host.backToBed?.();
      };
      if (guardDirtySettings(go)) return;
      go();
    } else if (t.dataset.load !== undefined) {
      playUiSfx('ui_confirm');
      this.host.loadSlot?.(Number(t.dataset.load));
    } else if (t.dataset.exp !== undefined) {
      const i = Number(t.dataset.exp);
      playUiSfx('ui_click');
      this.host.exportSlot?.(i);
      this.note = dict(this.lang()).slotExported(i);
      this.render();
    } else if (t.dataset.imp !== undefined) {
      playUiSfx('ui_click');
      this.into = Number(t.dataset.imp);
      this.file.click();
    } else if (t.dataset.del !== undefined) {
      const i = Number(t.dataset.del);
      if (this.armed === i) {
        this.host.deleteSlot?.(i);
        this.armed = -1;
        this.note = dict(this.lang()).slotCleared(i);
        playUiSfx('ui_back');
      } else {
        this.armed = i;
        playUiSfx('ui_click');
      }
      this.render();
    }
  }

  private onInput(e: Event): void {
    const inp = e.target as HTMLInputElement;
    if (this.page === 'settings' && this.settingsPanel.handleInput(inp, this.el)) return;
    if (this.page === 'new' && this.creator.handleInput(inp, this.el)) return;
  }

  private metaLine(m: SlotMeta | null, lang: Lang): string {
    const d = dict(lang);
    if (!m) return d.slotActive;
    return `${d.dayN(m.day)} · ${formatDistance(m.km)}${m.car ? ` · ${m.car}` : ''}`;
  }

  private metaMore(m: SlotMeta, lang: Lang): string {
    const d = dict(lang);
    const h = Math.floor(m.minutes / 60);
    const played =
      m.minutes < 1
        ? ''
        : lang === 'en'
          ? `${h > 0 ? `${h}h ` : ''}${Math.round(m.minutes % 60)}m · `
          : `游玩 ${h > 0 ? `${h} 小时 ` : ''}${Math.round(m.minutes % 60)} 分钟 · `;
    const ago = Math.max(0, Math.round((Date.now() - m.at) / 60000));
    const when =
      ago < 1
        ? d.slotJustNow
        : ago < 60
          ? d.slotMinAgo(ago)
          : ago < 1440
            ? d.slotHrAgo(Math.floor(ago / 60))
            : d.slotDayAgo(Math.floor(ago / 1440));
    return `${played}${when}`;
  }
}
