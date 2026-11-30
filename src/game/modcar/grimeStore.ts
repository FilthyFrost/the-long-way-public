/**
 * The grime masks kept with the save (docs/MODCAR.md §15): localStorage holds the game (save.ts) but not
 * megabytes of texels, so each mask of a part being cleaned goes into the browser's IndexedDB, deflated (a mask
 * is mostly the same figures over and over, a few hundred kilobytes at most), under its key (the part's uid, or
 * the build's and ':body'). A part marked `grime` in the save finds its mask here; one that is not here (the
 * browser cleared it) is shown by its figures as before it was touched.
 */
import { activeSlot, onSlotClear } from './slots';

const DB = 'modcar-grime';
const STORE = 'masks';

/** prefix matching slot-namespaced IndexedDB mask keys (`__slot<n>__:<key>`) */
export const SLOT_PREFIX_RE = /^__slot(\d+)__:/;

/** namespace a mask key by save slot so saving/deleting one slot never affects another */
export function slotMaskKey(key: string, slot = activeSlot()): string {
  return `__slot${slot}__:${key}`;
}

/** true when an IndexedDB key belongs to `slot` (legacy un-prefixed keys belong only to slot 0) */
export function maskBelongsToSlot(rawKey: string, slot: number): boolean {
  const m = SLOT_PREFIX_RE.exec(rawKey);
  return m ? Number(m[1]) === slot : slot === 0;
}

interface Kept {
  size: number;
  data: Uint8Array;
  at: number;
  /** the units come clean already (no second ding for them after a reload) */
  doneDirt?: number[];
  doneRust?: number[];
}

let opening: Promise<IDBDatabase | null> | null = null;
let openingFor: IDBFactory | undefined;

function db(): Promise<IDBDatabase | null> {
  const idb = typeof indexedDB !== 'undefined' ? indexedDB : undefined;
  if (!idb) return Promise.resolve(null);
  if (opening && openingFor === idb) return opening;
  openingFor = idb;
  opening = new Promise((resolve) => {
    try {
      const r = idb.open(DB, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

async function pack(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return data;
  const s = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

async function unpack(data: Uint8Array, length: number): Promise<Uint8Array> {
  if (data.length === length || typeof DecompressionStream === 'undefined') return data;
  const s = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** keep a mask's texels (RGBA, size × size), and the units come clean already */
export async function keepMask(
  key: string,
  size: number,
  texels: Uint8Array,
  done: { dirt: number[]; rust: number[] },
  slot = activeSlot(),
): Promise<void> {
  const d = await db();
  if (!d) return;
  const data = await pack(texels);
  const storeKey = slotMaskKey(key, slot);
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    st.put({ size, data, at: Date.now(), doneDirt: done.dirt, doneRust: done.rust } satisfies Kept, storeKey);
    // (migrating a legacy slot-0 entry: drop the bare duplicate once written under __slot0__:)
    if (slot === 0 && typeof st.delete === 'function') st.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

/** a mask kept (null: none, or not of this size); slot 0 falls back gracefully to legacy bare keys */
export async function keptMask(
  key: string,
  size: number,
  slot = activeSlot(),
): Promise<{ texels: Uint8Array; doneDirt: number[]; doneRust: number[] } | null> {
  const d = await db();
  if (!d) return null;
  const storeKey = slotMaskKey(key, slot);
  const k = await new Promise<Kept | null>((resolve) => {
    const tx = d.transaction(STORE, 'readonly');
    const st = tx.objectStore(STORE);
    const r = st.get(storeKey);
    r.onsuccess = () => {
      const found = (r.result as Kept | undefined) ?? null;
      if (found || slot !== 0) {
        resolve(found);
        return;
      }
      const legacy = st.get(key);
      legacy.onsuccess = () => resolve((legacy.result as Kept | undefined) ?? null);
      legacy.onerror = () => resolve(null);
    };
    r.onerror = () => resolve(null);
  });
  if (!k || k.size !== size) return null;
  const out = await unpack(k.data, size * size * 4);
  return out.length === size * size * 4 ? { texels: out, doneDirt: k.doneDirt ?? [], doneRust: k.doneRust ?? [] } : null;
}

/** forget every mask of `slot` except these (never touching masks belonging to any other save slot) */
export async function keepOnly(keys: Iterable<string>, slot = activeSlot()): Promise<void> {
  const d = await db();
  if (!d) return;
  const want = new Set<string>();
  for (const k of keys) {
    want.add(slotMaskKey(k, slot));
    // (keep unmigrated legacy slot-0 entries until rewritten)
    if (slot === 0) want.add(k);
  }
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    const r = st.getAllKeys();
    r.onsuccess = () => {
      for (const k of r.result) {
        const rk = String(k);
        if (maskBelongsToSlot(rk, slot) && !want.has(rk)) st.delete(k);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

/** a new game or deleted slot: every mask belonging to `slot` goes (other slots stay intact) */
export async function forgetMasks(slot = activeSlot()): Promise<void> {
  await keepOnly([], slot);
}

onSlotClear((slot) => {
  void forgetMasks(slot);
});
