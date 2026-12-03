/**
 * The kinds of forage that actually grow across the world's biomes (zero zombie species).
 * Eight wild species that overlap directly with the golden kitchen pantry unify onto their
 * `ing_*` item via `itemId` so picking them puts the exact kitchen ingredient into your hands
 * or foraging basket with zero duplicate items.
 */
import { RAW_EXEMPT_IDS, rawUnsafeEffect } from '../../modcar/items';
import type { Rarity, Text } from '../contracts/base';
import { PERMANENT_DEPLETE_DAYS } from './rules';
import type { ForageCat, ForageKind, ForageWhen, ItemFamily } from './types';

/** what a category's kinds have in common unless a row says otherwise (global zero-stacking: stack = 1) */
const CAT: Readonly<Record<ForageCat, { mass: number; stack: number; perish?: number; regrow: number; tool?: ForageKind['tool']; item: ItemFamily }>> = {
  mushroom: { mass: 0.08, stack: 1, perish: 30, regrow: 2, item: 'mushroom' },
  fruit: { mass: 0.1, stack: 1, perish: 48, regrow: 3, item: 'berries' },
  greens: { mass: 0.08, stack: 1, perish: 30, regrow: 2, item: 'leaves' },
  root: { mass: 0.25, stack: 1, perish: 240, regrow: 5, item: 'root' },
  herb: { mass: 0.03, stack: 1, perish: 72, regrow: 2, item: 'sprig' },
  nut: { mass: 0.1, stack: 1, regrow: 4, item: 'nuts' },
  flower: { mass: 0.02, stack: 1, perish: 60, regrow: 2, item: 'flower' },
  medicinal: { mass: 0.03, stack: 1, perish: 96, regrow: 4, item: 'sprig' },
  shore: { mass: 0.2, stack: 1, perish: 20, regrow: 1, item: 'shell' },
  resource: { mass: 0.4, stack: 1, regrow: 6, item: 'lump' },
};

const STARS: Readonly<Record<Rarity, number>> = { common: 1, uncommon: 2, rare: 3, legendary: 5 };

interface More {
  itemId?: string;
  mass?: number;
  stack?: number;
  /** game hours it keeps; 0: it keeps for ever */
  perish?: number;
  regrow?: number;
  tool?: ForageKind['tool'] | null;
  when?: ForageWhen;
  twin?: string;
  hp?: number;
  effect?: 'sick1' | 'sick2' | 'warm1' | 'warm2';
  item?: ItemFamily;
  tags?: readonly string[];
  glow?: boolean;
}

const ALL: ForageKind[] = [];

function K(id: string, cat: ForageCat, zh: string, en: string, rarity: Rarity, food: number, lo: number, hi: number, colours: readonly [number, number, number], blurb: string, whereZh: string, whereEn: string, o: More = {}): void {
  const c = CAT[cat];
  const perish = o.perish !== undefined ? o.perish : c.perish;
  const tool = o.tool === null ? undefined : (o.tool ?? c.tool);
  const eats = food > 0 || (o.hp ?? 0) !== 0 || o.effect !== undefined;
  const outId = o.itemId ?? id;
  const rawUnsafe = eats && !RAW_EXEMPT_IDS.has(outId);
  const eatEffect: More['effect'] = rawUnsafe ? (rawUnsafeEffect(o.effect) === 'sick2' ? 'sick2' : 'sick1') : o.effect;
  const eatHp = rawUnsafe ? Math.min(0, o.hp ?? 0) : (o.hp ?? 0);
  const name: Text = { zh, en };
  ALL.push({
    id,
    ...(o.itemId ? { itemId: o.itemId } : {}),
    cat,
    name,
    rarity,
    ...(o.when ? { when: o.when } : {}),
    yield: [lo, hi],
    // D1: wild plants never regenerate once picked bare
    regrowDays: PERMANENT_DEPLETE_DAYS,
    ...(tool ? { tool } : {}),
    ...(o.twin ? { twin: o.twin } : {}),
    item: {
      mass: o.mass ?? c.mass,
      stack: 1,
      stars: STARS[rarity],
      ...(perish ? { perishHours: perish } : {}),
      ...(eats ? { eat: { food, hp: eatHp, ...(eatEffect ? { effect: eatEffect } : {}) } } : {}),
      ...(o.tags ? { tags: o.tags } : {}),
    },
    look: { item: o.item ?? c.item, colours, ...(o.glow ? { glow: true } : {}) },
    blurb,
    where: { zh: whereZh, en: whereEn },
  });
}

const RAIN: ForageWhen = { afterRain: true };
const TIDE: ForageWhen = { lowTide: true };

// ------------------------------------------------------------------ mushrooms (4)

K('porcini', 'mushroom', '牛肝菌', 'Porcini', 'common', 12, 1, 3, [0x8a5a34, 0xe8dcc0, 0x6e4526], '肥厚的牛肝菌，切片下锅满屋子香。', '松林和橡树林下，雨后最多。', 'Under pines and oaks, most after rain.', { when: RAIN, itemId: 'ing_porcini' });
K('chanterelle', 'mushroom', '鸡油菌', 'Chanterelle', 'common', 12, 2, 4, [0xf0a830, 0xf6cf7a, 0xd98a1c], '杏黄色的小喇叭，带一点果香。', '阔叶林的苔地上，成片地长。', 'On mossy ground in broadleaf woods, in troops.', { when: RAIN, itemId: 'ing_chanterelle' });
K('morel', 'mushroom', '羊肚菌', 'Morel', 'uncommon', 8, 1, 3, [0x9a7a4c, 0xe6d9b8, 0x5e4a30], '蜂窝一样的菌帽，煮熟后鲜香无比。', '春天的林缘和老果树下。', 'At the wood\'s edge and under old fruit trees.', { when: RAIN });
K('fly_agaric', 'mushroom', '毒蝇伞', 'Fly agaric', 'uncommon', 1, 1, 3, [0xd8362a, 0xf6f0e4, 0xffffff], '红伞白点的毒蘑菇，生吃会中毒，下锅则会变成黑暗料理！', '桦树和松树下。', 'Under birches and pines.', { hp: -8, effect: 'sick2', when: RAIN });

// ------------------------------------------------------------------ berries and fruit (6)

K('wild_berry', 'fruit', '野生黑莓', 'Wild blackberries', 'common', 10, 2, 4, [0x37293f, 0x6fa456, 0x774158], '当地悬钩子属的黑莓，酸甜多汁，也能直接下锅做甜点沙拉。', '林缘和树篱的野莓丛上。', 'On berry bushes at the wood\'s edge and in hedges.');
K('wild_grape', 'fruit', '野葡萄', 'Wild grapes', 'uncommon', 10, 1, 3, [0x5a2a6a, 0x7fa850, 0x8a5aa0], '一小串一小串，皮厚籽多，味道浓。', '废墟的藤蔓和向阳的林缘。', 'On vines over ruins and sunny wood edges.', { item: 'fruit' });
K('wild_apple', 'fruit', '苹果', 'Apple', 'common', 12, 2, 4, [0xd8483a, 0x7fb060, 0xf0c060], '果园里栽培的苹果；旧果园边也可有实生树。', '农耕河谷和旧果园旁。', 'In orchard valleys and on old orchard edges.', { item: 'fruit', mass: 0.18, perish: 120, regrow: 4, itemId: 'ing_apple' });
K('persimmon', 'fruit', '美洲柿', 'American persimmon', 'common', 14, 2, 4, [0xf08a24, 0xa9a24e, 0xd86a14], '软了才甜，硬的涩嘴。', '北美东部疏林边缘的美洲柿树。', 'On American persimmon trees in eastern woodland openings.', { item: 'fruit', mass: 0.2, perish: 96, regrow: 4 });
K('cactus_fruit', 'fruit', '仙人掌果', 'Prickly pear', 'common', 10, 1, 3, [0xd0406a, 0x6fa060, 0xf07a9c], '剥掉带刺的皮，里面是凉凉的甜，夏日解暑。', '荒漠和红岩地带的仙人掌上。', 'On prickly pears in desert and red-rock country.', { item: 'fruit', mass: 0.15 });
K('saguaro_fruit', 'fruit', '巨柱仙人掌果', 'Saguaro fruit', 'uncommon', 10, 1, 3, [0xbd3652, 0x69794a, 0xc9b074], '初夏成熟于巨柱枝顶，汁水甘甜。', '索诺兰沙漠的成年巨柱仙人掌冠端。', 'Atop mature saguaros in the Sonoran Desert.', { item: 'fruit' });

// ------------------------------------------------------------------ wild greens (6)

K('dandelion', 'greens', '蒲公英', 'Dandelion', 'common', 6, 2, 4, [0x6fae4c, 0xf2c83c, 0x8ac060], '嫩叶微苦，拌沙拉或清炒都清爽。', '草地上到处都是。', 'Everywhere in grass.');
K('shepherds_purse', 'greens', '荠菜', "Shepherd's purse", 'common', 6, 2, 4, [0x5f9c48, 0xf0f0e0, 0x7ab25a], '春天的野菜，有股清香。', '田埂、路边和梯田的坎上。', 'On field banks, verges and terrace risers.');
K('watercress', 'greens', '豆瓣菜', 'Watercress', 'common', 6, 2, 4, [0x4f9a4c, 0x7fbe6a, 0xe8f0e0], '常见于有缓流的浅水边，脆嫩爽口。', '溪边和湖岸的浅水里。', 'In the shallows of streams and lake shores.');
K('purslane', 'greens', '马齿苋', 'Purslane', 'common', 6, 2, 4, [0x6aa04c, 0xb04a4a, 0x8aba5c], '肉乎乎的小叶子，酸溜溜的。', '干燥的路边和荒地。', 'On dry verges and waste ground.');
K('nettle', 'greens', '荨麻', 'Nettles', 'common', 6, 2, 4, [0x4a8a44, 0x6aa85a, 0x3a6a38], '生着蜇手，煮汤以后鲜得很。', '林缘和废屋旁边。', 'At wood edges and by old houses.', { tags: ['fibre'] });
K('bamboo_shoot', 'greens', '竹笋', 'Bamboo shoot', 'common', 8, 2, 3, [0xb89a5c, 0xf0e6c4, 0x6a4a2c], '刚冒头的嫩竹笋，炒肉炖汤都鲜脆。', '竹林里，竹子脚下。', 'In bamboo groves, at the foot of the canes.', { item: 'tuber', mass: 0.3, perish: 72 });

// ------------------------------------------------------------------ roots and tubers (4)

K('lotus_root', 'root', '莲藕', 'Lotus root', 'common', 10, 1, 3, [0xe0cfae, 0xf6efdc, 0x9a8460], '从泥里拔出来的一节一节，脆甜。', '湖和池塘的浅泥里。', 'In the shallow mud of lakes and ponds.', { perish: 120 });
K('burdock', 'root', '牛蒡', 'Burdock', 'common', 8, 1, 2, [0x8a6a44, 0xe6d8b8, 0x5e4a30], '长长的根，有股泥土的香。', '路边和林缘的肥土里。', 'In rich soil at verges and wood edges.');
K('potato', 'root', '土豆', 'Potato', 'common', 12, 2, 4, [0xc8a86a, 0xf2e2b0, 0x8a6a3c], '耕地里的块茎，煎炒炖烤样样行。', '草原的旧田和村子边。', 'In old fields of the grassland and by villages.', { item: 'tuber', perish: 360, itemId: 'ing_potato' });
K('agave_heart', 'root', '龙舌兰芯', 'Agave heart', 'uncommon', 10, 1, 1, [0xc8d6a0, 0x7fa58a, 0xf0e8c0], '砍掉尖叶剩下的芯，煮过像蜜一样甜。', '荒漠的龙舌兰。', 'From agaves of the desert.', { item: 'tuber', mass: 1.2, regrow: 8 });

// ------------------------------------------------------------------ herbs and spices (6)

K('coriander', 'herb', '香菜', 'Coriander', 'common', 4, 2, 4, [0x5fa850, 0x8ac86a, 0xf0f0e0], '有人爱有人恨，下汤提香。', '梯田、菜园和村子边。', 'On terraces, in gardens and by villages.');
K('mint', 'herb', '薄荷', 'Mint', 'common', 4, 2, 4, [0x4fa860, 0x8ad09a, 0xc8a0d0], '揉一片叶子，凉气直冲鼻子。', '溪边和潮湿的草地。', 'By streams and in damp grass.');
K('sichuan_pepper', 'herb', '花椒', 'Sichuan pepper', 'uncommon', 3, 2, 4, [0xb0302c, 0x5f9a4c, 0x7a2a24], '麻得舌头跳舞，炒菜带劲。', '峰林和向阳山坡的花椒树上。', 'On pepper trees of the karst and sunny slopes.', { perish: 0, item: 'berries' });
K('chili', 'herb', '辣椒', 'Chili', 'common', 4, 2, 4, [0xd82a1c, 0x4f9a44, 0xf07a2c], '红的辣，绿的也辣，魔法暖身配料。', '梯田、菜园和荒漠的旧院子。', 'On terraces, in gardens and old desert yards.', { item: 'fruit', perish: 120, tags: ['hot'], itemId: 'ing_chili' });
K('perilla', 'herb', '紫苏', 'Perilla', 'common', 4, 2, 4, [0x7a3a6a, 0x5f9a50, 0xa86a9a], '紫色的叶子，包着烤肉吃。', '樱花谷和梯田的地头。', 'At the field edges of the cherry valley and terraces.');
K('pine_needle', 'herb', '松针', 'Pine needles', 'common', 0, 2, 4, [0x3f7a4c, 0x6a9a5c, 0x8a6a44], '真松属树下的落针，晒干可作引火物。', '松树下。', 'Under pines.', { perish: 0, tags: ['tinder'] });

// ------------------------------------------------------------------ nuts, seeds and grain (4)

K('walnut', 'nut', '核桃', 'Walnuts', 'common', 12, 2, 4, [0xa8824c, 0x6a8a3c, 0xe0cfa0], '青皮染手，壳硬，仁香顶饿。', '核桃树下。', 'Under walnut trees.');
K('pine_nut', 'nut', '松子', 'Pine nuts', 'uncommon', 12, 1, 3, [0xc8a06a, 0x7a5a34, 0xf0e0b8], '从松塔里一粒一粒磕出来。', '科罗拉多矮松的成熟球果。', 'In mature cones of Colorado pinyon.');
K('wild_rice', 'nut', '大米', 'Rice', 'common', 8, 2, 4, [0xc8b46a, 0x7fa850, 0xe8dca0], '稻穗上结的饱满谷粒，脱壳即是大米。', '亚洲稻作地区的浅水田。', 'In cultivated Asian rice paddies.', { item: 'grain', mass: 0.15, itemId: 'ing_rice' });
K('acorn', 'nut', '橡实', 'Acorn', 'uncommon', 6, 1, 3, [0x925d32, 0x69794a, 0xc9b074], '有杯状壳斗的栎树种子，烤熟可吃。', '成熟栎树的冠下。', 'Beneath local oaks.', { item: 'nuts' });

// ------------------------------------------------------------------ flowers and tea (3)

K('chamomile', 'flower', '洋甘菊', 'Chamomile', 'common', 3, 2, 4, [0xf6f2e6, 0xf2c83c, 0x6aa850], '白色舌状花围着黄心，泡茶安神。', '草原的草地上。', 'In the grass of the plains.', { tags: ['tea'] });
K('rose_hip', 'flower', '玫瑰果', 'Rose hips', 'common', 6, 2, 4, [0xe2572f, 0x77a85a, 0xf08a5c], '野蔷薇谢了以后结的小红果，酸甜开胃。', '野蔷薇丛上。', 'On wild rose bushes.', { item: 'berries', perish: 120, tags: ['tea'] });
K('tea_leaf', 'flower', '茶叶', 'Tea leaves', 'uncommon', 2, 2, 4, [0x3f8a4a, 0x6fb060, 0x8aca7a], '一芽两叶，掐尖煮茶清香提神。', '茶园中成行的茶树新梢。', 'On cultivated tea bushes in hillside tea gardens.', { hp: 0, item: 'leaves', perish: 72, tags: ['tea'] });

// ------------------------------------------------------------------ waterside and shore (4)

K('kelp', 'shore', '大型褐藻', 'Kelp', 'common', 6, 1, 3, [0x3a5a34, 0x5a7a44, 0x8a9a5c], '海浪推上来的长带子，炖海鲜汤极鲜。', '有当地大型褐藻群落的海岸。', 'On coasts with kelp beds.', { item: 'kelp', when: TIDE, perish: 48, tags: ['salty'] });
K('clam', 'shore', '蛤蜊', 'Clams', 'common', 8, 2, 4, [0xe0d4bc, 0xa89878, 0xf6f0e0], '退潮的沙里冒小泡的地方，往下挖。', '海滩的沙里，退潮时。', 'In the sand of the sea shore, at low tide.', { when: TIDE });
K('mussel', 'shore', '贻贝', 'Mussels', 'common', 8, 2, 4, [0x2a2a3a, 0x5a5a7a, 0xf0a060], '黑亮的壳成串地粘在石头上。', '海边的礁石上，退潮时。', 'On sea rocks, at low tide.', { when: TIDE });
K('crab', 'shore', '螃蟹', 'Crab', 'uncommon', 12, 1, 2, [0xb04a2c, 0xe08a4c, 0xf6e0c0], '横着跑得飞快，手慢了就钻进石缝。', '海滩和河口的石头间，退潮或夜里。', 'Among stones of shore and estuary, at low tide.', { item: 'crab', mass: 0.4, when: TIDE, itemId: 'ing_crab' });

// ------------------------------------------------------------------ resources (6)

K('clay', 'resource', '黏土', 'Clay', 'common', 0, 2, 4, [0xb07a4c, 0xc89a6a, 0x8a5a34], '一捏一个形，烧过就是罐子。', '河岸和湖边的断面上。', 'In the cut banks of rivers and lakes.', { mass: 1, regrow: 8, tags: ['material'] });
K('resin', 'resource', '针叶树脂', 'Conifer resin', 'common', 0, 1, 2, [0xd89a2c, 0xf0c86a, 0x8a5a1c], '树干伤口上流出来的，粘手，点得着。', '松树和云杉的树干上。', 'On the trunks of pines and spruces.', { mass: 0.1, regrow: 6, tags: ['material', 'tinder'] });
K('honeycomb', 'resource', '蜂蜜', 'Honey', 'rare', 12, 1, 2, [0xe8a82c, 0xf6d06a, 0x8a5a1c], '从树洞蜂巢采来的野蜂蜜，甜香提速！', '有蜂群占用的蜂箱或树洞。', 'In hives of the flower fields and hollow old trees.', { item: 'jar', mass: 0.3, regrow: 8, tags: ['material', 'sweet'], itemId: 'ing_honey' });
K('reed', 'resource', '芦苇', 'Reeds', 'common', 0, 2, 4, [0xcbb890, 0xa9b866, 0x8a7a4c], '割一捆，编席子、扎火把都用得上。', '湖边和湿地的芦苇丛。', 'In the reed beds of lakes and marshes.', { item: 'cane', mass: 0.2, regrow: 3, tags: ['material', 'fibre'] });
K('bamboo_cane', 'resource', '竹子', 'Bamboo cane', 'common', 0, 1, 2, [0x9fcf6a, 0x7fbf55, 0xd8c88a], '又直又轻又结实，什么都能做。', '竹林里。', 'In bamboo groves.', { item: 'cane', mass: 1.2, regrow: 4, tags: ['material', 'wood'] });
K('fibre_grass', 'resource', '纤维草', 'Fibre grass', 'common', 0, 2, 4, [0xb8b46a, 0x8a9a4c, 0xe0dca0], '韧得很，搓成绳子拉不断。', '干燥的草坡和荒地。', 'On dry grassy slopes and waste ground.', { item: 'fibre', mass: 0.1, regrow: 3, tags: ['material', 'fibre'] });

/** every active forage kind that actually grows in the world */
export const FORAGE_KINDS: readonly ForageKind[] = ALL;

/** a kind's index in FORAGE_KINDS by its id */
export const FORAGE_INDEX: Readonly<Record<string, number>> = Object.fromEntries(ALL.map((k, i) => [k.id, i]));

/** the catalog item id yielded when picking this forage kind */
export function forageItemId(k: ForageKind): string {
  return k.itemId ?? k.id;
}

/** lookup a forage kind index by the item id it yields (either its own id or its unified `ing_*` id) */
export const FORAGE_BY_ITEM: Readonly<Record<string, number>> = Object.fromEntries(ALL.map((k, i) => [forageItemId(k), i]));

export function forageKind(id: string): ForageKind {
  const i = FORAGE_INDEX[id];
  if (i === undefined) throw new Error(`no forage kind ${id}`);
  return ALL[i];
}

/** retired unspawned zombie forage species & unified twins -> save migration targets */
export const RETIRED_FORAGE: Readonly<Record<string, string>> = {
  // Unified forage <-> golden kitchen twins
  porcini: 'ing_porcini',
  chanterelle: 'ing_chanterelle',
  wild_apple: 'ing_apple',
  potato: 'ing_potato',
  chili: 'ing_chili',
  wild_rice: 'ing_rice',
  crab: 'ing_crab',
  honeycomb: 'ing_honey',
  // 46 removed unspawned zombie forage species
  matsutake: 'ing_porcini',
  truffle: 'ing_porcini',
  oyster_mushroom: 'ing_porcini',
  lions_mane: 'ing_porcini',
  bamboo_fungus: 'ing_porcini',
  reishi: 'morel',
  glow_mushroom: 'fly_agaric',
  death_cap: 'fly_agaric',
  blueberry: 'wild_berry',
  cranberry: 'wild_berry',
  cloudberry: 'wild_berry',
  cherry: 'wild_berry',
  sea_buckthorn: 'wild_berry',
  baobab_fruit: 'persimmon',
  evergreen_huckleberry: 'wild_berry',
  bilberry: 'wild_berry',
  lingonberry: 'wild_berry',
  calafate: 'wild_berry',
  native_raspberry: 'wild_berry',
  serviceberry: 'wild_berry',
  wild_tomato: 'ing_tomato',
  fiddlehead: 'dandelion',
  wild_scallion: 'ing_onion',
  samphire: 'kelp',
  reindeer_moss: 'dandelion',
  wild_yam: 'burdock',
  ginseng: 'burdock',
  sage: 'mint',
  wild_garlic: 'ing_garlic',
  thyme: 'mint',
  chestnut: 'walnut',
  sunflower_seed: 'walnut',
  sorghum: 'ing_rice',
  hazelnut: 'walnut',
  jasmine: 'chamomile',
  wild_chrysanthemum: 'chamomile',
  mugwort: 'chamomile',
  calendula: 'chamomile',
  snow_lotus: 'chamomile',
  cordyceps: 'chamomile',
  echinacea: 'chamomile',
  water_chestnut: 'lotus_root',
  flint: 'clay',
  salt: 'clay',
  sulphur: 'clay',
  saltpetre: 'clay',
};
