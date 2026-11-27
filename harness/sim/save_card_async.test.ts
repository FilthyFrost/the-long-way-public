import { afterEach, expect, it, vi } from 'vitest';
import { ModGame } from '../../src/game/modcar/ModGame';
import { DIFFICULTY } from '../../src/core/modcar/difficulty';
import { clearSlot, saveKeyOf, slotMeta, writeSlotMeta } from '../../src/game/modcar/slots';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  storage.set(saveKeyOf(0), '{}');
  writeSlotMeta(0, { day: 1, km: 1, car: '', difficulty: '', minutes: 0, at: 1, shot: 'old-picture' });
  let complete!: (url: string | null) => void;
  const game = {
    params: { keep: true, shot: false }, cardShotVersion: 0, saveOff: false,
    seated: null, focus: null, vehicles: [], clock: { day: 0 }, place: 'road', roadS: 2300, playS: 60,
    difficulty: Object.keys(DIFFICULTY)[0],
    core: { renderer: { domElement: { width: 2560, height: 1440 }, getContext: () => ({}) } },
    cardShot: { capture: vi.fn(() => new Promise<string | null>((resolve) => { complete = resolve; })), dispose: vi.fn() },
    kernel: { dispose: vi.fn() },
  };
  const keep = (shot: boolean) => (ModGame.prototype as unknown as { keepCard: (shot: boolean) => void }).keepCard.call(game, shot);
  return { game, keep, complete: (url: string | null) => complete(url) };
}

it('publishes metadata immediately and only appends a completed image to that same save', async () => {
  const f = fixture();
  f.keep(true);
  expect(slotMeta(0)?.km).toBe(2.3);
  expect(slotMeta(0)?.shot).toBe('old-picture');
  f.complete('new-picture');
  await Promise.resolve();
  expect(slotMeta(0)?.shot).toBe('new-picture');
});

it('keeps the previous image when encoding fails', async () => {
  const f = fixture();
  f.keep(true);
  f.complete(null);
  await Promise.resolve();
  expect(slotMeta(0)?.shot).toBe('old-picture');
});

it('rejects a picture after returning to the title or disposing the game', async () => {
  const f = fixture();
  f.keep(true);
  f.game.saveOff = true;
  f.complete('title-picture');
  await Promise.resolve();
  expect(slotMeta(0)?.shot).toBe('old-picture');
  f.game.saveOff = false;
  f.keep(true);
  ModGame.prototype.dispose.call(f.game as unknown as ModGame);
  f.complete('disposed-picture');
  await Promise.resolve();
  expect(slotMeta(0)?.shot).toBe('old-picture');
  expect(f.game.cardShot.dispose).toHaveBeenCalledOnce();
  expect(f.game.kernel.dispose).toHaveBeenCalledOnce();
});

it('cannot overwrite a newer save or recreate a deleted slot when a capture completes', async () => {
  const f = fixture();
  f.keep(true);
  f.game.roadS = 3300;
  f.keep(false);
  f.complete('stale-picture');
  await Promise.resolve();
  expect(slotMeta(0)?.km).toBe(3.3);
  expect(slotMeta(0)?.shot).toBe('old-picture');
  f.keep(true);
  clearSlot(0);
  f.complete('deleted-picture');
  await Promise.resolve();
  expect(slotMeta(0)).toBeNull();
});

