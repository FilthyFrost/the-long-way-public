/**
 * The body (src/core/modcar/vitals.ts, docs/V3/plan/finish.md §三): one bar — life, and health its most — stamina
 * spent and back, hunger and thirst over time and what they take at the bottom, the cold and the heat and what one
 * wears, meals, drinks and medicine, what mends one, and dying.
 */
import { describe, expect, it } from 'vitest';
import { airLines, canSprint, drink, eat, feels, has, healthOf, medicate, mend, newVitals, poison, revive, sleep, speedFactor, stepVitals, VITALS, type Vitals, type VitalsInput } from '../../src/core/modcar/vitals';

const AIR: Omit<VitalsInput, 'dt'> = { sprinting: false, jumped: false, ambientC: 18, warmth: 9, rain: false };

/** run for `s` seconds in steps of 0.1 */
function run(v: Vitals, s: number, o: Partial<VitalsInput> = {}): { hurt: number; sapped: number; died: boolean; why: string } {
  let hurt = 0;
  let sapped = 0;
  let died = false;
  let why = '';
  for (let t = 0; t < s - 1e-9; t += 0.1) {
    const e = stepVitals(v, { ...AIR, ...o, dt: 0.1 });
    hurt += e.hurt;
    sapped += e.sapped;
    died ||= e.died;
    if (e.why) why = e.why;
  }
  return { hurt, sapped, died, why };
}

describe('ModCar vitals', () => {
  it('sprinting spends stamina at 6 a second, gone in under 17 s; it comes back two seconds after, at 7.5 a second', () => {
    const v = newVitals();
    run(v, 10, { sprinting: true });
    expect(v.stamina).toBeCloseTo(40, 3);
    run(v, 7, { sprinting: true });
    expect(v.stamina).toBe(0);
    expect(canSprint(v)).toBe(false);
    run(v, 1.9);
    expect(v.stamina).toBe(0);
    // (0.1 s more of waiting, then 3.9 s of it coming back)
    run(v, 4);
    expect(v.stamina).toBeGreaterThan(27);
    expect(v.stamina).toBeLessThan(31);
    const j = newVitals();
    stepVitals(j, { ...AIR, dt: 0.1, jumped: true });
    expect(j.stamina).toBeCloseTo(88, 5);
  });

  it('food lasts ~25.3 minutes and water ~19.3 (v10 3x); at nothing they take life: hunger 1 every 6 s (ten minutes), thirst 1 every 3 s (five)', () => {
    const v = newVitals();
    run(v, 600);
    expect(VITALS.foodDrain).toBeCloseTo((100 / (76 * 60)) * 3, 9);
    expect(VITALS.waterDrain).toBeCloseTo((100 / (58 * 60)) * 3, 9);
    expect(v.food).toBeCloseTo(100 - (100 / (76 * 60)) * 3 * 600, 1);
    expect(v.water).toBeCloseTo(100 - (100 / (58 * 60)) * 3 * 600, 1);
    v.food = 0;
    v.water = 50;
    expect(run(v, 30).hurt).toBe(5);
    v.food = 50;
    v.water = 0;
    expect(run(v, 30).hurt).toBe(10);
    // from full: thirst alone ends one in five minutes, not before
    const t = newVitals();
    t.water = 0;
    expect(run(t, 295).died).toBe(false);
    expect(run(t, 6).died).toBe(true);
    const h = newVitals();
    h.food = 0;
    h.water = 100;
    expect(run(h, 590).died).toBe(false);
    expect(run(h, 12).died).toBe(true);
    // health itself is untouched by them
    expect(healthOf(h)).toBe(100);
  });

  it("life comes back by itself, 1 every 60 s, when fed & watered (> 50) and uninjured — up to one's health and no further", () => {
    const v = newVitals();
    v.hp = 50;
    run(v, 120);
    expect(v.hp).toBeCloseTo(52, 1);
    // hungry (under 50): it does not
    const h = newVitals();
    h.hp = 50;
    h.food = 40;
    run(h, 120);
    expect(h.hp).toBe(50);
    // deathCap is the strict ceiling for passive HP & acute cap regen
    const c = newVitals();
    c.deathCap = 70;
    c.cap = 70;
    c.hp = 69;
    c.food = 80;
    c.water = 80;
    run(c, 120);
    expect(c.hp).toBe(70);
    expect(healthOf(c)).toBe(70);
  });

  it('out in the cold, what one wears decides how fast one cools; under 32.5 °C one is frozen, slower, and it takes acute cap progressively (M3 §9.2)', () => {
    const cold = { ambientC: -20 };
    const bare = newVitals();
    const dressed = newVitals();
    run(bare, 30, { ...cold, warmth: 0 });
    run(dressed, 30, { ...cold, warmth: 37 });
    // bare cools faster (capped at maxCool = 0.10 °C/s) while winter-dressed stays warm
    expect(bare.temp).toBeCloseTo(37.5 - 0.10 * 30, 1);
    expect(dressed.temp).toBeGreaterThan(37.0);
    const v = newVitals();
    v.temp = 31.9;
    const r = run(v, 10, { ...cold, warmth: 9 });
    expect(has(v, 'hypo')).toBe(true);
    expect(feels(v)).toBe('frozen');
    expect(r.hurt).toBe(0);
    expect(r.sapped).toBeGreaterThan(0.6);
    expect(healthOf(v)).toBeLessThan(99.4);
    expect(v.hp).toBeCloseTo(healthOf(v), 5);
    expect(v.capWhy).toBe('cold');
    expect(speedFactor(v)).toBeCloseTo(0.75, 5);
    // warm again: climbs at 0.20 °C/s, frost clears immediately upon crossing 32.5 °C (hypoLinger = 0)
    run(v, 25, { ambientC: 25 });
    expect(v.temp).toBeGreaterThan(32.5);
    expect(has(v, 'hypo')).toBe(false);
    // drunk: no cold immunity — alcohol accelerates cold loss in freezing air (P2-4, checked in unsaturated regime)
    const sober = newVitals();
    const d = newVitals();
    drink(d, 'alcohol', 0.1);
    run(sober, 20, { ambientC: 10, warmth: 0 });
    run(d, 20, { ambientC: 10, warmth: 0 });
    expect(has(d, 'drunk')).toBe(true);
    expect(d.temp).toBeLessThan(sober.temp);
  });

  it('the heat: smoothstep clothing heat line protects AC cabs, 2-tier M3 §9.2 thresholds (38.5 warn / 40.5 danger), continuous thirst 1-3x, progressive cap drain', () => {
    expect(airLines(4, false)).toEqual({ cold: 14, hot: 33.5 - 0.25 * 4 });
    expect(airLines(40, false, VITALS, 40).hot).toBeCloseTo(23.5, 9);
    // smoothstep protects thick winter coat inside 22 °C AC cab
    expect(airLines(35, false, VITALS, 22).hot).toBeCloseTo(33.5, 9);
    // wet chill uses wetColdBase = 16 and wetShiftCap = 8 (effC undefined defaults to 12 °C gap -> 8 °C shift; 19 °C rain safe)
    expect(airLines(4, true)).toEqual({ cold: 22, hot: 33.5 - 0.25 * 4 });
    expect(airLines(0, true, VITALS, 19).cold).toBeLessThanOrEqual(19);
    const desert = { ambientC: 32, sunLoadC: 8 }; // effC = 40 °C desert sun
    const bare = newVitals();
    const coat = newVitals();
    let sBare = 0;
    while (!has(bare, 'heat') && sBare < 200) {
      bare.food = bare.water = 100;
      stepVitals(bare, { ...AIR, ...desert, warmth: 0, dt: 0.5 });
      sBare += 0.5;
    }
    let sCoat = 0;
    while (!has(coat, 'heat') && sCoat < 200) {
      coat.food = coat.water = 100;
      stepVitals(coat, { ...AIR, ...desert, warmth: 35, dt: 0.5 });
      sCoat += 0.5;
    }
    // M3 §9.2: heatAbove 40.5, heatGain 0.0032, maxHeat 0.04, heatPerWarmth 0.25 -> bare ~144 s, winter coat ~75 s
    expect(sBare).toBeGreaterThan(135);
    expect(sBare).toBeLessThan(155);
    expect(sCoat).toBeGreaterThan(68);
    expect(sCoat).toBeLessThan(82);
    // heat-struck: progressive acute cap drain (0.06 + 0.24*sev), slower on one's feet
    const r = run(bare, 10, { ...desert, warmth: 0 });
    expect(r.sapped).toBeGreaterThan(0.6);
    expect(bare.capWhy).toBe('heat');
    expect(speedFactor(bare)).toBeCloseTo(0.85, 5);
    // continuous thirst multiplier in 40 °C bare (Δhot = 6.5 -> ~1.52x, plus +15% Tier-1 warm penalty)
    const a = newVitals();
    const b = newVitals();
    run(a, 100, { ambientC: 22, warmth: 0 });
    run(b, 100, { ...desert, warmth: 0 });
    expect((100 - b.water) / (100 - a.water)).toBeGreaterThan(1.45);
    expect((100 - b.water) / (100 - a.water)).toBeLessThan(1.9);
    // out of it (shade / AC cab): cools cleanly back to 37.5 °C; water drunk cools too
    const hot = newVitals();
    hot.temp = 39.6;
    run(hot, 30, { ambientC: 22, inAcCab: true });
    expect(hot.temp).toBe(37.5);
    const w = newVitals();
    w.temp = 39.4;
    w.water = 20;
    drink(w, 'water', 0.5);
    run(w, 5.1, { ambientC: 25, warmth: 4 });
    expect(w.temp).toBeLessThan(38.4);
    // (a warming never heats a body that is not cold, nor does coffee)
    const c = newVitals();
    drink(c, 'coffee', 0.5);
    medicate(c, 0, 5);
    run(c, 70, { ambientC: 25 });
    expect(c.temp).toBe(37.5);
  });

  it('ill: health off 1 every 30 s (15 s badly), life down with it only when it is above it', () => {
    const v = newVitals();
    v.effects.sick1 = 240;
    v.hp = 60;
    const r = run(v, 240);
    expect(r.sapped).toBe(8);
    expect(r.hurt).toBe(0);
    expect(healthOf(v)).toBe(92);
    expect(v.capWhy).toBe('sick');
    expect(v.hp).toBeGreaterThanOrEqual(60);
    expect(v.hp).toBeLessThanOrEqual(92);
    const full = newVitals();
    full.effects.sick2 = 60;
    run(full, 60);
    expect(healthOf(full)).toBe(96);
    expect(full.hp).toBe(96);
  });

  it('what mends: bed/seat slow sleep recovery, a dish, a first-aid box, and acute cap slow regen when well (up to deathCap)', () => {
    const bed = newVitals();
    bed.cap = 50;
    bed.hp = 20;
    bed.energy = 0;
    sleep(bed, 6, VITALS, 100, true);
    expect(healthOf(bed)).toBe(80);
    expect(bed.hp).toBe(44);
    const seat = newVitals();
    seat.cap = 50;
    seat.hp = 20;
    sleep(seat, 8, VITALS, 100, false);
    expect(healthOf(seat)).toBe(66);
    expect(seat.hp).toBe(52);
    // a three-star dish (6) and a first-aid box (30): over gainOver, never over the whole
    const d = newVitals();
    d.cap = 60;
    d.hp = 60;
    mend(d, 6);
    run(d, 5.1);
    expect(healthOf(d)).toBeCloseTo(66, 1);
    mend(d, 30);
    mend(d, 30);
    run(d, 5.1);
    expect(healthOf(d)).toBe(100);
    // well: +1 acute cap every 180 s (never heals deathCap); not when hungry, not in the cold
    const well = newVitals();
    well.cap = 80;
    well.hp = 80;
    run(well, 360);
    expect(healthOf(well)).toBeCloseTo(82, 1);
    const poor = newVitals();
    poor.cap = 80;
    poor.hp = 80;
    poor.food = 50;
    run(poor, 360);
    expect(healthOf(poor)).toBe(80);
    const chilled = newVitals();
    chilled.cap = 80;
    chilled.hp = 80;
    run(chilled, 60, { ambientC: 11, warmth: 4 });
    expect(healthOf(chilled)).toBe(80);
  });

  it('a meal gives its food and life over gainOver; water quenches 10 a tenth of a litre', () => {
    const v = newVitals();
    v.food = 60;
    v.hp = 50;
    eat(v, 30, 4);
    run(v, 5.1);
    expect(v.food).toBeCloseTo(90 - VITALS.foodDrain * 5.1, 1);
    // (its four, and +1/60s passive regen in the while)
    expect(v.hp).toBeCloseTo(54 + 5.1 / 60, 1);
    const w = newVitals();
    w.water = 20;
    drink(w, 'water', 0.33);
    run(w, 5.1);
    expect(w.water).toBeCloseTo(53 - VITALS.waterDrain * 5.1, 1);
  });

  it("medicine: painkillers at once and never over one's health, a warming patch warms cold body", () => {
    const v = newVitals();
    v.hp = 40;
    medicate(v, 40, 0);
    expect(v.hp).toBe(80);
    v.cap = 90;
    medicate(v, 40, 0);
    expect(v.hp).toBe(90);
    v.temp = 31;
    medicate(v, 0, 5);
    run(v, 5.1, { ambientC: 10, warmth: 5 });
    expect(v.temp).toBeGreaterThan(35.5);
  });

  it('an energy drink hydrates & feeds (its burst speed superpower lives in Buffs)', () => {
    const v = newVitals();
    drink(v, 'energy', 0.1);
    const g = v.gains[v.gains.length - 1];
    expect(g.water).toBeGreaterThan(0);
    expect(g.food).toBeGreaterThan(0);
  });

  it('dead with no life left, or no health left; a first-aid box carried brings one up safely without deathCap loss', () => {
    const v = newVitals();
    v.food = 0;
    v.water = 0;
    v.hp = 3;
    const r = run(v, 10);
    expect(r.died).toBe(true);
    expect(r.why).toBe('thirst');
    expect(v.dead).toBe(true);
    revive(v, 30);
    expect(v.dead).toBe(false);
    expect(v.hp).toBe(40);
    expect(v.food).toBe(40);
    expect(v.water).toBe(40);
    // a deadly mushroom: ten of health at once — and the last of it is the end
    const p = newVitals();
    expect(poison(p, 10).sapped).toBe(10);
    expect(healthOf(p)).toBe(90);
    expect(p.hp).toBe(90);
    expect(p.capWhy).toBe('poison');
    p.cap = 8;
    p.hp = 8;
    expect(poison(p, 10).died).toBe(true);
    // frozen to the end: health runs out, and that is what it is put down to
    const f = newVitals();
    f.cap = 1;
    f.hp = 1;
    f.temp = 30;
    const e = run(f, 9, { ambientC: -20, warmth: 0 });
    expect(e.died).toBe(true);
    expect(e.why).toBe('cold');
    // up again from that with safe temp and floor health
    revive(f, 30);
    expect(healthOf(f)).toBe(40);
    expect(f.temp).toBe(37.5);
    expect(has(f, 'hypo')).toBe(false);
  });

  it('an older save (no health kept, a bladder) reads as full health', () => {
    const old = { ...newVitals(), bladder: 40 } as Vitals & { bladder: number };
    delete old.cap;
    delete old.heatHold;
    delete old.ticks.heat;
    expect(healthOf(old)).toBe(100);
    old.effects.sick1 = 31;
    expect(run(old, 31).sapped).toBe(1);
    expect(old.cap).toBe(99);
  });
});
