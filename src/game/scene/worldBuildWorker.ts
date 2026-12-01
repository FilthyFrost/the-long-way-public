import '../../core/v3/nd/cards';
import { provingPlot } from '../../core/modcar/proving/layout';
import { YARD_PLOT } from '../../core/modcar/yardLayout';
import { World, type WorldWorkerSpec } from '../../core/world/terrain';
import {
  buildStripData,
  buildTerrainData,
  createWorldBuildScratch,
  type StripBuildData,
  type TerrainBuildData,
  type WorldBuildScratch,
} from './worldBuildCore';

export type WorkerRequest =
  | { type: 'init'; spec: WorldWorkerSpec }
  | { type: 'terrain'; id: number; epoch: number; key: string; level: number; ix: number; iz: number }
  | { type: 'strip'; id: number; epoch: number; c: number; lod: number; span: number };

export type WorkerResponse =
  | { type: 'terrain'; id: number; epoch: number; key: string; level: number; ix: number; iz: number; ok: true; data: TerrainBuildData }
  | { type: 'terrain'; id: number; epoch: number; key: string; level: number; ix: number; iz: number; ok: false }
  | { type: 'strip'; id: number; epoch: number; c: number; lod: number; span: number; ok: true; data: StripBuildData }
  | { type: 'strip'; id: number; epoch: number; c: number; lod: number; span: number; ok: false };

let world: World | null = null;
let scratch: WorldBuildScratch = createWorldBuildScratch();

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(msg: WorkerResponse, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      const plots = msg.spec.plots.map((p) => (p.kind === 'yard' ? YARD_PLOT : provingPlot(p.level)));
      world = new World(msg.spec.seed, { ...msg.spec.opts, plots });
      scratch = createWorldBuildScratch();
    } catch {
      world = null;
    }
    return;
  }
  if (!world) {
    if (msg.type === 'terrain') {
      ctx.postMessage({ type: 'terrain', id: msg.id, epoch: msg.epoch, key: msg.key, level: msg.level, ix: msg.ix, iz: msg.iz, ok: false });
    } else {
      ctx.postMessage({ type: 'strip', id: msg.id, epoch: msg.epoch, c: msg.c, lod: msg.lod, span: msg.span, ok: false });
    }
    return;
  }
  if (msg.type === 'terrain') {
    try {
      const data = buildTerrainData(world, msg.level, msg.ix, msg.iz, scratch);
      const transfer: Transferable[] = [data.pos.buffer, data.nrm.buffer, data.bw.buffer, data.gd.buffer, data.lift.buffer];
      if (data.cov) transfer.push(data.cov.buffer);
      if (data.alt) transfer.push(data.alt.buffer);
      ctx.postMessage({ type: 'terrain', id: msg.id, epoch: msg.epoch, key: msg.key, level: msg.level, ix: msg.ix, iz: msg.iz, ok: true, data }, transfer);
    } catch {
      ctx.postMessage({ type: 'terrain', id: msg.id, epoch: msg.epoch, key: msg.key, level: msg.level, ix: msg.ix, iz: msg.iz, ok: false });
    }
    return;
  }
  if (msg.type === 'strip') {
    try {
      const bLod = msg.lod === 3 ? 2 : msg.lod;
      const bC = msg.lod === 3 ? Math.floor(msg.c) : msg.c;
      const data = buildStripData(world, bC, bLod, msg.span, scratch);
      const transfer: Transferable[] = [data.pos.buffer, data.nrm.buffer, data.bw.buffer, data.gd.buffer, data.road.buffer, data.idx.buffer];
      if (data.styles) transfer.push(data.styles.buffer);
      if (data.cov) transfer.push(data.cov.buffer);
      if (data.alt) transfer.push(data.alt.buffer);
      ctx.postMessage({ type: 'strip', id: msg.id, epoch: msg.epoch, c: msg.c, lod: msg.lod, span: msg.span, ok: true, data }, transfer);
    } catch {
      ctx.postMessage({ type: 'strip', id: msg.id, epoch: msg.epoch, c: msg.c, lod: msg.lod, span: msg.span, ok: false });
    }
  }
};
