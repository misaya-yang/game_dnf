import type {CombatEvent} from '../../shared/types';
import type {ActorGeometry} from '../animation/ActorView';

type Point={x:number;y:number};
type Grip='sword'|'staff';
export interface FirstGuardReceipt {time:number;style:Grip}
const duration=.0834;
function grip(g:Readonly<ActorGeometry>|undefined):Grip|undefined {
  if(g?.clip!=='guard')return;
  if(g.texture==='actor:hero_sword:guard'&&g.frame===2)return 'sword';
  if(g.texture==='actor:mage:guard'&&g.frame===1)return 'staff';
}
export function firstGuardReceipt(e:CombatEvent,g:Readonly<ActorGeometry>|undefined):FirstGuardReceipt|undefined {
  if(e.type!=='parry'||e.actorId!=='player'||!e.targetId?.match(/^(path|kiln)\/mob\d+$/))return;
  const style=grip(g);
  if(style&&g&&Math.hypot(g.tip.x-g.hand.x,g.tip.y-g.hand.y)>12)return {time:e.time,style};
}
export function firstGuardCatchEdge(mark:FirstGuardReceipt,g:Readonly<ActorGeometry>|undefined,time:number,soft:boolean):
    {plate:Point[];fine:Point[][];alpha:number;edge:number}|undefined {
  const age=time-mark.time;
  if(age<0||age>=duration||!g||grip(g)!==mark.style)return;
  const {hand,tip}=g,dx=tip.x-hand.x,dy=tip.y-hand.y,l=Math.hypot(dx,dy);
  if(l<=12||!Number.isFinite(l))return;
  const staff=mark.style==='staff',u=staff?.56:.57;
  const x=hand.x+dx*u,y=hand.y+dy*u,nx=-dy/l,ny=dx/l;
  const at=(along:number,cross=0)=>({x:x+dx/l*along+nx*cross,y:y+dy/l*along+ny*cross});
  const r=Math.min(11,l*.22),fade=1-age/duration;
  // The model reports the block at the feet; this is a brief glint *on
  // the braced weapon*, not an invented incoming strike location.
  return {plate:[at(-r),at(r)],alpha:(.47+.53*fade)*(soft?.79:1),
    fine:staff?[[at(-r*.67,2),at(r*.77,2)]]:[[at(-r*.53,-4),at(-r*.13),at(r*.31,4)]],
    edge:staff?0xa9e5ee:0xf4d693};
}
