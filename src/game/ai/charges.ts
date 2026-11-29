import type {Direction,EnemyAttackSpec} from '../../shared/types';

type Point={x:number;y:number};
const LANE_Y=1.45; // The same ground projection used by the charge-warning renderer.
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
export const isLaneRush=(id:string)=>id==='rootwarden-2'||id==='thornhound-0'||id==='moth-0';

export interface LaneRush {
  from:Point; to:Point; ux:number; uy:number; span:number; duration:number;
  halfWidth:number; lead:number;
}

/** Take a single straight ray through the observed foot point, clipped as a ray,
 * not by clamping each endpoint coordinate independently (which bends the tell). */
export function planLaneRush(from:Point,aim:Point,width:number,face:Direction,spec:EnemyAttackSpec):LaneRush {
  const herl=spec.id==='rootwarden-2', dive=spec.id==='moth-0';
  const dx=aim.x-from.x,dy=(aim.y-from.y)*LANE_Y,length=Math.hypot(dx,dy);
  const ux=length>.001?dx/length:face,uy=length>.001?dy/length:0;
  // Keep the short moth lunge at its authored reach; it doesn't gain a boss-sized overshoot.
  const speed=spec.speed??520,overshoot=herl?126:dive?51:65;
  const wanted=clamp(length+overshoot,speed*.22,Math.min(speed*1.12,spec.range+(dive?48:overshoot)));
  // Match the player travel bounds. A marked rush can reach an occupied edge,
  // but never extend past the visible lane just to hit a nearby actor.
  const roomX=ux>1e-8?(width-38-from.x)/ux:ux< -1e-8?(38-from.x)/ux:Infinity;
  const roomY=uy>1e-8?(566-from.y)*LANE_Y/uy:uy< -1e-8?(332-from.y)*LANE_Y/uy:Infinity;
  const span=Math.max(0,Math.min(wanted,roomX,roomY));
  return {from:{x:from.x,y:from.y},to:{x:from.x+ux*span,y:from.y+uy*span/LANE_Y},
    ux,uy,span,duration:Math.max(.22,span/speed),halfWidth:(herl?38:dive?spec.depth:30)*LANE_Y,lead:herl?48:38};
}

const project=(rush:LaneRush,p:Point)=>{
  const x=p.x-rush.from.x,y=(p.y-rush.from.y)*LANE_Y;
  return {along:x*rush.ux+y*rush.uy,across:-x*rush.uy+y*rush.ux};
};
/** The rendered dash corridor ends at its cap. Do not lend a legacy attack
 * box more ground than was announced to the player. */
export function insideMarkedGroundLane(from:Point,to:Point,p:Point,groundHalfWidth:number){
  const x=to.x-from.x,y=(to.y-from.y)*LANE_Y,length=Math.hypot(x,y);
  if(length<.001)return false;
  const px=p.x-from.x,py=(p.y-from.y)*LANE_Y;
  const along=(x*px+y*py)/length,across=(x*py-y*px)/length;
  return along>=-1e-6&&along<=length+1e-6&&Math.abs(across)<=groundHalfWidth*LANE_Y+1e-6;
}
// Only these two still use the old body hit box without a corresponding cap.
export const capsLegacyFirstChapterCharge=(id:string)=>id==='ashbone-1'||id==='rootguard-1';
/** Extend a wall-clipped warning to the legal foot boundary, along the exact
 * same ray. The already-committed actor still travels to its old destination. */
export function clampLegacyWarningToRoomWall(from:Point,to:Point,width:number):Point{
  const dx=to.x-from.x,dy=to.y-from.y;
  const wall=dx< -1e-6&&to.x<=40+1e-6?38:dx>1e-6&&to.x>=width-40-1e-6?width-38:undefined;
  if(wall===undefined)return to;
  const untilX=(wall-to.x)/dx,untilY=dy>1e-6?(566-to.y)/dy:dy< -1e-6?(332-to.y)/dy:Infinity;
  const u=Math.max(0,Math.min(untilX,untilY));
  return {x:to.x+u*dx,y:to.y+u*dy};
}
export function laneRushETA(rush:LaneRush,p:Point){
  return rush.duration*clamp((project(rush,p).along-rush.lead)/Math.max(1,rush.span),0,1);
}
export function laneRushContact(rush:LaneRush,p:Point,fromAge:number,toAge:number){
  const {along,across}=project(rush,p),travel=(age:number)=>rush.span*clamp(age/rush.duration,0,1);
  return Math.abs(across)<=rush.halfWidth+1e-6&&
    along>=Math.max(0,travel(fromAge)-23)-1e-6&&along<=Math.min(rush.span,travel(toAge)+rush.lead)+1e-6;
}
