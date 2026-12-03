/**
 * Every ModCar part (docs/MODCAR.md §2.3). Plain data: what each part is, what it weighs and what it does
 * to the vehicle. Any part fits any mount of its category on any frame; `tags` mark the factory fit of each
 * frame (stock:<frame>) and the fun ones (meme, apoc).
 *
 * Grip arrays follow the ground surfaces of src/core/world/ground.ts:
 * asphalt, gravel, dirt, grass, sand, snow, ice.
 */
import { CANONICAL_FUEL, type Category, type PartDef } from './types';
import { TYRE_LIFE_KM } from './tyres';

/** v10 compact-pacing cruise/idle fuel consumption multiplier (×2 over v9 baseline) */
export const FUEL_BURN_SCALE = 2;

const P = (d: PartDef): PartDef => d;
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const E = (d: PartDef): PartDef =>
  d.engine
    ? {
        ...d,
        engine: {
          ...d.engine,
          fuel: CANONICAL_FUEL,
          lPerKWh: round3(d.engine.lPerKWh * FUEL_BURN_SCALE),
          idleLph: round3(d.engine.idleLph * FUEL_BURN_SCALE),
        },
      }
    : d;

// ------------------------------------------------------------------ engines

const ENGINES: PartDef[] = [
  E({
    id: 'eng_mower',
    cat: 'engine',
    name: { zh: '割草机单缸', en: 'Lawnmower single' },
    mass: 22,
    carry: 'medium',
    tags: ['meme'],
    engine: {
      curve: [
        [1200, 9],
        [2000, 11.5],
        [2800, 12.3],
        [3400, 12],
        [3600, 11.6],
        [3800, 0],
      ],
      idle: 1200,
      redline: 3600,
      brakeNm: 2,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.6,
      idleLph: 0.8,
      cylinders: 1,
      layout: 'single',
      oilL: 0.6,
      heat: 0.9,
      selfCoolKw: 6,
      turbo: false,
      sound: 'mower',
    },
  }),
  E({
    id: 'eng_single',
    cat: 'engine',
    name: { zh: '单缸 250', en: 'Single 250' },
    mass: 32,
    carry: 'medium',
    tags: ['stock:moto'],
    engine: {
      curve: [
        [1300, 12],
        [3000, 17],
        [5000, 20],
        [6500, 21],
        [8000, 19],
        [9000, 16],
        [9400, 0],
      ],
      idle: 1300,
      redline: 9000,
      brakeNm: 4,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.35,
      idleLph: 0.9,
      cylinders: 1,
      layout: 'single',
      oilL: 1.4,
      heat: 1.0,
      selfCoolKw: 14,
      turbo: false,
      sound: 'single',
    },
  }),
  E({
    id: 'eng_2t',
    cat: 'engine',
    name: { zh: '二冲程双缸', en: 'Two-stroke twin' },
    mass: 38,
    carry: 'medium',
    tags: ['meme'],
    engine: {
      curve: [
        [1500, 8],
        [3500, 14],
        [5500, 22],
        [7000, 29],
        [8000, 30],
        [9000, 26],
        [9500, 22],
        [9900, 0],
      ],
      idle: 1500,
      redline: 9500,
      brakeNm: 3,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.9,
      idleLph: 1.2,
      cylinders: 2,
      layout: 'twin',
      oilL: 0,
      heat: 1.1,
      selfCoolKw: 22,
      turbo: false,
      sound: '2t',
    },
  }),
  E({
    id: 'eng_i4',
    cat: 'engine',
    name: { zh: '直列四缸 1.3', en: 'Inline-four 1.3' },
    mass: 115,
    carry: 'large',
    tags: ['stock:sedan'],
    engine: {
      curve: [
        [800, 55],
        [1500, 70],
        [2500, 82],
        [3400, 88],
        [4500, 84],
        [5600, 75],
        [6200, 64],
        [6500, 0],
      ],
      idle: 850,
      redline: 6200,
      brakeNm: 16,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.55,
      idleLph: 2.4,
      cylinders: 4,
      layout: 'inline',
      oilL: 3.5,
      heat: 0.95,
      turbo: true,
      sound: 'i4',
    },
  }),
  E({
    id: 'eng_i4d',
    cat: 'engine',
    name: { zh: '直列四缸 2.4', en: 'Inline-four 2.4' },
    mass: 185,
    carry: 'large',
    tags: ['stock:pickup', 'stock:snail'],
    engine: {
      curve: [
        [700, 120],
        [1200, 150],
        [1800, 172],
        [2200, 180],
        [3000, 170],
        [3800, 150],
        [4400, 125],
        [4600, 0],
      ],
      idle: 750,
      redline: 4400,
      brakeNm: 28,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.2,
      idleLph: 2.2,
      cylinders: 4,
      layout: 'inline',
      oilL: 5.5,
      heat: 0.9,
      turbo: true,
      sound: 'i4d',
    },
  }),
  E({
    id: 'eng_flat6',
    cat: 'engine',
    name: { zh: '水平对置六缸 2.7', en: 'Flat-six 2.7' },
    mass: 160,
    carry: 'large',
    engine: {
      curve: [
        [900, 140],
        [2000, 185],
        [3500, 212],
        [5000, 225],
        [6000, 195],
        [6800, 170],
        [7200, 150],
        [7500, 0],
      ],
      idle: 950,
      redline: 7200,
      brakeNm: 22,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.5,
      idleLph: 3.2,
      cylinders: 6,
      layout: 'flat',
      oilL: 9,
      heat: 1.0,
      selfCoolKw: 150,
      turbo: true,
      sound: 'flat6',
    },
  }),
  E({
    id: 'eng_v8',
    cat: 'engine',
    name: { zh: 'V8 5.0', en: 'V8 5.0' },
    mass: 235,
    carry: 'large',
    tags: ['stock:elephant'],
    engine: {
      curve: [
        [700, 280],
        [1500, 340],
        [2500, 385],
        [3600, 400],
        [4500, 385],
        [5200, 350],
        [6000, 290],
        [6300, 0],
      ],
      idle: 700,
      redline: 6000,
      brakeNm: 45,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.75,
      idleLph: 5,
      cylinders: 8,
      layout: 'v',
      oilL: 6,
      heat: 1.0,
      turbo: true,
      sound: 'v8',
    },
  }),
  E({
    id: 'eng_d6',
    cat: 'engine',
    name: { zh: '重型直六 6.0', en: 'Heavy six 6.0' },
    mass: 470,
    carry: 'large',
    tags: ['stock:rv', 'stock:rhino', 'stock:camel'],
    engine: {
      curve: [
        [600, 450],
        [1000, 620],
        [1500, 700],
        [2000, 660],
        [2500, 575],
        [2800, 500],
        [3000, 0],
      ],
      idle: 650,
      redline: 2800,
      brakeNm: 80,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.15,
      idleLph: 4,
      cylinders: 6,
      layout: 'inline',
      oilL: 18,
      heat: 0.9,
      turbo: true,
      sound: 'd6',
    },
  }),
  // (docs/MODCAR.md §25: ten more, from a kei car's triple to a V12, a walking tractor's single and two bikes')
  E({
    id: 'eng_i3',
    cat: 'engine',
    name: { zh: '直列三缸 0.66', en: 'Kei triple 0.66' },
    mass: 68,
    carry: 'large',
    engine: {
      curve: [
        [800, 38],
        [2000, 48],
        [3500, 56],
        [5000, 58],
        [6500, 52],
        [7500, 44],
        [7800, 0],
      ],
      idle: 900,
      redline: 7500,
      brakeNm: 9,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.45,
      idleLph: 1.6,
      cylinders: 3,
      layout: 'inline',
      oilL: 2.8,
      heat: 0.95,
      turbo: true,
      sound: 'i3',
    },
  }),
  E({
    id: 'eng_boxer4',
    cat: 'engine',
    name: { zh: '风冷水平对置四缸 1.6', en: 'Air-cooled flat-four 1.6' },
    mass: 105,
    carry: 'large',
    tags: ['stock:van', 'stock:turtle'],
    engine: {
      curve: [
        [800, 70],
        [1500, 90],
        [2800, 106],
        [3600, 102],
        [4200, 94],
        [4600, 80],
        [4900, 0],
      ],
      idle: 850,
      redline: 4600,
      brakeNm: 14,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.7,
      idleLph: 2.4,
      cylinders: 4,
      layout: 'flat',
      oilL: 2.5,
      heat: 1.05,
      selfCoolKw: 45,
      turbo: false,
      sound: 'boxer4',
    },
  }),
  E({
    id: 'eng_i4tc',
    cat: 'engine',
    name: { zh: '双顶置四缸 1.6', en: 'Twin-cam four 1.6' },
    mass: 125,
    carry: 'large',
    tags: ['stock:fox'],
    engine: {
      curve: [
        [900, 95],
        [2500, 118],
        [4000, 135],
        [5800, 149],
        [7000, 140],
        [7600, 128],
        [7900, 0],
      ],
      idle: 950,
      redline: 7600,
      brakeNm: 18,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.55,
      idleLph: 2.6,
      cylinders: 4,
      layout: 'inline',
      oilL: 3.7,
      heat: 1.0,
      turbo: true,
      sound: 'i4tc',
    },
  }),
  E({
    id: 'eng_i6',
    cat: 'engine',
    name: { zh: '直列六缸 3.0', en: 'Straight-six 3.0' },
    mass: 200,
    carry: 'large',
    tags: ['stock:wagon'],
    engine: {
      curve: [
        [700, 200],
        [1800, 250],
        [3000, 275],
        [4000, 285],
        [5000, 275],
        [6000, 245],
        [6500, 215],
        [6800, 0],
      ],
      idle: 700,
      redline: 6500,
      brakeNm: 30,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.6,
      idleLph: 3.6,
      cylinders: 6,
      layout: 'inline',
      oilL: 5.5,
      heat: 0.95,
      turbo: true,
      sound: 'i6',
    },
  }),
  E({
    id: 'eng_v6',
    cat: 'engine',
    name: { zh: 'V6 3.0', en: 'V6 3.0' },
    mass: 175,
    carry: 'large',
    tags: ['stock:goat'],
    engine: {
      curve: [
        [700, 190],
        [1800, 235],
        [3000, 255],
        [4000, 262],
        [5000, 248],
        [5800, 220],
        [6200, 195],
        [6500, 0],
      ],
      idle: 750,
      redline: 6200,
      brakeNm: 28,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.65,
      idleLph: 3.4,
      cylinders: 6,
      layout: 'v',
      oilL: 5,
      heat: 1.0,
      turbo: true,
      sound: 'v6',
    },
  }),
  E({
    id: 'eng_v12',
    cat: 'engine',
    name: { zh: 'V12 5.5', en: 'V12 5.5' },
    mass: 290,
    carry: 'large',
    engine: {
      curve: [
        [700, 360],
        [2000, 440],
        [3200, 500],
        [4500, 520],
        [5500, 505],
        [6500, 450],
        [7000, 400],
        [7300, 0],
      ],
      idle: 700,
      redline: 7000,
      brakeNm: 55,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.9,
      idleLph: 7,
      cylinders: 12,
      layout: 'v',
      oilL: 9,
      heat: 1.05,
      turbo: false,
      sound: 'v12',
    },
  }),
  E({
    id: 'eng_d1',
    cat: 'engine',
    name: { zh: '手扶拖拉机单缸', en: 'Walking-tractor single' },
    mass: 160,
    carry: 'large',
    tags: ['meme'],
    engine: {
      curve: [
        [500, 40],
        [900, 46],
        [1400, 48],
        [1900, 44],
        [2200, 38],
        [2400, 0],
      ],
      idle: 550,
      redline: 2200,
      brakeNm: 12,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.25,
      idleLph: 0.7,
      cylinders: 1,
      layout: 'single',
      oilL: 2.5,
      heat: 1.0,
      selfCoolKw: 10,
      turbo: false,
      sound: 'd1',
    },
  }),
  E({
    id: 'eng_i6d',
    cat: 'engine',
    name: { zh: '重型直六 4.2', en: 'Heavy six 4.2' },
    mass: 300,
    carry: 'large',
    tags: ['stock:buffalo'],
    engine: {
      curve: [
        [650, 190],
        [1200, 250],
        [1800, 280],
        [2200, 285],
        [3000, 260],
        [3600, 230],
        [3800, 0],
      ],
      idle: 650,
      redline: 3600,
      brakeNm: 50,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.2,
      idleLph: 3,
      cylinders: 6,
      layout: 'inline',
      oilL: 8,
      heat: 0.9,
      turbo: true,
      sound: 'i6d',
    },
  }),
  E({
    id: 'eng_moto4',
    cat: 'engine',
    name: { zh: '四缸摩托 0.6', en: 'Bike four 0.6' },
    mass: 58,
    carry: 'large',
    engine: {
      curve: [
        [1300, 30],
        [4000, 40],
        [7000, 52],
        [10500, 62],
        [12500, 56],
        [13500, 48],
        [14000, 0],
      ],
      idle: 1300,
      redline: 13500,
      brakeNm: 8,
      fuel: CANONICAL_FUEL,
      cooling: 'water',
      lPerKWh: 1.6,
      idleLph: 1.4,
      cylinders: 4,
      layout: 'inline',
      oilL: 3.2,
      heat: 1.05,
      turbo: false,
      sound: 'moto4',
    },
  }),
  E({
    id: 'eng_vtwin',
    cat: 'engine',
    name: { zh: 'V 型双缸 1.2', en: 'V-twin 1.2' },
    mass: 90,
    carry: 'large',
    engine: {
      curve: [
        [900, 75],
        [2000, 92],
        [3500, 100],
        [4800, 95],
        [5500, 85],
        [6000, 70],
        [6300, 0],
      ],
      idle: 900,
      redline: 6000,
      brakeNm: 12,
      fuel: CANONICAL_FUEL,
      cooling: 'air',
      lPerKWh: 1.6,
      idleLph: 1.5,
      cylinders: 2,
      layout: 'v',
      oilL: 3.5,
      heat: 1.05,
      selfCoolKw: 50,
      turbo: false,
      sound: 'vtwin',
    },
  }),
];

// ------------------------------------------------------------------ drivetrain and fluids

const DRIVETRAIN: PartDef[] = [
  P({ id: 'gb_3', cat: 'gearbox', name: { zh: '三速变速箱', en: 'Three-speed gearbox' }, mass: 35, carry: 'medium', tags: ['stock:elephant'], gearbox: { ratios: [3.0, 1.6, 1.0], reverse: 3.2, shiftTime: 0.4, efficiency: 0.9 } }),
  P({ id: 'gb_4', cat: 'gearbox', name: { zh: '四速变速箱', en: 'Four-speed gearbox' }, mass: 40, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:camel'], gearbox: { ratios: [3.67, 2.1, 1.36, 1.0], reverse: 3.5, shiftTime: 0.32, efficiency: 0.9 } }),
  P({ id: 'gb_5', cat: 'gearbox', name: { zh: '五速近比变速箱', en: 'Close-ratio five-speed' }, mass: 45, carry: 'medium', tags: ['stock:fox'], gearbox: { ratios: [3.67, 2.45, 1.78, 1.32, 1.0], reverse: 3.4, shiftTime: 0.22, efficiency: 0.92 } }),
  P({ id: 'gb_moto', cat: 'gearbox', name: { zh: '摩托五速', en: 'Motorcycle five-speed' }, mass: 12, carry: 'medium', tags: ['stock:moto'], gearbox: { ratios: [2.6, 1.8, 1.4, 1.15, 0.96], reverse: 0, shiftTime: 0.12, efficiency: 0.92 } }),
  P({ id: 'rad_small', cat: 'radiator', name: { zh: '小水箱', en: 'Small radiator' }, mass: 5, carry: 'medium', radiator: { coolKw: 40, coolantL: 3 } }),
  P({ id: 'rad_std', cat: 'radiator', name: { zh: '水箱', en: 'Radiator' }, mass: 8, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail'], radiator: { coolKw: 75, coolantL: 5 } }),
  P({ id: 'rad_big', cat: 'radiator', name: { zh: '加大水箱', en: 'Big radiator' }, mass: 13, carry: 'medium', tags: ['stock:rv', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], radiator: { coolKw: 140, coolantL: 9 } }),
  P({ id: 'bat_moto', cat: 'battery', name: { zh: '摩托电瓶', en: 'Motorcycle battery' }, mass: 3, carry: 'small', tags: ['stock:moto'], battery: { kWh: 0.15 } }),
  P({ id: 'bat_std', cat: 'battery', name: { zh: '电瓶', en: 'Battery' }, mass: 14, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo'], battery: { kWh: 0.6 } }),
  P({ id: 'bat_truck', cat: 'battery', name: { zh: '大电瓶', en: 'Truck battery' }, mass: 26, carry: 'medium', tags: ['stock:rv', 'stock:rhino', 'stock:elephant', 'stock:camel'], battery: { kWh: 1.2 } }),
  // (v8 unified single battery: deep-cycle 2.4 kWh battery fits every vehicle's standard battery mount; half cycle wear under B7)
  P({ id: 'bat_house', cat: 'battery', name: { zh: '深循环大电瓶', en: 'Deep-cycle battery' }, mass: 32, carry: 'medium', tags: [], battery: { kWh: 2.4, deepCycle: true } }),
  P({ id: 'tank_moto', cat: 'fuelTank', name: { zh: '摩托油箱', en: 'Motorcycle tank' }, mass: 5, carry: 'medium', tags: ['stock:moto'], fuelTank: { litres: 13 } }),
  P({ id: 'tank_std', cat: 'fuelTank', name: { zh: '油箱', en: 'Fuel tank' }, mass: 9, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo'], fuelTank: { litres: 45 } }),
  P({ id: 'tank_big', cat: 'fuelTank', name: { zh: '大油箱', en: 'Big fuel tank' }, mass: 16, carry: 'large', tags: ['stock:rv', 'stock:rhino'], fuelTank: { litres: 90 } }),
  P({ id: 'tank_elephant', cat: 'fuelTank', name: { zh: '重卡大油箱', en: 'Heavy RV tank' }, mass: 22, carry: 'large', model: 'parts/tank_big', tags: ['stock:elephant'], fuelTank: { litres: 140 } }),
  P({ id: 'tank_camel', cat: 'fuelTank', name: { zh: '校车大油箱', en: 'Bus fuel tank' }, mass: 20, carry: 'large', model: 'parts/tank_big', tags: ['stock:camel'], fuelTank: { litres: 130 } }),
  P({ id: 'tank_drum', cat: 'fuelTank', name: { zh: '汽油桶', en: 'Oil-drum tank' }, mass: 18, carry: 'large', tags: ['meme', 'apoc'], fuelTank: { litres: 200 } }),
  P({ id: 'exh_stock', cat: 'exhaust', name: { zh: '原装排气', en: 'Stock exhaust' }, mass: 9, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], exhaust: { torque: 1.0, loud: 1.0 } }),
  P({ id: 'exh_sport', cat: 'exhaust', name: { zh: '运动排气', en: 'Sport exhaust' }, mass: 8, carry: 'medium', tags: ['stock:fox'], exhaust: { torque: 1.1, loud: 1.6 } }),
  P({ id: 'exh_side', cat: 'exhaust', name: { zh: '侧排管', en: 'Side stacks' }, mass: 10, carry: 'medium', tags: ['apoc'], exhaust: { torque: 1.14, loud: 2.4 } }),
  P({ id: 'exh_moto', cat: 'exhaust', name: { zh: '摩托排气', en: 'Motorcycle exhaust' }, mass: 4, carry: 'medium', tags: ['stock:moto'], exhaust: { torque: 1.0, loud: 1.2 } }),
  P({ id: 'turbo_small', cat: 'turbo', name: { zh: '小涡轮', en: 'Small turbo' }, mass: 8, carry: 'small', turbo: { boost: 1.28, spoolRpm: 2600, lag: 0.7 } }),
  // (bigger ones push harder and wake later: §26)
  P({ id: 'turbo_mid', cat: 'turbo', name: { zh: '中号涡轮', en: 'Medium turbo' }, mass: 11, carry: 'medium', turbo: { boost: 1.45, spoolRpm: 3000, lag: 1.0 } }),
  P({ id: 'turbo_big', cat: 'turbo', name: { zh: '大涡轮', en: 'Big turbo' }, mass: 16, carry: 'medium', tags: ['apoc'], turbo: { boost: 1.7, spoolRpm: 3600, lag: 1.5 } }),
];

// ------------------------------------------------------------------ wheels

const NO_TYRE_GRIP = [0.35, 0.4, 0.42, 0.35, 0.3, 0.25, 0.12];

const WHEELS: PartDef[] = [
  P({ id: 'rim_steel13', cat: 'rim', name: { zh: '钢圈 13 寸', en: 'Steel rim 13"' }, mass: 7, carry: 'medium', tags: ['stock:sedan', 'stock:wagon', 'stock:trailer'], rim: { radius: 0.165, width: 0.13, tire: true, grip: NO_TYRE_GRIP, rr: 3 } }),
  P({ id: 'rim_alloy15', cat: 'rim', name: { zh: '铝圈 15 寸', en: 'Alloy rim 15"' }, mass: 6, carry: 'medium', tags: ['stock:fox'], rim: { radius: 0.19, width: 0.17, tire: true, grip: NO_TYRE_GRIP, rr: 3, profile: 0.72, gripMul: 1.06 } }),
  P({ id: 'rim_off16', cat: 'rim', name: { zh: '越野钢圈 16 寸', en: 'Off-road rim 16"' }, mass: 11, carry: 'medium', tags: ['stock:pickup', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:snail', 'stock:buffalo'], rim: { radius: 0.203, width: 0.2, tire: true, grip: NO_TYRE_GRIP, rr: 3 } }),
  P({ id: 'rim_moto18', cat: 'rim', name: { zh: '摩托辐条圈 18 寸', en: 'Spoked motorcycle rim 18"' }, mass: 4, carry: 'medium', tags: ['stock:moto'], rim: { radius: 0.229, width: 0.07, tire: true, grip: NO_TYRE_GRIP, rr: 3 } }),
  P({ id: 'rim_truck19', cat: 'rim', name: { zh: '卡车钢圈 19.5 寸', en: 'Truck rim 19.5"' }, mass: 16, carry: 'medium', tags: ['stock:rv', 'stock:rhino', 'stock:elephant', 'stock:camel'], rim: { radius: 0.25, width: 0.2, tire: true, grip: NO_TYRE_GRIP, rr: 3 } }),
  P({ id: 'rim_dually', cat: 'rim', name: { zh: '双轮钢圈', en: 'Dual rear rims' }, mass: 32, carry: 'large', tags: ['stock:rv', 'stock:elephant', 'stock:camel'], rim: { radius: 0.25, width: 0.42, tire: true, grip: NO_TYRE_GRIP, rr: 3, dual: true } }),
  P({ id: 'rim_cart', cat: 'rim', name: { zh: '购物车轮', en: 'Shopping-trolley wheel' }, mass: 0.6, carry: 'small', tags: ['meme'], rim: { radius: 0.065, width: 0.04, tire: false, grip: [0.55, 0.45, 0.4, 0.3, 0.2, 0.3, 0.3], rr: 2.2 } }),
  P({ id: 'tire_road', cat: 'tire', name: { zh: '公路胎', en: 'Road tyre' }, mass: 8, carry: 'medium', tags: ['stock:sedan', 'stock:van', 'stock:turtle', 'stock:wagon', 'stock:trailer'], tire: { sidewall: 0.12, width: 0.155, grip: [1.0, 0.92, 0.92, 0.85, 0.8, 0.85, 0.9], rr: 1.0, life: TYRE_LIFE_KM.road, noise: 1.0 } }),
  P({ id: 'tire_whitewall', cat: 'tire', name: { zh: '白边胎', en: 'Whitewall tyre' }, mass: 8, carry: 'medium', tire: { sidewall: 0.12, width: 0.16, grip: [0.98, 0.9, 0.9, 0.83, 0.78, 0.83, 0.88], rr: 1.0, life: 33, noise: 1.0 } }),
  P({ id: 'tire_offroad', cat: 'tire', name: { zh: '越野胎', en: 'Off-road tyre' }, mass: 13, carry: 'medium', tags: ['stock:pickup'], tire: { sidewall: 0.14, width: 0.235, grip: [0.94, 1.12, 1.15, 1.22, 1.15, 1.08, 0.92], rr: 1.12, life: TYRE_LIFE_KM.offroad, roughWear: 0.7, noise: 1.6 } }),
  P({ id: 'tire_snow', cat: 'tire', name: { zh: '雪地胎', en: 'Snow tyre' }, mass: 9, carry: 'medium', tire: { sidewall: 0.12, width: 0.175, grip: [0.94, 1.0, 1.0, 1.0, 0.95, 1.45, 1.6], rr: 1.06, life: 36, roughWear: 1.1, noise: 1.3 } }),
  P({ id: 'tire_slick', cat: 'tire', name: { zh: '光头赛车胎', en: 'Racing slick' }, mass: 9, carry: 'medium', tire: { sidewall: 0.09, width: 0.225, grip: [1.28, 0.75, 0.7, 0.55, 0.6, 0.45, 0.6], rr: 0.92, life: 18, roughWear: 2.2, noise: 0.8 } }),
  P({ id: 'tire_tractor', cat: 'tire', name: { zh: '拖拉机胎', en: 'Tractor tyre' }, mass: 38, carry: 'large', tags: ['meme', 'apoc'], tire: { sidewall: 0.3, width: 0.32, grip: [0.68, 1.15, 1.25, 1.55, 1.35, 1.2, 0.7], rr: 1.45, life: 68, roughWear: 0.6, noise: 2.4 } }),
  P({ id: 'tire_moto', cat: 'tire', name: { zh: '摩托胎', en: 'Motorcycle tyre' }, mass: 3, carry: 'medium', tags: ['stock:moto'], tire: { sidewall: 0.08, width: 0.1, grip: [1.05, 0.9, 0.88, 0.8, 0.75, 0.8, 0.85], rr: 0.85, life: 34, roughWear: 1.4, noise: 0.7 } }),
  P({ id: 'tire_truck', cat: 'tire', name: { zh: '卡车胎', en: 'Truck tyre' }, mass: 16, carry: 'medium', tags: ['stock:rv', 'stock:snail', 'stock:elephant', 'stock:camel'], tire: { sidewall: 0.14, width: 0.215, grip: [0.97, 1.0, 1.0, 0.95, 0.9, 0.92, 0.9], rr: 1.02, life: TYRE_LIFE_KM.truck, roughWear: 1.0, noise: 1.2 } }),
  // (docs/MODCAR.md §26: six more — an economy tyre, a sport one, all-terrain and mud-terrain, studs for ice, a knobbly bike tyre)
  P({ id: 'tire_eco', cat: 'tire', name: { zh: '省油胎', en: 'Eco tyre' }, mass: 7, carry: 'medium', tire: { sidewall: 0.12, width: 0.145, grip: [0.93, 0.86, 0.85, 0.78, 0.72, 0.8, 0.86], rr: 0.8, life: 46, roughWear: 1.3, noise: 0.75 } }),
  P({ id: 'tire_sport', cat: 'tire', name: { zh: '运动胎', en: 'Sport tyre' }, mass: 9, carry: 'medium', tags: ['stock:fox'], tire: { sidewall: 0.1, width: 0.205, grip: [1.14, 0.88, 0.85, 0.75, 0.7, 0.72, 0.8], rr: 1.0, life: 28, roughWear: 1.6, noise: 1.05 } }),
  P({ id: 'tire_at', cat: 'tire', name: { zh: '全地形胎', en: 'All-terrain tyre' }, mass: 12, carry: 'medium', tags: ['stock:buffalo'], tire: { sidewall: 0.13, width: 0.215, grip: [0.97, 1.06, 1.08, 1.1, 1.06, 1.04, 0.92], rr: 1.06, life: TYRE_LIFE_KM.offroad, roughWear: 0.85, noise: 1.3 } }),
  P({ id: 'tire_mud', cat: 'tire', name: { zh: '泥地胎', en: 'Mud-terrain tyre' }, mass: 17, carry: 'medium', tags: ['stock:goat', 'stock:rhino'], tire: { sidewall: 0.16, width: 0.255, grip: [0.86, 1.12, 1.25, 1.35, 1.1, 1.12, 0.82], rr: 1.22, life: 44, roughWear: 0.6, noise: 2.0 } }),
  P({ id: 'tire_studded', cat: 'tire', name: { zh: '钉胎', en: 'Studded tyre' }, mass: 10, carry: 'medium', tire: { sidewall: 0.12, width: 0.175, grip: [0.9, 1.0, 1.0, 0.98, 0.92, 1.5, 2.1], rr: 1.08, life: 34, roughWear: 1.2, noise: 1.8 } }),
  P({ id: 'tire_moto_off', cat: 'tire', name: { zh: '越野摩托胎', en: 'Knobbly bike tyre' }, mass: 4, carry: 'medium', tags: ['for:moto'], tire: { sidewall: 0.09, width: 0.11, grip: [0.86, 1.15, 1.25, 1.3, 1.2, 1.1, 0.78], rr: 1.05, life: 28, roughWear: 0.7, noise: 1.4 } }),
];

// ------------------------------------------------------------------ the axles (docs/MODCAR.md §22)

// (a set for an axle: both its struts, both its brakes; the weight is the pair's)
const AXLES: PartDef[] = [
  P({ id: 'susp_stock', cat: 'suspension', name: { zh: '原厂悬挂', en: 'Stock suspension' }, mass: 16, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], suspension: { spring: 1, damping: 1, travel: 1, antiRoll: 1, lift: 0 } }),
  P({ id: 'susp_soft', cat: 'suspension', name: { zh: '软悬挂', en: 'Soft suspension' }, mass: 15, carry: 'medium', tags: ['stock:wagon'], suspension: { spring: 0.7, damping: 0.7, travel: 1.1, antiRoll: 0.55, lift: -0.02 } }),
  P({ id: 'susp_sport', cat: 'suspension', name: { zh: '运动悬挂', en: 'Sport suspension' }, mass: 14, carry: 'medium', suspension: { spring: 1.7, damping: 1.55, travel: 0.75, antiRoll: 2.0, lift: -0.045 } }),
  P({ id: 'susp_lift', cat: 'suspension', name: { zh: '越野加高悬挂', en: 'Lift kit' }, mass: 21, carry: 'medium', suspension: { spring: 1.1, damping: 1.25, travel: 1.6, antiRoll: 0.8, lift: 0.1 } }),
  P({ id: 'susp_leaf', cat: 'suspension', name: { zh: '加强钢板弹簧', en: 'Heavy-duty leaf springs' }, mass: 30, carry: 'large', suspension: { spring: 1.8, damping: 1.2, travel: 0.95, antiRoll: 1.3, lift: 0.03 } }),
  P({ id: 'brakes_drum', cat: 'brakes', name: { zh: '鼓刹', en: 'Drum brakes' }, mass: 16, carry: 'medium', tags: ['stock:van', 'stock:turtle', 'stock:snail', 'stock:rhino'], brakes: { kind: 'drum', power: 0.72 } }),
  P({ id: 'brakes_disc', cat: 'brakes', name: { zh: '盘刹', en: 'Disc brakes' }, mass: 14, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:goat', 'stock:wagon', 'stock:buffalo', 'stock:elephant', 'stock:camel'], brakes: { kind: 'disc', power: 1 } }),
  P({ id: 'brakes_vented', cat: 'brakes', name: { zh: '通风盘刹', en: 'Vented disc brakes' }, mass: 16, carry: 'medium', tags: ['stock:fox'], brakes: { kind: 'vented', power: 1.26 } }),
  P({ id: 'brakes_sport', cat: 'brakes', name: { zh: '运动刹车', en: 'Sport brakes' }, mass: 15, carry: 'medium', brakes: { kind: 'drilled', power: 1.42 } }),
  P({ id: 'brakes_moto', cat: 'brakes', name: { zh: '摩托碟刹', en: 'Motorcycle disc brake' }, mass: 3, carry: 'small', tags: ['stock:moto'], brakes: { kind: 'disc', power: 1 } }),
  P({ id: 'diff_open', cat: 'diff', name: { zh: '开放式差速器', en: 'Open differential' }, mass: 28, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], diff: { kind: 'open', bias: 1.25 } }),
  P({ id: 'diff_lsd', cat: 'diff', name: { zh: '限滑差速器', en: 'Limited-slip differential' }, mass: 30, carry: 'medium', tags: ['stock:fox'], diff: { kind: 'lsd', bias: 2.8 } }),
  P({ id: 'diff_locked', cat: 'diff', name: { zh: '锁止差速器', en: 'Locked differential' }, mass: 31, carry: 'medium', diff: { kind: 'locked', bias: 0 } }),
];

// ------------------------------------------------------------------ the cab

// (a steering wheel's ratio is how far it turns for the road wheels' angle, as Nomad Drive's: 1.5 for the standard
// wheel; the others keep the proportions their old 18, 12 and 28 to 1 had to its 16)
const CAB: PartDef[] = [
  P({ id: 'steer_std', cat: 'steering', name: { zh: '方向盘', en: 'Steering wheel' }, mass: 3, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], steering: { ratio: 1.5, playDeg: 1.5, rate: 1 } }),
  P({ id: 'steer_bad', cat: 'steering', name: { zh: '破方向盘', en: 'Worn steering wheel' }, mass: 3, carry: 'small', steering: { ratio: (1.5 * 18) / 16, playDeg: 8, rate: 0.85 } }),
  P({ id: 'steer_sport', cat: 'steering', name: { zh: '运动方向盘', en: 'Sport steering wheel' }, mass: 2, carry: 'small', tags: ['stock:fox'], steering: { ratio: (1.5 * 12) / 16, playDeg: 0.3, rate: 1.25 } }),
  P({ id: 'steer_bar', cat: 'steering', name: { zh: '车把', en: 'Handlebar' }, mass: 3, carry: 'small', tags: ['stock:moto'], steering: { ratio: 1, playDeg: 0.5, rate: 1.35, bar: true } }),
  P({ id: 'steer_ship', cat: 'steering', name: { zh: '船舵', en: "Ship's wheel" }, mass: 9, carry: 'medium', tags: ['meme'], steering: { ratio: (1.5 * 28) / 16, playDeg: 3, rate: 0.55 } }),
  P({ id: 'seat_bucket', cat: 'seat', name: { zh: '座椅', en: 'Bucket seat' }, mass: 16, carry: 'medium', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], seat: { eyeUp: 0.9, eyeBack: 0.16, comfort: 0.6 } }),
  P({ id: 'seat_bench', cat: 'seat', name: { zh: '长条座椅', en: 'Bench seat' }, mass: 24, carry: 'large', tags: ['stock:sedan', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:buffalo'], seat: { eyeUp: 0.88, eyeBack: 0.16, comfort: 0.7 } }),
  P({ id: 'seat_race', cat: 'seat', name: { zh: '赛车座椅', en: 'Racing seat' }, mass: 9, carry: 'medium', seat: { eyeUp: 0.8, eyeBack: 0.2, comfort: 0.5 } }),
  P({ id: 'seat_toilet', cat: 'seat', name: { zh: '马桶', en: 'Toilet' }, mass: 28, carry: 'large', tags: ['meme'], seat: { eyeUp: 1.0, eyeBack: 0.18, comfort: 0.3 } }),
  P({ id: 'seat_armchair', cat: 'seat', name: { zh: '单人沙发', en: 'Armchair' }, mass: 30, carry: 'large', tags: ['meme'], seat: { eyeUp: 0.94, eyeBack: 0.2, comfort: 0.95 } }),
  P({ id: 'seat_office', cat: 'seat', name: { zh: '办公椅', en: 'Office chair' }, mass: 14, carry: 'medium', tags: ['meme'], seat: { eyeUp: 1.02, eyeBack: 0.12, comfort: 0.7, swivel: true } }),
  P({ id: 'seat_saddle', cat: 'seat', name: { zh: '摩托坐垫', en: 'Motorcycle saddle' }, mass: 3, carry: 'small', tags: ['stock:moto'], seat: { eyeUp: 0.86, eyeBack: 0.05, comfort: 0.4 } }),
  P({ id: 'seat_crate', cat: 'seat', name: { zh: '木箱', en: 'Wooden crate' }, mass: 6, carry: 'medium', tags: ['meme'], seat: { eyeUp: 0.96, eyeBack: 0.05, comfort: 0.15 } }),
  P({ id: 'radio_tape', cat: 'radio', name: { zh: '卡带机', en: 'Tape deck' }, mass: 2, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:snail', 'stock:camel', 'stock:rv', 'stock:wagon', 'stock:fox', 'stock:buffalo', 'stock:rhino', 'stock:elephant'], radio: { tape: true, watts: 12 } }),
  P({ id: 'hb_stock', cat: 'handbrake', name: { zh: '手刹', en: 'Handbrake' }, mass: 2, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], handbrake: { strength: 1 } }),
  P({ id: 'hb_drift', cat: 'handbrake', name: { zh: '漂移长杆手刹', en: 'Drift handbrake' }, mass: 3, carry: 'small', handbrake: { strength: 1.6 } }),
  P({ id: 'gl_stock', cat: 'gearLever', name: { zh: '挡杆', en: 'Gear lever' }, mass: 1, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], gearLever: { shift: 1 } }),
  // a motorcycle changes gear with its left foot
  P({ id: 'gl_foot', cat: 'gearLever', name: { zh: '脚踩换挡杆', en: 'Foot shifter' }, mass: 0.6, carry: 'small', tags: ['stock:moto'], gearLever: { shift: 0.8 } }),
  P({ id: 'gl_short', cat: 'gearLever', name: { zh: '短行程挡杆', en: 'Short shifter' }, mass: 1, carry: 'small', tags: ['stock:fox'], gearLever: { shift: 0.7 } }),
  P({ id: 'ign_key', cat: 'ignition', name: { zh: '钥匙点火开关', en: 'Key ignition' }, mass: 0.3, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:moto', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], ignition: { kind: 'key' } }),
  P({ id: 'ign_button', cat: 'ignition', name: { zh: '一键启动', en: 'Start button' }, mass: 0.3, carry: 'small', ignition: { kind: 'button' } }),
  P({ id: 'horn_beep', cat: 'horn', name: { zh: '喇叭', en: 'Horn' }, mass: 0.8, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:moto', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo'], horn: { sound: 'beep' } }),
  P({ id: 'horn_trumpet', cat: 'horn', name: { zh: '乐曲喇叭', en: 'Musical horn' }, mass: 1.5, carry: 'small', tags: ['meme'], horn: { sound: 'trumpet' } }),
  P({ id: 'horn_air', cat: 'horn', name: { zh: '汽笛', en: 'Air horn' }, mass: 3, carry: 'small', tags: ['stock:rv', 'stock:rhino', 'stock:elephant', 'stock:camel'], horn: { sound: 'air' } }),
];

// ------------------------------------------------------------------ the body

const BODY: PartDef[] = [
  P({ id: 'door_stock', cat: 'door', name: { zh: '车门', en: 'Door' }, mass: 22, carry: 'large', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], panel: { style: 'stock', armor: 0.1, drag: 0, window: true } }),
  P({ id: 'door_rusty', cat: 'door', name: { zh: '锈补丁车门', en: 'Patched rusty door' }, mass: 24, carry: 'large', tags: ['apoc'], panel: { style: 'rusty', armor: 0.05, drag: 0.01, window: true } }),
  P({ id: 'door_armor', cat: 'door', name: { zh: '装甲车门', en: 'Armoured door' }, mass: 48, carry: 'large', tags: ['apoc'], panel: { style: 'armor', armor: 0.6, drag: 0.02, window: true } }),
  P({ id: 'door_cage', cat: 'door', name: { zh: '铁丝网车门', en: 'Wire-cage door' }, mass: 18, carry: 'large', tags: ['apoc'], panel: { style: 'cage', armor: 0.2, drag: 0.03, window: false } }),
  P({ id: 'door_fridge', cat: 'door', name: { zh: '冰箱门', en: 'Fridge door' }, mass: 30, carry: 'large', tags: ['meme'], panel: { style: 'fridge', armor: 0.3, drag: 0.02, window: false } }),
  P({ id: 'hood_stock', cat: 'hood', name: { zh: '引擎盖', en: 'Bonnet' }, mass: 14, carry: 'large', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], panel: { style: 'stock', armor: 0.1, drag: 0, window: false } }),
  P({ id: 'hood_scoop', cat: 'hood', name: { zh: '进气口引擎盖', en: 'Scoop bonnet' }, mass: 15, carry: 'large', panel: { style: 'stock', armor: 0.1, drag: 0.03, window: false, cooling: 0.15 } }),
  P({ id: 'hood_armor', cat: 'hood', name: { zh: '装甲引擎盖', en: 'Armoured bonnet' }, mass: 30, carry: 'large', tags: ['apoc'], panel: { style: 'armor', armor: 0.6, drag: 0.02, window: false } }),
  P({ id: 'trunk_stock', cat: 'trunk', name: { zh: '尾箱盖', en: 'Boot lid' }, mass: 10, carry: 'large', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:trailer', 'stock:camel'], panel: { style: 'stock', armor: 0.1, drag: 0, window: false } }),
  P({ id: 'trunk_armor', cat: 'trunk', name: { zh: '装甲尾箱盖', en: 'Armoured boot lid' }, mass: 24, carry: 'large', tags: ['apoc'], panel: { style: 'armor', armor: 0.6, drag: 0.02, window: false } }),
  P({ id: 'bf_stock', cat: 'bumperFront', name: { zh: '前保险杠', en: 'Front bumper' }, mass: 9, carry: 'large', stretch: true, tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], bumper: { ram: 0.2, drag: 0 } }),
  P({ id: 'bf_bullbar', cat: 'bumperFront', name: { zh: '防撞杠', en: 'Bull bar' }, mass: 22, carry: 'large', stretch: true, tags: ['apoc'], bumper: { ram: 0.55, drag: 0.05 } }),
  P({ id: 'bf_ram', cat: 'bumperFront', name: { zh: '尖刺撞角', en: 'Spiked ram' }, mass: 38, carry: 'large', stretch: true, tags: ['apoc'], bumper: { ram: 0.85, drag: 0.08 } }),
  P({ id: 'bf_plow', cat: 'bumperFront', name: { zh: '推雪铲', en: 'Snow plough' }, mass: 65, carry: 'large', stretch: true, tags: ['apoc'], bumper: { ram: 0.7, drag: 0.25, plow: true } }),
  P({ id: 'br_stock', cat: 'bumperRear', name: { zh: '后保险杠', en: 'Rear bumper' }, mass: 8, carry: 'large', stretch: true, tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:elephant', 'stock:camel'], bumper: { ram: 0.2, drag: 0 } }),
  P({ id: 'br_spikes', cat: 'bumperRear', name: { zh: '尖刺后杠', en: 'Spiked rear bar' }, mass: 20, carry: 'large', stretch: true, tags: ['apoc'], bumper: { ram: 0.6, drag: 0.05 } }),
  P({ id: 'hl_round', cat: 'headlight', name: { zh: '圆大灯', en: 'Round headlamp' }, mass: 1.5, carry: 'small', tags: ['stock:sedan', 'stock:moto', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:snail', 'stock:rhino', 'stock:elephant', 'stock:camel'], lamp: { light: 1, reach: 1, watts: 55 } }),
  P({ id: 'hl_square', cat: 'headlight', name: { zh: '方大灯', en: 'Square headlamp' }, mass: 1.8, carry: 'small', tags: ['stock:pickup', 'stock:rv', 'stock:wagon', 'stock:fox', 'stock:buffalo'], lamp: { light: 1.1, reach: 1.05, watts: 60 } }),
  P({ id: 'hl_spot', cat: 'headlight', name: { zh: '大射灯', en: 'Spotlight' }, mass: 4, carry: 'small', tags: ['apoc'], lamp: { light: 1.8, reach: 1.6, watts: 100 } }),
  P({ id: 'tl_stock', cat: 'taillight', name: { zh: '尾灯', en: 'Tail lamp' }, mass: 0.8, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:rv', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:snail', 'stock:buffalo', 'stock:rhino', 'stock:trailer', 'stock:elephant', 'stock:camel'], lamp: { light: 1, reach: 1, watts: 21 } }),
  P({ id: 'tl_round', cat: 'taillight', name: { zh: '圆尾灯', en: 'Round tail lamp' }, mass: 0.7, carry: 'small', tags: ['stock:moto', 'stock:fox'], lamp: { light: 1, reach: 1, watts: 21 } }),
  P({ id: 'mir_stock', cat: 'mirror', name: { zh: '后视镜', en: 'Mirror' }, mass: 0.8, carry: 'small', tags: ['stock:sedan', 'stock:pickup', 'stock:moto', 'stock:van', 'stock:turtle', 'stock:goat', 'stock:wagon', 'stock:fox', 'stock:buffalo'], mirror: { size: 1 } }),
  P({ id: 'mir_truck', cat: 'mirror', name: { zh: '卡车大镜', en: 'Truck mirror' }, mass: 2.5, carry: 'small', tags: ['stock:rv', 'stock:snail', 'stock:rhino', 'stock:elephant', 'stock:camel'], mirror: { size: 1.8 } }),
  // (a tow hitch under the rear bumper: a trailer's coupling goes on its ball — docs/V3/plan/growth.md §六 2)
  P({ id: 'hitch_ball', cat: 'hitch', name: { zh: '挂钩', en: 'Tow hitch' }, mass: 9, carry: 'medium', tags: [], hitch: { maxKg: 750 } }),
  // (a motorcycle rack in the hitch's place: a tray across the back the Swallow stands in, strapped to its mast — it
  // tows nothing, so it is a trailer or the motorcycle on one hitch, as a carrier in a tow bar's receiver is: J9e)
  P({ id: 'moto_rack', cat: 'hitch', name: { zh: '摩托车架', en: 'Motorcycle rack' }, mass: 24, carry: 'large', tags: [], hitch: { maxKg: 0, motoKg: 300 } }),
  // (an aluminium ladder up the side to the roof: climbed as a building's is, the roof stood on — J9e, core/modcar/ladders.ts)
  P({ id: 'ladder', cat: 'ladder', name: { zh: '梯子', en: 'Ladder' }, mass: 7, carry: 'large', tags: [], ladder: { maxKg: 150 } }),
  P({ id: 'roof_rack', cat: 'roof', name: { zh: '行李架', en: 'Roof rack' }, mass: 18, carry: 'large', tags: ['stock:wagon'], stretch: true, roof: { drag: 0.12 } }),
  P({ id: 'roof_lightbar', cat: 'roof', name: { zh: '车顶灯排', en: 'Light bar' }, mass: 9, carry: 'large', stretch: true, tags: ['apoc'], roof: { drag: 0.06, lightW: 200 } }),
  P({ id: 'roof_solar', cat: 'roof', name: { zh: '太阳能板', en: 'Solar panel' }, mass: 20, carry: 'large', stretch: true, tags: [], roof: { drag: 0.05, solarW: 250 } }),
  P({ id: 'roof_spikes', cat: 'roof', name: { zh: '车顶尖刺', en: 'Roof spikes' }, mass: 25, carry: 'large', stretch: true, tags: ['apoc'], roof: { drag: 0.08, ram: 0.3 } }),
  P({ id: 'arm_plates', cat: 'armor', name: { zh: '钢板装甲', en: 'Steel plates' }, mass: 60, carry: 'large', stretch: true, tags: ['apoc'], armor: { armor: 0.6, drag: 0.02 } }),
  P({ id: 'arm_planks', cat: 'armor', name: { zh: '木板装甲', en: 'Plank armour' }, mass: 25, carry: 'large', stretch: true, tags: ['apoc'], armor: { armor: 0.3, drag: 0.03 } }),
];

export const PARTS: readonly PartDef[] = [...ENGINES, ...DRIVETRAIN, ...WHEELS, ...AXLES, ...CAB, ...BODY];

const BY_ID = new Map(PARTS.map((p) => [p.id, p]));

/** what is inside a car — the seats, the wheel, the key, the levers, the radio: it never gets dirty (docs/V3/plan/hands.md §五) */
export const INSIDE_CATS: ReadonlySet<string> = new Set(['seat', 'steering', 'ignition', 'gearLever', 'radio', 'handbrake']);

/** mechanical powertrain, chassis, wheel, and electrical parts: driven by wear visuals, never road dust / manual cleaning */
export const MECHANICAL_CATS: ReadonlySet<Category> = new Set([
  'engine',
  'turbo',
  'gearbox',
  'radiator',
  'battery',
  'fuelTank',
  'exhaust',
  'tire',
  'rim',
  'suspension',
  'brakes',
  'diff',
  'horn',
]);

function catOf(partOrCat: string | PartDef): string {
  if (typeof partOrCat !== 'string') return partOrCat.cat;
  const p = BY_ID.get(normalizePartId(partOrCat));
  return p ? p.cat : partOrCat;
}

/** a part that stays clean (it goes inside the car) */
export function staysClean(part: string): boolean {
  return INSIDE_CATS.has(partDef(part).cat);
}

/** true if the part or category is a mechanical module (disjoint from INSIDE_CATS) */
export function isMechanicalPart(partOrCat: string | PartDef): boolean {
  return MECHANICAL_CATS.has(catOf(partOrCat) as Category);
}

/** true if the part or category is exterior bodywork/glass that collects road dust and can be manually cleaned/washed */
export function isManuallyCleanable(partOrCat: string | PartDef): boolean {
  const cat = catOf(partOrCat);
  return !INSIDE_CATS.has(cat) && !MECHANICAL_CATS.has(cat as Category);
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** pure target visual wear channels (clamped to [0, 1]) for a mechanical category at damage `dmg` (0 = new .. 1 = ruined) */
export function mechanicalWearVisual(cat: Category, dmg: number): { dirt: number; rust: number; crust: number; wear: number } {
  const d = clamp01(dmg);
  if (d <= 0) return { dirt: 0, rust: 0, crust: 0, wear: 0 };
  switch (cat) {
    case 'engine':
    case 'turbo':
    case 'gearbox':
    case 'fuelTank':
      return {
        dirt: clamp01(0.78 * d),
        rust: clamp01(0.75 * smoothstep(0.15, 0.9, d)),
        crust: clamp01(0.72 * Math.pow(d, 1.1)),
        wear: d,
      };
    case 'radiator':
      return {
        dirt: clamp01(0.78 * d),
        rust: clamp01(0.88 * Math.pow(d, 1.15)),
        crust: clamp01(0.78 * Math.pow(d, 1.1)),
        wear: d,
      };
    case 'tire':
    case 'rim':
      return {
        dirt: clamp01(0.78 * d),
        rust: cat === 'rim' ? clamp01(0.55 * Math.pow(d, 1.2)) : 0,
        crust: clamp01(0.65 * Math.pow(d, 1.2)),
        wear: d,
      };
    case 'battery':
      return {
        dirt: clamp01(0.68 * d),
        rust: clamp01(0.35 * d),
        crust: clamp01(0.68 * d),
        wear: d,
      };
    case 'exhaust':
    case 'suspension':
    case 'brakes':
    case 'diff':
    case 'horn':
      return {
        dirt: clamp01(0.68 * d),
        rust: clamp01(0.9 * d),
        crust: clamp01(0.5 * Math.pow(d, 1.2)),
        wear: d,
      };
    default:
      return { dirt: 0, rust: 0, crust: 0, wear: 0 };
  }
}

/** a part's dirt, crust and rust gone if it stays clean (in place) */
export function keepInsideClean(inst: { part: string; dirt: number; rust: number; crust?: number }): void {
  if (!staysClean(inst.part)) return;
  inst.dirt = 0;
  inst.rust = 0;
  if (inst.crust !== undefined) inst.crust = 0;
}

/** retired part ids mapped to their canonical replacement (for seamless save/URL migration) */
export const RETIRED_PARTS: Readonly<Record<string, string>> = { radio_old: 'radio_tape' };

/** map a retired part id to its canonical replacement; unknown ids pass through unchanged */
export function normalizePartId(id: string): string {
  return Object.prototype.hasOwnProperty.call(RETIRED_PARTS, id) ? RETIRED_PARTS[id] : id;
}

export function partDef(id: string): PartDef {
  const p = BY_ID.get(normalizePartId(id));
  if (!p) throw new Error(`unknown ModCar part "${id}"`);
  return p;
}

export function hasPart(id: string): boolean {
  return BY_ID.has(normalizePartId(id));
}

export function partsOf(cat: Category): PartDef[] {
  return PARTS.filter((p) => p.cat === cat);
}

/**
 * Seconds it takes to fit or take off a part: never more than a second (waiting longer is no fun). By how
 * it is carried - small 0.3, medium 0.5, large 0.7 - and an engine of 100 kg or more from 0.8 up to 1.0
 * with its weight (the heavy D6 takes the whole second). A part may say less.
 */
export function installSeconds(p: PartDef): number {
  const byCarry = p.carry === 'small' ? 0.3 : p.carry === 'medium' ? 0.5 : 0.7;
  const s = p.cat === 'engine' && p.mass >= 100 ? 0.8 + 0.2 * Math.min(1, (p.mass - 100) / 370) : byCarry;
  return Math.min(1, p.installS ?? s);
}

/** seconds to put a tyre on a rim or take it off by hand (lying about) */
export const TYRE_SWAP_S = 0.5;
