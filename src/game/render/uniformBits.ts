/** Exact unsigned bit comparison. Caller has validated both finite upload spans. */
export function equalUniformBits(a:Uint32Array,b:Uint32Array,offset:number,length:number):boolean {
  let i=0;
  for(;i+7<length;i+=8){
    if(a[i]!==b[offset+i]||a[i+1]!==b[offset+i+1]||a[i+2]!==b[offset+i+2]||a[i+3]!==b[offset+i+3]||a[i+4]!==b[offset+i+4]||a[i+5]!==b[offset+i+5]||a[i+6]!==b[offset+i+6]||a[i+7]!==b[offset+i+7])return false;
  }
  for(;i<length;i++)if(a[i]!==b[offset+i])return false;
  return true;
}
