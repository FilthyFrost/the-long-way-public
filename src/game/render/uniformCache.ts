/** Context-local exact cache for vec3/vec4 array uploads. Three already caches
 * scalar vectors, but its PureArrayUniform path sends unchanged palettes and
 * room lighting on every draw. No renderer internals or global prototypes are
 * modified; mutations, aliases, other setters and relinks are tracked. */
import { equalUniformBits } from './uniformBits';
export const UNIFORM_BITS_EIGHT_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('uniformbits8') !== '0';
export interface UniformCacheStats { attempts: number; uploads: number; skipped: number; savedBytes: number }
export interface UniformArrayCache { readonly stats: UniformCacheStats; enabled: boolean; reset(): void; dispose(): void }
type Payload = { name: string; method: string; values: Float32Array; bits: Uint32Array; epoch: number };
type FamilyState = { info?: WebGLActiveInfo; payload?: Payload };
type ProgramState = { generation: number; families: Map<string, FamilyState> };
type Address = { program: WebGLProgram; state: ProgramState; generation: number; name: string; family: FamilyState; index: number };

const familyOf = (name: string): string => name.replace(/\[\d+\]/g, '[]').replace(/\[\]$/, '');
const canonical = (name: string): string => name.replace(/\[0\]$/, '');

export function installUniformArrayCache(gl: WebGL2RenderingContext, unroll = UNIFORM_BITS_EIGHT_ENABLED): UniformArrayCache {
  let programs = new WeakMap<WebGLProgram, ProgramState>();
  let addresses = new WeakMap<WebGLUniformLocation, Address>();
  let sourceViews = new WeakMap<Float32Array, Uint32Array>();
  let current = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null;
  let disposed = false;
  let enabled = true;
  let epoch = 0;
  const stats: UniformCacheStats = { attempts: 0, uploads: 0, skipped: 0, savedBytes: 0 };
  const original = new Map<string, (...args: any[]) => any>();
  const wrappers = new Map<string, (...args: any[]) => any>();
  const context = gl as unknown as Record<string, (...args: any[]) => any>;
  const stateOf = (program: WebGLProgram): ProgramState => {
    let state = programs.get(program);
    if (!state) { state = { generation: 0, families: new Map() }; programs.set(program, state); }
    return state;
  };
  // Locations and aliases share one descriptor. Resolve string keys when the
  // program is inspected, rather than repeatedly in every uniform upload.
  // Payloads still compare every IEEE bit; mutable arrays need no write hooks.
  const familyState = (state: ProgramState, name: string): FamilyState => {
    let family = state.families.get(name);
    if (!family) { family = {}; state.families.set(name, family); }
    return family;
  };
  const wrap = (name: string, factory: (native: (...args: any[]) => any) => (...args: any[]) => any): void => {
    if (typeof context[name] !== 'function') return;
    const native = context[name];
    const wrapper = factory(native);
    original.set(name, native); wrappers.set(name, wrapper); context[name] = wrapper;
  };
  const invalidate = (location: WebGLUniformLocation | null): void => {
    if (!location) return;
    const address = addresses.get(location);
    if (address) address.family.payload = undefined;
    else epoch++;
  };
  const reset = (): void => { programs = new WeakMap(); addresses = new WeakMap(); sourceViews = new WeakMap(); current = null; };

  wrap('useProgram', native => (program: WebGLProgram | null) => { const result = native.call(gl, program); current = program; return result; });
  for (const method of ['linkProgram', 'deleteProgram']) wrap(method, native => (program: WebGLProgram) => {
    if (!program || typeof program !== 'object') return native.call(gl, program);
    const state = stateOf(program); state.generation++; state.families.clear();
    return native.call(gl, program);
  });
  wrap('getActiveUniform', native => (program: WebGLProgram, index: number) => {
    const info = native.call(gl, program, index) as WebGLActiveInfo | null;
    if (info) familyState(stateOf(program), familyOf(info.name)).info = info;
    return info;
  });
  wrap('getUniformLocation', native => (program: WebGLProgram, name: string) => {
    const location = native.call(gl, program, name) as WebGLUniformLocation | null;
    if (location) {
      const state = stateOf(program);
      addresses.set(location, { program, state, generation: state.generation,
        name: canonical(name), family: familyState(state, familyOf(name)), index: Number(/\[(\d+)\]$/.exec(name)?.[1] ?? 0) });
    }
    return location;
  });

  // These are the only other legal setters of FLOAT_VEC3/FLOAT_VEC4. Integer,
  // matrix and differently sized setters cannot modify those uniform values.
  // Invalidate the whole array family, including aliases and partial updates.
  wrap('uniform3f', native => function(location: WebGLUniformLocation | null, x: number, y: number, z: number) {
    invalidate(location);
    return arguments.length === 4 ? native.call(gl, location, x, y, z) : native.apply(gl, arguments as unknown as any[]);
  });
  wrap('uniform4f', native => function(location: WebGLUniformLocation | null, x: number, y: number, z: number, w: number) {
    invalidate(location);
    return arguments.length === 5 ? native.call(gl, location, x, y, z, w) : native.apply(gl, arguments as unknown as any[]);
  });
  const upload = (native: (...args: any[]) => any, location: WebGLUniformLocation | null, data: Float32List, count: number, offset?: number, length?: number): any => {
    if (count === 2) return native.call(gl, location, data);
    if (count === 3) return native.call(gl, location, data, offset);
    return native.call(gl, location, data, offset, length);
  };
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  for (const [method, components, uniformType] of [['uniform3fv', 3, gl.FLOAT_VEC3], ['uniform4fv', 4, gl.FLOAT_VEC4]] as const) {
    wrap(method, native => function(location: WebGLUniformLocation | null, data: Float32List, srcOffset?: number, srcLength?: number) {
      stats.attempts++;
      const count = arguments.length;
      if (count < 2 || count > 4) { invalidate(location); stats.uploads++; return native.apply(gl, arguments as unknown as any[]); }
      const address = location && addresses.get(location);
      const state = address && address.state;
      const info = address && address.family.info;
      const offset = srcOffset ?? 0;
      const length = (srcLength ?? 0) || (data?.length - offset);
      const float32 = data instanceof Float32Array;
      const cacheable = enabled && !disposed && address && state && info && address.program === current &&
        address.generation === state.generation && info.type === uniformType &&
        (float32 || Array.isArray(data)) && Number.isInteger(offset) && offset >= 0 &&
        Number.isInteger(length) && length > 0 && offset + length <= data.length && length % components === 0 &&
        length <= Math.max(0, info.size - address.index) * components;
      if (!cacheable) { invalidate(location); stats.uploads++; return upload(native, location, data, count, srcOffset, srcLength); }
      const cached = address.family.payload;
      let cachedSourceBits: Uint32Array | undefined;
      if (float32) {
        cachedSourceBits = sourceViews.get(data);
        // Fast-path: views already in sourceViews were verified non-SharedArrayBuffer on first sight
        if (!cachedSourceBits && hasSharedArrayBuffer && data.buffer instanceof SharedArrayBuffer) {
          address.family.payload = undefined; stats.uploads++; return upload(native, location, data, count, srcOffset, srcLength);
        }
      }
      if (cached && cached.epoch === epoch && cached.method === method && cached.name === address.name && cached.values.length === length) {
        let equal = true;
        if (float32 && length < 8) {
          const vals = cached.values;
          for (let i = 0; i < length; i++) {
            if (!Object.is(vals[i], data[offset + i])) { equal = false; break; }
          }
        } else if (float32) {
          let sourceBits = cachedSourceBits;
          if (!sourceBits) {
            sourceBits = new Uint32Array(data.buffer, data.byteOffset, data.length);
            sourceViews.set(data, sourceBits);
          }
          if (unroll) equal = equalUniformBits(cached.bits, sourceBits, offset, length);
          else for (let i = 0; i < length; i++) {
            if (cached.bits[i] !== sourceBits[offset + i]) { equal = false; break; }
          }
        } else {
          for (let i = 0; i < length; i++) {
            if (!Object.is(cached.values[i], Math.fround(data[offset + i]))) { equal = false; break; }
          }
        }
        if (equal) { stats.skipped++; stats.savedBytes += length * 4; return; }
      }
      stats.uploads++;
      const result = upload(native, location, data, count, srcOffset, srcLength);
      // Reuse the snapshot only after comparison: source arrays may mutate in place.
      const values = cached?.values.length === length ? cached.values : new Float32Array(length);
      let finite = true;
      if (float32) {
        for (let i = 0; i < length; i++) {
          const value = data[offset + i];
          values[i] = value; finite &&= Number.isFinite(value);
        }
      } else {
        for (let i = 0; i < length; i++) {
          const value = Math.fround(data[offset + i]);
          values[i] = value; finite &&= Number.isFinite(value);
        }
      }
      if (finite) {
        const bits = cached?.values === values ? cached.bits : new Uint32Array(values.buffer, values.byteOffset, values.length);
        const payload = cached ?? { name: address.name, method, values, bits, epoch };
        payload.name = address.name; payload.method = method; payload.values = values; payload.bits = bits; payload.epoch = epoch;
        address.family.payload = payload;
      }
      else address.family.payload = undefined;
      return result;
    });
  }
  gl.canvas.addEventListener('webglcontextlost', reset);
  gl.canvas.addEventListener('webglcontextrestored', reset);
  return { stats, get enabled() { return enabled; }, set enabled(value: boolean) {
    if (enabled !== value) { enabled = value; epoch++; }
  }, reset, dispose() {
    disposed = true;
    for (const [name, native] of original) if (context[name] === wrappers.get(name)) context[name] = native;
    gl.canvas.removeEventListener('webglcontextlost', reset);
    gl.canvas.removeEventListener('webglcontextrestored', reset);
    reset();
  } };
}
