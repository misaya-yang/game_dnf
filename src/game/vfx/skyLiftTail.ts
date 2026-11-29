import type {ActorViewState,CombatEvent} from '../../shared/types';

type Foot={x:number;y:number;z:number;time:number};
type Point={x:number;y:number};
type LiftInk={near:Point[];far:Point[];alpha:number};
const lifespan=.22;
/** The paid E can lift the wielder. Draw its blades of air only as the real
 * boots move, never as a second stationary swing or a landing prediction. */
export class SkyLiftTail{
 private began?:Foot;
 private samples:Foot[]=[];
 private lastAdvance=-Infinity;
 receipt(e:CombatEvent):boolean{
  if(e.type!=='action'||e.actorId!=='player'||e.moveId!=='sky_break'||e.phase!=='chase'||!e.targetId||
     ![e.x,e.y,e.z,e.time].every(Number.isFinite))return false;
  this.began={x:e.x!,y:e.y!,z:e.z!,time:e.time};
  this.samples=[this.began];this.lastAdvance=-Infinity;
  return true;
 }
 sample(p:Pick<ActorViewState,'action'|'statuses'|'dead'|'x'|'y'|'z'|'vz'>|undefined,time:number):LiftInk|undefined{
  const start=this.began;
  if(!start)return;
  const age=time-start.time;
  if(!p||p.dead||p.action?.id!=='sky_break'||!(p.statuses.skyLift>0)||p.vz<=0||
     ![p.x,p.y,p.z,time].every(Number.isFinite)||age<0||age>=lifespan){this.clear();return;}
  const q={x:p.x,y:p.y,z:p.z,time},last=this.samples.at(-1)!;
  if(q.z<last.z-.5){this.clear();return;}
  if(time>last.time+1e-7&&q.z-last.z>.6){
   this.samples.push(q);this.lastAdvance=time;
  }
  if(p.z-start.z<6||time-this.lastAdvance>.046)return;
  this.samples=this.samples.filter((v,i)=>i===this.samples.length-1||
   (time-v.time<=.075&&p.z-v.z<=34));
  if(this.samples.length<2)return;
  const project=(side:number)=>this.samples.map(({x,y,z},i)=>{
   // Taper from the visible feet back through their own traveled segment.
   const spread=2+4*i/(this.samples.length-1);
   return {x:x+side*spread,y:y-z+3};
  });
  return {near:project(-1),far:project(1),alpha:.92*(1-age/lifespan)};
 }
 clear(){this.began=undefined;this.samples.length=0;this.lastAdvance=-Infinity;}
}
