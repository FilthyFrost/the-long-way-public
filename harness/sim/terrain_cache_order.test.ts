import { expect, it } from 'vitest';
import { cacheBlockedTerrainIndex, TERRAIN_CACHE_ORDER_ENABLED } from '../../src/game/scene/terrainCacheOrder';

function original(n:number):Uint16Array {
  const a=new Uint16Array((n*n+4*n)*6),v=n+1;let at=0;
  const quad=(p:number,q:number,r:number,s:number):void=>{a.set([p,r,q,q,r,s],at);at+=6;};
  for(let z=0;z<n;z++)for(let x=0;x<n;x++)quad(z*v+x,z*v+x+1,(z+1)*v+x,(z+1)*v+x+1);
  const b=v*v;for(let i=0;i<n;i++){quad(b+i,b+i+1,i,i+1);quad(n*v+i,n*v+i+1,b+v+i,b+v+i+1);quad(b+2*v+i+1,b+2*v+i,(i+1)*v,i*v);quad((i+1)*v+n,i*v+n,b+3*v+i+1,b+3*v+i);}
  return a;
}
function triangles(a:Uint16Array):string[]{const out:string[]=[];for(let i=0;i<a.length;i+=3)out.push(`${a[i]},${a[i+1]},${a[i+2]}`);return out.sort();}
function misses(a:Uint16Array,size:number):number{const lru=new Map<number,boolean>();let n=0;for(const v of a){if(!lru.delete(v)){n++;if(lru.size===size)lru.delete(lru.keys().next().value!);}lru.set(v,true);}return n;}

it('is opt-in and preserves original input, every oriented triangle and all skirt bytes',()=>{
  expect(TERRAIN_CACHE_ORDER_ENABLED).toBe(false);
  for(const n of [8,9,17,32]){const src=original(n),before=src.slice(),got=cacheBlockedTerrainIndex(src,n);expect(got).not.toBe(src);expect(src).toEqual(before);expect(triangles(got)).toEqual(triangles(src));expect(got.slice(n*n*6)).toEqual(src.slice(n*n*6));}
});
it('retains the original buffer for unknown topology, truncated data and unsupported dimensions',()=>{
  const src=original(32);for(const n of [0,-1,1.5,Infinity,256])expect(cacheBlockedTerrainIndex(src,n)).toBe(src);
  for(const block of [0,-1,33,1.5])expect(cacheBlockedTerrainIndex(src,32,block)).toBe(src);
  const bad=src.slice();bad[1]++;expect(cacheBlockedTerrainIndex(bad,32)).toBe(bad);
  const short=src.slice(0,-1);expect(cacheBlockedTerrainIndex(short,32)).toBe(short);
});
it('reduces the measured 32-wide grid cache-frontier misses without claiming hardware speed',()=>{
  const src=original(32),got=cacheBlockedTerrainIndex(src,32);
  for(const size of [32,64])expect(misses(got,size)).toBeLessThan(misses(src,size)*.8);
  expect(new Set(got)).toEqual(new Set(src));
});
