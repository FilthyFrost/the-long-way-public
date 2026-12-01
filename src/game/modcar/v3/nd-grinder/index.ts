/**
 * The ND grinder and polisher module (docs/ND/PLAN.md, Milestone 3 §3.3, §6.4): as it is loaded the ND kinds go into
 * the catalogue; installed, it is the systems "nd-grinder" and "nd-polisher" (system.ts, one tool two ways): run with
 * the left button, its disc or its pad spinning up and down on pure non-repairable durability (220 s / 240 s, no
 * batteries) — grinding the rust off what it is put to, or polishing the fading out of its paint. Their cards show
 * their remaining durability.
 */
import { registerNdItems } from '../../../../core/v3/nd/items';
import type { GameModule } from '../../kernel/modules';
import { ensureGrinderCardLines, GRINDER_CFG, NdGrinder, POLISHER_CFG } from './system';

registerNdItems();
ensureGrinderCardLines();

export const ndGrinder = new NdGrinder(GRINDER_CFG);
export const ndPolisher = new NdGrinder(POLISHER_CFG);

export default {
  id: 'nd-grinder',
  systems: [ndGrinder, ndPolisher],
  interact: [ndGrinder, ndPolisher],
} satisfies GameModule;
