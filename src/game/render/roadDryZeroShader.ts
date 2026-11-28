/** Exact-uniform dry road experiment; default OFF, no per-pixel condition. */
const BEGIN = '// RT_ROAD_DRY_ZERO_BEGIN';
const END = '// RT_ROAD_DRY_ZERO_END';
const OPEN = BEGIN + '\n        float puddle = 0.0;\n        if (uWeather.x != 0.0) {\n';
const CLOSE = '\n        }\n        ' + END;
const START = '        // ---- puddles: water gathers in the wheel tracks and the low patches once the road is well wet,';
const LAST = '        col += ringAmt * puddle * skyR * 0.5;';
const DECL = '        float puddle = smoothstep(pe, pe + 0.035, lowSpot + (rtFbm(w, 2.0) - 0.5) * 0.05) * step(0.02, fill) * wet;';
const ASSIGN = DECL.replace('float puddle', 'puddle');
function count(source:string, needle:string):number{return source.split(needle).length-1;}

/** Restores the precise original fragment for same-material native pixel oracle. */
export function originalRoadDryZeroShader(source:string):string {
  if(!source.includes(BEGIN)&&!source.includes(END))return source;
  if(count(source,BEGIN)!==1||count(source,END)!==1||count(source,OPEN)!==1||count(source,CLOSE)!==1)throw Error('Invalid road dry-zero markers');
  const start=source.indexOf(OPEN),end=source.indexOf(CLOSE,start+OPEN.length);
  if(end<0)throw Error('Invalid road dry-zero order');
  const block=source.slice(start+OPEN.length,end);
  if(!block.startsWith(START)||!block.endsWith(LAST)||count(block,ASSIGN)!==1||block.includes(DECL))throw Error('Invalid road dry-zero body');
  return source.slice(0,start)+block.replace(ASSIGN,DECL)+source.slice(end+CLOSE.length);
}

/** Missing/changed source anchors fail closed to original source; no partial transform. */
export function roadDryZeroShader(source:string,enabled=false):string {
  if(!enabled)return source;
  if(source.includes(BEGIN)||source.includes(END)){
    try{originalRoadDryZeroShader(source);return source;}catch{return source;}
  }
  if(count(source,START)!==1||count(source,LAST)!==1||count(source,DECL)!==1)return source;
  const start=source.indexOf(START),end=source.indexOf(LAST,start)+LAST.length;
  if(end<=start)return source;
  const block=source.slice(start,end);
  if(count(block,DECL)!==1)return source;
  const candidate=source.slice(0,start)+OPEN+block.replace(DECL,ASSIGN)+CLOSE+source.slice(end);
  try{return originalRoadDryZeroShader(candidate)===source?candidate:source;}catch{return source;}
}
