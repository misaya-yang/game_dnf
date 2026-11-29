import type {ActorViewState,CombatEvent} from '../../shared/types';

type Point={x:number;y:number};
type Ink={points:Point[];width:number;color:number;alpha:number};
type Skate={origin:Point;last:Point;time:number;elapsed:number;part:string;dx:number;dy:number;fixed:boolean;airborne:boolean};
export type GroundPrint={x:number;y:number;dx:number;dy:number;time:number;style:'steel-heel'|'ice-sole'|'ice-wall'};
function heading(dx:number,dy:number){
 const len=Math.hypot(dx,dy);
 return len>0&&Number.isFinite(len)?{dx:dx/len,dy:dy/len}:undefined;
}
/** Follow physical feet through the sword's actual three cuts. A real first
 * recovery can print even on a whiff; a cancel/interruption, still or flying
 * actor never turns into an alleged landing or opponent contact. */
export class SwordBrakePrint{
 private last?:Skate;
 sample(p:Pick<ActorViewState,'action'|'x'|'y'|'z'|'dead'>,time:number):GroundPrint|undefined{
  const a=p.action;
  if(p.dead||a?.id!=='ashen_step'||![p.x,p.y,p.z,time,a.elapsed].every(Number.isFinite)){
   this.last=undefined;return;
  }
  const q={x:p.x,y:p.y},previous=this.last;
  if(!previous||previous.elapsed>a.elapsed||previous.time>time){
   this.last=a.phase==='recovery'?undefined:{origin:q,last:q,time,elapsed:a.elapsed,part:a.phase,dx:0,dy:0,fixed:false,airborne:p.z>.5};
   return;
  }
  if(time<=previous.time)return;
  const dx=q.x-previous.last.x,dy=q.y-previous.last.y;
  const real=Math.hypot(dx,dy),span=Math.hypot(q.x-previous.origin.x,q.y-previous.origin.y);
  const enter=previous.part==='active'&&a.phase==='recovery'&&!previous.fixed;
  const airborne=previous.airborne||p.z>.5;
  const vector=heading(previous.dx,previous.dy)??heading(q.x-previous.origin.x,q.y-previous.origin.y);
  this.last={...previous,last:q,time,elapsed:a.elapsed,part:a.phase,fixed:previous.fixed||enter,airborne,
   dx:a.phase==='active'&&real>2.2?dx:previous.dx,dy:a.phase==='active'&&real>2.2?dy:previous.dy};
  if(enter&&!airborne&&span>=48&&real<=1.1&&vector)
   return {...q,...vector,time,style:'steel-heel'};
 }
 clear(){this.last=undefined;}
}

/** The blink event is the actual movement receipt. No projection along the
 * blink draws a shoe; a short wall clamp only frosts its one final plant. */
export function frostSolePrint(e:CombatEvent):GroundPrint|undefined{
 if(e.type!=='action'||e.actorId!=='player'||e.moveId!=='rime_step'||e.phase!=='blink'||e.kind!=='frost-step'||
  typeof e.data?.targetZ!=='number'||![e.x,e.y,e.z,e.targetX,e.targetY,e.time,e.data.targetZ].every(Number.isFinite)||
  Math.abs(e.z!)>.5||Math.abs(e.data.targetZ)>.5)return;
 const dx=e.targetX!-e.x!,dy=e.targetY!-e.y!,len=Math.hypot(dx,dy);
 const vector=len>6?heading(dx,dy):{dx:e.dir===-1?-1:1,dy:0};
 if(vector)return {x:e.targetX!,y:e.targetY!,...vector,time:e.time,style:len<=6?'ice-wall':'ice-sole'};
}

export function footworkStrokes(m:GroundPrint,clock:number,quiet:boolean):Ink[]{
 const frost=m.style!=='steel-heel',wall=m.style==='ice-wall';
 const age=clock-m.time,span=wall?.14:frost?.27:.26;
 if(!Number.isFinite(age)||age<0||age>=span)return [];
 const t=age/span,air=1-(1-t)**3,weight=(1-t)**.70,alpha=weight*(quiet?.85:1);
 // Project short foot-level strokes along the true travel tangent. Neither
 // stroke extends ahead far enough to read as a damage footprint.
 const q=(l:number,r:number):Point=>({x:m.x+m.dx*l-m.dy*r,y:m.y+m.dy*l+m.dx*r+3});
 const mark=(color:number,width:number,a:number,coords:Array<[number,number]>):Ink=>
    ({color,width,alpha:a*alpha,points:coords.map(([d,h])=>q(d,h))});
 if(wall)return [
  mark(0x253f4d,3.7,.94,[[-9,1],[-2,0],[5,-2],[11+3*air,1]]),
  mark(0x9ddff2,1.5,.95,[[-9,1],[-2,0],[5,-2],[11+3*air,1]])];
 if(frost)return [
  mark(0x214653,4.8,.97,[[-17,5],[-9,0],[4,-3],[17,1]]),
  mark(0x9edcea,2.05,.98,[[-17,5],[-9,0],[4,-3],[17,1]]),
  mark(0xd8f4f4,1.55,.91,[[-9,0],[-12,-6],[-19,-8-3*air]]),
  mark(0x74b5cb,1.35,.72,[[3,-2],[9,-8],[15,-7-2*air]]),
  ...(quiet?[]:[mark(0xb4d5d8,1.05,.55,[[4,4],[11,5],[18+7*air,7]])]),
 ];
 return [
  mark(0x372e3a,4.8,.90,[[-27-9*air,6],[-17,3],[-7,3],[1,1],[12,-1]]),
  mark(0xcbab99,1.7,.92,[[-27-9*air,6],[-17,3],[-7,3],[1,1],[12,-1]]),
  mark(0x908097,1.5,.84,[[-24-5*air,-4],[-14,-5],[-3,-6],[7,-5]]),
  mark(0xe2c8af,1.15,.74,[[-1,1],[4,5],[12,7+3*air]]),
  ...(quiet?[]:[mark(0x877168,1.15,.60,[[-26,-5],[-34-5*air,-9]]),mark(0xb39178,1.28,.62,[[4,7],[11,11+2*air]])]),
 ];
}

/** Small ground skid for the real Q recovery step, never an attack shape.
 * Travel is read from the two physical feet, not from a buffered input. */
export function cinderSettleDust(p:Pick<ActorViewState,'action'|'dead'|'z'|'x'|'y'|'previous'>,quiet:boolean):Ink[]{
 const a=p.action,prev=p.previous;
 if(p.dead||p.z>.5||!a||a.id!=='cinder_slash'||a.phase!=='recovery'||a.variant!=='cinder-side-settle'||
    !prev||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(prev.y))return [];
 const step=p.y-prev.y;
 if(Math.abs(step)<.5)return [];
 const dy=Math.sign(step),tail=Math.min(9,Math.abs(step)*1.85);
 return [-1,1].map((n,i)=>({points:[
   {x:p.x+n*(i?8:7),y:prev.y+3-dy*tail},
   {x:p.x+n*5,y:prev.y+3-dy*tail*.4},
   {x:p.x+n*4,y:prev.y+3}
 ],width:i?1.35:1.85,color:i?0xa9988a:0xe1be9b,alpha:quiet?.68:.79}));
}
