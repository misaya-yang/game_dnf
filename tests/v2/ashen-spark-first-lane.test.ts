import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {laneDistance} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

const fixture=readFileSync(new URL('./fixtures/first-mage-bell-script-r-depth.raw.json',import.meta.url));
const shield='script/mob1',censer='script/mob0',moth='script/mob2';
type Plan={walk:number;bottom:number;prime?:number;cast:number;axis?:'KeyW'|'KeyS';light?:true;none?:true};
const choose:{walk:number;bottom:number;prime:number;cast:number}={walk:14,bottom:0,prime:45,cast:105};
const teach:{walk:number;bottom:number;prime:number;cast:number}={walk:40,bottom:36,prime:186,cast:230};
function play(o:Plan){
 // Browser-earned normal greyharbor quest, after actually clearing the market.
 // Input-only tests reload the precise door and restore its existing checkpoint.
 expect(createHash('sha256').update(fixture).digest('hex')).toBe('c367772e8c69055cbb6e0cd08497a31f7286454080d3e43e964423353aeb81fc');
 const c=new Campaign(JSON.parse(fixture.toString()),null),room=c.currentRoom()!;
 expect([c.state.classId,c.state.difficulty,c.state.level,room.key,c.state.run?.dungeon]).toEqual(['mage','standard',4,'script','belltower']);
 expect(c.state.run?.slain.market).toHaveLength(3);expect(c.currentBook().equipped.slice(1,3)).toEqual(['rime_bolt','spark_chain']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:room.width||1280,difficulty:c.state.difficulty,training:false,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(c.checkpoint())s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),actors=[shield,censer,moth].map(id=>s.enemies.find(e=>e.uid===id)!);
 const tape:{n:number;e:CombatEvent}[]=[],states=[];
 const snap=()=>({p:[s.player.x,s.player.y,s.player.z,s.player.mana,s.player.cooldowns.spark_chain??0,s.player.hp],en:actors.map(a=>({id:a.uid,
   x:a.x,y:a.y,z:a.z,hp:a.hp,dir:a.dir,mark:a.statuses.skillFrostTime??0,action:a.action&&{...a.action}}))});
 const tap=(key:string)=>{i.setKey(key,true);i.setKey(key,false);};
 try{
  i.setKey('KeyD',true);if(o.bottom)i.setKey('KeyS',true);
  for(let n=0;n<o.cast+65;n++){
   if(n===o.walk)i.setKey('KeyD',false);if(o.bottom&&n===o.bottom)i.setKey('KeyS',false);
   if(n===o.prime)tap('KeyE');
   if(n===o.cast){if(o.axis)i.setKey(o.axis,true);if(!o.none)tap(o.light?'KeyJ':'KeyR');}
   if(n===o.cast+1&&o.axis)i.setKey(o.axis,false);
   const pre=snap();s.update(1/60,i.sample());states.push({pre,post:snap()});
   for(const e of s.drainEvents())tape.push({n,e});
  }
 }finally{i.dispose();s.dispose();}
 const move=(id:string)=>tape.filter(t=>t.e.moveId===id&&t.e.type==='hit'&&t.e.actorId==='player');
 const arcs=tape.filter(t=>t.e.moveId==='spark_chain'&&t.e.type==='projectile'&&t.e.phase==='arc');
 const hurt=tape.filter(t=>t.e.type==='hit'&&t.e.targetId==='player');
 return {tape,states,move,arcs,hurt};
}

it('真二章：W+R 不再被持真霜标的正面盾吸走，抢断北侧祷术；S/直放/J 不能代替',()=>{
 const north=play({...choose,axis:'KeyW'}),south=play({...choose,axis:'KeyS'}),straight=play(choose),basic=play({...choose,axis:'KeyW',light:true}),none=play({...choose,axis:'KeyW',none:true});
 expect(north.states[105].pre).toEqual(straight.states[105].pre);
 expect(north.states[105].pre).toEqual(south.states[105].pre);
 expect(north.states[105].pre).toEqual(basic.states[105].pre);
 expect(north.states[105].pre).toEqual(none.states[105].pre);
 for(const q of [north,south,straight]){
  expect(q.states[105].post.p[4]).toBe(4.5);
  expect(none.states[105].post.p[3]-q.states[105].post.p[3]).toBeCloseTo(12,8);
  expect(q.move('rime_bolt').map(t=>[t.n,t.e.targetId,t.e.amount,t.e.data?.blocked])).toEqual([[64,shield,23,true]]);
  expect(q.arcs[0].n).toBe(114);
 }
 const oldThreat=north.states[114].pre.en.find(e=>e.id===censer)!;
 expect(oldThreat.action).toMatchObject({id:'censer-0',phase:'startup'});
 expect(north.states[114].pre.en[0].action).toMatchObject({id:'bellpilgrim-1',phase:'active'});
 expect(north.states[114].post.en[0].mark).toBeGreaterThan(.4);
 expect(north.states[114].post.en[1].action).toBeNull();
 expect(north.arcs[0].e).toMatchObject({targetId:censer,data:{primed:false,conducted:false}});
 expect(north.move('spark_chain')[0]).toMatchObject({n:114,e:{amount:38,targetId:censer,data:{blocked:false}}});
 const a=north.arcs[0].e;
 expect(laneDistance({x:a.x!,y:a.y!},{x:a.targetX!,y:a.targetY!})).toBeCloseTo(395.8982,3);
 for(const q of [south,straight]){
  expect(q.arcs).toHaveLength(1);expect(q.arcs[0].e).toMatchObject({targetId:shield,data:{primed:true,conducted:false}});
  expect(q.move('spark_chain')[0]).toMatchObject({n:114,e:{amount:17,targetId:shield,data:{blocked:true}}});
  expect(q.states[114].post.en[0].mark).toBeGreaterThan(.4);
  expect(q.states[114].post.en[1].action).toMatchObject({id:'censer-0',phase:'startup'});
 }
 expect(basic.move('mage_spark')[0].e).toMatchObject({targetId:shield,amount:12,data:{blocked:true}});
 const hurt=(q:ReturnType<typeof play>)=>q.hurt.map(({e})=>[e.moveId,e.amount]);
 expect(hurt(north)).toEqual([['bellpilgrim-1',18]]);
 for(const q of [south,straight,basic])expect(hurt(q)).toEqual([['bellpilgrim-1',18],['censer-0',25]]);
});

it('同一真房另一处选择：中立保真实 E→R 长跳；错拨纵深节省不了费用，会错过碎霜',()=>{
 const neutral=play(teach),north=play({...teach,axis:'KeyW'}),omit=play({...teach,prime:undefined});
 expect(north.states[230].pre).toEqual(neutral.states[230].pre);
 expect(neutral.move('rime_bolt')[0]).toMatchObject({n:208,e:{targetId:moth,amount:50,data:{blocked:false}}});
 expect(neutral.arcs.map(({n,e})=>[n,e.targetId,e.data?.primed,e.data?.conducted])).toEqual([[239,moth,true,false],[259,censer,false,true]]);
 const carried=neutral.arcs[1].e,reach=laneDistance({x:carried.x!,y:carried.y!},{x:carried.targetX!,y:carried.targetY!});
 expect(reach).toBeCloseTo(186.25500,4);expect(reach).toBeGreaterThan(175);expect(reach).toBeLessThanOrEqual(175*1.3);
 expect(neutral.move('spark_chain').map(({n,e})=>[n,e.targetId,e.amount,!!e.data?.secondary])).toEqual([[239,moth,38,false],[255,moth,17,true],[259,censer,16,false]]);
 expect(neutral.states[239].post.en[2].mark).toBe(0);
 expect(north.arcs).toHaveLength(1);expect(north.arcs[0].e.targetId).toBe(censer);
 expect(north.states[239].post.en[2].mark).toBeGreaterThan(.5); // not an auto-consuming retarget.
 expect(north.move('spark_chain').map(({e})=>[e.targetId,e.amount])).toEqual([[censer,38]]);
 expect(north.states[230].post.p.slice(3,5)).toEqual(neutral.states[230].post.p.slice(3,5));
 expect(omit.arcs.every(({e})=>e.targetId!==censer)).toBe(true);
 expect(omit.move('spark_chain').every(({e})=>!e.data?.secondary)).toBe(true);
});
