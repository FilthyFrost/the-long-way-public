import { describe, expect, it } from 'vitest';
import { installUniformArrayCache } from '../../src/game/render/uniformCache';

function fixture(unroll = false, arraySize = 2) {
  const calls: { method: string; location: object | null; data: unknown[] }[] = [];
  let current: object | null = null;
  const info = [{name:'a[0]',size:arraySize,type:0x8b51},{name:'b',size:1,type:0x8b52},{name:'c',size:1,type:0x8b51}];
  const context = {
    canvas: new EventTarget(), CURRENT_PROGRAM: 0x8b8d, FLOAT_VEC3: 0x8b51, FLOAT_VEC4: 0x8b52,
    getParameter: () => current,
    useProgram: (program: object | null) => { current = program; },
    linkProgram: (_program: object) => {}, deleteProgram: (_program: object) => {},
    getActiveUniform: (_program: object, i: number) => info[i] ?? null,
    getUniformLocation: (_program: object, name: string) => name === 'missing' ? null : {name},
    uniform3fv: (location: object | null, ...data: unknown[]) => { calls.push({method:'3fv',location,data}); },
    uniform4fv: (location: object | null, ...data: unknown[]) => { calls.push({method:'4fv',location,data}); },
    uniform3f: (location: object | null, ...data: unknown[]) => { calls.push({method:'3f',location,data}); },
    uniform4f: (location: object | null, ...data: unknown[]) => { calls.push({method:'4f',location,data}); },
  };
  const gl = context as unknown as WebGL2RenderingContext;
  const native = gl.uniform3fv;
  const cache = installUniformArrayCache(gl, unroll);
  const program = {} as WebGLProgram;
  const register = (p = program, name = 'a[0]'): WebGLUniformLocation => {
    for(let i=0;i<info.length;i++)gl.getActiveUniform(p,i);
    return gl.getUniformLocation(p,name)!;
  };
  const location = register(); gl.useProgram(program);
  return {gl,context,calls,cache,program,location,register,native};
}

describe('renderer-local uniform array cache', () => {
  it('can bypass native upload suppression reversibly without losing reflection metadata', () => {
    const f = fixture(), data = new Float32Array([1,2,3,4,5,6]);
    f.gl.uniform3fv(f.location, data); f.gl.uniform3fv(f.location, data);
    expect(f.calls).toHaveLength(1); expect(f.cache.enabled).toBe(true);
    f.cache.enabled = false;
    f.gl.uniform3fv(f.location, data); f.gl.uniform3fv(f.location, data);
    expect(f.calls).toHaveLength(3);
    data[0] = 10; f.gl.uniform3fv(f.location, data);
    f.cache.enabled = true;
    f.gl.uniform3fv(f.location, data); f.gl.uniform3fv(f.location, data);
    expect(f.calls).toHaveLength(5);
    f.cache.enabled = true; f.gl.uniform3fv(f.location, data); expect(f.calls).toHaveLength(5);
    f.cache.enabled = false; f.cache.enabled = true;
    f.gl.uniform3fv(f.location, data); expect(f.calls).toHaveLength(6);
  });
  it('compares float values rather than source identity and detects in-place mutations', () => {
    const f=fixture(), data=new Float32Array([1,2,3,4,5,6]);
    f.gl.uniform3fv(f.location,data); f.gl.uniform3fv(f.location,data.slice());
    data[2]=9; f.gl.uniform3fv(f.location,data); f.gl.uniform3fv(f.location,data);
    expect(f.calls).toHaveLength(2);
    expect(f.cache.stats).toEqual({attempts:4,uploads:2,skipped:2,savedBytes:48});
  });

  it('uses GPU Float32 conversion, preserves signed zero and never elides nonfinite uploads', () => {
    const f=fixture(), loc=f.register(f.program,'c');
    f.gl.uniform3fv(loc,[1,0,3]); f.gl.uniform3fv(loc,[1+1e-10,0,3]);
    expect(f.calls).toHaveLength(1);
    f.gl.uniform3fv(loc,[1,-0,3]); expect(f.calls).toHaveLength(2);
    f.gl.uniform3fv(loc,[NaN,0,3]);f.gl.uniform3fv(loc,[NaN,0,3]);
    f.gl.uniform3fv(loc,[Infinity,0,3]);f.gl.uniform3fv(loc,[Infinity,0,3]);
    expect(f.calls).toHaveLength(6);
  });

  it('supports WebGL2 offset/length and aliases while invalidating overlapping partial updates', () => {
    const f=fixture(), padded=new Float32Array([8,9,1,2,3,4,5,6]);
    f.gl.uniform3fv(f.location,padded,2,6);
    f.gl.uniform3fv(f.location,padded,2,0);
    const alias=f.register(f.program,'a');
    f.gl.uniform3fv(alias,new Float32Array([1,2,3,4,5,6]));
    expect(f.calls).toHaveLength(1);
    const part=f.register(f.program,'a[1]');
    f.gl.uniform3fv(part,[4,5,7]);f.gl.uniform3fv(part,[4,5,7]);
    f.gl.uniform3fv(f.location,[1,2,3,4,5,6]);
    expect(f.calls).toHaveLength(3);
    f.gl.uniform3f(alias,1,2,8);f.gl.uniform3fv(f.location,[1,2,3,4,5,6]);
    expect(f.calls).toHaveLength(5);
    expect(f.calls[0].data.slice(1)).toEqual([2,6]);
  });

  it('keeps values per program and observes vec4 scalar setters too', () => {
    const f=fixture(), second={} as WebGLProgram, other=f.register(second);
    f.gl.uniform3fv(f.location,[1,2,3,4,5,6]);
    f.gl.useProgram(second);f.gl.uniform3fv(other,[1,2,3,4,5,6]);
    f.gl.useProgram(f.program);f.gl.uniform3fv(f.location,[1,2,3,4,5,6]);
    expect(f.calls).toHaveLength(2);
    const b=f.register(f.program,'b');
    f.gl.uniform4fv(b,[1,2,3,4]);f.gl.uniform4fv(b,[1,2,3,4]);
    f.gl.uniform4f(b,1,2,3,5);f.gl.uniform4fv(b,[1,2,3,4]);
    expect(f.calls).toHaveLength(5);
  });

  it('never skips invalid or unobserved uploads and preserves their native arguments', () => {
    const f=fixture(), data=new Float32Array([1,2,3,4,5,6]);
    for(let i=0;i<2;i++){
      f.gl.uniform3fv(null,data); f.gl.uniform3fv({} as WebGLUniformLocation,data);
      f.gl.uniform3fv(f.location,data,-1,3);f.gl.uniform3fv(f.location,data,0,4);
      f.gl.uniform3fv(f.location,new Float32Array(9));
    }
    expect(f.calls).toHaveLength(10);
    expect(f.calls[2].data.slice(1)).toEqual([-1,3]);
    f.gl.useProgram(null);f.gl.uniform3fv(f.location,data);f.gl.uniform3fv(f.location,data);
    expect(f.calls).toHaveLength(12);
  });

  it('invalidates relinked and deleted program locations', () => {
    const f=fixture(), data=[1,2,3,4,5,6];
    f.gl.uniform3fv(f.location,data); f.gl.linkProgram(f.program);
    f.gl.uniform3fv(f.location,data);f.gl.uniform3fv(f.location,data);
    const next=f.register();f.gl.uniform3fv(next,data);f.gl.uniform3fv(next,data);
    expect(f.calls).toHaveLength(4);
    f.gl.deleteProgram(f.program);f.gl.uniform3fv(next,data);f.gl.uniform3fv(next,data);
    expect(f.calls).toHaveLength(6);
  });

  it('shares late metadata and invalidation across separately obtained aliases', () => {
    const f=fixture(), p={} as WebGLProgram, data=new Float32Array([1,2,3,4,5,6]);
    const first=f.gl.getUniformLocation(p,'a')!;
    const second=f.gl.getUniformLocation(p,'a[0]')!;
    f.gl.useProgram(p);
    f.gl.uniform3fv(first,data); // Metadata is not known yet: keep the native call.
    f.gl.getActiveUniform(p,0);
    f.gl.uniform3fv(first,data);
    f.gl.uniform3fv(second,data);
    expect(f.calls).toHaveLength(2);
    f.gl.uniform3f(second,7,8,9);
    f.gl.uniform3fv(first,data);
    expect(f.calls).toHaveLength(4);
    data[5]=10;
    f.gl.uniform3fv(second,data);
    f.gl.uniform3fv(first,data);
    expect(f.calls).toHaveLength(5);
  });

  it('does not elide shared-memory uploads that may change on another thread', () => {
    const f=fixture(), data=new Float32Array(new SharedArrayBuffer(24));
    data.set([1,2,3,4,5,6]);
    f.gl.uniform3fv(f.location,data);f.gl.uniform3fv(f.location,data);
    expect(f.calls).toHaveLength(2);
  });

  it('invalidates possible aliases obtained before installation and handles typed-array byte offsets', () => {
    const f=fixture(), data=[1,2,3,4,5,6];
    f.gl.uniform3fv(f.location,data);
    f.gl.uniform3f({} as WebGLUniformLocation,7,8,9);
    f.gl.uniform3fv(f.location,data);
    const view=new Float32Array([99,98,1,2,3,4,5,6]).subarray(2);
    f.gl.uniform3fv(f.location,view);
    expect(f.calls).toHaveLength(3);
  });

  it('invalidates on context loss/restoration and restores only its own context methods', () => {
    const f=fixture(), data=[1,2,3,4,5,6];
    f.gl.uniform3fv(f.location,data);
    f.gl.canvas.dispatchEvent(new Event('webglcontextlost'));
    f.gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
    f.gl.uniform3fv(f.location,data);f.gl.uniform3fv(f.location,data);
    const next=f.register();f.gl.useProgram(f.program);
    f.gl.uniform3fv(next,data);f.gl.uniform3fv(next,data);
    expect(f.calls).toHaveLength(4);
    f.cache.dispose();expect(f.gl.uniform3fv).toBe(f.native);
    f.gl.uniform3fv(next,data);f.gl.uniform3fv(next,data);expect(f.calls).toHaveLength(6);
  });
});

it('wide bit comparisons retain scalar upload decisions across every mutation, offset, alias and disable',()=>{
  const scalar=fixture(false,32),wide=fixture(true,32);
  for(const f of [scalar,wide]){
    const data=Float32Array.from({length:99},(_,i)=>i*.125);
    f.gl.uniform3fv(f.location,data,3,96);f.gl.uniform3fv(f.location,data,3,96);
    for(let i=3;i<99;i++){data[i]=-data[i];f.gl.uniform3fv(f.location,data,3,96);f.gl.uniform3fv(f.location,data,3,96);}
    const alias=f.register(f.program,'a');f.gl.uniform3fv(alias,data,3,96);
    const part=f.register(f.program,'a[4]');f.gl.uniform3fv(part,data,3,24);f.gl.uniform3fv(f.location,data,3,96);
    f.cache.enabled=false;f.gl.uniform3fv(f.location,data,3,96);f.cache.enabled=true;f.gl.uniform3fv(f.location,data,3,96);
    data[20]=-0;f.gl.uniform3fv(f.location,data,3,96);data[20]=0;f.gl.uniform3fv(f.location,data,3,96);
    data[20]=NaN;f.gl.uniform3fv(f.location,data,3,96);f.gl.uniform3fv(f.location,data,3,96);
  }
  expect(wide.calls.map(c=>({method:c.method,data:c.data}))).toEqual(scalar.calls.map(c=>({method:c.method,data:c.data})));
  expect(wide.cache.stats).toEqual(scalar.cache.stats);
});
