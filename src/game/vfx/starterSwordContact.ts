import type {CombatEvent} from '../../shared/types';

type Pt={x:number;y:number};
type Kind='guard'|'break'|'ember'|'lift'|'cross'|'wave';
type Trace={points:Pt[];color:number;width:number;opacity:number};
const moves=new Set(['cinder_slash','sky_break','ashen_step','reed_wave']);
const life:Record<Kind,number>={guard:.115,break:.205,ember:.175,lift:.22,cross:.14,wave:.145};
export type StarterSwordContact={id:number;targetId:string;x:number;y:number;dir:-1|1;start:number;kind:Kind};

/** Unlike the cast silhouette, this marks only a paid strike's confirmed contact.
 * A guard with chip damage still reflects; a guard that really broke opens. */
export function starterSwordContact(e:CombatEvent):StarterSwordContact|undefined{
 if(e.type!=='hit'||e.actorId!=='player'||!e.moveId||!moves.has(e.moveId)||!e.targetId||
  e.targetId==='player'||e.data?.secondary!==false||typeof e.data.blocked!=='boolean'||
  !Number.isFinite(e.amount)||(e.amount??0)<=0||
  ![e.x,e.y,e.z,e.time].every(Number.isFinite))return;
 const blocked=e.data.blocked,impact=e.data.impact;
 const kind:Kind=impact==='break'||blocked&&e.data.earnedBreak===true?'break':
  blocked?'guard':e.moveId==='cinder_slash'?'ember':
   e.moveId==='sky_break'?(e.data.launched===true?'lift':'cross'):
   e.moveId==='ashen_step'?'cross':'wave';
 return {id:e.id,targetId:e.targetId,x:e.x!,y:e.y!-e.z!,dir:e.dir===-1?-1:1,start:e.time,kind};
}

/** Short world-space receipts. They leave the actor's torso almost entirely
 * clear and never predict a hit volume, a target's path, or the next enemy tell. */
export function starterSwordContactStrokes(m:StarterSwordContact,now:number,reduced:boolean):Trace[]{
 const t=(now-m.start)/life[m.kind];
 if(!Number.isFinite(t)||t<0||t>=1)return [];
 const u=1-(1-t)**3,opacity=(1-t)**.77*(reduced?.76:.96);
 const d=m.dir,p=(x:number,y:number):Pt=>({x:m.x+d*x,y:m.y+y});
 const line=(color:number,width:number,pts:readonly (readonly [number,number])[],gain=1):Trace=>
  ({points:pts.map(([x,y])=>p(x,y)),width,color,opacity:opacity*gain});
 switch(m.kind){
  case 'guard':return [
   line(0x343a4d,3.8,[[0,-12-u*4],[2,0],[0,8+u*3]],.84),
   line(0xe0e4f1,1.75,[[0,-12-u*4],[2,0],[0,8+u*3]]),
   line(0xf2ddad,1.5,[[-11-u*12,-8-u*4],[-4,-1],[0,0]],.72),
   line(0xd5d7ee,1.12,[[0,0],[-5,3],[-10-u*7,8+u*4]],.81)];
  case 'break':return [
   line(0x513323,3.4,[[-11-u*8,-13-u*9],[-4,-4],[1,-2],[4,-7],[10+u*11,-11-u*7]],.74),
   line(0xffcf8c,1.8,[[-11-u*8,-13-u*9],[-4,-4],[1,-2],[4,-7],[10+u*11,-11-u*7]]),
   line(0xf4e3ba,1.55,[[-14-u*8,10+u*7],[-5,6],[-2,0],[5,4],[14+u*8,14+u*9]]),
   line(0xbf9278,1.3,[[0,10],[2,18+u*5]],.71)];
  case 'ember':return [
   line(0x92341e,3.8,[[-4,4],[4,1],[11,-5],[20+u*9,-7-u*9]],.88),
   line(0xffd089,2.0,[[-4,4],[4,1],[11,-5],[20+u*9,-7-u*9]]),
   line(0xff9a55,1.55,[[2,7],[8,8],[16+u*7,6-u*5]]),
   line(0xffb36e,1.20,[[14+u*6,-9-u*9],[19+u*8,-13-u*7]],.85)];
  case 'lift':return [
   line(0x245f67,3.5,[[0,9],[4,-3],[1,-17-u*16],[-4,-23-u*17]],.81),
   line(0xc8fdf0,1.8,[[0,9],[4,-3],[1,-17-u*16],[-4,-23-u*17]]),
   line(0x80d7d5,1.48,[[5,1],[10,-7-u*7],[9,-18-u*13]])];
  case 'cross':return [
   line(0x4d4167,3.7,[[-15-u*8,8],[0,0],[17+u*10,-6-u*2]],.84),
   line(0xede0f8,1.75,[[-15-u*8,8],[0,0],[17+u*10,-6-u*2]]),
   line(0xaf9bd9,1.44,[[-4,-8],[1,-3],[5,4],[8+u*5,11]],.73)];
  case 'wave':return [
   line(0x346974,3.3,[[-11-u*7,-10],[0,-6],[6,0],[0,6],[-11-u*7,10]],.82),
   line(0xc0f3eb,1.8,[[-11-u*7,-10],[0,-6],[6,0],[0,6],[-11-u*7,10]]),
   line(0xa4dedc,1.15,[[9,0],[15+u*8,0]],.78)];
 }
}

type DashSample=Pt&{time:number;elapsed:number};
/** A foot-fixed transit tail, not a guide drawn to an intended destination.
 * A straight, blocked or canceled step can only leave an actually traveled
 * segment; the camera never has to guess where the blade is going. */
export class DepthDashTail{
 private samples:DashSample[]=[];
 sample(p:DashSample|undefined):Pt[][]{
  if(!p||![p.x,p.y,p.time,p.elapsed].every(Number.isFinite)){
   this.samples.length=0;return [];
  }
  let old=this.samples.at(-1);
  if(old&&(old.elapsed>p.elapsed||p.time<old.time)){this.samples.length=0;old=undefined;}
  if(!old||p.time>old.time&&Math.hypot(p.x-old.x,p.y-old.y)>2)this.samples.push(p);
  this.samples=this.samples.filter(q=>p.time-q.time<.13).slice(-7);
  const first=this.samples[0],end=this.samples.at(-1);
  if(!first||!end||Math.abs(end.x-first.x)<10||Math.abs(end.y-first.y)<5)return [];
  return [this.samples.map(q=>({x:q.x,y:q.y-3})),this.samples.map(q=>({x:q.x,y:q.y+4}))];
 }
 clear(){this.samples.length=0;}
}
