import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {body} from '../../src/game/combat/collision';
import {insideMarkedGroundLane} from '../../src/game/ai/charges';
import {foeClip,foePresentationModel,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import {content} from '../../src/data/content';
import type {ActorViewState,CombatEvent,ZoneViewState} from '../../src/shared/types';

type Edge=readonly [tick:number,key:string,down:boolean];
const save=readFileSync(new URL('./fixtures/first-sword-kiln-rise-retreat.raw.json',import.meta.url),'utf8');
const ash='kiln/mob0',bow='kiln/mob1',slash='ashbone-1',arrow='cinderbow-0';
const depth=content.enemies.ashbone.moves.find(a=>a.id===slash)!.depth;
const runIn:Edge[]=[[0,'KeyD',true],[96,'KeyD',false]];
const across:Edge[]=[[209,'KeyW',true],[218,'KeyW',false],[219,'KeyA',true],[240,'KeyA',false]];
const sameBack:Edge[]=[[280,'KeyD',true],[289,'KeyD',false],[289,'KeyJ',true],[290,'KeyJ',false]];
const line:Edge[]=[[0,'KeyD',true],[0,'KeyS',true],[34,'KeyS',false],[42,'KeyD',false],
 [55,'KeyW',true],[63,'KeyW',false]];
const r=(x:number)=>+x.toFixed(4);
const view={left:0,right:1280,top:0,bottom:720};

function art(e:ActorViewState,z:ZoneViewState|undefined){
 const m=foePresentationModel(e,foeClip(e,nativeFoe(e)!),0),face=e.action?.dir??e.dir;
 const x=(a:number)=>e.x+(a-m.origin[0])*m.scale*face*m.facing,y=(b:number)=>e.y-e.z+(b-m.origin[1])*m.scale;
 const h={x:x(m.hand[0]),y:y(m.hand[1]),tipX:x(m.tip[0]),tipY:y(m.tip[1])};
 return {key:m.key,cell:m.frame,relative:[r((h.x-e.x)*face),r((h.tipX-e.x)*face)],tag:!!enemyBodyTell(e,h,true,view),
  floor:z&&showEnemyFloorTell(z,e,h,view),cropped:z&&showEnemyFloorTell(z,e,h,{...view,right:20})};
}
function run(tape:Edge[],stop=373){
 const c=new Campaign(JSON.parse(save),null);
 expect([c.state.level,c.state.classId,c.state.difficulty,c.currentRoom()?.key]).toEqual([1,'swordsman','standard','kiln']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),p=s.player,a=s.enemies.find(x=>x.uid===ash)!,b=s.enemies.find(x=>x.uid===bow)!;
 const events:Array<CombatEvent&{tick:number}>=[],frames=[];
 try{
  for(let tick=0;tick<stop;tick++){
   for(const [at,key,on] of tape)if(tick===at)k.setKey(key,on);
   s.update(1/60,k.sample());events.push(...s.drainEvents().map(e=>({...e,tick})));
   const zones=s.snapshot.zones,cut=zones.find(q=>q.owner===ash&&q.kind==='tell-charge'),shot=zones.find(q=>q.owner===bow&&q.kind==='tell-bolt');
   const facing=a.action?.dir??a.dir;
   frames.push({p:[r(p.x),r(p.y),r(p.z),p.hp],a:[r(a.x),r(a.y),r(a.z),a.hp,facing],inv:p.invulnerable,
    front:r((p.x-a.x)*facing),previous:r((p.previous.x-a.previous.x)*facing),depth:r(Math.abs(p.y-a.y)),
    inCap:!!cut&&insideMarkedGroundLane(cut,{x:cut.targetX!,y:cut.targetY!},p,depth),halfBody:body(p).x,
    axe:art(a,cut),bow:art(b,shot),opening:a.statuses.opening||0,phase:a.action?.phase,move:a.action?.id});
  }
 }finally{k.dispose();s.dispose();}
 return {events,frames,hurt:events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.tick,e.moveId,e.amount]),
   beats:(move:string,phase:string)=>events.filter(e=>e.moveId===move&&e.phase===phase)};
}
const back=(start:number,end:number):Edge[]=>[...runIn,...across,[start,'KeyS',true],[end,'KeyS',false]];

it('真炭窑正向拖刀扫过后，近处身体和刀仍可读，整个人在背后才不被误击并可追斩',()=>{
 const a=run([...back(265,278),...sameBack]);
 expect(a.beats(slash,'windup')[0]).toMatchObject({tick:201,actorId:ash,dir:1});
 expect(a.beats(slash,'strike')[0]).toMatchObject({tick:256,actorId:ash,dir:1});
 expect(a.frames[201].axe).toMatchObject({key:'actor:melee:cast',cell:0,tag:true,floor:false,cropped:true});
 expect(a.frames[268]).toMatchObject({p:[504.75,428.3433,0,220],a:[531.0128,456.9926,0,100,1],
  inv:0,front:-26.2628,previous:-20.9028,halfBody:19,depth:28.6493,inCap:true,move:slash,phase:'active',
  axe:{key:'actor:melee:attack',cell:1,relative:[51.3601,113.0803],tag:true,floor:false,cropped:true}});
 expect(a.beats(slash,'opening')[0]).toMatchObject({tick:290,duration:1.05});
 expect(a.frames[290].a.slice(0,2)).toEqual([645.76,436.0749]);
 expect(a.events.find(e=>e.actorId==='player'&&e.type==='hit')).toMatchObject({
  tick:292,moveId:'ground_1',targetId:ash,amount:29,data:{opening:true}
 });
 expect(a.beats(arrow,'release').map(e=>e.tick)).toEqual([92,339]);
 expect(a.hurt).toEqual([]);
});

it('同脚早返、身体仍叠在刀线上、原地吃刀的三个对照保留原12，远处真箭还会扣15',()=>{
 const wait=run(back(265,278)),early=run(back(259,272)),shoulder=run(back(263,276)),front=run(runIn);
 expect(early.frames[258]).toEqual(wait.frames[258]);
 expect(shoulder.frames[258]).toEqual(wait.frames[258]);
 expect(early.frames[262].front).toBe(5.8972);
 expect(shoulder.frames[266]).toMatchObject({front:-15.5428,previous:-10.1828,halfBody:19,inCap:true});
 expect(early.hurt).toEqual([[262,slash,12],[360,arrow,15]]);
 expect(shoulder.hurt).toEqual([[266,slash,12],[360,arrow,15]]);
 expect(front.hurt[0]).toEqual([266,slash,12]);
 for(const s of [early,shoulder,front])expect(s.beats(slash,'opening')).toEqual([]);
});

it('不是关掉远程：真刀接箭与错位挨箭，仍是同一口实发的枯弦箭',()=>{
 const cover=run(line,200),exposed=run([...line,[55,'KeyD',true],[62,'KeyD',false]],200);
 expect(cover.beats(arrow,'release')[0]).toMatchObject({tick:102,actorId:bow,type:'projectile'});
 expect(exposed.beats(arrow,'release')[0]).toEqual(cover.beats(arrow,'release')[0]);
 expect(cover.frames[101].bow).toMatchObject({tag:true,floor:false,cropped:true});
 expect(cover.beats(arrow,'intercept')[0]).toMatchObject({tick:162,targetId:ash,kind:'bolt-cover'});
 expect(exposed.beats(arrow,'intercept')).toEqual([]);
 expect(cover.hurt).toEqual([[151,'ashbone-0',14]]);
 expect(exposed.hurt).toEqual([[134,'ashbone-0',14],[169,arrow,15]]);
});
