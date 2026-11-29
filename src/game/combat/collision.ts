import {guardReaction} from '../animation/guardReaction';
import type {ActorViewState,BladeContactSweep,Vec3,Direction} from '../../shared/types';
import {bladeKeys,bladeSample} from '../animation/weaponGeometry';
import type {BladeShape,Motion} from './motions';

type Blade=ReturnType<typeof bladeSample>;
// The first authored sample holds the overhead load; the next key cuts.
// Sharing a rig (e.g. riposte) does not make another move use this gate.
const finisherCut=bladeKeys('ground_6')[1],neutralHeavyCut=bladeKeys('sword_heavy')[1];
export const downstrokeCommit=(id:string)=>id==='ground_6'?finisherCut:id==='sword_heavy'?neutralHeavyCut:0;
const legacyMoves:Record<BladeShape,string>={cut:'ground_1',back:'ground_2',thrust:'ground_3',rise:'ground_4',wheel:'ground_5',heavy:'sword_heavy',fall:'air_3'};
/** Legacy preview entry point. Live combat asks for the move's painted pose by id. */
export function bladeTrace(shape:BladeShape,_reach:number,t:number){return bladeSample(legacyMoves[shape],t);}

function entry(from:number[],to:number[],lo:number[],hi:number[]):number{
  let near=0,far=1;
  for(let i=0;i<from.length;i++){
    const speed=to[i]-from[i];
    if(Math.abs(speed)<.00001){if(from[i]<lo[i]||from[i]>hi[i])return Infinity;continue;}
    const a=(lo[i]-from[i])/speed,b=(hi[i]-from[i])/speed;
    near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));if(near>far)return Infinity;
  }
  return near;
}
export function body(e:ActorViewState){
  if(e.boss)return {x:48,y:25,height:173};
  if(e.visualId==='charger')return {x:29,y:15,height:76};
  if(e.visualId==='flier')return {x:24,y:14,height:74};
  if(e.visualId==='shield'){
    const guard=guardReaction(e.statuses.frontalBreak||0);
    return {x:guard?.phase==='floor'?35:26,y:18,height:guard?.height??113};
  }
  return {x:19,y:14,height:99};
}
export {laneDistance} from './groundGeometry';
const shotLanePadding=(radius:number)=>radius*.55;
export function shotGroundExtents(e:ActorViewState,r:number){
  const h=body(e);return {x:h.x+r,y:h.y+shotLanePadding(r)};
}
/** The XY section of a straight flight that can overlap a standing
 * player's z slab (their foot is grounded at z=0). */
export function shotGroundLeg(origin:Vec3,velocity:Vec3,seconds:number,e:ActorViewState,r:number){
  const lo=-r,hi=body(e).height+r;
  let from=0,to=seconds;
  if(Math.abs(velocity.z)<.00001){if(origin.z<lo||origin.z>hi)return null;}
  else{
    const a=(lo-origin.z)/velocity.z,b=(hi-origin.z)/velocity.z;
    from=Math.max(0,Math.min(a,b));to=Math.min(seconds,Math.max(a,b));
    if(from>to)return null;
  }
  const point=(t:number)=>({x:origin.x+velocity.x*t,y:origin.y+velocity.y*t});
  return [point(from),point(to)] as [ReturnType<typeof point>,ReturnType<typeof point>];
}
export function shotEntry(a:Vec3,b:Vec3,e:ActorViewState,r:number){
  const h=body(e),side=shotLanePadding(r);
  return entry([a.x,a.y,a.z],[b.x,b.y,b.z],[e.x-h.x-r,e.y-h.y-side,e.z-r],
    [e.x+h.x+r,e.y+h.y+side,e.z+h.height+r]);
}
export function between(a:Vec3,b:Vec3,t:number):Vec3{
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t};
}
function sweptBlade(a:Blade,b:Blade,rootA:Vec3,rootB:Vec3,face:Direction,e:ActorViewState,lane:number,witness?:(s:BladeContactSweep)=>void,preferLatestMoving=false):Vec3|null{
  const h=body(e),world=(v:Blade,r:Vec3)=>[r.x+face*v.handX,r.z+v.handZ,r.x+face*v.tipX,r.z+v.tipZ];
  const p=world(a,rootA),q=world(b,rootB);
  const radius=3,lo=[e.x-h.x-radius,e.z-radius],hi=[e.x+h.x+radius,e.z+h.height+radius];
  if(Math.max(p[0],q[0],p[2],q[2])<lo[0]||Math.min(p[0],q[0],p[2],q[2])>hi[0])return null;
  // Interpolate both endpoints, including translation. A thin target can lie
  // between two drawn poses even if neither end segment intersects its body.
  const travel=Math.max(Math.hypot(q[0]-p[0],q[1]-p[1]),Math.hypot(q[2]-p[2],q[3]-p[3]),Math.abs(rootB.y-rootA.y));
  const steps=Math.max(1,Math.ceil(travel/4));
  for(let i=0;i<=steps-(preferLatestMoving?1:0);i++){
    const f=(preferLatestMoving?steps-i:i)/steps,y=rootA.y+(rootB.y-rootA.y)*f;
    if(Math.abs(e.y-y)>lane)continue;
    const point=(k:number)=>p[k]+(q[k]-p[k])*f,hx=point(0),hz=point(1),tx=point(2),tz=point(3);
    const t=entry([hx,hz],[tx,tz],lo,hi);
    if(Number.isFinite(t)){
      if(witness){
        const segment=(v:number[],y:number)=>({hand:{x:v[0],y,z:v[1]},tip:{x:v[2],y,z:v[3]}});
        witness({from:segment(p,rootA.y),contact:segment([hx,hz,tx,tz],y),to:segment(q,rootB.y)});
      }
      return {x:hx+(tx-hx)*t,y,z:hz+(tz-hz)*t};
    }
  }
  return null;
}
export function meleeContact(m:Motion,face:Direction,e:ActorViewState,from:Vec3,to:Vec3,start:number,end:number,witness?:(s:BladeContactSweep)=>void):Vec3|null{
  if(!m.blade&&m.id!=='ashen_step')return null;
  const lane=m.lane+(e.boss?12:0);
  if(e.y<Math.min(from.y,to.y)-lane||e.y>Math.max(from.y,to.y)+lane)return null;
  const downstroke=downstrokeCommit(m.id);
  let t=start,previous=bladeSample(m.id,start),root=from;
  const rootAt=(v:number)=>end>start?between(from,to,(v-start)/(end-start)):to;
  for(const key of bladeKeys(m.id)){
    if(key<=t||key>end)continue;
    const at=rootAt(key),next=bladeSample(m.id,key);
    // Hold the current painted blade up to the next key. Then sweep across the
    // discrete pose change exactly once, without advancing the contact clock.
    const crossingDownstroke=downstroke>0&&key===downstroke;
    // Preserve the genuine moving arc, but don't hit on a parked hilt.
    // Where the downward painted segment itself hits, report that point.
    const contact=crossingDownstroke?sweptBlade(previous,next,at,at,face,e,lane,witness,true)
      :sweptBlade(previous,previous,root,at,face,e,lane,witness)??sweptBlade(previous,next,at,at,face,e,lane,witness);
    if(contact)return contact;
    previous=next;root=at;t=key;
  }
  return sweptBlade(previous,bladeSample(m.id,end),root,to,face,e,lane,witness);
}
