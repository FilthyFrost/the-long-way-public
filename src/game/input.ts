/**
 * Player input: keyboard, mouse look (pointer lock) and gamepad, merged into one driver intent.
 *
 * One set of keys (docs/V3/plan/growth.md, J1: the user's "就用鼠标左键…先做一套键位"): the left button is the
 * hand's work on what one looks at, the right button the use of what one holds, the wheel adjusts, Q puts down
 * (held in a seat: stands up). E, F, G and the cab's own letters (K, Q/Z, M, B, R) are gone: the cab's controls are
 * clicked (not the gear lever: the box is an automatic, S at a standstill reverses; the wheel shifts a manual box, the
 * pad's d-pad steps the selector), a car on its side rights itself.
 */
import type { VehicleInput } from '../core/vehicle/sim';
import { getActiveKeybinds, type BindActionId, type KeybindManager } from './keybinds';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'range',
  'color',
  'file',
  'image',
]);

/**
 * Duck-typed check for editable text controls (HTMLInputElement text types, HTMLTextAreaElement,
 * HTMLSelectElement, or contentEditable). Safe under minimal Node/test stubs without global HTMLElement.
 */
export function isTextInputElement(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false;
  const node = el as { tagName?: unknown; type?: unknown; isContentEditable?: unknown };
  if (node.isContentEditable === true) return true;
  if (typeof node.tagName !== 'string') return false;
  const tag = node.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = typeof node.type === 'string' && node.type.length > 0 ? node.type.toLowerCase() : 'text';
    return !NON_TEXT_INPUT_TYPES.has(t);
  }
  return false;
}

/** true when the event target or current document.activeElement is an editable text input */
export function isTextInputTarget(target: unknown): boolean {
  if (isTextInputElement(target)) return true;
  if (typeof document !== 'undefined' && document && isTextInputElement((document as { activeElement?: unknown }).activeElement)) {
    return true;
  }
  return false;
}

/** true when a browser/OS modifier chord (Ctrl, Meta, Alt) is held so gameplay listeners never swallow system shortcuts */
export function hasSystemModifier(e: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } | null | undefined): boolean {
  return !!(e && (e.ctrlKey || e.metaKey || e.altKey));
}

export type Action =
  | 'reset'
  | 'camera'
  | 'lights'
  | 'cabinLight'
  | 'hud'
  | 'wipers'
  | 'horn'
  | 'robot'
  | 'use'
  | 'camp'
  | 'key'
  | 'leverUp'
  | 'leverDown'
  | 'manual'
  | 'hazard'
  | `seat${number}`
  | 'drop' // player
  | 'crouch' // player, on foot: crouch and stand again
  | 'pack' // player
  | 'place' // player: placing in and out (docs/V3/plan/hands.md §四)
  | 'turnRight'; // player, placing: a quarter round onto the grid (Q the other way)

const SEAT_KEYS: Record<string, Action> = {
  Digit1: 'seat1',
  Digit2: 'seat2',
  Digit3: 'seat3',
  Digit4: 'seat4',
  Digit5: 'seat5',
  Digit6: 'seat6',
  Digit7: 'seat7',
  Digit8: 'seat8',
  Digit9: 'seat9',
};

/** the game before ModCar (classic.html): its own letters, as they were */
export const CLASSIC_KEYS: Record<string, Action> = {
  KeyR: 'reset',
  KeyC: 'camera',
  KeyL: 'lights',
  F3: 'hud',
  KeyV: 'wipers',
  KeyH: 'horn',
  KeyP: 'robot',
  KeyE: 'use',
  KeyO: 'camp',
  KeyK: 'key',
  KeyQ: 'leverUp',
  KeyZ: 'leverDown',
  KeyM: 'manual',
  KeyB: 'hazard',
  KeyG: 'drop',
  Tab: 'pack',
  ...SEAT_KEYS,
};

/**
 * ModCar's Nomad Drive key layout (docs/V3/plan/finish.md §十九):
 *  - On foot: WASD move, Shift sprint toggle, Space jump, C crouch, V view toggle, LMB primary/promoted secondary,
 *    E secondary/held use, RMB eye zoom (free rotate in placement), Q tap toss / hold charge throw, R placement mode
 *    (Q/E 90-deg rotate), 1-8 hotbar, Tab vehicle/worn screen, F3 debug HUD.
 *  - In seat: W throttle, S brake/reverse, A/D steer, Space handbrake toggle, I ignition toggle, T headlights
 *    (off -> low -> high -> off), K wipers (off -> slow -> fast -> off), U cabin light, H horn, V view toggle,
 *    hold Q 0.35 s exit.
 */
export const MODCAR_KEYS: Record<string, Action> = {
  KeyV: 'camera',
  KeyC: 'crouch',
  KeyT: 'lights',
  KeyK: 'wipers',
  KeyU: 'cabinLight',
  KeyI: 'key',
  F3: 'hud',
  KeyH: 'horn',
  KeyQ: 'drop',
  Tab: 'pack',
  KeyR: 'place',
  KeyE: 'turnRight',
  ...SEAT_KEYS,
};

export class InputManager {
  readonly drive: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  /** free-look in radians: yaw + = right, pitch + = up */
  lookYaw = 0;
  lookPitch = 0;
  /** the view does not turn (liquid flowing from a can held to a filler) */
  lookHold = false;
  /** the mouse's turn times this (the settings' 鼠标灵敏度) */
  lookScale = 1;
  /** the mouse pushed forward looks down (the settings') */
  invertY = false;
  /** walking about: the mouse turns all the way round and the view does not ease back */
  freeLook = false;
  /** walking stick: forward and right, −1 … 1 */
  readonly walk = { forward: 0, right: 0 };
  locked = false;
  /** false: a click on the canvas does not take the mouse (the developer's parts bin is open) */
  lockable = true;
  /** armed after an automatic modal exit (e.g. craft_done / power-off) so the next gameplay keypress or mousedown seamlessly recaptures pointer lock */
  pendingRelock = false;
  readonly keybinds: KeybindManager;
  private readonly useDynamic: boolean;
  private footMap: Record<string, Action> = {};
  private driveMap: Record<string, Action> = {};
  private globalMap: Record<string, Action> = {};
  private readonly activeKeyAction = new Map<string, Action>();
  private readonly keys = new Set<string>();
  private readonly listeners: ((a: Action) => void)[] = [];
  private readonly releaseListeners: ((a: Action) => void)[] = [];
  /** gamepad buttons held last frame (for edges) */
  private readonly padPrev: boolean[] = [];
  private lastLook = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly keyActions: Record<string, Action> = MODCAR_KEYS,
    keybinds: KeybindManager = getActiveKeybinds(),
  ) {
    this.keybinds = keybinds;
    this.useDynamic = keyActions === MODCAR_KEYS;
    this.rebuildDynamicMap();
    if (this.useDynamic) this.keybinds.onChange(() => this.rebuildDynamicMap());
    window.addEventListener('keydown', (e) => {
      if (isTextInputTarget(e.target) || hasSystemModifier(e)) return;
      if (this.pendingRelock && !this.locked && this.lockable && e.code !== 'Escape') {
        this.pendingRelock = false;
        try {
          void (canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {});
        } catch {
          /* ignore */
        }
      }
      if (e.repeat) return;
      this.keys.add(e.code);
      const a = this.actionForCode(e.code);
      if (a) {
        this.activeKeyAction.set(e.code, a);
        e.preventDefault();
        for (const fn of this.listeners) fn(a);
      }
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      const pressed = this.activeKeyAction.get(e.code);
      this.activeKeyAction.delete(e.code);
      if (isTextInputTarget(e.target)) return;
      const a = pressed ?? this.actionForCode(e.code);
      if (a) for (const fn of this.releaseListeners) fn(a);
    });
    window.addEventListener('blur', () => this.clearHeld());
    document.addEventListener?.('visibilitychange', () => {
      if ((document as { hidden?: boolean }).hidden) this.clearHeld();
    });
    canvas.addEventListener('mousedown', () => {
      if (this.pendingRelock && !this.locked && this.lockable) {
        this.pendingRelock = false;
        try {
          void (canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {});
        } catch {
          /* ignore */
        }
      }
    });
    canvas.addEventListener('click', () => {
      if (!this.locked && this.lockable) canvas.requestPointerLock?.();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.pendingRelock = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (this.locked) this.turn(e.movementX, e.movementY);
    });
  }

  /** clear all held keyboard keys and zero walk/drive axes (window blur, tab hide, or modal open) */
  clearHeld(): void {
    this.keys.clear();
    this.activeKeyAction.clear();
    this.walk.forward = 0;
    this.walk.right = 0;
    this.drive.steer = 0;
    this.drive.throttle = 0;
    this.drive.brake = 0;
    this.drive.handbrake = 0;
  }

  /** turn the view by a movement of the mouse (px), as the captured mouse does (also: dragged with the right button) */
  turn(dx: number, dy: number, k0 = 0.0022): void {
    if (this.lookHold) return;
    const k = k0 * this.lookScale;
    this.lookYaw = this.freeLook ? this.lookYaw + dx * k : Math.max(-2.4, Math.min(2.4, this.lookYaw + dx * k));
    // (in a seat one may look down to the handbrake/shifter without clipping into the seat; on foot one may look nearly straight down into buckets/pots/trunks)
    this.lookPitch = Math.max(this.freeLook ? -1.45 : -1.3, Math.min(1.35, this.lookPitch - dy * k * (this.invertY ? -1 : 1)));
    this.lastLook = performance.now();
  }

  /** player: is a key held right now (KeyboardEvent.code) */
  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** player: is a rebindable action key currently held */
  isActionDown(id: BindActionId): boolean {
    const code = this.keybinds.codeOf(id);
    if (this.keys.has(code)) return true;
    if (id === 'sprint' && code === 'ShiftLeft' && this.keys.has('ShiftRight') && this.keybinds.matches('ShiftRight', 'sprint')) {
      return true;
    }
    return false;
  }

  /** test whether a KeyboardEvent.code matches a rebindable action */
  matchesAction(code: string, id: BindActionId): boolean {
    return this.keybinds.matches(code, id);
  }

  /** live display label for an action (follows language + glyph mode) */
  keyLabel(id: BindActionId): string {
    return this.keybinds.labelOf(id);
  }

  private rebuildDynamicMap(): void {
    const kb = this.keybinds;
    this.footMap = {
      [kb.codeOf('crouch')]: 'crouch',
    };
    this.driveMap = {
      [kb.codeOf('lights')]: 'lights',
      [kb.codeOf('wipers')]: 'wipers',
      [kb.codeOf('cabinLight')]: 'cabinLight',
      [kb.codeOf('ignition')]: 'key',
      [kb.codeOf('horn')]: 'horn',
    };
    this.globalMap = {
      ...SEAT_KEYS,
      F3: 'hud',
      [kb.codeOf('cameraView')]: 'camera',
      [kb.codeOf('dropExit')]: 'drop',
      [kb.codeOf('inventoryTab')]: 'pack',
      [kb.codeOf('place')]: 'place',
      [kb.codeOf('useSecondary')]: 'turnRight',
    };
  }

  private actionForCode(code: string): Action | undefined {
    if (!this.useDynamic) return this.keyActions[code];
    const ctxAct = this.keybinds.seatedContext ? this.driveMap[code] : this.footMap[code];
    return ctxAct ?? this.globalMap[code];
  }

  onAction(fn: (a: Action) => void): void {
    this.listeners.push(fn);
  }

  /** a held action key (K, H) let go */
  onRelease(fn: (a: Action) => void): void {
    this.releaseListeners.push(fn);
  }

  private emit(a: Action, down: boolean): void {
    for (const fn of down ? this.listeners : this.releaseListeners) fn(a);
  }

  private down(...codes: string[]): boolean {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  update(dt: number): void {
    const d = this.drive;
    const kb = this.keybinds;
    const dRight = this.useDynamic ? kb.codeOf('steerRight') : 'KeyD';
    const dLeft = this.useDynamic ? kb.codeOf('steerLeft') : 'KeyA';
    const dThrot = this.useDynamic ? kb.codeOf('throttle') : 'KeyW';
    const dBrake = this.useDynamic ? kb.codeOf('brakeReverse') : 'KeyS';
    const dHand = this.useDynamic ? kb.codeOf('handbrake') : 'Space';
    let steer = (this.down(dRight, 'ArrowRight') ? 1 : 0) - (this.down(dLeft, 'ArrowLeft') ? 1 : 0);
    let throttle = this.down(dThrot, 'ArrowUp') ? 1 : 0;
    let brake = this.down(dBrake, 'ArrowDown') ? 1 : 0;
    let handbrake = this.down(dHand) ? 1 : 0;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const dz = (v: number, z = 0.12): number => (Math.abs(v) < z ? 0 : (v - Math.sign(v) * z) / (1 - z));
      const sx = dz(pad.axes[0] ?? 0);
      // gentle curve: fine control around the centre
      if (Math.abs(sx) > Math.abs(steer)) steer = Math.sign(sx) * Math.pow(Math.abs(sx), 1.6);
      throttle = Math.max(throttle, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
      if (pad.buttons[0]?.pressed) handbrake = 1;
      // d-pad up / down = the lever, left = key (hold), right = lights; Y = manual mode
      const map: [number, Action][] = [
        [12, 'leverUp'],
        [13, 'leverDown'],
        [14, 'key'],
        [15, 'lights'],
        [3, 'manual'],
      ];
      for (const [b, a] of map) {
        const now = !!pad.buttons[b]?.pressed;
        if (now !== !!this.padPrev[b]) this.emit(a, now);
        this.padPrev[b] = now;
      }
      const lx = dz(pad.axes[2] ?? 0);
      const ly = dz(pad.axes[3] ?? 0);
      this.walk.forward = -dz(pad.axes[1] ?? 0);
      this.walk.right = dz(pad.axes[0] ?? 0);
      if ((lx !== 0 || ly !== 0) && !this.lookHold) {
        const s = this.lookScale;
        const ySign = this.invertY ? -1 : 1;
        this.lookYaw = this.freeLook ? this.lookYaw + lx * dt * 2.2 * s : Math.max(-2.4, Math.min(2.4, this.lookYaw + lx * dt * 2.2 * s));
        this.lookPitch = Math.max(this.freeLook ? -1.45 : -1.3, Math.min(1.35, this.lookPitch - ly * dt * 1.6 * s * ySign));
        this.lastLook = performance.now();
      }
      break;
    }
    d.steer = steer;
    d.throttle = throttle;
    d.brake = brake;
    d.handbrake = handbrake;
    // walking axes follow customizable foot keybinds (arrow keys stay secondary)
    const wFwd = this.useDynamic ? kb.codeOf('moveForward') : 'KeyW';
    const wBack = this.useDynamic ? kb.codeOf('moveBack') : 'KeyS';
    const wRight = this.useDynamic ? kb.codeOf('moveRight') : 'KeyD';
    const wLeft = this.useDynamic ? kb.codeOf('moveLeft') : 'KeyA';
    const kf = (this.down(wFwd, 'ArrowUp') ? 1 : 0) - (this.down(wBack, 'ArrowDown') ? 1 : 0);
    const kr = (this.down(wRight, 'ArrowRight') ? 1 : 0) - (this.down(wLeft, 'ArrowLeft') ? 1 : 0);
    if (kf !== 0 || kr !== 0 || !pads.some((p) => p && p.connected)) {
      this.walk.forward = kf;
      this.walk.right = kr;
    }

    // without pointer lock (or after a while) the view eases back to straight ahead
    if (!this.freeLook && !this.locked && performance.now() - this.lastLook > 1500) {
      const k = Math.min(1, dt * 2.5);
      this.lookYaw -= this.lookYaw * k;
      this.lookPitch -= this.lookPitch * k;
    }
  }
}
