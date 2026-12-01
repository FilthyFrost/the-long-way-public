/**
 * AAA context-aware KeybindManager:
 *  - Covers all on-foot, driving, shared interaction, and UI actions
 *  - Persists cleanly to localStorage['modcar.keybinds']
 *  - Context-aware conflict resolution: foot & drive may share keys (e.g. W/A/S/D/Space);
 *    same-context or shared/ui conflicts automatically swap bindings and report the swap
 *  - Escape (`pauseMenu`) is permanently locked against unbinding or overwriting
 *  - Live subscriber callbacks notify InputManager, ModGame, and HUD caches immediately
 */
import type { GlyphMode, Lang } from './modcar/settings';

export type BindContext = 'foot' | 'drive' | 'shared' | 'ui';

export type BindActionId =
  // On foot (7)
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'jump'
  | 'crouch'
  // Driving (10)
  | 'throttle'
  | 'brakeReverse'
  | 'steerLeft'
  | 'steerRight'
  | 'handbrake'
  | 'ignition'
  | 'lights'
  | 'wipers'
  | 'cabinLight'
  | 'horn'
  // Shared interaction & items (5)
  | 'useSecondary'
  | 'dropExit'
  | 'place'
  | 'emptyLiquid'
  | 'headlamp'
  // Camera & UI (6, pauseMenu locked)
  | 'cameraView'
  | 'inventoryTab'
  | 'recipeBook'
  | 'helpToggle'
  | 'assistsToggle'
  | 'pauseMenu';

export interface BindSpec {
  readonly id: BindActionId;
  readonly ctx: BindContext;
  readonly def: string;
  readonly zh: string;
  readonly en: string;
  readonly pad: string;
  readonly locked?: boolean;
}

export const BIND_SPECS: readonly BindSpec[] = [
  // On foot
  { id: 'moveForward', ctx: 'foot', def: 'KeyW', zh: '前进', en: 'Move Forward', pad: 'LS↑' },
  { id: 'moveBack', ctx: 'foot', def: 'KeyS', zh: '后退', en: 'Move Back', pad: 'LS↓' },
  { id: 'moveLeft', ctx: 'foot', def: 'KeyA', zh: '左移', en: 'Strafe Left', pad: 'LS←' },
  { id: 'moveRight', ctx: 'foot', def: 'KeyD', zh: '右移', en: 'Strafe Right', pad: 'LS→' },
  { id: 'sprint', ctx: 'foot', def: 'ShiftLeft', zh: '冲刺', en: 'Sprint', pad: 'LS' },
  { id: 'jump', ctx: 'foot', def: 'Space', zh: '跳跃', en: 'Jump', pad: 'A' },
  { id: 'crouch', ctx: 'foot', def: 'KeyC', zh: '下蹲', en: 'Crouch', pad: 'RS' },

  // Driving
  { id: 'throttle', ctx: 'drive', def: 'KeyW', zh: '油门', en: 'Throttle', pad: 'RT' },
  { id: 'brakeReverse', ctx: 'drive', def: 'KeyS', zh: '刹车 / 倒车', en: 'Brake / Reverse', pad: 'LT' },
  { id: 'steerLeft', ctx: 'drive', def: 'KeyA', zh: '左转', en: 'Steer Left', pad: 'LS←' },
  { id: 'steerRight', ctx: 'drive', def: 'KeyD', zh: '右转', en: 'Steer Right', pad: 'LS→' },
  { id: 'handbrake', ctx: 'drive', def: 'Space', zh: '手刹', en: 'Handbrake', pad: 'A' },
  { id: 'ignition', ctx: 'drive', def: 'KeyI', zh: '点火开关', en: 'Ignition', pad: '←' },
  { id: 'lights', ctx: 'drive', def: 'KeyT', zh: '车灯切换', en: 'Headlights', pad: '→' },
  { id: 'wipers', ctx: 'drive', def: 'KeyK', zh: '雨刷切换', en: 'Wipers', pad: '↑' },
  { id: 'cabinLight', ctx: 'drive', def: 'KeyU', zh: '车内灯', en: 'Cabin Light', pad: 'Y' },
  { id: 'horn', ctx: 'drive', def: 'KeyH', zh: '喇叭', en: 'Horn', pad: 'LB' },

  // Shared interaction & items
  { id: 'useSecondary', ctx: 'shared', def: 'KeyE', zh: '次要使用 / 互动', en: 'Use / Interact', pad: 'X' },
  { id: 'dropExit', ctx: 'shared', def: 'KeyQ', zh: '投掷 / 下车', en: 'Drop / Exit', pad: 'Y' },
  { id: 'place', ctx: 'shared', def: 'KeyR', zh: '摆放物品', en: 'Place Mode', pad: 'B' },
  { id: 'emptyLiquid', ctx: 'shared', def: 'KeyF', zh: '倒空容器液体', en: 'Empty Liquid', pad: 'LT' },
  { id: 'headlamp', ctx: 'shared', def: 'KeyL', zh: '开关头灯', en: 'Toggle headlamp', pad: 'L3' },

  // Camera & UI
  { id: 'cameraView', ctx: 'ui', def: 'KeyV', zh: '切换视角', en: 'Toggle Camera', pad: 'RB' },
  { id: 'inventoryTab', ctx: 'ui', def: 'Tab', zh: '车辆 / 穿戴界面', en: 'Vehicle / Gear', pad: 'VIEW' },
  { id: 'recipeBook', ctx: 'ui', def: 'KeyJ', zh: '食谱本', en: 'Recipe Book', pad: 'D↓' },
  { id: 'helpToggle', ctx: 'ui', def: 'F1', zh: '按键帮助', en: 'Controls Help', pad: 'MENU' },
  { id: 'assistsToggle', ctx: 'ui', def: 'F2', zh: '驾驶辅助面板', en: 'Driving Assists', pad: 'D↓' },
  { id: 'pauseMenu', ctx: 'ui', def: 'Escape', zh: '暂停菜单', en: 'Pause Menu', pad: 'MENU', locked: true },
];

export const BIND_SPEC_BY_ID: Readonly<Record<BindActionId, BindSpec>> = Object.fromEntries(
  BIND_SPECS.map((s) => [s.id, s]),
) as Record<BindActionId, BindSpec>;

const STORAGE_KEY = 'modcar.keybinds';

/**
 * Conflict-free fallback keys used when a displaced action cannot move onto the rebound action's
 * previous key (e.g., an on-foot/driving twin still occupies `oldCode`).
 * Length (30) > non-locked BIND_SPECS (27) so a free key is always guaranteed.
 */
const SAFE_FALLBACK_CODES: readonly string[] = [
  'KeyG',
  'KeyZ',
  'KeyX',
  'KeyB',
  'KeyN',
  'KeyM',
  'KeyP',
  'KeyO',
  'Semicolon',
  'BracketLeft',
  'BracketRight',
  'Minus',
  'Equal',
  'Backquote',
  'KeyY',
  'Comma',
  'Period',
  'Slash',
  'Quote',
  'Backslash',
  'Numpad0',
  'Numpad1',
  'Numpad2',
  'Numpad3',
  'Numpad4',
  'Numpad5',
  'Numpad6',
  'Numpad7',
  'Numpad8',
  'Numpad9',
];

/** True if two action contexts cannot safely share the same physical key without conflict. */
export function contextsConflict(a: BindContext, b: BindContext): boolean {
  if (a === b) return true;
  if (a === 'shared' || b === 'shared' || a === 'ui' || b === 'ui') return true;
  // 'foot' vs 'drive' are mutually exclusive gameplay states and may share keys (e.g. WASD & Space).
  return false;
}

export interface RebindResult {
  ok: boolean;
  reason?: 'locked' | 'invalid';
  swapped?: { id: BindActionId; prevCode: string; nextCode: string }[];
}

/** Format a KeyboardEvent.code into a clean keycap label (or gamepad glyph if glyphMode === 'pad'). */
export function codeToLabel(code: string, lang: Lang = 'zh', glyphMode: GlyphMode = 'kbm', actionId?: BindActionId): string {
  if (glyphMode === 'pad' && actionId) {
    const pad = BIND_SPEC_BY_ID[actionId]?.pad;
    if (pad) return pad;
  }
  if (/^Key([A-Z])$/.test(code)) return code.slice(3);
  if (/^Digit([0-9])$/.test(code)) return code.slice(5);
  if (/^Numpad([0-9])$/.test(code)) return `Num${code.slice(6)}`;
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  switch (code) {
    case 'Space':
      return lang === 'en' ? 'SPACE' : '空格';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'Shift';
    case 'ControlLeft':
    case 'ControlRight':
      return 'Ctrl';
    case 'AltLeft':
    case 'AltRight':
      return 'Alt';
    case 'Tab':
      return 'Tab';
    case 'Escape':
      return 'ESC';
    case 'Enter':
    case 'NumpadEnter':
      return 'Enter';
    case 'Backspace':
      return 'Bksp';
    case 'CapsLock':
      return 'Caps';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Minus':
      return '-';
    case 'Equal':
      return '=';
    case 'BracketLeft':
      return '[';
    case 'BracketRight':
      return ']';
    case 'Backslash':
      return '\\';
    case 'Semicolon':
      return ';';
    case 'Quote':
      return "'";
    case 'Comma':
      return ',';
    case 'Period':
      return '.';
    case 'Slash':
      return '/';
    case 'Backquote':
      return '`';
    default:
      return code;
  }
}

/** Default-key token mapping for HUD action prompts (`hudItems.ts`). */
const TOKEN_FOOT_MAP: Readonly<Record<string, BindActionId>> = {
  W: 'moveForward',
  S: 'moveBack',
  A: 'moveLeft',
  D: 'moveRight',
  Shift: 'sprint',
  Space: 'jump',
  C: 'crouch',
  E: 'useSecondary',
  Q: 'dropExit',
  R: 'place',
  F: 'emptyLiquid',
  L: 'headlamp',
  V: 'cameraView',
  Tab: 'inventoryTab',
  J: 'recipeBook',
  F1: 'helpToggle',
  F2: 'assistsToggle',
  I: 'ignition',
  T: 'lights',
  K: 'wipers',
  U: 'cabinLight',
  H: 'horn',
};

const TOKEN_DRIVE_MAP: Readonly<Record<string, BindActionId>> = {
  ...TOKEN_FOOT_MAP,
  W: 'throttle',
  S: 'brakeReverse',
  A: 'steerLeft',
  D: 'steerRight',
  Space: 'handbrake',
};

export class KeybindManager {
  private readonly map = new Map<BindActionId, string>();
  private readonly listeners: (() => void)[] = [];
  lang: Lang = 'zh';
  glyphMode: GlyphMode = 'kbm';
  /** Active context hint for HUD token display (on-foot vs seated driving). */
  seatedContext = false;
  /** Monotonic counter incremented whenever any binding or display mode changes. */
  revision = 0;

  constructor(load = true) {
    for (const s of BIND_SPECS) this.map.set(s.id, s.def);
    if (load) this.load();
  }

  codeOf(id: BindActionId): string {
    return this.map.get(id) ?? BIND_SPEC_BY_ID[id].def;
  }

  matches(code: string, id: BindActionId): boolean {
    const bound = this.codeOf(id);
    if (code === bound) return true;
    // Allow ShiftRight as natural mirror when sprint is on default ShiftLeft,
    // unless a conflicting action is explicitly bound to ShiftRight.
    if (
      id === 'sprint' &&
      bound === 'ShiftLeft' &&
      code === 'ShiftRight' &&
      !this.hasConflict('sprint', 'foot', 'ShiftRight')
    ) {
      return true;
    }
    return false;
  }

  isDefault(id: BindActionId): boolean {
    return this.codeOf(id) === BIND_SPEC_BY_ID[id].def;
  }

  /** True if `code` is currently assigned to any active keybind action. */
  isBoundCode(code: string): boolean {
    for (const s of BIND_SPECS) {
      if (this.codeOf(s.id) === code) return true;
    }
    return false;
  }

  all(): Record<BindActionId, string> {
    const out = {} as Record<BindActionId, string>;
    for (const s of BIND_SPECS) out[s.id] = this.codeOf(s.id);
    return out;
  }

  labelOf(id: BindActionId, lang: Lang = this.lang, glyphMode: GlyphMode = this.glyphMode): string {
    return codeToLabel(this.codeOf(id), lang, glyphMode, id);
  }

  label(id: BindActionId, lang: Lang = this.lang, glyphMode: GlyphMode = this.glyphMode): string {
    return this.labelOf(id, lang, glyphMode);
  }

  /** Map a legacy KeyName token (e.g. 'E', 'Q', 'Space', 'F') to the current bound label. */
  displayForToken(token: string, lang: Lang = this.lang, glyphMode: GlyphMode = this.glyphMode, seated = this.seatedContext): string {
    const action = (seated ? TOKEN_DRIVE_MAP : TOKEN_FOOT_MAP)[token];
    if (action) return this.labelOf(action, lang, glyphMode);
    if (token === 'Space') return lang === 'en' ? 'SPACE' : '空格';
    return token;
  }

  setDisplayMode(lang: Lang, glyphMode: GlyphMode): void {
    if (this.lang === lang && this.glyphMode === glyphMode) return;
    this.lang = lang;
    this.glyphMode = glyphMode;
    this.notify();
  }

  private hasConflict(id: BindActionId, ctx: BindContext, code: string): boolean {
    if (code === 'Escape' && id !== 'pauseMenu') return true;
    for (const other of BIND_SPECS) {
      if (other.id === id) continue;
      if (this.codeOf(other.id) !== code) continue;
      if (contextsConflict(ctx, other.ctx)) return true;
    }
    return false;
  }

  private findFreeCode(spec: BindSpec): string {
    if (spec.def !== 'Escape' && !this.hasConflict(spec.id, spec.ctx, spec.def)) {
      return spec.def;
    }
    for (const code of SAFE_FALLBACK_CODES) {
      if (!this.hasConflict(spec.id, spec.ctx, code)) {
        return code;
      }
    }
    return spec.def;
  }

  /**
   * Rebind an action to `newCode`.
   * Rejects locked actions (`pauseMenu`) or attempts to overwrite `Escape`.
   * Automatically swaps any conflicting action in the same or overlapping context; if `oldCode`
   * would conflict with another remaining binding (e.g. a foot/drive twin still occupying `oldCode`),
   * relocates the displaced action to the first conflict-free key in `[other.def, ...SAFE_FALLBACK_CODES]`.
   */
  rebind(id: BindActionId, newCode: string): RebindResult {
    const spec = BIND_SPEC_BY_ID[id];
    if (!spec) return { ok: false, reason: 'invalid' };
    if (spec.locked || newCode === 'Escape') return { ok: false, reason: 'locked' };
    if (typeof newCode !== 'string' || newCode.length === 0 || /\s/.test(newCode)) {
      return { ok: false, reason: 'invalid' };
    }

    const oldCode = this.codeOf(id);
    if (oldCode === newCode) return { ok: true, swapped: [] };

    const conflicts: BindSpec[] = [];
    for (const other of BIND_SPECS) {
      if (other.id === id) continue;
      if (this.codeOf(other.id) !== newCode) continue;
      if (!contextsConflict(spec.ctx, other.ctx)) continue;
      if (other.locked) return { ok: false, reason: 'locked' };
      conflicts.push(other);
    }

    this.map.set(id, newCode);

    const swapped: { id: BindActionId; prevCode: string; nextCode: string }[] = [];
    for (const other of conflicts) {
      const nextCode = !this.hasConflict(other.id, other.ctx, oldCode) ? oldCode : this.findFreeCode(other);
      this.map.set(other.id, nextCode);
      swapped.push({ id: other.id, prevCode: newCode, nextCode });
    }

    this.save();
    this.notify();
    return { ok: true, swapped };
  }

  resetOne(id: BindActionId): RebindResult {
    const spec = BIND_SPEC_BY_ID[id];
    if (!spec) return { ok: false, reason: 'invalid' };
    if (spec.locked) return { ok: false, reason: 'locked' };
    return this.rebind(id, spec.def);
  }

  resetAll(): void {
    let changed = false;
    for (const s of BIND_SPECS) {
      if (this.map.get(s.id) !== s.def) {
        this.map.set(s.id, s.def);
        changed = true;
      }
    }
    this.save();
    if (changed) this.notify();
  }

  onChange(fn: () => void): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  private notify(): void {
    this.revision++;
    for (const fn of this.listeners) fn();
  }

  load(): void {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      const rec = parsed as Record<string, unknown>;
      for (const s of BIND_SPECS) {
        if (s.locked) {
          this.map.set(s.id, s.def);
          continue;
        }
        const v = rec[s.id];
        if (typeof v === 'string' && v.length > 0 && !/\s/.test(v) && v !== 'Escape') {
          this.map.set(s.id, v);
        } else {
          this.map.set(s.id, s.def);
        }
      }
      // Repair any legacy/corrupted conflicting bindings so the conflict-free invariant always holds.
      let repaired = false;
      for (const s of BIND_SPECS) {
        if (s.locked || this.isDefault(s.id)) continue;
        if (this.hasConflict(s.id, s.ctx, this.codeOf(s.id))) {
          this.map.set(s.id, this.findFreeCode(s));
          repaired = true;
        }
      }
      for (const s of BIND_SPECS) {
        if (s.locked) continue;
        if (this.hasConflict(s.id, s.ctx, this.codeOf(s.id))) {
          this.map.set(s.id, this.findFreeCode(s));
          repaired = true;
        }
      }
      if (repaired) this.save();
    } catch {
      /* ignore broken storage */
    }
  }

  save(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.all()));
    } catch {
      /* ignore */
    }
  }
}

/** Shared live keybind instance used by InputManager, HUD helpers, and ModGame. */
let activeManager: KeybindManager | null = null;

export function getActiveKeybinds(): KeybindManager {
  if (!activeManager) activeManager = new KeybindManager(true);
  return activeManager;
}

export function setActiveKeybinds(kb: KeybindManager): void {
  activeManager = kb;
}
