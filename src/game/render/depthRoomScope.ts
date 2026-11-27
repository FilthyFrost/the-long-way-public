/** Optimization policy, never a visibility/culling decision. False draws the original main pass. */
interface Position {x:number;y:number;z:number}
interface RoomMin extends Position {w:number}
export function inDepthRoomScope(camera:Position,min:RoomMin,max:Position,margin=0):boolean {
  if(!Number.isFinite(min.w)||min.w<=.5||!Number.isFinite(margin)||margin<0)return false;
  if(!Number.isFinite(camera.x)||!Number.isFinite(camera.y)||!Number.isFinite(camera.z)||!Number.isFinite(min.x)||!Number.isFinite(min.y)||!Number.isFinite(min.z)||!Number.isFinite(max.x)||!Number.isFinite(max.y)||!Number.isFinite(max.z))return false;
  if(!(min.x<max.x&&min.y<max.y&&min.z<max.z))return false;
  return camera.x>=min.x-margin&&camera.x<=max.x+margin&&camera.y>=min.y-margin&&camera.y<=max.y+margin&&camera.z>=min.z-margin&&camera.z<=max.z+margin;
}
