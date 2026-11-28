import {expect,it,vi} from 'vitest';
import {createQuickPerfCache,quickPerfValues} from '../../src/core/modcar/quickPerfCache';
import {quickPerfUncached,compare} from '../../src/core/modcar/stats';
import {derive,type Derived} from '../../src/core/modcar/derive';
import {decodeBuild} from '../../src/core/modcar/build';
import {FRAMES} from '../../src/core/modcar/frames';

const fixture=()=>derive(decodeBuild('stock:sedan'));
const exact=(actual:ReturnType<typeof quickPerfUncached>,expected:ReturnType<typeof quickPerfUncached>)=>{
  expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
  for(const k of Object.keys(expected) as (keyof typeof expected)[])expect(Object.is(actual[k],expected[k]),k).toBe(true);
};

it.each(['','?quickperfcache=0','?quickperfcache=1'])('enables only explicit query opt-in %s',async search=>{
  vi.resetModules();vi.stubGlobal('location',{search});
  try{
    const stats=await import('../../src/core/modcar/stats');const d=fixture();
    exact(stats.quickPerf(d),stats.quickPerfUncached(d));exact(stats.quickPerf(structuredClone(d)),stats.quickPerfUncached(d));
    expect(stats.quickPerfCache.stats.hits).toBe(search==='?quickperfcache=1'?1:0);
    expect(stats.quickPerfCache.stats.misses).toBe(search==='?quickperfcache=1'?1:0);
  }finally{vi.unstubAllGlobals();vi.resetModules();}
});

it('preserves missing optional fuel/radius, nonfinite numbers, inability reasons and every extra wheel resistance',()=>{
  const mutations:((d:Derived)=>void)[]=[
    d=>{d.spec.fuel=undefined;},d=>{d.spec.front.wheelRadius=undefined;d.spec.rear.wheelRadius=undefined;},
    d=>{d.peakKw=0;},d=>{d.gearbox=null;},d=>{d.spec.front.driven=false;d.spec.rear.driven=false;},
    d=>{d.spec.body.bottom=NaN;},d=>{d.spec.body.bottom=Infinity;},
    d=>{d.wheels.push({...d.wheels[0],rr:2});},
  ];
  for(const mutate of mutations){const d=structuredClone(fixture()),compute=vi.fn(quickPerfUncached),cache=createQuickPerfCache(compute);cache.read(d);mutate(d);const expected=quickPerfUncached(d);exact(cache.read(d),expected);exact(cache.read(structuredClone(d)),expected);expect(compute).toHaveBeenCalledTimes(2);}
});

it('matches untouched oracle and displayed compare lines across stock frames and modified builds',()=>{
  const cache=createQuickPerfCache(quickPerfUncached);
  for(const build of [...FRAMES.filter(f=>!f.towed).map(f=>'stock:'+f.id),'stock:sedan;engine=eng_v8','stock:sedan;engine=eng_mower','stock:sedan;door_FL=door_armor']){
    const d=derive(decodeBuild(build)),oracle=quickPerfUncached(d);
    exact(cache.read(d),oracle);exact(cache.read(structuredClone(d)),oracle);
    expect(compare(oracle,cache.read(d))).toEqual(compare(oracle,oracle));
  }
});

it('keys every actual scalar dependency and nested mutable array value without relying on object identity',()=>{
  const scalarPaths=['spec.mass','spec.front.driven','spec.rear.driven','spec.weightFront','spec.front.muScale','spec.rear.muScale',
    'spec.tire.muLong','spec.tire.muLat','spec.front.wheelRadius','spec.rear.wheelRadius','spec.wheelRadius','spec.aero.cdA',
    'spec.gearbox.efficiency','spec.gearbox.final','spec.engine.redline','spec.engine.stall','frame.balance',
    'spec.front.track','spec.rear.track','spec.steering.rateLow','spec.cgHeight','peakKw','spec.brakes.maxG','spec.body.bottom',
    'spec.front.springHz','spec.rear.springHz','spec.front.antiRollRatio','spec.rear.antiRollRatio','spec.fuel.lPerKWh','spec.fuel.idleLph'];
  for(const path of scalarPaths){
    const d=structuredClone(fixture()),compute=vi.fn(quickPerfUncached),cache=createQuickPerfCache(compute);cache.read(d);
    const parts=path.split('.');let owner:any=d;for(const k of parts.slice(0,-1))owner=owner[k]??={};const k=parts.at(-1)!;
    owner[k]=path==='frame.balance'?{}:typeof owner[k]==='boolean'?!owner[k]:typeof owner[k]==='number'?owner[k]+0.00001:0.31;
    exact(cache.read(d),quickPerfUncached(d));expect(compute).toHaveBeenCalledTimes(2);
  }
  const mutations:((d:Derived)=>void)[]=[
    d=>{d.gearbox=null;},d=>{d.spec.gearbox.ratios.push(0.43);},d=>{d.spec.gearbox.ratios.reverse();},
    d=>{d.spec.engine.curve.push([d.spec.engine.redline+100,1]);},
    d=>{d.wheels.push(structuredClone(d.wheels[0]));},
    ...[0,1,2,3].flatMap(i=>[(d:Derived)=>{d.wheels[i].rr+=0.00001;},(d:Derived)=>{d.wheels[i].grip[0]+=0.00001;}]),
    ...fixture().spec.gearbox.ratios.map((_,i)=>(d:Derived)=>{d.spec.gearbox.ratios[i]+=0.00001;}),
    ...fixture().spec.engine.curve.flatMap((_,i)=>[(d:Derived)=>{d.spec.engine.curve[i][0]+=0.00001;},(d:Derived)=>{d.spec.engine.curve[i][1]+=0.00001;}]),
  ];
  for(const mutate of mutations){const d=structuredClone(fixture()),compute=vi.fn(quickPerfUncached),cache=createQuickPerfCache(compute);cache.read(d);mutate(d);exact(cache.read(d),quickPerfUncached(d));expect(compute).toHaveBeenCalledTimes(2);}
});

it('uses Object.is exact scalar keys, preserves canDrive, and ignores irrelevant derived uid/mass metadata',()=>{
  const d=structuredClone(fixture()),compute=vi.fn(quickPerfUncached),cache=createQuickPerfCache(compute);
  cache.read(d);d.mass+=100;cache.read(d);expect(compute).toHaveBeenCalledTimes(1);
  d.spec.mass+=0.0000001;exact(cache.read(d),quickPerfUncached(d));expect(compute).toHaveBeenCalledTimes(2);
  exact(cache.read(d,false),quickPerfUncached(d,false));expect(compute).toHaveBeenCalledTimes(3);
  d.spec.body.bottom=0;const plus=quickPerfValues(d);d.spec.body.bottom=-0;const minus=quickPerfValues(d);expect(plus!.some((v,i)=>!Object.is(v,minus![i]))).toBe(true);
});

it('keeps bounded LRU, copies results on misses/hits, and handles capacity bypass/oversized input without caching',()=>{
  const d=structuredClone(fixture()),compute=vi.fn(quickPerfUncached),cache=createQuickPerfCache(compute,2),original=quickPerfUncached(d);
  const first=cache.read(d);first.vmax=-999;const hit=cache.read(d);exact(hit,original);hit.mass=-111;exact(cache.read(d),original);
  const b=structuredClone(d),c=structuredClone(d);b.spec.mass+=1;c.spec.mass+=2;cache.read(b);cache.read(d);cache.read(c);
  expect(cache.stats.entries).toBe(2);expect(cache.stats.evictions).toBe(1);const calls=compute.mock.calls.length;cache.read(b);expect(compute.mock.calls.length).toBe(calls+1);
  cache.clear();expect(cache.stats.entries).toBe(0);
  const bypass=createQuickPerfCache(compute,0);bypass.read(d);bypass.read(d);expect(bypass.stats.fallbacks).toBe(2);
  while(d.wheels.length<=64)d.wheels.push(structuredClone(d.wheels[0]));expect(quickPerfValues(d)).toBeNull();exact(cache.read(d),quickPerfUncached(d));expect(cache.stats.fallbacks).toBe(1);
});
