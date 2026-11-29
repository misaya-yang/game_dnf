import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {foeClip,foePresentationModel,monsterId,nativeFoe} from '../../src/game/animation/foeRig';
import {enemyBodyTell,showEnemyAimReticle,showEnemyFloorTell} from '../../src/game/vfx/enemyTellPresentation';
import type {ActorViewState,CombatEvent,ZoneViewState} from '../../src/shared/types';

type Edge=readonly [sample:number,key:string,down:boolean];
const archive=readFileSync(new URL('./fixtures/first-rootcourt-path-entry.raw.json',import.meta.url),'utf8');
const ashId='path/mob0',dogId='path/mob1',axe='ashbone-0',pounce='thornhound-0',bite='thornhound-1';
const step:Edge[]=[[420,'KeyS',true],[439,'KeyS',false],[457,'KeyI',true],[458,'KeyI',false]];
const holdThenGuard:Edge[]=[[398,'KeyW',true],[398,'KeyL',true],[399,'KeyL',false],
 [408,'KeyJ',true],[409,'KeyJ',false],[417,'KeyW',false]];
const r=(n:number)=>+n.toFixed(4);

function art(a:ActorViewState,zones:ZoneViewState[]){
 const m=foePresentationModel(a,foeClip(a,nativeFoe(a)??monsterId(a)),0),sign=(a.action?.dir??a.dir)*m.facing;
 const px=(v:number)=>a.x+(v-m.origin[0])*m.scale*sign,py=(v:number)=>a.y-a.z+(v-m.origin[1])*m.scale;
 const w={x:px(m.hand[0]),y:py(m.hand[1]),tipX:px(m.tip[0]),tipY:py(m.tip[1])};
 return {foot:[r(a.x),r(a.y),r(a.z)],dir:a.dir,hp:a.hp,pose:a.pose,clip:m.key,cell:m.frame,
  move:a.action?.id,phase:a.action?.phase,visible:!!enemyBodyTell(a,w,true),
  reticle:showEnemyAimReticle(a),floor:zones.filter(z=>z.owner===a.uid).some(z=>showEnemyFloorTell(z,a,w))};
}
function session(walk:number,suffix:Edge[]=[],count=565){
 const c=new Campaign(JSON.parse(archive),null);
 expect([c.state.classId,c.state.level,c.state.difficulty,c.currentRoom()?.key]).toEqual(['swordsman',1,'standard','path']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),p=s.player,[ash,dog]=s.enemies;
 const tape:Edge[]=[[0,'KeyD',true],[walk,'KeyD',false],...suffix],events:Array<CombatEvent&{tick:number}>=[],frames=[];
 try{
  for(let t=0;t<count;t++){
   for(const [tick,key,on] of tape)if(tick===t)i.setKey(key,on);
   s.update(1/60,i.sample());
   const z=s.snapshot.zones;
   frames.push({p:[r(p.x),r(p.y),r(p.z),p.hp,p.dir],ash:art(ash,z),dog:art(dog,z)});
   events.push(...s.drainEvents().map(e=>({...e,tick:t})));
  }
 }finally{i.dispose();s.dispose();}
 return {frames,events,
   beats:(actor:string,move:string,phase:string)=>events.filter(e=>e.actorId===actor&&e.moveId===move&&e.phase===phase).map(e=>e.tick),
   hurt:(start:number,stop:number)=>events.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.tick>=start&&e.tick<=stop).map(e=>[e.tick,e.moveId,e.amount])
 };
}
it('亡卒举柴刀时棘犬仍按原落脚伏扑；跨过玩家后，犬先真踩住八拍、再转向原地咬',()=>{
 const a=session(80,[],285);
 expect(a.beats(ashId,axe,'windup')[0]).toBe(35);
 expect(a.beats(ashId,axe,'strike')[0]).toBe(91);
 expect(a.frames[35].ash).toMatchObject({clip:'actor:melee:attack',cell:0,phase:'startup',visible:true,floor:false,reticle:false});
 expect(a.frames[91].ash).toMatchObject({clip:'actor:melee:attack',cell:1,phase:'active',visible:true,floor:false});
 expect(a.beats(dogId,pounce,'windup')[0]).toBe(77);
 expect(a.frames[90].dog).toMatchObject({clip:'actor:charger:attack',cell:0,phase:'startup',visible:true,floor:false,reticle:false});
 expect(a.beats(dogId,pounce,'strike')[0]).toBe(137);
 expect(a.hurt(120,200)).toEqual([[155,pounce,18]]);
 expect(a.frames[137].dog.foot[0]).toBeGreaterThan(a.frames[137].p[0]);
 expect(a.frames[234].dog.foot[0]).toBeLessThan(a.frames[234].p[0]);
 for(const {dog} of a.frames.slice(235,243))
   expect(dog).toMatchObject({foot:[457.43,428.5582,0],dir:-1,pose:'idle',clip:'actor:charger:idle',
    visible:false,floor:false,reticle:false});
 expect(a.frames[243].dog.dir).toBe(1);
 expect(a.frames[245].dog).toMatchObject({foot:[454.3658,430.795,0],move:bite,clip:'actor:charger:attack',cell:0,
  phase:'startup',visible:true,floor:false});
 expect(a.beats(dogId,bite,'windup')[0]).toBe(245);
 expect(a.beats(dogId,bite,'strike')[0]).toBe(282);
 expect(a.hurt(240,284)).toEqual([[282,bite,14]]);
});

it('同脚读爪：不动真吃14，抬脚换线等它咬空才实打反击59',()=>{
 const a=session(98,[],480),b=session(98,step,480);
 expect(a.frames[419]).toEqual(b.frames[419]);
 expect(a.frames[419].p).toEqual([622.5437,445,0,158,1]);
 for(const route of [a,b]){
   expect(route.frames[420].dog).toMatchObject({foot:[651.3249,472.8557,0],dir:-1,pose:'windup',
    clip:'actor:charger:attack',cell:0,move:bite,phase:'startup',visible:true,floor:false});
   expect(route.beats(dogId,bite,'windup')[0]).toBe(420);
   expect(route.beats(dogId,bite,'strike')[0]).toBe(457);
 }
 expect(a.hurt(398,479)).toEqual([[401,axe,14],[457,bite,14]]);
 expect(b.hurt(398,479)).toEqual([[401,axe,14]]);
 expect(b.frames[457].p[1]).toBe(508.2953);
 expect(b.beats(dogId,bite,'opening')[0]).toBe(466);
 expect(b.events.find(e=>e.moveId==='sword_heavy'&&e.type==='hit')).toMatchObject({
  tick:469,targetId:dogId,amount:59,data:{opening:true}
 });
 expect(b.frames[469].dog.hp).toBe(19);
});

it('同一前置脚也可稳挡正面再拿横刃；近爪没滑出，原反击能实际交叉中两只',()=>{
 const wait=session(98,[],487),reply=session(98,holdThenGuard,487);
 expect(reply.frames[397]).toEqual(wait.frames[397]);
 expect(reply.events.find(e=>e.type==='parry'&&e.tick>=398)).toMatchObject({tick:401,moveId:axe,targetId:ashId});
 expect(reply.events.filter(e=>e.type==='hit'&&e.moveId==='riposte').map(e=>[e.tick,e.targetId,e.amount])).toEqual([
   [415,ashId,100],[415,dogId,78]
 ]);
 expect(reply.hurt(398,486)).toEqual([]);
});
