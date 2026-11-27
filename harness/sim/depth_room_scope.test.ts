import {expect,it} from 'vitest';
import {inDepthRoomScope} from '../../src/game/render/depthRoomScope';
const min={x:-7.06,y:-.3,z:-5.06,w:1},max={x:7.06,y:6.326143426542681,z:5.06};
it('uses render-space room bounds and no garage hardcode',()=>{
 expect(inDepthRoomScope({x:0,y:1,z:0},min,max)).toBe(true);expect(inDepthRoomScope({x:7.06,y:6.326143426542681,z:5.06},min,max)).toBe(true);expect(inDepthRoomScope({x:7.061,y:1,z:0},min,max)).toBe(false);expect(inDepthRoomScope({x:302.2,y:2.4,z:-73.4},min,max)).toBe(false);expect(inDepthRoomScope({x:3374,y:2,z:-585},min,max)).toBe(false);expect(inDepthRoomScope({x:8,y:1,z:0},min,max,1)).toBe(true);
});
it('fails closed for inactive malformed nonfinite bounds',()=>{
 expect(inDepthRoomScope({x:0,y:0,z:0},{...min,w:0},max)).toBe(false);expect(inDepthRoomScope({x:0,y:0,z:0},{...min,w:Number.NaN},max)).toBe(false);expect(inDepthRoomScope({x:0,y:0,z:0},min,{...max,x:-8})).toBe(false);expect(inDepthRoomScope({x:Number.NaN,y:0,z:0},min,max)).toBe(false);expect(inDepthRoomScope({x:0,y:0,z:0},min,max,-1)).toBe(false);
});
