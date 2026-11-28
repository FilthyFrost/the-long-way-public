/**
 * Developer tab 种植 (Garden): one-click full garden setup (terracotta pot + 3-bed planter + full 10 L water bucket +
 * kitchen cutting board for seed-saving + all 11 illustrated golden seed packets), plus instant stage/ripen/water controls.
 */
import { newItem, type ItemInstance } from '../../../../core/modcar/items';
import { BOARD } from '../../../../core/v3/kitchen/items';
import { CROP_IDS, CROP_INFO, ND_PLANTER, ND_POT, ND_SEEDS } from '../../../../core/v3/nd/items';
import { ND_BUCKET } from '../../../../core/v3/nd/water';
import type { GameContext } from '../../kernel/context';
import type { DevButton, DevTab } from '../../kernel/devTabs';
import type { NdGarden } from './system';

function give(ctx: GameContext, item: ItemInstance): void {
  if (ctx.player.receive({ kind: 'item', item }) > 0) {
    const w = ctx.player.walker;
    ctx.loose.drop(ctx.loose.addItem(item, w.x + Math.cos(w.heading) * 0.65, w.y + 0.9, w.z + Math.sin(w.heading) * 0.65, w.heading));
  }
}

/** Lay out a complete mini-garden right in front of the player: planter, pots, full water bucket, board, and all 11 labeled seed packets */
export function layGarden(ctx: GameContext): number {
  const w = ctx.player.walker;
  const fx = Math.cos(w.heading);
  const fz = Math.sin(w.heading);
  const rx = -fz;
  const rz = fx;
  const yaw = w.heading + Math.PI;
  let n = 0;
  const put = (item: ItemInstance, ahead: number, right: number, itemYaw = yaw): void => {
    const x = w.x + fx * ahead + rx * right;
    const z = w.z + fz * ahead + rz * right;
    const y = ctx.loose.surfaceAt(x, z, w.y + 1.3);
    ctx.loose.drop(ctx.loose.addItem(item, x, y + 0.02, z, itemYaw));
    n++;
  };

  // Orient 3-bed planter broadside (long X axis perpendicular to player's gaze)
  put(newItem(ND_PLANTER), 1.45, -0.15, w.heading + Math.PI / 2);
  put(newItem(ND_POT), 1.45, 0.52);
  put(newItem(ND_POT), 1.45, -0.82);
  put(newItem(ND_BUCKET, { litres: 10 }), 1.15, 0.92);
  put(newItem(BOARD), 1.15, -1.12);

  // Lay out all 11 illustrated seed packets right-side-up facing the player in two neat rows
  CROP_IDS.forEach((id, i) => {
    const row = i < 6 ? 0 : 1;
    const col = i < 6 ? i - 2.5 : i - 8;
    const ahead = 0.85 - row * 0.24;
    const right = col * 0.22;
    const x = w.x + fx * ahead + rx * right;
    const z = w.z + fz * ahead + rz * right;
    const y = ctx.loose.surfaceAt(x, z, w.y + 1.3);
    ctx.loose.drop(ctx.loose.addItem(newItem(ND_SEEDS[id]), x, y + 0.02, z, w.heading));
    n++;
  });
  return n;
}

export function gardenTab(garden: NdGarden, ctxOf: () => GameContext | null): DevTab {
  return {
    id: 'garden',
    title: '种植',
    order: 26,
    sub: '11 种黄金果蔬与活体植株测试',
    build(pane) {
      const say = pane.message();
      pane.heading('一键菜园 & 生长阶段控制');
      pane.note('一键摆出陶土花盆、三格种植箱、满水桶、留种案板与全部 11 种彩绘种子袋，可随时推进阶段查看嫩芽 → 幼苗 → 开花 → 挂果动画。');
      pane.buttons(
        [
          {
            label: '脚前摆好全套菜园',
            go: true,
            click: () => {
              const ctx = ctxOf();
              if (!ctx) return;
              const n = layGarden(ctx);
              say(`已摆好菜园（${n} 件，含全部 11 种彩绘种子）`);
            },
          },
          {
            label: '推进生长 +25%',
            click: () => {
              const n = garden.advanceAll(0.25);
              say(n ? `${n} 棵作物生长 +25%` : '还没有正在生长的作物', !n);
            },
          },
          {
            label: '一键全部催熟',
            click: () => {
              const n = garden.advanceAll(1.0);
              say(n ? `${n} 棵作物已全部成熟挂果！` : '没有待成熟作物', !n);
            },
          },
          {
            label: '一键浇满水',
            click: () => {
              const n = garden.waterAll();
              say(n ? `已为 ${n} 格土壤浇满水` : '所有盆都已经湿透了');
            },
          },
        ],
        2,
      );

      pane.heading('花盆与浇水器具');
      pane.buttons(
        [
          { label: '花盆', click: () => { const c = ctxOf(); if (c) { give(c, newItem(ND_POT)); say('给了花盆'); } } },
          { label: '三格种植箱', click: () => { const c = ctxOf(); if (c) { give(c, newItem(ND_PLANTER)); say('给了三格种植箱'); } } },
          { label: '满水桶 (10 L)', click: () => { const c = ctxOf(); if (c) { give(c, newItem(ND_BUCKET, { litres: 10 })); say('给了满水桶'); } } },
        ],
        3,
      );

      pane.heading(`全部黄金种子（${CROP_IDS.length} 种）`);
      const seedBtns: DevButton[] = CROP_IDS.map((id) => ({
        label: `${CROP_INFO[id].zh}种子`,
        click: () => {
          const c = ctxOf();
          if (!c) return;
          give(c, newItem(ND_SEEDS[id]));
          say(`给了${CROP_INFO[id].zh}种子`);
        },
      }));
      pane.buttons(seedBtns, 3);
    },
  };
}
