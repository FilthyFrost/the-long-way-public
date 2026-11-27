import { expect, it, vi } from 'vitest';
import { ModGame } from '../../src/game/modcar/ModGame';

function fixture() {
  let s = 0;
  const stop = new Error('stop after the real autosave block');
  const save = vi.fn();
  const game = {
    seamless: false, input: { update() {} }, pad: { update() {} }, padHost: () => ({}), padFeel() {}, applyAssists() {},
    time: 0, playS: 0, journal: { step() {} }, clock: { day: 0 }, player: { held: null }, seated: null,
    params: { keep: true }, saveT: 0, siteT: 0, atSite: null, siteList: [], save, place: 'road',
    // Real Sites.between is a broad-phase slot query. Deliberately retain a
    // distant site's result, as the road test did while driving past its slot.
    world: { sites: { between: () => [{ s: 1000 }] } },
    get roadS() { return s; }, systems: { preStep() { throw stop; } },
  };
  const tick = (position: number): void => {
    s = position;
    try { ModGame.prototype.step.call(game as unknown as ModGame, 1.1); }
    catch (error) { if (error !== stop) throw error; }
  };
  return { game, save, tick };
}

it('does not enter and leave a distant broad-phase site every two seconds', () => {
  const { game, save, tick } = fixture();
  for (let s = 1300; s <= 1500; s += 20) tick(s);
  expect(game.atSite).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it('still records a real arrival and saves once after leaving its 120 m boundary', () => {
  const { game, save, tick } = fixture();
  tick(954);
  expect(game.atSite).toBeNull();
  tick(955);
  expect(game.atSite).toBe(1000);
  tick(1120);
  expect(save).not.toHaveBeenCalled();
  tick(1121);
  expect(game.atSite).toBeNull();
  expect(save).toHaveBeenCalledOnce();
  tick(1200); tick(1220);
  expect(save).toHaveBeenCalledOnce();
});

