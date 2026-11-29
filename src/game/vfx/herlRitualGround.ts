import type {ActorViewState,CombatEvent,ZoneViewState} from '../../shared/types';

type Pt={x:number;y:number};
export interface HerlPulse extends Pt {time:number;owner:string;radius:number}
const finite=(n:number|undefined):n is number=>n!==undefined&&Number.isFinite(n);
const owns=(z:ZoneViewState,a:ActorViewState|undefined)=>
  z.team==='enemy'&&!!a&&z.owner===a.uid&&a.definitionId==='rootwarden';
/** The gold tether and live destructible node already own this objective.
 * Its planning marker is not a safe patch on the ground. */
export const isHerlKnotMark=(z:ZoneViewState,a:ActorViewState|undefined)=>
  owns(z,a)&&z.kind==='ritual-anchor'&&!z.safe;
export const isHerlRitualGround=(z:ZoneViewState,a:ActorViewState|undefined)=>
  owns(z,a)&&z.kind==='ritual-circle'&&!z.groundContactAxes;

export function herlPulseReceipt(e:CombatEvent):HerlPulse|undefined{
  if(e.type!=='zone'||e.moveId!=='rootwarden-rite'||e.kind!=='ritual-circle'||e.phase!=='pulse'||
    !e.actorId||e.actorId==='player'||!finite(e.x)||!finite(e.y)||!finite(e.radius)||e.radius<=0)return;
  return {x:e.x,y:e.y,radius:e.radius,time:e.time,owner:e.actorId};
}
const soilLife=.18;
// Fixed foot placements on the actual footprint, not outward-moving hit jets.
export function herlRupturedRoots(z:ZoneViewState,event:HerlPulse|undefined,time:number):
    {alpha:number;roots:{foot:Pt;shape:Pt[];vein:Pt[]}[]}|undefined{
  if(!event||event.owner!==z.owner||event.radius!==z.radius||event.x!==z.x||event.y!==z.y)return;
  const age=time-event.time;
  if(age<0||age>=soilLife||z.life<=0)return;
  const u=age/soilLife;
  const roots=[.46,.94,1.65,2.77,3.56,4.31,5.23].map((angle,i)=>{
    const c=Math.cos(angle),s=Math.sin(angle),r=.66+(i%3)*.095;
    const foot={x:z.x+z.radius*r*c,y:z.y+z.depth*r*s};
    const lean=(i%2?1:-1)*(7+i%4),h=(17+5*(i%3))*(1-.36*u);
    const at=(x:number,y:number):Pt=>({x:foot.x+x,y:foot.y+y});
    const tip=at(lean,-h),knuckle=at(lean*.36,-h*.64);
    const spur=at(lean*1.35,-h*.58);
    return {foot,shape:[at(-7,1),knuckle,tip,at(lean*.92,-h*.58),spur,at(5,-h*.27),at(8,1)],
      vein:[at(1,0),knuckle,tip]};
  });
  return {alpha:1-u,roots};
}
