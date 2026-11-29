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
