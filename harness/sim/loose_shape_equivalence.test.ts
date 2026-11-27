import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { newItem, registerItemCat, registerItems } from '../../src/core/modcar/items';
import { LooseThings, type Loose } from '../../src/game/modcar/loose';
import { LooseShapeStamp } from '../../src/game/modcar/looseShapeStamp';
import { CarMaterials } from '../../src/game/modcar/materials';

vi.mock('../../src/game/modcar/assets', async original => ({ ...await original<typeof import('../../src/game/modcar/assets')>(), itemGlb: async () => null }));
registerItemCat({ id: 'stamp_test', name: { zh: '测试', en: 'Test' } });
registerItems([{ id: 'stamp_box', cat: 'stamp_test', name: { zh: '箱子', en: 'Box' }, stars: 1, mass: 1, carry: 'large' }]);

function world(cached: boolean) {
  const core = { scene: new THREE.Scene(), origin: { x: 0, y: 0, z: 0 }, place: () => {} };
  const things = new LooseThings(core as never, new CarMaterials(), x => x * .03);
  Object.defineProperty(things, 'shapeStamp', { value: cached ? new LooseShapeStamp() : null });
  const item = things.addItem(newItem('stamp_box'), 0, .65, 0, .2);
  item.obj.clear();
  const nested = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(.5, .6, .5));
  mesh.position.y = .3; nested.add(mesh); item.obj.add(nested); things.drop(item);
  return { things, item, mesh, nested };
}
function state(things: LooseThings, item: Loose) {
  const box = things.hitBoxOf(item);
  return { x: item.x, y: item.y, z: item.z, yaw: item.yaw, vy: item.vy, resting: item.resting, fresh: item.fresh,
    snug: things.snugBoxOf(item), base: things.baseBoxOf(item), box: box ? [box.min.toArray(), box.max.toArray()] : null };
}

it('matches original forced geometry recomputation at 240 Hz through live shape mutations and a second drop', () => {
  const original = world(false), cached = world(true);
  for (let frame = 0; frame < 500; frame++) {
    for (const f of [original, cached]) {
      if (frame === 80) f.nested.position.y = .035;
      if (frame === 90) f.mesh.geometry.getAttribute('position').array[0] += .08;
      if (frame === 100) {
        const replacement = f.mesh.geometry.clone();
        replacement.getAttribute('position').array[1] -= .02;
        f.mesh.geometry = replacement;
      }
      if (frame === 300) { f.item.y += .45; f.things.drop(f.item); }
      f.things.update(1 / 240);
    }
    expect(state(cached.things, cached.item)).toEqual(state(original.things, original.item));
  }
  expect(cached.things.shapeStamp!.stats.reused).toBeGreaterThan(100);
  expect(cached.things.shapeStamp!.stats.changed).toBeGreaterThanOrEqual(4);
});
