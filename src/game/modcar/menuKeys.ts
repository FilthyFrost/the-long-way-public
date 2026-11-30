/**
 * AAA Context-Aware Keybind Editor Panel (Phase 3 & 5):
 *  - Displays all 27 actions grouped cleanly into On Foot / Driving / Interact & Items / Camera & UI
 *  - Click-to-record ("请按键…"), ESC cancels recording, `pauseMenu` (ESC) permanently locked
 *  - Context-aware conflict auto-swap with instant status toast
 *  - Per-row reset (↺) and global Reset All button
 *  - Shared by both Settings -> Keybinds tab and Pause -> Keybinds page
 */
import {
  BIND_SPECS,
  BIND_SPEC_BY_ID,
  codeToLabel,
  getActiveKeybinds,
  type BindActionId,
  type BindContext,
  type KeybindManager,
  type RebindResult,
} from '../keybinds';
import { dict } from './i18n';
import type { Lang } from './settings';

const GROUPS: readonly { ctx: BindContext; titleKey: 'keysGroupFoot' | 'keysGroupDrive' | 'keysGroupShared' | 'keysGroupUi' }[] = [
  { ctx: 'foot', titleKey: 'keysGroupFoot' },
  { ctx: 'drive', titleKey: 'keysGroupDrive' },
  { ctx: 'shared', titleKey: 'keysGroupShared' },
  { ctx: 'ui', titleKey: 'keysGroupUi' },
];

const IGNORED_CODES = new Set([
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
  'ContextMenu',
  'Unidentified',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export class MenuKeys {
  listening: BindActionId | null = null;
  toast = '';
  private toastKind: 'info' | 'warn' = 'info';

  constructor(
    private readonly onRedraw: () => void,
    private readonly kb: KeybindManager = getActiveKeybinds(),
  ) {}

  get isListening(): boolean {
    return this.listening !== null;
  }

  cancel(): void {
    if (!this.listening) return;
    this.listening = null;
    this.onRedraw();
  }

  clearToast(): void {
    this.toast = '';
    this.toastKind = 'info';
  }

  resetAll(lang: Lang): void {
    this.listening = null;
    this.kb.resetAll();
    this.toast = dict(lang).keysResetToast;
    this.toastKind = 'info';
    this.onRedraw();
  }

  renderHtml(lang: Lang, standalone = false): string {
    const d = dict(lang);
    const groupsHtml = GROUPS.map((g) => {
      const items = BIND_SPECS.filter((s) => s.ctx === g.ctx);
      const rows = items
        .map((spec) => {
          const isListen = this.listening === spec.id;
          const isDef = this.kb.isDefault(spec.id);
          const lbl = isListen ? d.keysListen : this.kb.labelOf(spec.id, lang, 'kbm');
          const padTag = `<span class="kb-pad" title="${esc(d.glyphPad)}">${esc(spec.pad)}</span>`;
          const lockTag = spec.locked ? `<span class="kb-lock" title="${esc(d.keysLocked)}">🔒</span>` : '';
          const resetBtn = spec.locked
            ? '<span class="kb-rst-sp"></span>'
            : `<button type="button" class="kb-rst${isDef ? ' def' : ''}" data-kb-reset="${spec.id}" title="${esc(d.reset)}"${isDef ? ' disabled' : ''}>↺</button>`;
          return (
            `<div class="kb-row${isListen ? ' listen' : ''}${spec.locked ? ' locked' : ''}">` +
            `<span class="kb-name">${esc(spec[lang])}</span>` +
            `<div class="kb-ctrl">${padTag}${lockTag}` +
            `<button type="button" class="kb-cap${isListen ? ' listen' : ''}${!isDef && !spec.locked ? ' mod' : ''}" data-kb-bind="${spec.id}"${spec.locked ? ' data-kb-locked="1"' : ''}>${esc(lbl)}</button>` +
            `${resetBtn}</div></div>`
          );
        })
        .join('');
      return `<div class="kb-grp"><div class="kb-gh">${esc(d[g.titleKey])}</div><div class="kb-grid">${rows}</div></div>`;
    }).join('');

    const toastHtml = this.toast
      ? `<div class="kb-toast ${this.toastKind}">${esc(this.toast)}</div>`
      : `<div class="kb-toast muted">${esc(d.tipKeys)}</div>`;

    if (standalone) {
      return (
        `<div class="mc-kb-card mc-frame">` +
        `<div class="kb-hd"><h3>${esc(d.tabKeys)}</h3><button type="button" class="kb-all" data-kb-reset-all="1">${esc(d.keysResetAll)}</button></div>` +
        `<div class="kb-scroll">${groupsHtml}</div>` +
        `<div class="kb-ft">${toastHtml}<button type="button" class="mc-pill" data-act="main">${esc(d.back)}</button></div>` +
        `</div>`
      );
    }

    return (
      `<div class="kb-embed">` +
      `<div class="kb-scroll">${groupsHtml}</div>` +
      `<div class="kb-bar">${toastHtml}<button type="button" class="kb-all" data-kb-reset-all="1">${esc(d.keysResetAll)}</button></div>` +
      `</div>`
    );
  }

  handleClick(target: HTMLElement, lang: Lang): boolean {
    const d = dict(lang);
    const bindBtn = target.closest('[data-kb-bind]') as HTMLElement | null;
    if (bindBtn) {
      const id = bindBtn.dataset.kbBind as BindActionId;
      if (bindBtn.dataset.kbLocked === '1' || BIND_SPEC_BY_ID[id]?.locked) {
        this.listening = null;
        this.toast = d.keysLockedToast;
        this.toastKind = 'warn';
        this.onRedraw();
        return true;
      }
      this.listening = this.listening === id ? null : id;
      this.toast = '';
      this.onRedraw();
      return true;
    }

    const rstBtn = target.closest('[data-kb-reset]') as HTMLElement | null;
    if (rstBtn) {
      const id = rstBtn.dataset.kbReset as BindActionId;
      this.listening = null;
      const prevCode = this.kb.codeOf(id);
      const res = this.kb.resetOne(id);
      if (res.ok) {
        this.toast = this.formatRebindToast(id, prevCode, res, lang);
        this.toastKind = 'info';
      }
      this.onRedraw();
      return true;
    }

    if (target.closest('[data-kb-reset-all]')) {
      this.resetAll(lang);
      return true;
    }

    return false;
  }

  private formatRebindToast(id: BindActionId, prevCode: string, res: RebindResult, lang: Lang): string {
    const d = dict(lang);
    const cur = BIND_SPEC_BY_ID[id];
    const curLbl = this.kb.labelOf(id, lang, 'kbm');
    const swapped = res.swapped;
    if (!swapped || swapped.length === 0) {
      return d.keysBound(cur[lang], curLbl);
    }
    const allDirectSwap = swapped.every((s) => s.nextCode === prevCode);
    if (allDirectSwap) {
      const names = swapped.map((s) => BIND_SPEC_BY_ID[s.id][lang]).join(lang === 'en' ? ' & ' : '、');
      return d.keysSwapped(cur[lang], names);
    }
    const moved = swapped
      .map((s) => `${BIND_SPEC_BY_ID[s.id][lang]} → ${codeToLabel(s.nextCode, lang, 'kbm')}`)
      .join(lang === 'en' ? ', ' : '、');
    return d.keysReassigned(cur[lang], curLbl, moved);
  }

  /** Capture keydown while listening for a new binding. Returns true if consumed. */
  handleKeyDown(e: KeyboardEvent, lang: Lang): boolean {
    if (!this.listening) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return true;

    const d = dict(lang);
    const id = this.listening;

    if (e.code === 'Escape') {
      this.listening = null;
      this.onRedraw();
      return true;
    }
    if (!e.code || IGNORED_CODES.has(e.code)) return true;

    const prevCode = this.kb.codeOf(id);
    const res = this.kb.rebind(id, e.code);
    this.listening = null;
    if (!res.ok) {
      this.toast = res.reason === 'locked' ? d.keysLockedToast : '';
      this.toastKind = 'warn';
    } else {
      this.toast = this.formatRebindToast(id, prevCode, res, lang);
      this.toastKind = 'info';
    }
    this.onRedraw();
    return true;
  }
}
