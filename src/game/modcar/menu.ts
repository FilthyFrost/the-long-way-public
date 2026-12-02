/**
 * AAA Minimalist Main Menu, Pause Menu, Load Save, Credits & Orchestrator (Phase 5):
 *  - Strictly native cel-ink warm-glass aesthetic (`.mc-frame`, `--ink`, `--rim`, `--gold`),
 *    minimal text, leaving 65%+ of the live 3D garage unobstructed
 *  - Orchestrates `MenuCreator` (4-step New Game + Live 3D Character Creator),
 *    `MenuSettings` (4-tab real engine Settings + VRAM bar + unsaved guard),
 *    and `MenuKeys` (27-action context-aware Keybind Editor)
 *  - Preserves `MenuHost`, `open`, `close`, `show`, `choose`, `setNew`, and `data-act` hooks
 */
import { difficultyOf, type Difficulty } from '../../core/modcar/difficulty';
import { formatDistance } from '../../core/modcar/units';
import type { CreatorPose, PreviewWear } from '../character/inGame';
import type { CharacterLook } from '../character/looks';
import { getActiveKeybinds } from '../keybinds';
import { dict, formatDifficultyBadge } from './i18n';
import type { CreatorCamPreset } from './menuCamera';
import { MenuCreator, type NewGameConfig, type WizardStep } from './menuCreator';
import { MenuKeys } from './menuKeys';
import { MenuSettings, type SettingsTab } from './menuSettings';
import type { Lang, Settings } from './settings';
import { SLOTS, type SlotMeta } from './slots';

export type MenuMode = 'title' | 'pause';
export type MenuPage = 'main' | 'new' | 'load' | 'settings' | 'keys' | 'credits';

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
  /** Live 3D showcase callbacks (Phase 4). */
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
.mc-menu { position: absolute; z-index: 8; inset: 0; pointer-events: auto; display: flex; align-items: stretch; user-select: none; color: #fff;
  background: linear-gradient(90deg, rgba(14,12,10,0.82) 0, rgba(14,12,10,0.52) 30%, rgba(14,12,10,0.08) 56%, transparent 74%); }
.mc-menu.pause { background: rgba(14,12,10,0.54); }
.mc-menu.full { background: radial-gradient(circle at 42% 48%, transparent 32%, rgba(12,10,8,0.44) 100%); }
.mc-menu.stage-clear { background: linear-gradient(90deg, transparent 0%, transparent 64%, rgba(12,10,8,0.38) 100%); }

/* Minimalist Left Title / Pause Column */
.mc-menu .col { width: 372px; flex: none; padding: 54px 0 64px 66px; display: flex; flex-direction: column; box-sizing: border-box; }
.mc-menu .logo { font-size: 50px; font-weight: 800; letter-spacing: 0.12em; line-height: 1.04; text-shadow: 0 3px 0 rgba(10,8,6,0.7), 0 0 22px rgba(0,0,0,0.55); }
.mc-menu .logo i { display: block; width: 196px; height: 3px; margin: 11px 0 9px; background: linear-gradient(90deg, var(--gold), transparent); }
.mc-menu .tag { color: #efe7d4; font-size: 14.5px; letter-spacing: 0.18em; text-shadow: var(--say-shadow); margin-bottom: 34px; }
.mc-menu .btn { position: relative; display: flex; align-items: center; justify-content: space-between; box-sizing: border-box; width: 282px; margin: 0 0 11px; padding: 12px 20px; text-align: left; cursor: pointer;
  font: 700 19px/1.2 "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif; color: #fff; transition: transform 0.12s, border-color 0.12s; }
.mc-menu .btn .b-tx { display: block; }
.mc-menu .btn small { display: block; margin-top: 3px; font-size: 12px; font-weight: 500; color: var(--tx-2); letter-spacing: 0.02em; }
.mc-menu .btn .b-cnt { font: 700 12.5px/1 var(--key-font); padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,0.1); color: var(--rim); }
.mc-menu .btn:hover, .mc-menu .btn.sel, .mc-menu .btn.kbd-sel { transform: translateX(6px); border-color: var(--gold); }
.mc-menu .btn:hover::before, .mc-menu .btn.sel::before, .mc-menu .btn.kbd-sel::before { content: ''; position: absolute; left: -15px; top: 50%; margin-top: -6px; border: 6px solid transparent; border-left: 8px solid var(--gold); }
.mc-menu .btn.main { background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(68,52,26,0.96), rgba(44,34,18,0.93)); border-color: #f3d77c; }
.mc-menu .btn.small { padding: 9px 20px; font-size: 15px; font-weight: 600; margin-bottom: 9px; }
.mc-menu .out { margin: 16px 0 8px; color: var(--tx-2); font-size: 12.5px; letter-spacing: 0.18em; text-shadow: var(--say-shadow); }

/* Bottom Title Bar */
.mc-botbar { position: absolute; left: 66px; right: 44px; bottom: 20px; display: flex; align-items: center; justify-content: space-between; pointer-events: none; z-index: 3; }
.mc-botbar .bot-l, .mc-botbar .bot-r { display: flex; align-items: center; gap: 10px; pointer-events: auto; }
.mc-botbar .bot-btn { appearance: none; min-height: 36px; border: 2px solid rgba(239,230,211,0.48); background: rgba(20,18,16,0.82); color: var(--rim); border-radius: 999px; padding: 7px 16px; font-weight: 700; font-size: 13px; line-height: 1.1; font-family: inherit; cursor: pointer; box-shadow: 0 2px 0 rgba(10,8,6,0.7); transition: border-color 0.12s, background 0.12s; }
.mc-botbar .bot-btn:hover { border-color: var(--gold); color: #fff; }
.mc-botbar .bot-btn.muted { border-color: #ff9c8e; color: #ffb3a8; }
.mc-botbar .bot-hint { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: rgba(18,16,14,0.76); border: 1.5px solid rgba(239,230,211,0.32); box-shadow: 0 2px 0 rgba(10,8,6,0.5); font-size: 12.5px; font-weight: 600; color: #efe8dc; text-shadow: var(--say-shadow); }
.mc-botbar .bot-hint kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 6px; background: #f6f2ea; color: var(--ink); border: 2px solid var(--ink); font: 700 11.5px/1 var(--key-font); }

/* Shared Cel-Ink Pill Buttons */
.mc-pill { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 18px; border-radius: 999px; border: 2.5px solid var(--ink); background: #f6f2ea; color: var(--ink); box-shadow: 0 3px 0 var(--ink); font: 800 14px/1.1 "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif; cursor: pointer; transition: transform 0.1s, filter 0.12s, background 0.12s; white-space: nowrap; }
.mc-pill:hover { transform: translateY(-1px); filter: brightness(1.04); }
.mc-pill:active { transform: translateY(1px); box-shadow: 0 1px 0 var(--ink); }
.mc-pill.primary { background: var(--gold); color: var(--ink); }
.mc-pill.primary.dirty { background: #ffd35c; box-shadow: 0 3px 0 var(--ink), 0 0 14px rgba(233,193,74,0.45); }
.mc-pill.primary.big { padding: 11px 28px; font-size: 16px; }
.mc-pill.ghost { background: rgba(24,22,20,0.82); color: var(--rim); border-color: rgba(239,230,211,0.55); box-shadow: 0 3px 0 rgba(10,8,6,0.7); }
.mc-pill.ghost:hover { border-color: var(--gold); color: #fff; }
.mc-pill.warn { background: #d45b4a; color: #fff; }

/* Right Page Area (Load, Settings, Keys, Credits) */
.mc-menu .page { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px 42px 58px 10px; box-sizing: border-box; min-width: 0; }
.mc-menu.full .page { padding: 0; width: 100%; }

/* Load Save & Credits */
.mc-menu .card { width: min(760px, 100%); max-height: calc(100% - 10px); display: flex; flex-direction: column; padding: 18px 24px 16px; }
.mc-menu .card h3 { margin: 0 0 12px; font-size: 23px; font-weight: 800; display: flex; align-items: center; justify-content: space-between; }
.mc-menu .games, .st-body, .kb-scroll, .cr-panel { scrollbar-width: thin; scrollbar-color: rgba(233,193,74,0.52) rgba(18,16,14,0.35); }
.mc-menu .games::-webkit-scrollbar, .st-body::-webkit-scrollbar, .kb-scroll::-webkit-scrollbar, .cr-panel::-webkit-scrollbar { width: 6px; }
.mc-menu .games::-webkit-scrollbar-track, .st-body::-webkit-scrollbar-track, .kb-scroll::-webkit-scrollbar-track, .cr-panel::-webkit-scrollbar-track { background: rgba(18,16,14,0.35); border-radius: 3px; }
.mc-menu .games::-webkit-scrollbar-thumb, .st-body::-webkit-scrollbar-thumb, .kb-scroll::-webkit-scrollbar-thumb, .cr-panel::-webkit-scrollbar-thumb { background: rgba(233,193,74,0.52); border-radius: 3px; }
.mc-menu .games::-webkit-scrollbar-thumb:hover, .st-body::-webkit-scrollbar-thumb:hover, .kb-scroll::-webkit-scrollbar-thumb:hover, .cr-panel::-webkit-scrollbar-thumb:hover { background: rgba(233,193,74,0.82); }
.mc-menu .games { display: flex; flex-direction: column; gap: 9px; overflow-y: auto; padding-right: 4px; }
.mc-menu .game { display: flex; gap: 14px; align-items: center; padding: 8px 12px; border-radius: 12px; background: rgba(255,255,255,0.05); border: 2px solid rgba(239,230,211,0.22); }
.mc-menu .game.on { border-color: var(--gold); background: rgba(233,193,74,0.08); }
.mc-menu .game .pic { flex: none; width: 142px; height: 80px; border-radius: 8px; background: rgba(0,0,0,0.42) center/cover no-repeat; display: flex; align-items: center; justify-content: center; color: var(--tx-3); font-size: 12px; border: 1.5px solid rgba(239,230,211,0.18); }
.mc-menu .game .txt { flex: 1; min-width: 0; font-size: 13px; line-height: 1.55; color: var(--tx-2); }
.mc-menu .game .txt b { display: flex; align-items: center; gap: 8px; font-size: 16.5px; color: #fff; }
.mc-menu .game .txt .tag-b { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: rgba(233,193,74,0.18); color: var(--gold); font-weight: 700; }
.mc-menu .game .do { flex: none; display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; max-width: 196px; }
.mc-menu .game .do button { appearance: none; min-height: 32px; border: 1.5px solid rgba(239,230,211,0.34); padding: 6px 12px; border-radius: 999px; cursor: pointer; background: rgba(255,255,255,0.08); color: #ece9e3; font-weight: 700; font-size: 12.5px; line-height: 1.2; font-family: inherit; }
.mc-menu .game .do button.go { background: #f6f2ea; color: var(--ink); border-color: var(--ink); }
.mc-menu .game .do button.del.armed { background: #cf5c4c; border-color: #17120f; color: #fff; }
.mc-menu .game .do button:hover { filter: brightness(1.14); }
.mc-menu .card-ft { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--rule); }
.mc-menu .note { color: #ffd9a8; font-size: 13px; }
.mc-menu .credits { width: min(660px, 100%); padding: 18px 26px 16px; font-size: 13.5px; line-height: 1.65; color: #ece9e3; }
.mc-menu .credits h3 { margin: 0 0 6px; font-size: 23px; }
.mc-menu .credits h5 { margin: 11px 0 2px; color: var(--gold); font-size: 13px; }
.mc-menu .credits p { margin: 2px 0; color: var(--tx-2); }

/* AAA 4-Tab Settings Panel */
.mc-settings { position: relative; width: min(830px, 100%); height: min(610px, calc(100% - 8px)); display: flex; flex-direction: column; padding: 14px 20px 14px; }
.st-hd { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1.5px solid var(--rule); }
.st-tabs { display: flex; align-items: center; gap: 6px; }
.st-qhint { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 22px; width: auto; height: 20px; padding: 0 6px; box-sizing: border-box; white-space: nowrap; border-radius: 6px; background: rgba(246,242,234,0.16); color: var(--rim); font: 700 11px/1 var(--key-font); }
.st-tab { appearance: none; border: 2px solid transparent; background: rgba(255,255,255,0.06); color: var(--tx-2); border-radius: 999px; padding: 6px 14px; font-weight: 700; font-size: 13.5px; line-height: 1.1; font-family: inherit; cursor: pointer; transition: all 0.12s; }
.st-tab:hover { color: #fff; background: rgba(255,255,255,0.11); }
.st-tab.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); box-shadow: 0 2px 0 var(--ink); }
.st-vram { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; min-width: 138px; }
.st-vram-l { font-size: 12px; color: var(--tx-2); }
.st-vram-l b { color: #fff; font-family: var(--key-font); }
.st-vram-bar { width: 138px; height: 7px; border-radius: 999px; background: rgba(0,0,0,0.48); border: 1px solid rgba(239,230,211,0.28); overflow: hidden; }
.st-vram-bar i { display: block; height: 100%; border-radius: 999px; transition: width 0.16s ease; }
.st-vram-bar i.low { background: #7dd36e; }
.st-vram-bar i.mid { background: var(--gold); }
.st-vram-bar i.high { background: #f07b5d; }
.st-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 2px 4px; }
.st-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 26px; }
.st-single { max-width: 540px; margin: 4px auto; }
.st-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 0; border-bottom: 1px solid rgba(255,255,255,0.09); font-size: 13.5px; }
.st-row label { color: #ece9e3; flex: none; }
.st-controls .st-row { padding: 4.5px 0; font-size: 13px; }
.st-subh { margin: 8px 0 4px; font-size: 12px; letter-spacing: 0.14em; color: var(--gold); font-weight: 700; }
.st-assists-sec { margin-top: 4px; padding-top: 3px; border-top: 1px solid rgba(239,230,211,0.16); }
.st-assists-sec .st-subh { margin: 3px 0 2px; }
.st-assists-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 26px; }
.st-controls .st-assist-row { padding: 3px 0; font-size: 12.5px; }
.st-assist-row label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-seg { display: inline-flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.st-seg.compact { gap: 3px; flex-wrap: nowrap; }
.st-seg.compact button { min-height: 32px; padding: 5px 9px; font-size: 12px; }
.st-seg button, .st-tog { appearance: none; min-height: 34px; border: 1.5px solid rgba(239,230,211,0.3); border-radius: 999px; padding: 6px 12px; cursor: pointer; background: rgba(255,255,255,0.07); color: var(--tx-2); font-weight: 700; font-size: 12.5px; line-height: 1.2; font-family: inherit; transition: all 0.1s; }
.st-seg button:hover, .st-tog:hover { color: #fff; border-color: rgba(239,230,211,0.65); }
.st-seg button.on, .st-tog.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); }
.st-tog { min-width: 52px; }
.st-rng { display: flex; align-items: center; gap: 8px; flex: 1; max-width: 215px; justify-content: flex-end; }
.st-rng input[type=range] { flex: 1; accent-color: var(--gold); cursor: pointer; }
.st-val { width: 46px; text-align: right; color: var(--rim); font: 700 12.5px/1 var(--key-font); font-variant-numeric: tabular-nums; }
.st-chime-row { margin-top: 16px; display: flex; justify-content: flex-end; }
.st-ft { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1.5px solid var(--rule); }
.st-tip { flex: 1; min-width: 0; font-size: 12.5px; color: var(--tx-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-acts { display: flex; align-items: center; gap: 8px; flex: none; }
.st-modal-bg { position: absolute; inset: 0; z-index: 12; background: rgba(10,8,6,0.68); border-radius: 12px; display: flex; align-items: center; justify-content: center; }
.st-modal { padding: 20px 26px 18px; text-align: center; min-width: 340px; }
.st-modal h4 { margin: 0 0 16px; font-size: 18px; }
.st-modal-acts { display: flex; gap: 10px; justify-content: center; }

/* Keybind Editor (Embedded & Standalone) */
.mc-kb-card { width: min(820px, 100%); height: min(588px, calc(100% - 8px)); display: flex; flex-direction: column; padding: 14px 20px; }
.kb-hd { display: flex; align-items: center; justify-content: space-between; padding-bottom: 10px; border-bottom: 1.5px solid var(--rule); }
.kb-hd h3 { margin: 0; font-size: 21px; }
.kb-embed { display: flex; flex-direction: column; height: 100%; }
.kb-scroll { flex: 1; min-height: 0; overflow-y: auto; padding-right: 4px; }
.kb-grp { margin-bottom: 11px; }
.kb-gh { font-size: 12px; font-weight: 800; letter-spacing: 0.14em; color: var(--gold); margin: 4px 0 6px; }
.kb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 18px; }
.kb-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1.5px solid transparent; }
.kb-row.listen { border-color: var(--gold); background: rgba(233,193,74,0.14); }
.kb-name { font-size: 13px; color: #ece9e3; }
.kb-ctrl { display: flex; align-items: center; gap: 6px; }
.kb-pad { display: inline-flex; align-items: center; justify-content: center; min-width: 34px; height: 22px; padding: 0 6px; border-radius: 999px; border: 1.5px solid rgba(239,230,211,0.28); background: rgba(0,0,0,0.32); color: var(--tx-2); font: 700 10.5px/1 var(--key-font); letter-spacing: 0.02em; }
.kb-lock { font-size: 12px; opacity: 0.78; }
.kb-cap { appearance: none; min-width: 72px; height: 34px; padding: 0 11px; border-radius: 7px; border: 2px solid var(--ink); background: #f6f2ea; color: var(--ink); box-shadow: 0 2px 0 var(--ink); font: 800 13px/1 var(--key-font); cursor: pointer; }
.kb-cap.mod { background: #fbe18d; }
.kb-cap.listen { background: var(--gold); animation: mc-kb-pulse 0.7s ease-in-out infinite alternate; }
.kb-row.locked .kb-cap { background: rgba(255,255,255,0.14); color: var(--tx-2); border-color: rgba(239,230,211,0.3); box-shadow: none; cursor: not-allowed; }
@keyframes mc-kb-pulse { from { box-shadow: 0 2px 0 var(--ink), 0 0 0 0 rgba(233,193,74,0.5); } to { box-shadow: 0 2px 0 var(--ink), 0 0 0 5px rgba(233,193,74,0.2); } }
.kb-rst { appearance: none; width: 34px; height: 34px; border-radius: 7px; border: 1.5px solid rgba(239,230,211,0.4); background: rgba(255,255,255,0.08); color: var(--rim); font-size: 15px; cursor: pointer; padding: 0; }
.kb-rst.def { opacity: 0.52; cursor: default; }
.kb-rst-sp { width: 34px; }
.kb-bar, .kb-ft { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--rule); }
.kb-toast { flex: 1; min-width: 0; font-size: 12.5px; color: #ffe199; font-weight: 700; }
.kb-toast.muted { color: var(--tx-2); font-weight: 400; }
.kb-toast.warn { color: #ff9c8e; }
.kb-all { appearance: none; flex: none; white-space: nowrap; border: 1.5px solid rgba(239,230,211,0.4); background: rgba(255,255,255,0.08); color: var(--rim); border-radius: 999px; padding: 5px 12px; font-weight: 700; font-size: 12px; line-height: 1.1; font-family: inherit; cursor: pointer; }
.kb-all:hover { border-color: var(--gold); color: #fff; }

/* 4-Step New Game Wizard & 3D Character Creator */
.mc-wiz { position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; pointer-events: none; }
.wiz-top { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 18px 28px 8px; pointer-events: none; z-index: 4; }
.wiz-exit, .wiz-steps { pointer-events: auto; }
.wiz-sp { width: 92px; }
.wiz-steps { display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 999px; }
.wiz-step { appearance: none; border: none; background: transparent; color: var(--tx-3); font-weight: 700; font-size: 13px; line-height: 1.2; font-family: inherit; padding: 4px 10px; border-radius: 999px; cursor: default; }
.wiz-step.done { color: var(--rim); cursor: pointer; }
.wiz-step.done:hover { color: #fff; background: rgba(255,255,255,0.08); }
.wiz-step.on { background: var(--gold); color: var(--ink); }
.wiz-sep { color: rgba(239,230,211,0.3); font-size: 13px; }

.wiz-center { flex: 1; display: flex; align-items: center; justify-content: center; padding: 10px 42px 32px; pointer-events: none; }
.wslot-list { width: min(760px, 100%); display: flex; flex-direction: column; gap: 11px; pointer-events: auto; }
.wslot { display: flex; align-items: center; gap: 14px; padding: 10px 14px; cursor: pointer; transition: transform 0.12s, border-color 0.12s; }
.wslot:hover { transform: translateX(4px); border-color: var(--gold); }
.wslot.on { border-color: var(--gold); }
.wslot-id { width: 68px; flex: none; font: 800 13px/1.2 var(--key-font); color: var(--gold); letter-spacing: 0.05em; }
.wslot-pic { width: 112px; height: 64px; flex: none; border-radius: 8px; background: rgba(0,0,0,0.4) center/cover no-repeat; border: 1.5px solid rgba(239,230,211,0.2); display: flex; align-items: center; justify-content: center; font-size: 11.5px; color: var(--tx-3); }
.wslot-meta { flex: 1; min-width: 0; }
.wslot-nm { font-size: 16.5px; font-weight: 800; display: flex; align-items: center; gap: 8px; }
.wslot-badge { font-size: 11px; padding: 1px 8px; border-radius: 999px; background: rgba(233,193,74,0.18); color: var(--gold); }
.wslot-sub { font-size: 12.5px; color: var(--tx-2); margin-top: 2px; }
.wslot-warn { font-size: 11.5px; color: #ffb3a8; margin-top: 2px; }
.wslot-acts { display: flex; align-items: center; gap: 8px; flex: none; }
.wslot-del { appearance: none; border: 1.5px solid rgba(239,230,211,0.3); background: rgba(255,255,255,0.06); color: var(--tx-2); border-radius: 999px; padding: 6px 11px; font-weight: 700; font-size: 12px; line-height: 1; font-family: inherit; cursor: pointer; }
.wslot-del.arm { background: #cf5c4c; color: #fff; border-color: var(--ink); }

/* Step 02 & 03: Live 3D Stage (Left 68%+) + Compact Right Panel */
.cr-wrap { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; padding: 6px 28px 22px; pointer-events: none; gap: 18px; }
.cr-stage { position: relative; flex: 1; height: 100%; pointer-events: auto; cursor: grab; display: flex; flex-direction: column; justify-content: flex-end; align-items: flex-start; padding-bottom: 6px; }
.cr-stage.dragging { cursor: grabbing; }
.cr-drag-hint { font-size: 12px; color: rgba(239,230,211,0.78); text-shadow: var(--say-shadow); margin: 0 0 8px 6px; pointer-events: none; }
.cr-dock { display: flex; flex-wrap: wrap; gap: 8px; pointer-events: auto; }
.cr-pills { display: inline-flex; gap: 4px; padding: 5px 7px; border-radius: 999px; }
.cr-pills button { appearance: none; min-height: 34px; border: none; background: transparent; color: var(--tx-2); border-radius: 999px; padding: 6px 13px; font-weight: 700; font-size: 12.5px; line-height: 1.1; font-family: inherit; cursor: pointer; }
.cr-pills button:hover { color: #fff; }
.cr-pills button.on { background: #f6f2ea; color: var(--ink); }

.cr-panel { width: 364px; flex: none; max-height: 100%; overflow-y: auto; padding: 15px 18px 14px; pointer-events: auto; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; }
.cr-sec label { display: flex; align-items: baseline; justify-content: space-between; font-size: 13px; font-weight: 700; color: #f2ede2; margin-bottom: 6px; }
.cr-sec label em { font-style: normal; font-weight: 500; font-size: 12px; color: var(--gold); }
.cr-sw { display: flex; flex-wrap: wrap; gap: 7px; }
.cr-dot, .cr-hel, .cr-vis { appearance: none; padding: 0; cursor: pointer; box-sizing: border-box; border: 2.5px solid var(--ink); box-shadow: 0 0 0 1.5px rgba(239,230,211,0.35); transition: transform 0.1s; }
.cr-dot { width: 34px; height: 34px; border-radius: 50%; }
.cr-hel { width: 34px; height: 34px; border-radius: 10px 10px 7px 7px; }
.cr-vis { width: 48px; height: 28px; border-radius: 999px; }
.cr-dot:hover, .cr-hel:hover, .cr-vis:hover { transform: scale(1.08); }
.cr-dot.on, .cr-hel.on, .cr-vis.on { box-shadow: 0 0 0 3px var(--gold); transform: scale(1.08); }
.cr-segs { display: flex; gap: 6px; }
.cr-seg { flex: 1; min-height: 34px; appearance: none; border: 2px solid rgba(239,230,211,0.32); background: rgba(255,255,255,0.06); color: var(--tx-2); border-radius: 999px; padding: 6px 10px; font-weight: 700; font-size: 12.5px; line-height: 1.1; font-family: inherit; cursor: pointer; }
.cr-seg.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); }
.cr-acts { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--rule); flex-wrap: nowrap; }
.cr-acts .mc-pill { min-height: 36px; padding: 7px 14px; font-size: 13px; flex-shrink: 0; }

/* Step 03 · Driver Profile */
.cr-name-panel { width: 356px; gap: 14px; padding: 18px 20px; }
.nm-hd { display: flex; align-items: center; justify-content: space-between; }
.nm-hd h3 { margin: 0; font-size: 21px; }
.nm-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 999px; background: rgba(255,255,255,0.07); border: 1.5px solid rgba(239,230,211,0.28); }
.nm-chip .d { width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid var(--ink); }
.nm-chip .h { position: relative; width: 18px; height: 18px; border-radius: 6px 6px 4px 4px; border: 1.5px solid var(--ink); overflow: hidden; }
.nm-chip .h i { position: absolute; left: 50%; top: 0; bottom: 0; width: 4px; margin-left: -2px; }
.nm-lbl { display: flex; justify-content: space-between; font-size: 13px; color: var(--tx-2); margin-bottom: 6px; }
.nm-lbl em { font-style: normal; font-family: var(--key-font); }
.nm-inp-row { display: flex; gap: 8px; }
.nm-inp { flex: 1; padding: 9px 12px; border-radius: 10px; border: 2.5px solid rgba(239,230,211,0.45); background: rgba(0,0,0,0.42); color: #fff; font-weight: 700; font-size: 16px; line-height: 1.2; font-family: inherit; outline: none; }
.nm-inp:focus { border-color: var(--gold); }
.nm-inp.err { border-color: #f06e5c; }
.nm-dice { appearance: none; width: 42px; border-radius: 10px; border: 2px solid var(--ink); background: #f6f2ea; font-size: 18px; cursor: pointer; box-shadow: 0 2px 0 var(--ink); }
.nm-dice:hover { background: var(--gold); }
.nm-err { min-height: 17px; margin-top: 5px; font-size: 12.5px; color: #ff9c8e; font-weight: 700; }
.nm-seed-tog { appearance: none; border: none; background: transparent; color: var(--tx-2); font-weight: 600; font-size: 12.5px; line-height: 1.2; font-family: inherit; cursor: pointer; padding: 2px 0; }
.nm-seed-tog:hover { color: var(--rim); }
.nm-seed-box { margin-top: 8px; display: flex; align-items: center; gap: 10px; }
.nm-seed-box input { width: 136px; padding: 6px 10px; border-radius: 8px; border: 2px solid rgba(239,230,211,0.35); background: rgba(0,0,0,0.38); color: #fff; font: 700 14px/1.2 var(--key-font); }
.nm-seed-box span { font-size: 12px; color: var(--tx-3); }

/* Step 04 · 3 Difficulty Cards */
.diff-wrap { width: min(860px, 100%); pointer-events: auto; display: flex; flex-direction: column; gap: 18px; }
.diff-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.diff-card { padding: 18px 20px; cursor: pointer; transition: transform 0.12s, border-color 0.12s; display: flex; flex-direction: column; gap: 12px; }
.diff-card:hover { transform: translateY(-3px); border-color: var(--gold); }
.diff-card.on { border-color: var(--gold); background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(64,50,26,0.95), rgba(34,29,22,0.92)); }
.diff-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.diff-hd h4 { margin: 0; font-size: 21px; font-weight: 800; }
.diff-rec { font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 999px; background: var(--gold); color: var(--ink); }
.diff-tag { font-size: 13px; color: var(--tx-2); line-height: 1.45; min-height: 38px; }
.diff-bars { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--rule); }
.diff-bar { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: var(--rim); }
.wiz-pips { display: inline-flex; gap: 4px; }
.wiz-pips i { display: block; width: 16px; height: 7px; border-radius: 999px; background: rgba(255,255,255,0.12); border: 1px solid rgba(239,230,211,0.22); }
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
  readonly keysPanel: MenuKeys;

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

    this.keysPanel = new MenuKeys(() => this.render(), getActiveKeybinds());

    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('mouseover', (e) => {
      if (this.page === 'settings') this.settingsPanel.handleMouseOver(e.target as HTMLElement, this.el);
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
        if (this.page === 'load') this.render();
      });
    });

    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.openNow) return;
        // 1. Keybind capture takes top priority (even over Escape)
        if (this.page === 'keys' && this.keysPanel.handleKeyDown(e, this.lang())) return;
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
            this.show('main');
            return;
          }
          if (this.mode === 'pause') this.resume();
          return;
        }

        // 3. Keyboard navigation on main Title / Pause column (ArrowUp / ArrowDown / Enter)
        if (this.page === 'main') {
          if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
            e.preventDefault();
            e.stopImmediatePropagation();
            const btns = [...this.el.querySelectorAll<HTMLElement>('.col .btn')];
            if (btns.length) {
              const dir = e.code === 'ArrowDown' ? 1 : -1;
              this.kbdIdx = this.kbdIdx < 0 ? (dir > 0 ? 0 : btns.length - 1) : (this.kbdIdx + dir + btns.length) % btns.length;
              btns.forEach((b, i) => b.classList.toggle('kbd-sel', i === this.kbdIdx));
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
    return (this.page === 'keys' && this.keysPanel.isListening) || (this.page === 'settings' && this.settingsPanel.isListeningKey);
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
    this.keysPanel.cancel();
    this.settingsPanel.keys.cancel();
    this.el.style.display = 'none';
    this.el.parentElement?.classList.remove('mc-menu-on');
    this.notifyPageChange();
  }

  show(page: MenuPage, settingsTab?: SettingsTab): void {
    if (page !== this.page) {
      this.armed = -1;
      this.kbdIdx = -1;
      this.pendingNav = null;
      if (page !== 'load') this.note = '';
      this.keysPanel.cancel();
      this.keysPanel.clearToast();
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
    const isStageClear = isWizard && (this.creator.step === 2 || this.creator.step === 3);
    this.el.classList.toggle('pause', this.mode === 'pause' && !isWizard);
    this.el.classList.toggle('full', isWizard);
    this.el.classList.toggle('stage-clear', isStageClear);

    if (isWizard) {
      this.el.innerHTML = `<div class="page">${this.creator.renderHtml()}</div>`;
      this.creator.bindStage(this.el);
      return;
    }

    const bot = this.page === 'main' && this.mode === 'title' ? this.bottomBar() : '';
    this.el.innerHTML = this.column() + `<div class="page">${this.pageHtml()}</div>` + bot;
  }

  private resume(): void {
    this.close();
    this.host.resume();
  }

  private column(): string {
    const h = this.host;
    const lang = this.lang();
    const d = dict(lang);
    const sel = (p: MenuPage): string => (this.page === p ? ' sel' : '');
    const allSlots = h.slots?.() ?? [];
    const usedCount = allSlots.filter((c) => c.has).length;

    const isMain = this.page === 'main';
    const cont = h.canResume()
      ? `<div class="btn mc-frame${isMain ? ' main' : ''}" data-act="resume"><span class="b-tx">${esc(this.mode === 'pause' ? d.resume : d.continueGame)}${this.mode === 'title' ? `<small>${esc(h.resumeLine())}</small>` : ''}</span></div>`
      : '';

    const primaryStack =
      this.mode === 'pause' && h.toTitle
        ? `<div class="btn mc-frame" data-act="title"><span class="b-tx">${esc(d.saveToTitle)}</span></div>`
        : `<div class="btn mc-frame${!h.canResume() && isMain ? ' main' : ''}${sel('new')}" data-act="new"><span class="b-tx">${esc(d.newGame)}</span></div>` +
          (h.slots
            ? `<div class="btn mc-frame${sel('load')}" data-act="load"><span class="b-tx">${esc(d.loadGame)}</span><span class="b-cnt">${usedCount}/${SLOTS}</span></div>`
            : '');

    return (
      `<div class="col">` +
      `<div class="logo">${esc(this.mode === 'pause' ? d.paused : d.title)}<i></i></div>` +
      `<div class="tag">${esc(this.mode === 'pause' ? h.resumeLine() : d.tagline)}</div>` +
      cont +
      primaryStack +
      `<div class="btn mc-frame${sel('settings')}" data-act="settings"><span class="b-tx">${esc(d.settings)}</span></div>` +
      `<div class="btn mc-frame${sel('keys')}" data-act="keys"><span class="b-tx">${esc(d.keybinds)}</span></div>` +
      (this.mode === 'title' ? `<div class="btn mc-frame small${sel('credits')}" data-act="credits"><span class="b-tx">${esc(d.credits)}</span></div>` : '') +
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
    return `<div class="out">${esc(d.stuckPrompt)}</div><div class="btn mc-frame small" data-act="unstick"><span class="b-tx">${esc(d.unstickCar)}</span></div>`;
  }

  private pageHtml(): string {
    const lang = this.lang();
    const d = dict(lang);

    if (this.page === 'settings') return this.settingsPanel.renderHtml();
    if (this.page === 'keys') return this.keysPanel.renderHtml(lang, true);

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
        `<div class="card mc-frame">` +
        `<h3>${esc(d.loadGame)}</h3>` +
        `<div class="games">${rows}</div>` +
        `<div class="card-ft"><span class="note">${esc(this.note)}</span><button type="button" class="mc-pill" data-act="main">${esc(d.back)}</button></div>` +
        `</div>`
      );
    }

    if (this.page === 'credits') {
      return (
        `<div class="credits mc-frame"><h3>${esc(d.credits)}</h3>` +
        `<h5>${esc(d.title)} · The Long Way</h5><p>${lang === 'en' ? 'One driver, one bare chassis, one endless road ahead.' : '一个人，一副车架，一条一直往前的路。'}</p>` +
        `<h5>${lang === 'en' ? 'Third-Party & Acknowledgements' : '致谢与第三方许可'}</h5>` +
        `<p>Painted Valley (Patch, MIT) · Quaternius Universal Animation Library 1 & 2 (CC0 1.0)</p>` +
        `<p>Engine Simulator (Ange Yaghi, MIT) · three.js (MIT)</p>` +
        `<p>THIRD-PARTY-NOTICES.md · public/audio/LICENSES.md</p>` +
        `<div class="card-ft"><span></span><button type="button" class="mc-pill" data-act="main">${esc(d.back)}</button></div></div>`
      );
    }

    return '';
  }

  private onClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;

    // 1. Settings panel actions
    if (this.page === 'settings' && this.settingsPanel.handleClick(target)) return;

    // 2. Standalone Keybinds actions
    if (this.page === 'keys' && this.keysPanel.handleClick(target, this.lang())) return;

    // 3. New Game Wizard actions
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
        this.host.setSettings({ ...cur, lang: cur.lang === 'zh' ? 'en' : 'zh' });
      } else if (quick.dataset.quick === 'mute') {
        const willMute = !(cur.muted || cur.volume <= 0.001);
        this.host.setSettings({ ...cur, muted: willMute, volume: !willMute && cur.volume <= 0.001 ? 0.85 : cur.volume });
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
    } else if (act === 'new' || act === 'settings' || act === 'keys' || act === 'main' || act === 'load' || act === 'credits') {
      if (act !== 'settings' && guardDirtySettings(() => this.show(act))) return;
      this.show(act);
    } else if (act === 'begin') {
      this.creator.submit();
    } else if (act === 'title') {
      if (guardDirtySettings(() => this.host.toTitle?.())) return;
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
      this.host.loadSlot?.(Number(t.dataset.load));
    } else if (t.dataset.exp !== undefined) {
      const i = Number(t.dataset.exp);
      this.host.exportSlot?.(i);
      this.note = dict(this.lang()).slotExported(i);
      this.render();
    } else if (t.dataset.imp !== undefined) {
      this.into = Number(t.dataset.imp);
      this.file.click();
    } else if (t.dataset.del !== undefined) {
      const i = Number(t.dataset.del);
      if (this.armed === i) {
        this.host.deleteSlot?.(i);
        this.armed = -1;
        this.note = dict(this.lang()).slotCleared(i);
      } else {
        this.armed = i;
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
