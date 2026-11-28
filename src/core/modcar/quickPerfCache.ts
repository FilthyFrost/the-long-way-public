import type { Derived } from './derive';
import type { Perf } from './stats';

type Scalar=number|boolean|undefined|null;
const MAX_CURVE=128,MAX_RATIOS=64,MAX_WHEELS=64;

/** Exact values read by quickPerf; no uid/object identity, decimal formatting or derived aggregation. */
export function quickPerfValues(d:Derived,canDrive=true):Scalar[]|null {
  const s=d.spec,front=s.front,rear=s.rear,curve=s.engine.curve,ratios=s.gearbox.ratios,wheels=d.wheels;
  if(!Array.isArray(curve)||curve.length>MAX_CURVE||!Array.isArray(ratios)||ratios.length>MAX_RATIOS||!Array.isArray(wheels)||wheels.length<4||wheels.length>MAX_WHEELS)return null;
  const values:Scalar[]=[!!canDrive,s.mass,front.driven,rear.driven,s.weightFront,front.muScale,rear.muScale,
    s.tire.muLong,s.tire.muLat,front.wheelRadius,rear.wheelRadius,s.wheelRadius,s.aero.cdA,
    s.gearbox.efficiency,s.gearbox.final,s.engine.redline,s.engine.stall,!!d.frame.balance,
    front.track,rear.track,s.steering.rateLow,s.cgHeight,d.peakKw,s.brakes.maxG,s.body.bottom,
    front.springHz,rear.springHz,front.antiRollRatio,rear.antiRollRatio,!!d.gearbox,
    s.fuel?.lPerKWh,s.fuel?.idleLph,wheels.length,ratios.length,curve.length];
  for(let i=0;i<wheels.length;i++){values.push(wheels[i].rr);if(i<4)values.push(wheels[i].grip[0]);}
  for(const ratio of ratios)values.push(ratio);
  for(const pair of curve){if(!Array.isArray(pair)||pair.length<2)return null;values.push(pair[0],pair[1]);}
  // Outside the documented numeric/plain-data domain, preserve the original computation.
  if(values.some(v=>v!==undefined&&v!==null&&typeof v!=='number'&&typeof v!=='boolean'))return null;
  return values;
}

export interface QuickPerfCache {
  read(d:Derived,canDrive?:boolean):Perf;clear():void;
  readonly stats:{hits:number;misses:number;fallbacks:number;evictions:number;entries:number};
}
/** Bounded value cache. Original numerical loop runs unchanged on every miss. */
export function createQuickPerfCache(compute:(d:Derived,canDrive?:boolean)=>Perf,capacity=32):QuickPerfCache {
  const cap=Number.isSafeInteger(capacity)?Math.min(64,Math.max(0,capacity)):32;
  const entries:{values:Scalar[];perf:Perf}[]=[];
  const stats={hits:0,misses:0,fallbacks:0,evictions:0,entries:0};
  return{stats,clear(){entries.length=0;stats.entries=0;},read(d,canDrive=true){
    const values=cap?quickPerfValues(d,canDrive):null;
    if(!values){stats.fallbacks++;return compute(d,canDrive);}
    const index=entries.findIndex(e=>e.values.length===values.length&&e.values.every((v,i)=>Object.is(v,values[i])));
    if(index>=0){const [entry]=entries.splice(index,1);entries.push(entry);stats.hits++;return{...entry.perf};}
    stats.misses++;const perf=compute(d,canDrive);
    entries.push({values,perf:{...perf}});if(entries.length>cap){entries.shift();stats.evictions++;}stats.entries=entries.length;
    return perf;
  }};
}
