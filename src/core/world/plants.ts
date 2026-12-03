/**
 * The plants of the world (docs/V3/nodes/W2-flora.md): every kind of tree, shrub and ground plant the flora
 * field can stand somewhere, as data. A region's flora table (flora.ts FloraRule) names plants by their id;
 * the renderer draws a plant by its `model` family with its colours; foraging asks what a plant `bears`.
 *
 * The list is append-only in spirit: a plant's id is what tables and saves may name. Pure data.
 */
import type { Text } from '../modcar/types';

/** the layer a plant stands in: trees and shrubs on the 8 m grid, ground plants on the 4 m grid */
export type PlantLayer = 'tree' | 'shrub' | 'ground';

export interface PlantDef {
  readonly id: string;
  readonly layer: PlantLayer;
  readonly name: Text;
  /** how tall it stands, full grown (m): the flora field's size (0.6 … 1.3 or so) scales this */
  readonly height: number;
  /** the radius of its crown or clump (m), and of its trunk where it has one that stops a wheel or a bullet (0: none) */
  readonly crown: number;
  readonly trunk: number;
  /** keeps its leaves in winter and under snow */
  readonly evergreen?: boolean;
  /** the family of model the renderer draws it with */
  readonly model: string;
  /** main colour and second colour (0xRRGGBB): crown and trunk, leaf and flower; absent: the region's palette decides */
  readonly tint?: readonly [number, number];
  /**
   * What it bears for the forager (a forage kind's id), on itself or fallen under it; `share` is how many of
   * its kind bear at all (absent: every one): not every pine has cones within reach, not every reed is worth
   * cutting. Which ones do is the plant's own dice (bearsAt).
   */
  readonly bears?: { readonly forage: string; readonly where: 'on' | 'under'; readonly share?: number };
  /** it grows in water: only where shallow water stands over the ground (no deeper than AQUATIC_DEPTH) */
  readonly aquatic?: boolean;
}

/** the deepest water (m) a plant that grows in water stands in */
export const AQUATIC_DEPTH = 0.7;
/** D2: fraction of fruit trees & fruiting berry shrubs that actually bear harvestable fruit (35%) */
export const FRUIT_BEAR_SHARE = 0.35;
/** D2: fraction of ground wild vegetables / mushrooms / herbs that bear harvestable yield (40%) */
export const GROUND_FORAGE_SHARE = 0.4;

const ALL: PlantDef[] = [];

function P(id: string, layer: PlantLayer, zh: string, en: string, height: number, crown: number, trunk: number, model: string, o: Partial<PlantDef> = {}): void {
  ALL.push({ id, layer, name: { zh, en }, height, crown, trunk, model, ...o });
}

// ------------------------------------------------------------------ trees

P('oak', 'tree', '橡树', 'Oak', 11, 4.6, 0.36, 'broadleaf', { bears: { forage: 'acorn', where: 'under', share: 0.12 } });
P('linden', 'tree', '椴树', 'Linden', 12, 4.2, 0.32, 'broadleaf2');
P('ash', 'tree', '白蜡树', 'Ash', 13, 3.8, 0.3, 'broadleaf3');
P('birch', 'tree', '白桦', 'Birch', 11, 2.6, 0.18, 'birch', { tint: [0x9fcf6a, 0xe9e6dc] });
P('poplar', 'tree', '白杨', 'Poplar', 15, 2.0, 0.24, 'poplar');
P('willow', 'tree', '垂柳', 'Willow', 9, 4.4, 0.34, 'willow', { tint: [0x9cc86a, 0x6e5a40] });
P('maple', 'tree', '枫树', 'Maple', 11, 4.2, 0.3, 'broadleaf', { tint: [0xd4572f, 0x5a4034] });
P('pine', 'tree', '松树', 'Pine', 13, 3.0, 0.3, 'conifer2', { evergreen: true });
P('spruce', 'tree', '云杉', 'Spruce', 14, 2.6, 0.28, 'conifer', { evergreen: true, bears: { forage: 'resin', where: 'on', share: 0.05 } });
P('juniper', 'tree', '刺柏', 'Juniper', 5, 1.9, 0.22, 'juniper', { evergreen: true, tint: [0x6f8f5a, 0x7a6248] });
P('camphor', 'tree', '香樟', 'Camphor', 12, 5.2, 0.4, 'broadleaf2', { evergreen: true, tint: [0x4f9a55, 0x5c4a38] });
P('bamboo', 'tree', '毛竹', 'Bamboo', 12, 2.2, 0.14, 'bamboo', { evergreen: true, tint: [0x7fbf55, 0x9fcf6a], bears: { forage: 'bamboo_cane', where: 'on', share: 0.08 } });
P('apple_tree', 'tree', '苹果树', 'Apple tree', 6, 3.2, 0.22, 'fruit_tree', { tint: [0x7fb060, 0xd8483a], bears: { forage: 'wild_apple', where: 'on', share: FRUIT_BEAR_SHARE } });
P('cherry_tree', 'tree', '樱桃树', 'Cherry tree', 7, 3.4, 0.22, 'fruit_tree', { tint: [0x86b866, 0xb3202c] });
P('persimmon_tree', 'tree', '美洲柿树', 'American persimmon tree', 8, 3.4, 0.26, 'fruit_tree', { tint: [0xa9a24e, 0xf08a24], bears: { forage: 'persimmon', where: 'on', share: FRUIT_BEAR_SHARE } });
P('chestnut_tree', 'tree', '欧洲甜栗', 'Sweet chestnut', 12, 4.8, 0.38, 'broadleaf', { tint: [0x86a84e, 0x5a4034] });
P('walnut_tree', 'tree', '美洲黑核桃', 'Black walnut', 12, 4.6, 0.36, 'broadleaf3', { tint: [0x8fb25a, 0x5e4a38], bears: { forage: 'walnut', where: 'under', share: FRUIT_BEAR_SHARE } });
P('saguaro', 'tree', '巨人柱', 'Saguaro', 6, 0.9, 0.3, 'cactus', { evergreen: true, bears: { forage: 'saguaro_fruit', where: 'on', share: 0.3 } });
P('baobab', 'tree', '猴面包树', 'Baobab', 14, 5.5, 1.6, 'baobab', { tint: [0x8fa860, 0x8a7a66] });
P('pepper_tree', 'tree', '花椒树', 'Sichuan pepper tree', 4, 2.2, 0.14, 'fruit_tree', { tint: [0x5f9a4c, 0xb0302c], bears: { forage: 'sichuan_pepper', where: 'on', share: FRUIT_BEAR_SHARE } });

// ------------------------------------------------------------------ shrubs

P('bush', 'shrub', '灌木', 'Bush', 1.6, 1.3, 0, 'bush');
P('hazel', 'shrub', '榛丛', 'Hazel', 2.6, 1.8, 0, 'bush', { tint: [0x7fae5a, 0x6a5540] });
P('berry_bush', 'shrub', '野生黑莓丛', 'Blackberry bramble', 1.35, 1.25, 0, 'berry_bush', { tint: [0x5ea644, 0xb82462], bears: { forage: 'wild_berry', where: 'on', share: FRUIT_BEAR_SHARE } });
P('blueberry_bush', 'shrub', '笃斯越橘丛', 'Bog bilberry shrub', 0.6, 0.8, 0, 'berry_bush', { tint: [0x5f9450, 0x3d4f9c] });
P('cranberry_bush', 'shrub', '蔓越莓丛', 'Cranberry bush', 0.4, 0.9, 0, 'berry_bush', { tint: [0x6a8f52, 0xb01f3c] });
P('rose_bush', 'shrub', '野蔷薇', 'Wild rose', 1.45, 1.3, 0, 'berry_bush', { tint: [0x66ac48, 0xf03e24], bears: { forage: 'rose_hip', where: 'on', share: FRUIT_BEAR_SHARE } });
P('tea_bush', 'shrub', '茶丛', 'Tea bush', 0.9, 0.8, 0, 'tea_bush', { evergreen: true, tint: [0x3f8a4a, 0x6fb060], bears: { forage: 'tea_leaf', where: 'on', share: 0.25 } });
P('sage_bush', 'shrub', '蒿灌丛', 'Sagebrush', 0.8, 0.9, 0, 'sage', { evergreen: true, tint: [0x9aa88a, 0x8a84b0] });
P('agave', 'shrub', '龙舌兰', 'Agave', 1.1, 1.0, 0, 'agave', { evergreen: true, tint: [0x7fa58a, 0xc8d6a0], bears: { forage: 'agave_heart', where: 'on', share: FRUIT_BEAR_SHARE } });
P('prickly_pear', 'shrub', '仙人掌', 'Prickly pear', 1.0, 1.0, 0, 'prickly_pear', { evergreen: true, tint: [0x6fa060, 0xd0406a], bears: { forage: 'cactus_fruit', where: 'on', share: FRUIT_BEAR_SHARE } });
P('reed', 'shrub', '芦苇丛', 'Reeds', 2.2, 1.0, 0, 'reed', { tint: [0xa9b866, 0xcbb890], bears: { forage: 'reed', where: 'on', share: 0.08 } });
P('fern', 'shrub', '蕨丛', 'Ferns', 0.7, 0.9, 0, 'fern', { tint: [0x4f9450, 0x6fae5a] });
P('buckthorn_bush', 'shrub', '沙棘丛', 'Sea buckthorn', 1.8, 1.3, 0, 'berry_bush', { tint: [0x9aa878, 0xf09a1c] });
P('jasmine_bush', 'shrub', '茉莉丛', 'Jasmine', 1.2, 1.0, 0, 'berry_bush', { evergreen: true, tint: [0x4f9a50, 0xfaf8f0] });
P('grape_vine', 'shrub', '野葡萄藤', 'Wild grape vine', 1.6, 1.4, 0, 'vine', { tint: [0x7fa850, 0x5a2a6a], bears: { forage: 'wild_grape', where: 'on', share: FRUIT_BEAR_SHARE } });
P('sunflower', 'shrub', '向日葵', 'Sunflower', 1.9, 0.5, 0, 'sunflower', { tint: [0x5f9a44, 0xf2c23c] });
P('sorghum_stand', 'shrub', '高粱丛', 'Sorghum', 2.0, 0.7, 0, 'tall_grass', { tint: [0x8a9a4c, 0xa83a2a] });
P('rice_stand', 'shrub', '栽培稻丛', 'Cultivated rice', 1.1, 0.7, 0, 'tall_grass', { tint: [0x7fa850, 0xc8b46a], bears: { forage: 'wild_rice', where: 'on', share: 0.3 }, aquatic: true });
P('fibre_tuft', 'shrub', '纤维草丛', 'Fibre grass', 0.9, 0.7, 0, 'tall_grass', { tint: [0x8a9a4c, 0xb8b46a], bears: { forage: 'fibre_grass', where: 'on', share: 0.6 } });

// ------------------------------------------------------------------ ground

P('rock', 'ground', '石块', 'Rock', 0.6, 0.7, 0.5, 'rock');
P('boulder', 'ground', '大石', 'Boulder', 1.6, 1.6, 1.3, 'boulder');
P('log', 'ground', '朽木', 'Fallen log', 0.4, 1.6, 0.25, 'log');
P('stump', 'ground', '树桩', 'Stump', 0.5, 0.4, 0.3, 'stump');
P('flower_clump', 'ground', '花丛', 'Flower clump', 0.4, 0.6, 0, 'flower_clump');

// ------------------------------------------------------------------ ground plants that are picked (node W3: one for each kind no tree or shrub bears)

/** a ground plant that bears the forage kind of the same name: `id` is the kind's id with `_plant` */
function F(kind: string, zh: string, en: string, height: number, crown: number, model: string, tint: readonly [number, number], o: Partial<PlantDef> = {}): void {
  P(`${kind}_plant`, 'ground', zh, en, height, crown, 0, model, { tint, bears: { forage: kind, where: 'on', share: GROUND_FORAGE_SHARE }, ...o });
}

// mushrooms (enlarged to 0.42–0.54 m so plump caps tower cleanly over 45–52 cm meadow grass)
F('porcini', '牛肝菌', 'Porcini', 0.48, 0.56, 'cap_mushroom', [0x9e6334, 0xf2e6cc]);
F('chanterelle', '鸡油菌', 'Chanterelles', 0.44, 0.60, 'cluster_mushroom', [0xffb424, 0xffe07d]);
F('morel', '羊肚菌', 'Morels', 0.46, 0.52, 'cap_mushroom', [0xa8824e, 0xf0e4c4]);
F('fly_agaric', '毒蝇伞', 'Fly agaric', 0.52, 0.58, 'cap_mushroom', [0xe82c22, 0xfaf5eb]);
// fruit
// greens
F('dandelion', '蒲公英', 'Dandelions', 0.48, 0.62, 'rosette', [0x6bb846, 0xffd224]);
F('shepherds_purse', '荠菜', "Shepherd's purse", 0.46, 0.58, 'rosette', [0x58a842, 0xf8f8ea]);
F('watercress', '豆瓣菜', 'Watercress', 0.42, 0.65, 'water_plant', [0x48a846, 0x8ad072], { aquatic: true });
F('purslane', '马齿苋', 'Purslane', 0.42, 0.60, 'rosette', [0x66b046, 0xd44a4a]);
F('nettle', '荨麻', 'Nettles', 0.75, 0.65, 'tall_herb', [0x469840, 0x74be62]);
F('bamboo_shoot', '竹笋', 'Bamboo shoots', 0.58, 0.52, 'shoot', [0xc8a45e, 0x704e2e]);
// roots
F('lotus_root', '莲藕', 'Lotus', 0.65, 0.90, 'water_plant', [0x5aa64a, 0xffaec4], { aquatic: true });
F('burdock', '牛蒡', 'Burdock', 0.72, 0.65, 'root_tuft', [0x5c9642, 0x9c7246]);
F('potato', '土豆', 'Potato plants', 0.58, 0.64, 'root_tuft', [0x5ca244, 0xf8e8b0]);
// herbs
F('coriander', '香菜', 'Coriander', 0.54, 0.56, 'tall_herb', [0x5ab84c, 0xf8f8e8]);
F('mint', '薄荷', 'Mint', 0.56, 0.62, 'tall_herb', [0x48b860, 0xd098e6]);
F('chili', '辣椒', 'Chili plants', 0.66, 0.62, 'tall_herb', [0x4ca640, 0xf02418]);
F('perilla', '紫苏', 'Perilla', 0.68, 0.62, 'tall_herb', [0x8c3a7a, 0x5ca64c]);
F('pine_needle', '松针', 'Pine needles', 0.24, 0.72, 'crust', [0x947048, 0x3f884c]);
// flowers
F('chamomile', '洋甘菊', 'Chamomile', 0.55, 0.64, 'flower_clump', [0x66b44c, 0xfffcf2]);
// medicinal
// waterside and shore
F('kelp', '海带', 'Kelp', 0.26, 0.95, 'kelp', [0x3d6836, 0x628c48]);
F('clam', '蛤蜊', 'Clam bed', 0.18, 0.62, 'shell_bed', [0xeadcc4, 0xb8a482]);
F('mussel', '贻贝', 'Mussels', 0.24, 0.62, 'shell_bed', [0x2e2e44, 0x64648c]);
F('crab', '螃蟹', 'Crab', 0.22, 0.42, 'crab', [0xc84c2c, 0xf0924c]);
// resources
F('clay', '黏土', 'Clay bank', 0.44, 0.85, 'crust', [0xbe824e, 0xd8a672]);
F('honeycomb', '蜂巢', 'Beehive', 0.8, 0.5, 'hive', [0xc8a05c, 0xe8a82c]);

P('evergreen_huckleberry_bush', 'shrub', '常绿越橘丛', 'Evergreen huckleberry shrub', 0.7, 0.8, 0, 'berry_bush', { tint: [0x627e53, 0x37314b] });
P('bilberry_bush', 'shrub', '欧洲越橘丛', 'Bilberry shrub', 0.7, 0.8, 0, 'berry_bush', { tint: [0x627e53, 0x443b79] });
P('lingonberry_bush', 'shrub', '越橘红果丛', 'Lingonberry shrub', 0.7, 0.8, 0, 'berry_bush', { tint: [0x627e53, 0xae3148] });
P('calafate_bush', 'shrub', '卡拉法特小檗果丛', 'Calafate berry shrub', 0.7, 0.8, 0, 'berry_bush', { tint: [0x627e53, 0x3e3556] });
P('native_raspberry_bush', 'shrub', '澳洲原生悬钩子丛', 'Native raspberry shrub', 0.7, 0.8, 0, 'berry_bush', { tint: [0x627e53, 0xc93c47] });
P('serviceberry_bush', 'shrub', '桤叶唐棣果丛', 'Saskatoon berry shrub', 2.6, 0.8, 0, 'berry_bush', { tint: [0x627e53, 0x4a3a68] });
P('southern_beech', 'tree', '南方山毛榉', 'Southern beech', 12, 4.2, 0.35, 'broadleaf', { evergreen: true });
P('pinyon', 'tree', '科罗拉多矮松', 'Colorado pinyon', 5, 2.8, 0.22, 'conifer2', { evergreen: true, bears: { forage: 'pine_nut', where: 'under', share: 0.25 } });
P('european_hazel', 'shrub', '欧洲榛', 'European hazel', 2.8, 1.8, 0, 'bush');

// ------------------------------------------------------------------ the emergent Earth's (docs/V3/nodes/E1-earth-world.md)
// (the forms the ecosystem cards of core/earth/efg.ts name, drawn by the families the crowns already have)
P('coconut_palm', 'tree', '椰子', 'Coconut palm', 14, 3.2, 0.25, 'coconut_palm', { evergreen: true });
P('fan_palm', 'tree', '扇叶棕', 'Fan palm', 9, 2.6, 0.3, 'fan_palm', { evergreen: true });
P('acacia', 'tree', '金合欢', 'Acacia', 8, 4.8, 0.25, 'acacia');
P('eucalyptus', 'tree', '桉树', 'Eucalyptus', 22, 4.5, 0.4, 'eucalyptus', { evergreen: true });
P('mangrove', 'tree', '红树', 'Mangrove', 8, 4, 0.3, 'mangrove', { evergreen: true });
P('tree_fern', 'tree', '树蕨', 'Tree fern', 5, 2.2, 0.15, 'tree_fern', { evergreen: true });
P('olive', 'tree', '橄榄', 'Olive', 6, 3, 0.3, 'olive', { evergreen: true });
P('cypress', 'tree', '意大利柏', 'Italian cypress', 14, 1.2, 0.25, 'cypress', { evergreen: true });
P('cedar', 'tree', '雪松', 'Cedar', 18, 5, 0.5, 'cedar', { evergreen: true });
P('redwood', 'tree', '红杉', 'Redwood', 45, 4.5, 1, 'redwood', { evergreen: true });
P('stone_pine', 'tree', '伞松', 'Stone pine', 13, 5, 0.35, 'stone_pine', { evergreen: true });
P('joshua_tree', 'tree', '约书亚树', 'Joshua tree', 6, 2.5, 0.3, 'joshua_tree', { evergreen: true });
P('larch', 'tree', '落叶松', 'Larch', 18, 2.6, 0.3, 'larch');
P('fir', 'tree', '冷杉', 'Fir', 20, 2.6, 0.3, 'fir', { evergreen: true });
P('giant_broadleaf', 'tree', '雨林巨树', 'Emergent tree', 32, 8, 0.8, 'giant_broadleaf', { evergreen: true });
P('dwarf_pine', 'tree', '偃松', 'Dwarf pine', 2.5, 2, 0.15, 'dwarf_pine', { evergreen: true });
P('beech', 'tree', '山毛榉', 'Beech', 18, 5, 0.4, 'beech');
P('aspen', 'tree', '山杨', 'Aspen', 14, 2.4, 0.2, 'aspen');
P('palo_verde', 'tree', '绿干树', 'Palo verde', 6, 3.5, 0.2, 'palo_verde');
P('river_fig', 'tree', '榕树', 'Fig', 15, 7, 0.7, 'river_fig', { evergreen: true });
P('marula', 'tree', '马鲁拉树', 'Marula', 12, 6, 0.5, 'marula');
P('rimu', 'tree', '陆均松', 'Rimu', 25, 4, 0.5, 'rimu', { evergreen: true });
P('rhododendron', 'shrub', '杜鹃丛', 'Rhododendron', 2.6, 1.8, 0, 'rhododendron', { evergreen: true });
P('thorn_bush', 'shrub', '刺灌丛', 'Thorn scrub', 1.6, 1.6, 0, 'bush_dry');
P('heath_bush', 'shrub', '高山矮灌', 'Alpine shrub', 0.9, 1.4, 0, 'bush_alpine', { evergreen: true });
P('golden_aspen', 'tree', '金叶山杨', 'Golden aspen', 14, 2.4, 0.2, 'aspen', { tint: [0xe2b443, 0xe9e6dc] });
// (the fourth round, docs/V3/nodes/R4-trees.md: the forms of the emergent Earth's ecosystems the families before had none for)
P('frailejon', 'tree', '毛叶菊', 'Frailejón', 2.4, 0.7, 0.2, 'frailejon', { evergreen: true });
P('ocotillo', 'tree', '蜡烛木', 'Ocotillo', 4.5, 1.4, 0.1, 'ocotillo', { evergreen: true });
P('araucaria', 'tree', '南洋杉', 'Monkey puzzle', 24, 4.5, 0.6, 'araucaria', { evergreen: true });
P('dragon_tree', 'tree', '龙血树', 'Dragon tree', 8, 4, 0.5, 'dragon_tree', { evergreen: true });
P('flame_tree', 'tree', '凤凰木', 'Flame tree', 12, 6.5, 0.45, 'flame_tree');
P('jacaranda', 'tree', '蓝花楹', 'Jacaranda', 12, 5.5, 0.4, 'jacaranda');

/** every plant, in the catalogue's order (an index into this list is what a flora cell holds) */
export const PLANTS: readonly PlantDef[] = ALL;

const INDEX = new Map(ALL.map((p, i) => [p.id, i]));

/** the index of a plant in PLANTS; −1: there is none of that id */
export function plantIndex(id: string): number {
  return INDEX.get(id) ?? -1;
}

/**
 * What the plant standing in a cell bears, if this one bears at all: the forage kind's id, or null. `vary` is
 * the cell's own number (FloraCell.vary, 0 … 1), so the same plant bears or does not for ever.
 */
export function bearsAt(plant: PlantDef, vary: number): string | null {
  const b = plant.bears;
  if (!b) return null;
  return b.share === undefined || vary < b.share ? b.forage : null;
}

export function plantDef(id: string): PlantDef {
  const i = INDEX.get(id);
  if (i === undefined) throw new Error(`no plant ${id}`);
  return ALL[i];
}
