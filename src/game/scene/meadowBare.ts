/** Conservative shader-coordinate bounds for exact whole-tile culling. */
type Interval = readonly [number, number];
export interface MeadowBareInput {
  a: Float32Array; n: number; i0: number; j0: number;
  originX: number; originZ: number; tileX: number; tileZ: number; cell: number; tileSize: number;
  /** When no upload is due, compare against the last producer-approved upload snapshot. */
  uploaded?: Float32Array;
}
export interface MeadowBareResult { dead: boolean; reason: 'unknown' | 'outside' | 'live-possible' | 'bare'; texels: number; rect?: [number,number,number,number] }
const f = Math.fround;
const mod = (v:number,n:number):number=>((v%n)+n)%n;

// GLSL highp operations may differ from strict CPU round-to-nearest. Expand every arithmetic
// endpoint by four float32 ULPs (including division), rather than trusting JS doubles or one F32 path.
function around(value:number):Interval {
  const q=f(value), a=Math.abs(q);
  const ulp=a===0?2**-149:2**Math.max(-149,Math.floor(Math.log2(a))-23);
  return [q-4*ulp,q+4*ulp];
}
function add(a:Interval,b:Interval):Interval {const lo=around(a[0]+b[0]),hi=around(a[1]+b[1]);return[lo[0],hi[1]];}
function mul(a:Interval,b:number):Interval {const lo=around(a[0]*b),hi=around(a[1]*b);return[lo[0],hi[1]];}
function axis(tile:number,origin:number,cell:number,nper:number):Interval|null {
  if(!Number.isFinite(tile)||!Number.isFinite(origin)||Math.abs(tile)>32768||Math.abs(origin)>32768)return null;
  const quotient=around(f(tile)/cell), rounded=add(quotient,[.5,.5]);
  const lo=Math.floor(rounded[0]),hi=Math.floor(rounded[1])+nper-1;
  if(Math.abs(lo)>2**23||Math.abs(hi)>2**23)return null;
  const castLo=around(lo),castHi=around(hi);
  // All cell RNG/sub-blade positions satisfy r in [0,1); the closed upper bound is conservative.
  const xz=mul(add([castLo[0],castHi[1]],[0,1]),cell);
  return mul(add(xz,[-f(origin),-f(origin)]),.5);
}

/** True only when every potential sampled corner is bare, or every position is outside the map. */
export function meadowTileDead(input:MeadowBareInput):MeadowBareResult {
  const {a,n,i0,j0,originX,originZ,tileX,tileZ,cell,tileSize,uploaded}=input;
  const unknown:MeadowBareResult={dead:false,reason:'unknown',texels:0};
  if(!(a instanceof Float32Array)||a.length!==n*n*2||n!==144||!Number.isInteger(i0)||!Number.isInteger(j0)||Math.abs(i0)>2**30||Math.abs(j0)>2**30)return unknown;
  if(uploaded&&uploaded.length!==a.length)return unknown;
  // NPER uses the full TS cell; the GPU CELL literal is rounded to four decimal places.
  const nper=Math.round(tileSize/cell),shaderCell=f(Number(cell.toFixed(4)));
  if(!Number.isInteger(nper)||nper<1||nper>256||!(shaderCell>0)||!Number.isFinite(shaderCell))return unknown;
  const x=axis(tileX,i0*2-originX,shaderCell,nper),z=axis(tileZ,j0*2-originZ,shaderCell,nper);
  if(!x||!z||![...x,...z].every(Number.isFinite))return unknown;
  if(x[1]<0||x[0]>=n-1||z[1]<0||z[0]>=n-1)return{dead:true,reason:'outside',texels:0};
  const x0=Math.max(0,Math.floor(x[0])),z0=Math.max(0,Math.floor(z[0]));
  const x1=Math.min(n-2,Math.floor(x[1]))+1,z1=Math.min(n-2,Math.floor(z[1]))+1;
  if(x1<x0||z1<z0)return unknown;
  const rect:[number,number,number,number]=[x0,z0,x1,z1];
  let texels=0;
  const bx=mod(i0,n),bz=mod(j0,n);
  for(let y=z0;y<=z1;y++)for(let x=x0;x<=x1;x++){
    const at=(((bz+y)%n)*n+(bx+x)%n)*2+1,value=a[at];texels++;
    if(!Number.isFinite(value)||value<15.5)return{dead:false,reason:'live-possible',texels,rect};
    // Detect raw edits not acknowledged by the producer; never assume unchanged versions mean unchanged data.
    if(uploaded&&uploaded[at]!==value)return{dead:false,reason:'unknown',texels,rect};
  }
  return{dead:true,reason:'bare',texels,rect};
}
