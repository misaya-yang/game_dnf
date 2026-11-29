import type {CombatEvent} from '../../shared/types';

type Point={x:number;y:number};
export interface QuietFrostStep {source:Point;landing:Point;time:number;dir:number}
export function quietFrostReceipt(e:CombatEvent):QuietFrostStep|undefined{
 if(e.type!=='action'||e.phase!=='blink'||e.moveId!=='rime_step'||e.kind!=='frost-step'||e.actorId!=='player'||
  !Number.isFinite(e.x)||!Number.isFinite(e.y)||!Number.isFinite(e.targetX)||!Number.isFinite(e.targetY))return undefined;
 return {source:{x:e.x!,y:e.y!-(e.z??0)},landing:{x:e.targetX!,y:e.targetY!-Number(e.data?.targetZ??0)},time:e.time,dir:e.dir??1};
}
export function quietFrostEdges(m:QuietFrostStep,time:number):{alpha:number;edges:Point[][]}|undefined{
 const u=(time-m.time)/.24;
 if(u<0||u>=1)return undefined;
 const edge=(p:Point,w:number)=>[
  {x:p.x-w,y:p.y+3},{x:p.x-w*.45,y:p.y-5},{x:p.x,y:p.y-10},{x:p.x+w*.55,y:p.y-5},{x:p.x+w,y:p.y+2}
 ];
 const merged=Math.hypot(m.landing.x-m.source.x,m.landing.y-m.source.y)<=6;
 return {alpha:.70*(1-u),edges:merged?[edge(m.landing,15+3*u)]:
  [edge(m.source,11+5*u),edge(m.landing,18+4*u)]};
}

export interface MirrorCrossInk {point:Point;time:number;dir:number}
/** Unlike the two visible endpoints this is emitted only for a confirmed
 * interception. A regular warp, even over a standing actor, never paints it. */
export function mirrorCrossInk(e:CombatEvent):MirrorCrossInk|undefined{
 if(e.type!=='action'||e.phase!=='mirror-cross'||e.moveId!=='rime_step'||e.kind!=='frost-step'||
  e.actorId!=='player'||!e.targetId||e.targetId==='player'||![e.x,e.y,e.z,e.time].every(Number.isFinite))return;
 return {point:{x:e.x!,y:e.y!-e.z!},time:e.time,dir:e.dir===-1?-1:1};
}
export function mirrorCrossEdges(m:MirrorCrossInk,time:number){
 const t=(time-m.time)/.18;
 if(!Number.isFinite(t)||t<0||t>=1)return;
 const u=1-(1-t)**3,p=(x:number,y:number)=>({x:m.point.x+x*m.dir,y:m.point.y+y});
 return {alpha:.94*(1-t)**.73,edges:[
  [p(-9-u*5,-14-u*4),p(-4,-4),p(3,-1),p(-2,6),p(8+u*7,12+u*5)],
  [p(4,-6),p(11+u*6,-10-u*3),p(17+u*8,-5)],
  [p(-4,6),p(-11-u*4,10+u*3),p(-15-u*5,8)],
 ]};
}
