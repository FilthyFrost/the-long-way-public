/**
 * Minimalist Arctic Drive-inspired 3D Character Equipment Screen (TAB).
 *
 * Renders 6 floating frosted square equipment slots flanking the live 3D heroine over a darkened
 * live-world GPU backdrop (`EquipStudio`):
 *  - Left column (top -> bottom): hat, gloves, shoes
 *  - Right 2x2 staggered: jacket + pack (middle row), pants (bottom inner)
 *  - Top bar: borderless text tabs (hidden when <= 1 tab) + subtle top-right close button
 *  - Bottom strip: frameless single centered row of unlocked slots (62x62 px)
 *
 * Interactions:
 *  - LMB drag on stage: silent 360-deg orbit + pitch; wheel: smooth zoom
 *  - LMB click equipped slot: unequip straight into a free hand/hotbar slot
 *  - RMB click equipped slot: strip straight to ground (even when hands are full)
 *  - LMB click wearable/pack in bottom strip: instant equip/swap
 *  - RMB click item in bottom strip: drop to ground
 *  - Drag & drop between bottom strip and equipment slots / 3D character
 */
import { countOf, itemDef, type ItemInstance, type WearSlot } from '../../core/modcar/items';
import { partDef } from '../../core/modcar/parts';
import { toolName } from '../../core/modcar/tools';
import type { VitalsRules } from '../../core/modcar/vitals';
import { BATTERY, chargeLeft, ND_BATTERY } from '../../core/v3/nd/battery';
import { TONE_COLOUR } from './cards';
import { getActiveKeybinds } from '../keybinds';
import type { EquipStudio } from './equipStudio';
import { itemLabel } from './itemInfo';
import { HEADLAMP_RELOAD_BELOW, type Held } from './player';
import { playUiSfx } from './uiAudio';

export type EquipSlotId = WearSlot | 'pack' | 'lamp';

export interface EquipTabInfo {
  readonly id: 'equip' | 'cargo' | 'car';
  readonly label: string;
  readonly active: boolean;
}

export interface EquipSnapshot {
  readonly tabs: readonly EquipTabInfo[];
  readonly herReady: boolean;
  readonly worn: Partial<Record<WearSlot, ItemInstance>>;
  readonly pack: ItemInstance | null;
  readonly lamp: ItemInstance | null;
  readonly lampOn: boolean;
  readonly slots: readonly Held[];
  readonly selSlot: number;
  readonly bodyTempC: number;
  readonly outC: number;
  readonly effC: number;
  readonly sunLoadC: number;
  readonly windChillC: number;
  readonly inAcCab: boolean;
  readonly sheltered: boolean;
  readonly wet: boolean;
  readonly warmth: number;
  readonly baseWarmth: number;
  readonly coldLine: number;
  readonly hotLine: number;
  readonly feel: '' | 'cold' | 'hot';
  readonly vitalsRate: VitalsRules;
  readonly buffWarmth: number;
  readonly buffHeatBonus: number;
  readonly iconOf: (h: NonNullable<Held>) => string | null;
}

export interface EquipUiHost {
  readonly root: HTMLElement;
  readonly studio: EquipStudio;
  snapshot(): EquipSnapshot;
  selectTab(id: 'equip' | 'cargo' | 'car'): void;
  unequipToHand(slot: EquipSlotId): { ok: boolean; reason?: 'hands_full' | 'pack_occupied' };
  unequipToGround(slot: EquipSlotId): { ok: boolean; reason?: 'pack_occupied' };
  equipSlot(index: number): { ok: boolean; kind?: 'clothes' | 'pack' | 'lamp' | 'reload_lamp'; reason?: 'pack_occupied' | 'lamp_full' };
  dropSlot(index: number): boolean;
  close(): void;
  say(text: string, seconds?: number): void;
}

/** Standalone minimal top Tab strip shown above CargoList / CarPage so players can switch seamlessly. */
const TABBAR_CSS = `
.mc-tabbar { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); z-index: 7; display: none; align-items: center; gap: 4px; padding: 6px 14px; border-radius: 6px; background: rgba(16, 20, 26, 0.56); border: 1px solid rgba(255, 255, 255, 0.14); pointer-events: auto; user-select: none; }
.mc-tabbar.open { display: flex; }
.mc-tabbar button { appearance: none; border: none; border-bottom: 1.5px solid transparent; background: transparent; color: rgba(235, 240, 248, 0.56); font: 600 14px/1.2 "PingFang SC","Microsoft YaHei",sans-serif; letter-spacing: 0.08em; padding: 4px 10px 5px; cursor: pointer; transition: color 0.12s, border-color 0.12s; }
.mc-tabbar button:hover { color: rgba(255, 255, 255, 0.92); }
.mc-tabbar button.on { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.92); }
.mc-tabbar .tb-dot { color: rgba(255, 255, 255, 0.28); font-size: 13px; pointer-events: none; }
.mc-tabbar .tb-x { border-bottom: none; padding: 3px 6px 4px; margin-left: 6px; font-size: 16px; color: rgba(255, 255, 255, 0.52); }
.mc-tabbar .tb-x:hover { color: #ff8c7e; }
`;

const EQUIP_CSS = `
${TABBAR_CSS}
.mc-equip { position: absolute; inset: 0; z-index: 6; display: none; flex-direction: column; padding: 18px 24px 16px; box-sizing: border-box; pointer-events: none; color: #fff; user-select: none; }
.mc-equip.open { display: flex; }

/* Full-bleed invisible 3D stage behind floating slots for silent 360-deg orbit & wheel zoom */
.mc-eq-stage { position: absolute; inset: 0; z-index: 1; pointer-events: auto; cursor: grab; }
.mc-eq-stage.dragging { cursor: grabbing; }
.mc-eq-stage.drop-ok::after { content: "松开穿戴"; position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%); padding: 8px 18px; background: rgba(18, 28, 22, 0.72); border: 1px solid rgba(130, 240, 154, 0.85); color: #d4ffe0; font: 600 13.5px/1 "PingFang SC","Microsoft YaHei",sans-serif; letter-spacing: 0.08em; pointer-events: none; }
.mc-eq-noher { position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%); padding: 8px 16px; background: rgba(20, 24, 30, 0.62); border: 1px solid rgba(255, 255, 255, 0.16); color: rgba(235, 240, 248, 0.72); font-size: 13px; letter-spacing: 0.06em; pointer-events: none; z-index: 2; }

/* Minimal borderless top tabs + subtle top-right close button */
.mc-eq-top { position: relative; z-index: 3; flex: none; display: flex; align-items: center; justify-content: center; min-height: 30px; pointer-events: none; }
.mc-eq-tabs { display: flex; align-items: center; gap: 6px; pointer-events: auto; }
.mc-eq-tabs button { appearance: none; border: none; border-bottom: 1.5px solid transparent; background: transparent; color: rgba(235, 240, 248, 0.52); font: 600 14.5px/1.2 "PingFang SC","Microsoft YaHei",sans-serif; letter-spacing: 0.1em; padding: 4px 10px 6px; cursor: pointer; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.65); transition: color 0.14s, border-color 0.14s; }
.mc-eq-tabs button:hover { color: rgba(255, 255, 255, 0.92); }
.mc-eq-tabs button.on { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.92); }
.mc-eq-dot { color: rgba(255, 255, 255, 0.28); font-size: 13px; pointer-events: none; }
.mc-eq-close { position: absolute; right: 0; top: 50%; transform: translateY(-50%); appearance: none; border: none; background: transparent; color: rgba(255, 255, 255, 0.48); width: 32px; height: 32px; font: 400 22px/1 "Segoe UI","PingFang SC",sans-serif; cursor: pointer; pointer-events: auto; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.65); transition: color 0.14s, transform 0.14s; }
.mc-eq-close:hover { color: #fff; transform: translateY(-50%) scale(1.1); }

/* Centered floating 6-slot matrix flanking the 3D heroine (symmetric tracks keep heroine dead-center) */
.mc-eq-grid { position: relative; z-index: 2; flex: 1; min-height: 0; display: grid; grid-template-columns: 208px clamp(210px, 22vw, 330px) 208px; align-items: center; justify-content: center; pointer-events: none; }
.mc-eq-left { display: grid; grid-template-columns: 96px; grid-template-rows: 96px 96px 96px; justify-content: end; row-gap: clamp(24px, 4.8vh, 48px); pointer-events: none; }
.mc-eq-right { display: grid; grid-template-columns: 96px 96px; grid-template-rows: 96px 96px 96px; gap: clamp(24px, 4.8vh, 48px) 16px; pointer-events: none; }

/* 96x96 frosted glass equipment square with 4 crisp white L-shaped corner brackets */
.mc-eq-sq { position: relative; width: 96px; height: 96px; box-sizing: border-box; pointer-events: auto; display: flex; align-items: center; justify-content: center; cursor: pointer; background: radial-gradient(circle at 50% 50%, rgba(24, 28, 34, 0.28) 44%, rgba(210, 224, 240, 0.11) 100%), rgba(24, 28, 34, 0.38); box-shadow: inset 0 0 18px rgba(218, 232, 248, 0.09), inset 0 0 0 1px rgba(255, 255, 255, 0.14); transition: background 0.14s, box-shadow 0.14s, transform 0.12s; }
.mc-eq-sq::before { content: ""; position: absolute; inset: -1px; pointer-events: none; --b: rgba(255, 255, 255, 0.84); --l: 14px; --t: 1.5px; background: linear-gradient(var(--b), var(--b)) 0 0 / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 0 0 / var(--t) var(--l) no-repeat, linear-gradient(var(--b), var(--b)) 100% 0 / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 100% 0 / var(--t) var(--l) no-repeat, linear-gradient(var(--b), var(--b)) 0 100% / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 0 100% / var(--t) var(--l) no-repeat, linear-gradient(var(--b), var(--b)) 100% 100% / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 100% 100% / var(--t) var(--l) no-repeat; transition: opacity 0.14s; }
.mc-eq-sq.empty { cursor: default; }
.mc-eq-sq.empty::before { --b: rgba(255, 255, 255, 0.62); }
.mc-eq-sq:hover { background: radial-gradient(circle at 50% 50%, rgba(36, 44, 54, 0.38) 42%, rgba(225, 238, 252, 0.16) 100%), rgba(32, 38, 46, 0.46); box-shadow: inset 0 0 22px rgba(235, 244, 255, 0.15), inset 0 0 0 1px rgba(255, 255, 255, 0.26); transform: translateY(-1px); }
.mc-eq-sq:hover::before { --b: #ffffff; }
.mc-eq-sq.drop-ok { background: rgba(30, 56, 40, 0.48) !important; box-shadow: inset 0 0 20px rgba(130, 240, 154, 0.28), 0 0 16px rgba(110, 240, 145, 0.38) !important; transform: scale(1.03); }
.mc-eq-sq.drop-ok::before { --b: #82f09a; }
.mc-eq-sq.pop { animation: mc-eq-pop 0.26s cubic-bezier(0.2, 1.45, 0.4, 1); }
@keyframes mc-eq-pop { 0% { transform: scale(0.94); } 55% { transform: scale(1.045); } 100% { transform: scale(1); } }
.mc-eq-sq img { width: 74%; height: 74%; object-fit: contain; display: block; pointer-events: none; filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.48)); }
.mc-eq-sq .sfill { position: absolute; left: 8px; right: 8px; bottom: 6px; height: 4px; background: rgba(0, 0, 0, 0.65); overflow: hidden; pointer-events: none; }
.mc-eq-sq .sfill i { display: block; height: 100%; }
.mc-eq-sq .sbadge { position: absolute; right: 5px; top: 5px; padding: 1px 5px; font: 700 10px/1.2 "PingFang SC","Microsoft YaHei",sans-serif; border-radius: 3px; pointer-events: none; letter-spacing: 0.04em; }
.mc-eq-sq .sbadge.on { background: rgba(255, 224, 128, 0.9); color: #191612; }
.mc-eq-sq .sbadge.low { background: rgba(242, 168, 66, 0.88); color: #191612; }
.mc-eq-sq .sbadge.bad { background: rgba(232, 86, 72, 0.92); color: #fff; }
.mc-eq-lbl { font: 500 13.5px/1 "PingFang SC","Microsoft YaHei",sans-serif; letter-spacing: 0.1em; color: rgba(235, 240, 248, 0.44); pointer-events: none; }
.mc-eq-fallback { font: 600 12.5px/1.25 "PingFang SC","Microsoft YaHei",sans-serif; color: rgba(244, 246, 250, 0.88); text-align: center; padding: 0 8px; pointer-events: none; }

/* Pure-CSS 1-line hover caption floating cleanly below equipped slots (zero DOM rebuild on hover) */
.mc-eq-cap { position: absolute; left: 50%; top: calc(100% + 7px); transform: translateX(-50%); padding: 3px 9px; background: rgba(14, 18, 24, 0.78); border: 1px solid rgba(255, 255, 255, 0.14); color: rgba(245, 248, 252, 0.92); font: 500 11.5px/1.25 "PingFang SC","Microsoft YaHei",sans-serif; letter-spacing: 0.04em; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity 0.12s; z-index: 4; }
.mc-eq-sq:hover .mc-eq-cap { opacity: 1; }

/* Frameless, titleless bottom quick-slot strip (only unlocked slots, 62x62 px) */
.mc-eq-dock { position: relative; z-index: 2; flex: none; display: flex; justify-content: center; pointer-events: none; padding-top: 6px; }
.mc-eq-dock-row { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 4px 10px; pointer-events: auto; transition: background 0.14s; }
.mc-eq-dock-row.drop-ok { background: rgba(130, 240, 154, 0.12); box-shadow: inset 0 0 0 1px rgba(130, 240, 154, 0.45); }
.mc-eq-sep { width: 1px; height: 28px; background: rgba(255, 255, 255, 0.16); margin: 0 2px; pointer-events: none; }
.mc-eq-pslot { position: relative; width: 62px; height: 62px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; cursor: pointer; background: radial-gradient(circle at 50% 50%, rgba(24, 28, 34, 0.28) 44%, rgba(210, 224, 240, 0.09) 100%), rgba(24, 28, 34, 0.36); border: 1px solid rgba(255, 255, 255, 0.15); box-shadow: inset 0 0 12px rgba(218, 232, 248, 0.06); transition: background 0.12s, border-color 0.12s, transform 0.1s; }
.mc-eq-pslot::before { content: ""; position: absolute; inset: -1px; pointer-events: none; --b: rgba(255, 255, 255, 0.52); --l: 8px; --t: 1px; background: linear-gradient(var(--b), var(--b)) 0 0 / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 0 0 / var(--t) var(--l) no-repeat, linear-gradient(var(--b), var(--b)) 100% 0 / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 100% 0 / var(--t) var(--l) no-repeat, linear-gradient(var(--b), var(--b)) 0 100% / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 0 100% / var(--t) var(--l) no-repeat, linear-gradient(var(--b), var(--b)) 100% 100% / var(--l) var(--t) no-repeat, linear-gradient(var(--b), var(--b)) 100% 100% / var(--t) var(--l) no-repeat; }
.mc-eq-pslot.empty { cursor: default; opacity: 0.72; }
.mc-eq-pslot.wearable { border-bottom: 2px solid rgba(142, 232, 166, 0.78); }
.mc-eq-pslot.packable { border-bottom: 2px solid rgba(242, 206, 118, 0.84); }
.mc-eq-pslot.lampable { border-bottom: 2px solid rgba(132, 214, 255, 0.86); }
.mc-eq-pslot:not(.empty):hover { background: rgba(36, 44, 54, 0.5); border-color: rgba(255, 255, 255, 0.36); transform: translateY(-1px); }
.mc-eq-pslot:not(.empty):hover::before { --b: #ffffff; }
.mc-eq-pslot.warn { border-color: #ff6b5a !important; box-shadow: inset 0 0 12px rgba(255, 95, 78, 0.32), 0 0 12px rgba(255, 95, 78, 0.55) !important; animation: mc-eq-shake 0.36s ease-in-out 2; }
@keyframes mc-eq-shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
.mc-eq-pslot img { width: 44px; height: 44px; object-fit: contain; display: block; pointer-events: none; filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.45)); }
.mc-eq-pslot .pw { font-size: 10px; line-height: 1.2; text-align: center; padding: 0 4px; color: rgba(244, 246, 250, 0.86); max-height: 28px; overflow: hidden; pointer-events: none; }
.mc-eq-pslot .pn { position: absolute; left: 4px; top: 3px; font: 600 10px/1 var(--key-font); color: rgba(255, 255, 255, 0.34); pointer-events: none; }
.mc-eq-pslot .pc { position: absolute; right: 4px; bottom: 3px; font: 700 11px/1 var(--key-font); color: #fff; text-shadow: 0 1px 2px #000; pointer-events: none; }
.mc-eq-pslot .pfill { position: absolute; left: 5px; right: 5px; bottom: 3px; height: 3px; background: rgba(0, 0, 0, 0.62); overflow: hidden; pointer-events: none; }
.mc-eq-pslot .pfill i { display: block; height: 100%; }
.mc-eq-pcap { position: absolute; left: 50%; bottom: calc(100% + 7px); transform: translateX(-50%); padding: 3px 8px; background: rgba(14, 18, 24, 0.8); border: 1px solid rgba(255, 255, 255, 0.14); color: rgba(245, 248, 252, 0.92); font: 500 11px/1.25 "PingFang SC","Microsoft YaHei",sans-serif; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity 0.12s; z-index: 4; }
.mc-eq-pslot:hover .mc-eq-pcap { opacity: 1; }
`;

interface SlotMeta {
  readonly id: EquipSlotId;
  readonly label: string;
  readonly gridPos?: string;
}

const LEFT_SLOTS: readonly SlotMeta[] = [
  { id: 'hat', label: '帽子' },
  { id: 'gloves', label: '手套' },
  { id: 'shoes', label: '鞋子' },
];

const RIGHT_SLOTS: readonly SlotMeta[] = [
  { id: 'lamp', label: '头灯', gridPos: 'grid-row:1;grid-column:1' },
  { id: 'jacket', label: '上装', gridPos: 'grid-row:2;grid-column:1' },
  { id: 'pack', label: '背包', gridPos: 'grid-row:2;grid-column:2' },
  { id: 'pants', label: '裤子', gridPos: 'grid-row:3;grid-column:1' },
];

const ALL_SLOTS: readonly SlotMeta[] = [...LEFT_SLOTS, ...RIGHT_SLOTS];

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function heldDisplayName(h: NonNullable<Held>): string {
  return h.kind === 'item' ? itemLabel(h.item) : h.kind === 'part' ? partDef(h.inst.part).name.zh : toolName(h.tool);
}

/** Shared minimal top Tab bar mounted when CargoList (vehicle mode) or CarPage is open. */
export class UnifiedTabBar {
  readonly el: HTMLDivElement;
  private lastKey = '';
  private onSelect: ((id: 'equip' | 'cargo' | 'car') => void) | null = null;
  private onClose: (() => void) | null = null;

  constructor(root: HTMLElement) {
    if (!document.getElementById('mc-equip-css')) {
      const st = document.createElement('style');
      st.id = 'mc-equip-css';
      st.textContent = EQUIP_CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement('div');
    this.el.className = 'mc-tabbar';
    this.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest('button') as HTMLButtonElement | null;
      if (!btn) return;
      e.stopPropagation();
      if (btn.dataset.close) this.onClose?.();
      else if (btn.dataset.tab) this.onSelect?.(btn.dataset.tab as 'equip' | 'cargo' | 'car');
    });
    root.appendChild(this.el);
  }

  show(tabs: readonly EquipTabInfo[] | null, onSelect: (id: 'equip' | 'cargo' | 'car') => void, onClose: () => void): void {
    this.onSelect = onSelect;
    this.onClose = onClose;
    if (!tabs || tabs.length === 0) {
      if (this.lastKey !== '') {
        this.lastKey = '';
        this.el.classList.remove('open');
      }
      return;
    }
    const kb = getActiveKeybinds();
    const key = tabs.map((t) => `${t.id}:${t.label}:${t.active ? 1 : 0}`).join('|') + `|r${kb.revision}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.el.classList.add('open');
    const tabLbl = esc(kb.labelOf('inventoryTab'));
    this.el.innerHTML =
      tabs
        .map((t) => `<button type="button" class="${t.active ? 'on' : ''}" data-tab="${t.id}">${esc(t.label)}</button>`)
        .join('<span class="tb-dot">·</span>') +
      `<button type="button" class="tb-x" data-close="1" title="关闭 (${tabLbl})">×</button>`;
  }

  dispose(): void {
    this.el.remove();
  }
}

export class EquipUi {
  readonly el: HTMLDivElement;
  open = false;
  private lastKey = '';
  private popSlot: EquipSlotId | null = null;
  private popUntil = 0;
  private warnPackUntil = 0;
  private dragging: { id: number; x: number; y: number } | null = null;
  private dragPayload: { from: 'pocket'; index: number } | { from: 'equip'; slot: EquipSlotId } | null = null;

  // Persistent containers so stage orbit pointer capture is never interrupted by DOM updates
  private readonly stageEl: HTMLDivElement;
  private readonly noHerBadge: HTMLDivElement;
  private readonly topEl: HTMLDivElement;
  private readonly leftCol: HTMLDivElement;
  private readonly rightCol: HTMLDivElement;
  private readonly dockRow: HTMLDivElement;

  constructor(private readonly host: EquipUiHost) {
    if (!document.getElementById('mc-equip-css')) {
      const st = document.createElement('style');
      st.id = 'mc-equip-css';
      st.textContent = EQUIP_CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement('div');
    this.el.className = 'mc-equip';
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'mc-eq-stage';

    this.noHerBadge = document.createElement('div');
    this.noHerBadge.className = 'mc-eq-noher';
    this.noHerBadge.textContent = '3D 角色加载中…';
    this.noHerBadge.style.display = 'none';

    this.topEl = document.createElement('div');
    this.topEl.className = 'mc-eq-top';

    const grid = document.createElement('div');
    grid.className = 'mc-eq-grid';

    this.leftCol = document.createElement('div');
    this.leftCol.className = 'mc-eq-left';

    const centerGap = document.createElement('div');

    this.rightCol = document.createElement('div');
    this.rightCol.className = 'mc-eq-right';

    grid.append(this.leftCol, centerGap, this.rightCol);

    const dock = document.createElement('div');
    dock.className = 'mc-eq-dock';
    this.dockRow = document.createElement('div');
    this.dockRow.className = 'mc-eq-dock-row';
    dock.appendChild(this.dockRow);

    this.el.append(this.stageEl, this.noHerBadge, this.topEl, grid, dock);
    host.root.appendChild(this.el);

    this.bindStageEvents();
    this.bindDelegatedEvents();
  }

  private bindStageEvents(): void {
    const st = this.stageEl;
    st.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('[data-eqslot],[data-pslot],[data-tab],[data-close],button')) return;
      if (e.button === 2) {
        this.host.close();
        return;
      }
      if (e.button !== 0) return;
      this.dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
      st.classList.add('dragging');
      st.setPointerCapture(e.pointerId);
    });
    st.addEventListener('pointermove', (e) => {
      if (!this.dragging || e.pointerId !== this.dragging.id) return;
      const dx = e.clientX - this.dragging.x;
      const dy = e.clientY - this.dragging.y;
      this.dragging.x = e.clientX;
      this.dragging.y = e.clientY;
      this.host.studio.drag(dx, dy);
    });
    const endDrag = (e: PointerEvent): void => {
      if (!this.dragging || e.pointerId !== this.dragging.id) return;
      this.dragging = null;
      st.classList.remove('dragging');
    };
    st.addEventListener('pointerup', endDrag);
    st.addEventListener('pointercancel', endDrag);
    // Wheel anywhere in equip screen zooms smoothly
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.host.studio.zoom(e.deltaY);
      },
      { passive: false },
    );
    // Drag-and-drop onto the 3D character equips wearable/pack from bottom strip
    st.addEventListener('dragover', (e) => {
      if (this.dragPayload?.from === 'pocket') {
        e.preventDefault();
        st.classList.add('drop-ok');
      }
    });
    st.addEventListener('dragleave', () => st.classList.remove('drop-ok'));
    st.addEventListener('drop', (e) => {
      st.classList.remove('drop-ok');
      if (this.dragPayload?.from === 'pocket') {
        e.preventDefault();
        const idx = this.dragPayload.index;
        this.dragPayload = null;
        this.tryEquip(idx);
      }
    });
  }

  private bindDelegatedEvents(): void {
    this.el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tabBtn = target.closest('[data-tab]') as HTMLElement | null;
      if (tabBtn) {
        e.stopPropagation();
        playUiSfx('ui_tab');
        this.host.selectTab(tabBtn.dataset.tab as 'equip' | 'cargo' | 'car');
        return;
      }
      if (target.closest('[data-close]')) {
        e.stopPropagation();
        playUiSfx('ui_close');
        this.host.close();
        return;
      }
      const eqCard = target.closest('[data-eqslot]') as HTMLElement | null;
      if (eqCard) {
        e.stopPropagation();
        if (!eqCard.classList.contains('empty')) {
          this.tryUnequip(eqCard.dataset.eqslot as EquipSlotId, false);
        }
        return;
      }
      const pSlot = target.closest('[data-pslot]') as HTMLElement | null;
      if (pSlot) {
        e.stopPropagation();
        if (pSlot.classList.contains('wearable') || pSlot.classList.contains('packable') || pSlot.classList.contains('lampable')) {
          this.tryEquip(Number(pSlot.dataset.pslot));
        }
      }
    });

    this.el.addEventListener('mousedown', (e) => {
      if (e.button !== 2) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const eqCard = target.closest('[data-eqslot]') as HTMLElement | null;
      if (eqCard) {
        e.preventDefault();
        e.stopPropagation();
        if (!eqCard.classList.contains('empty')) {
          this.tryUnequip(eqCard.dataset.eqslot as EquipSlotId, true);
        }
        return;
      }
      const pSlot = target.closest('[data-pslot]') as HTMLElement | null;
      if (pSlot) {
        e.preventDefault();
        e.stopPropagation();
        if (!pSlot.classList.contains('empty') && this.host.dropSlot(Number(pSlot.dataset.pslot))) {
          this.lastKey = '';
        }
      }
    });

    // Drag & drop between bottom strip and equipment squares
    this.el.addEventListener('dragstart', (e) => {
      const target = e.target as HTMLElement | null;
      const pSlot = target?.closest('[data-pslot]') as HTMLElement | null;
      if (pSlot && !pSlot.classList.contains('empty')) {
        this.dragPayload = { from: 'pocket', index: Number(pSlot.dataset.pslot) };
        e.dataTransfer?.setData('text/plain', `p:${pSlot.dataset.pslot}`);
        return;
      }
      const eqCard = target?.closest('[data-eqslot]') as HTMLElement | null;
      if (eqCard && !eqCard.classList.contains('empty')) {
        this.dragPayload = { from: 'equip', slot: eqCard.dataset.eqslot as EquipSlotId };
        e.dataTransfer?.setData('text/plain', `e:${eqCard.dataset.eqslot}`);
      }
    });
    this.el.addEventListener('dragend', () => {
      this.dragPayload = null;
      this.el.querySelectorAll('.drop-ok').forEach((n) => n.classList.remove('drop-ok'));
    });
    this.el.addEventListener('dragover', (e) => {
      if (!this.dragPayload) return;
      const target = e.target as HTMLElement | null;
      if (this.dragPayload.from === 'pocket') {
        const eq = target?.closest('[data-eqslot]') as HTMLElement | null;
        if (eq) {
          e.preventDefault();
          eq.classList.add('drop-ok');
        }
      } else if (this.dragPayload.from === 'equip' && target?.closest('.mc-eq-dock-row')) {
        e.preventDefault();
        this.dockRow.classList.add('drop-ok');
      }
    });
    this.el.addEventListener('dragleave', (e) => {
      const target = e.target as HTMLElement | null;
      const eq = target?.closest('[data-eqslot]');
      if (eq) eq.classList.remove('drop-ok');
      if (target?.closest('.mc-eq-dock-row') && !(e.relatedTarget as HTMLElement | null)?.closest('.mc-eq-dock-row')) {
        this.dockRow.classList.remove('drop-ok');
      }
    });
    this.el.addEventListener('drop', (e) => {
      const payload = this.dragPayload;
      this.dragPayload = null;
      this.el.querySelectorAll('.drop-ok').forEach((n) => n.classList.remove('drop-ok'));
      if (!payload) return;
      const target = e.target as HTMLElement | null;
      if (payload.from === 'pocket' && target?.closest('[data-eqslot]')) {
        e.preventDefault();
        this.tryEquip(payload.index);
      } else if (payload.from === 'equip' && target?.closest('.mc-eq-dock-row')) {
        e.preventDefault();
        this.tryUnequip(payload.slot, false);
      }
    });
  }

  private triggerPop(slot: EquipSlotId): void {
    this.popSlot = slot;
    this.popUntil = performance.now() + 300;
    this.lastKey = '';
  }

  private triggerPackWarn(): void {
    this.warnPackUntil = performance.now() + 900;
    this.lastKey = '';
  }

  private tryEquip(index: number): void {
    const snap = this.host.snapshot();
    const h = snap.slots[index];
    const targetSlot: EquipSlotId | null =
      h?.kind === 'item'
        ? h.item.item === ND_BATTERY && snap.lamp
          ? 'lamp'
          : (itemDef(h.item.item).wear?.slot ?? (itemDef(h.item.item).pack ? 'pack' : itemDef(h.item.item).lamp ? 'lamp' : null))
        : null;
    const res = this.host.equipSlot(index);
    if (res.ok) {
      playUiSfx('ui_confirm');
      if (targetSlot) this.triggerPop(targetSlot);
      if (res.kind === 'pack') this.host.studio.peekBack();
      if (res.kind === 'reload_lamp') this.host.say('头灯已换上新电池（100%）', 2.0);
      this.lastKey = '';
    } else if (res.reason === 'pack_occupied') {
      playUiSfx('ui_error');
      this.triggerPackWarn();
      this.host.say('先把多余背包格里的东西移出或右键丢弃，再更换小背包。', 2.6);
    } else if (res.reason === 'lamp_full') {
      playUiSfx('ui_error');
      this.host.say('头灯电量已满。', 1.8);
    }
  }

  private tryUnequip(slot: EquipSlotId, toGround: boolean): void {
    const res = toGround ? this.host.unequipToGround(slot) : this.host.unequipToHand(slot);
    if (res.ok) {
      playUiSfx('ui_click');
      this.triggerPop(slot);
      this.lastKey = '';
    } else if (res.reason === 'pack_occupied') {
      playUiSfx('ui_error');
      this.triggerPackWarn();
      this.host.say('背包格里还有物品！可右键点击底部背包格丢到地上清空后再卸下。', 2.8);
    } else if (res.reason === 'hands_full') {
      playUiSfx('ui_error');
      this.host.say('手上和快捷栏已满！可右键点击该装备槽直接脱到地上。', 2.6);
    }
  }

  setOpen(on: boolean): void {
    if (this.open === on) return;
    this.open = on;
    this.el.classList.toggle('open', on);
    if (on) {
      this.dragging = null;
      this.dragPayload = null;
      this.stageEl.classList.remove('dragging', 'drop-ok');
      this.dockRow.classList.remove('drop-ok');
      this.lastKey = '';
    }
  }

  /** Render DOM strictly when equipment/slot/tab signature changes (zero per-frame reflow). */
  render(snap: EquipSnapshot): void {
    if (!this.open) return;
    const now = performance.now();
    const popActive = this.popSlot && now < this.popUntil ? this.popSlot : null;
    const packWarn = now < this.warnPackUntil;
    this.noHerBadge.style.display = snap.herReady ? 'none' : '';

    const wornKey = ALL_SLOTS.map((m) => {
      const it = m.id === 'pack' ? snap.pack : m.id === 'lamp' ? snap.lamp : snap.worn[m.id];
      const ic = it ? snap.iconOf({ kind: 'item', item: it }) : null;
      const extra = m.id === 'lamp' && it ? `:${snap.lampOn ? 1 : 0}:${Math.round(chargeLeft(it, BATTERY.charge))}` : '';
      return `${m.id}:${it?.uid ?? ''}:${ic ? 1 : 0}${extra}`;
    }).join('|');
    const slotKey = snap.slots
      .map((h, i) => {
        if (!h) return `${i}:-`;
        const id =
          h.kind === 'item'
            ? `${h.item.uid}:${h.item.n ?? 1}:${Math.round((h.item.litres ?? 0) * 10)}:${Math.round(h.item.state?.charge ?? 100)}`
            : h.kind === 'part'
              ? h.inst.uid
              : h.tool.uid;
        return `${i}:${id}:${snap.iconOf(h) ? 1 : 0}`;
      })
      .join(',');
    const kb = getActiveKeybinds();
    const tabKey = snap.tabs.map((t) => `${t.id}:${t.label}:${t.active ? 1 : 0}`).join(',');
    const fullKey = `${tabKey}#${wornKey}#${slotKey}#${popActive ?? ''}|${packWarn ? 1 : 0}|${snap.herReady ? 1 : 0}|r${kb.revision}`;
    if (fullKey === this.lastKey) return;
    this.lastKey = fullKey;

    // 1. Minimal top bar: borderless tabs hidden when <= 1 tab + subtle top-right close button
    const tabsHtml =
      snap.tabs.length > 1
        ? `<div class="mc-eq-tabs">${snap.tabs
            .map((t) => `<button type="button" class="${t.active ? 'on' : ''}" data-tab="${t.id}">${esc(t.label)}</button>`)
            .join('<span class="mc-eq-dot">·</span>')}</div>`
        : '';
    this.topEl.innerHTML = `${tabsHtml}<button type="button" class="mc-eq-close" data-close="1" title="关闭 (${esc(kb.labelOf('inventoryTab'))})">×</button>`;

    const lampKeyLbl = kb.labelOf('headlamp');
    const lampNeedsCharge = !!snap.lamp && chargeLeft(snap.lamp, BATTERY.charge) < HEADLAMP_RELOAD_BELOW;

    // 2. 7 floating frosted 96x96 equipment squares (hat/gloves/shoes + lamp/jacket/pack/pants)
    const renderSquare = (meta: SlotMeta): string => {
      const it = meta.id === 'pack' ? snap.pack : meta.id === 'lamp' ? snap.lamp : snap.worn[meta.id];
      const posAttr = meta.gridPos ? ` style="${meta.gridPos}"` : '';
      const popCls = popActive === meta.id ? ' pop' : '';
      if (!it) {
        return `<div class="mc-eq-sq empty${popCls}" data-eqslot="${meta.id}"${posAttr}><span class="mc-eq-lbl">${esc(meta.label)}</span></div>`;
      }
      const d = itemDef(it.item);
      const icon = snap.iconOf({ kind: 'item', item: it });
      const wpPct = d.wear?.waterproof && d.wear.waterproof > 0 ? Math.round(d.wear.waterproof * 100) : 0;
      let extraHtml = '';
      let caption: string;
      if (d.wear) {
        caption = `${d.name.zh} · +${d.wear.warmth}${wpPct > 0 ? ` · 防水${wpPct}%` : ''}`;
      } else if (d.pack) {
        caption = `${d.name.zh} · +${d.pack.slots}格`;
      } else if (d.lamp) {
        const ch = chargeLeft(it, BATTERY.charge);
        const pct = Math.max(0, Math.min(100, Math.round((ch / BATTERY.charge) * 100)));
        const col = pct > 25 ? TONE_COLOUR.charge : TONE_COLOUR.bad;
        const badge = snap.lampOn
          ? '<span class="sbadge on">开</span>'
          : pct <= 0
            ? '<span class="sbadge bad">没电</span>'
            : pct <= 25
              ? `<span class="sbadge low">${pct}%</span>`
              : '';
        extraHtml = `${badge}<div class="sfill"><i style="width:${pct}%;background:${col}"></i></div>`;
        caption = `${d.name.zh} · 电量 ${pct}% · ${snap.lampOn ? '已开启' : pct <= 0 ? '没电（点干电池换电）' : `按 ${lampKeyLbl} 开关`}`;
      } else {
        caption = d.name.zh;
      }
      const body = icon ? `<img src="${icon}" alt="">` : `<span class="mc-eq-fallback">${esc(d.name.zh)}</span>`;
      return `<div class="mc-eq-sq${popCls}" data-eqslot="${meta.id}" draggable="true"${posAttr}>${body}${extraHtml}<span class="mc-eq-cap">${esc(caption)}</span></div>`;
    };

    this.leftCol.innerHTML = LEFT_SLOTS.map(renderSquare).join('');
    this.rightCol.innerHTML = RIGHT_SLOTS.map(renderSquare).join('');

    // 3. Frameless bottom quick-slot strip (unlocked slots only)
    const pSlotsHtml: string[] = [];
    for (let i = 0; i < snap.slots.length; i++) {
      if (i === 2) pSlotsHtml.push('<div class="mc-eq-sep"></div>');
      const h = snap.slots[i];
      const warn = packWarn && i >= 2;
      if (!h) {
        pSlotsHtml.push(`<div class="mc-eq-pslot empty${warn ? ' warn' : ''}" data-pslot="${i}"><div class="pn">${i + 1}</div></div>`);
        continue;
      }
      const icon = snap.iconOf(h);
      const name = heldDisplayName(h);
      const def = h.kind === 'item' ? itemDef(h.item.item) : null;
      const isWear = !!def?.wear;
      const isPack = !!def?.pack;
      const isLamp = !!def?.lamp;
      const isLampBattery = h.kind === 'item' && h.item.item === ND_BATTERY && lampNeedsCharge;
      const hintCls = isPack ? ' packable' : isLamp || isLampBattery ? ' lampable' : isWear ? ' wearable' : '';
      const count = h.kind === 'item' ? countOf(h.item) : 1;
      let fillHtml = '';
      if (h.kind === 'item' && def?.drink && (h.item.litres ?? 0) > 0) {
        const pct = Math.min(100, ((h.item.litres ?? 0) / Math.max(0.01, def.drink.litres)) * 100);
        fillHtml = `<div class="pfill"><i style="width:${pct.toFixed(0)}%;background:${TONE_COLOUR.water}"></i></div>`;
      } else if (h.kind === 'item' && def?.lamp) {
        const ch = chargeLeft(h.item, BATTERY.charge);
        const pct = Math.max(0, Math.min(100, Math.round((ch / BATTERY.charge) * 100)));
        fillHtml = `<div class="pfill"><i style="width:${pct}%;background:${pct > 25 ? TONE_COLOUR.charge : TONE_COLOUR.bad}"></i></div>`;
      }
      const wpPct = def?.wear?.waterproof && def.wear.waterproof > 0 ? Math.round(def.wear.waterproof * 100) : 0;
      const cap = def?.wear
        ? `${name} · +${def.wear.warmth}${wpPct > 0 ? ` · 防水${wpPct}%` : ''}`
        : def?.pack
          ? `${name} · +${def.pack.slots}格`
          : def?.lamp && h.kind === 'item'
            ? `${name} · 电量 ${Math.round((chargeLeft(h.item, BATTERY.charge) / BATTERY.charge) * 100)}% · ${def.lamp.range}m`
            : isLampBattery
              ? `${name} · 点击给头灯换电`
              : name;
      pSlotsHtml.push(
        `<div class="mc-eq-pslot${hintCls}${warn ? ' warn' : ''}" data-pslot="${i}" draggable="true">` +
          `<div class="pn">${i + 1}</div>` +
          (icon ? `<img src="${icon}" alt="">` : `<div class="pw">${esc(name)}</div>`) +
          (count > 1 ? `<div class="pc">${count}</div>` : '') +
          fillHtml +
          `<span class="mc-eq-pcap">${esc(cap)}</span>` +
          `</div>`,
      );
    }
    this.dockRow.innerHTML = pSlotsHtml.join('');
  }

  dispose(): void {
    this.el.remove();
  }
}
