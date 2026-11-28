import {expect,it} from 'vitest';
import {equalUniformBits} from '../../src/game/render/uniformBits';
it('compares every lane and remainder without reading outside the upload slice',()=>{
  for(let n=0;n<=257;n++)for(let offset=0;offset<8;offset++){
    const a=Uint32Array.from({length:n},(_,i)=>Math.imul(i+1,2654435761)),b=new Uint32Array(n+offset+8).fill(0xffffffff);b.set(a,offset);
    if(!equalUniformBits(a,b,offset,n))throw Error('equal span rejected');
    for(let i=0;i<n;i++){b[offset+i]^=0x80000000;if(equalUniformBits(a,b,offset,n))throw Error(`missed lane ${i}/${n}`);b[offset+i]^=0x80000000;}
  }
});
it('preserves signed zero and every NaN payload bit',()=>{
  const a=new Uint32Array([0,0x80000000,0x7fc00001,0x7fc00002,0x7f800000,0xff800000,1,0xffffffff]),b=a.slice();
  expect(equalUniformBits(a,b,0,8)).toBe(true);b[0]=0x80000000;expect(equalUniformBits(a,b,0,8)).toBe(false);b.set(a);b[2]=0x7fc00002;expect(equalUniformBits(a,b,0,8)).toBe(false);
});
