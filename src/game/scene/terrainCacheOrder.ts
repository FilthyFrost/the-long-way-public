/** Same oriented terrain triangles in cache-sized blocks; all vertex bytes and skirts remain original. */
export const TERRAIN_CACHE_ORDER_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('terraincacheorder') === '1';
export function cacheBlockedTerrainIndex(source: Uint16Array, cells: number, block = 8): Uint16Array {
  if (!Number.isSafeInteger(cells) || cells < 1 || !Number.isSafeInteger(block) || block < 1 || block > cells) return source;
  const topCount = cells * cells * 6, width = cells + 1;
  if (source.length !== (cells * cells + 4 * cells) * 6 || (cells + 1) * (cells + 5) >= 65535) return source;
  // No generic arbitrary-GLB triangle reorder: require the exact current terrain topology.
  let at = 0;
  for (let z = 0; z < cells; z++) for (let x = 0; x < cells; x++) {
    const a=z*width+x,b=a+1,c=a+width,d=c+1;
    if(source[at++]!==a||source[at++]!==c||source[at++]!==b||source[at++]!==b||source[at++]!==c||source[at++]!==d)return source;
  }
  const result = source.slice();
  at = 0;
  for(let bz=0;bz<cells;bz+=block)for(let bx=0;bx<cells;bx+=block){
    for(let z=bz;z<Math.min(cells,bz+block);z++)for(let x=bx;x<Math.min(cells,bx+block);x++){
      const start=(z*cells+x)*6;
      for(let k=0;k<6;k++)result[at++]=source[start+k];
    }
  }
  // Skirts retain exact original order after every top-surface triangle.
  return at===topCount?result:source;
}
