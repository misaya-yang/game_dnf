import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

// Exact generated QA save after the normal Q3 hand-in in MI7feutP. The test
// progresses with the official town, quest and dungeon methods, then drives
// only real key edges in the original three-enemy encounter.
const save=readFileSync(new URL('./fixtures/mi7-swordsman-post-q3.raw.json',import.meta.url));
const rng=(x:number)=>Math.round(x*1e5)/1e5;
const beast='trench/mob1',seer='trench/mob2';
type Arm={reply?:'w'|'s'|'e'|'j'|'hold';walk?:number;lean?:number;guard?:number;back?:number;away?:boolean;dry?:boolean};
function fight(q:Arm={}){
 expect(createHash('sha256').update(save).digest('hex')).toBe('32d6492b5da8943de47f83b3c25429d47892f8cfeb2f54e1a8a3ded4aa3ea2cc');
 const c=new Campaign(JSON.parse(save.toString()),null);
 expect([c.state.classId,c.state.level,c.state.town,c.missionStatus('q3')]).toEqual(['swordsman',10,'moonquay','complete']);
 expect(c.travelTown('frostwatch')).toBe(true);expect(c.acceptQuest('q4','standard')).toBe(true);
 expect(c.enterDungeon('bonepass','standard')).toBe(true);
 expect(c.currentRoom()?.key).toBe('trench');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
   difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});
 if(c.checkpoint())sim.restore(c.checkpoint()!);
 const p=sim.player,io=new InputController(new EventTarget() as Window),tap=(key:string)=>{io.setKey(key,true);io.setKey(key,false);};
 const frames=[],log:{n:number;e:CombatEvent}[]=[],walk=q.walk??80,guard=q.guard??112,lean=q.lean??0,
  depth=q.reply==='w'?'KeyW':q.reply==='s'?'KeyS':null;
 let caught=-1,response=-1;
 try{for(let n=0;n<225;n++){
  if(n===0){io.setKey('KeyD',true);if(lean)io.setKey(lean<0?'KeyW':'KeyS',true);}
  if(n===walk)io.setKey('KeyD',false);if(lean&&n===Math.abs(lean))io.setKey(lean<0?'KeyW':'KeyS',false);
  if(n===guard){if(q.away)io.setKey('KeyA',true);tap('KeyL');if(q.away)io.setKey('KeyA',false);}
  if(caught>=0&&q.back){
   if(n===caught+5)io.setKey('KeyA',true);
   if(n===caught+5+q.back){io.setKey('KeyA',false);io.setKey('KeyD',true);}
   if(n===caught+6+q.back)io.setKey('KeyD',false);
  }
  if(caught>=0&&n===caught+(q.back?q.back+8:3)||q.dry&&n===122){
   response=n;if(depth)io.setKey(depth,true);
   if(q.reply==='hold')io.setKey('KeyJ',true);else tap(q.reply==='e'?'KeyE':'KeyJ');
   if(depth)io.setKey(depth,false);
  }
  if(response>=0&&n===response+16)io.setKey('KeyJ',false);
  sim.update(1/60,io.sample());const e=sim.drainEvents();log.push(...e.map(e=>({n,e})));if(e.some(e=>e.type==='parry'))caught=n;
  frames.push({foot:[p.x,p.y,p.z].map(rng),hp:p.hp,ifr:rng(p.invulnerable),riposte:rng(p.statuses.riposte||0),
   attack:p.action&&[p.action.id,p.action.phase,rng(p.action.elapsed)],
   foes:sim.enemies.map(v=>[v.uid,rng(v.x),rng(v.y),v.hp,v.action?.id,v.action?.phase]),e});
 }}finally{io.dispose();sim.dispose();}
 const parry=log.find(({e})=>e.type==='parry'),start=log.find(({n,e})=>n>=response&&response>=0&&e.actorId==='player'&&e.type==='action'&&e.phase==='start');
 const hits=log.filter(({n,e})=>n>=response&&response>=0&&e.type==='hit').map(({n,e})=>[n,e.moveId,e.targetId,e.amount]);
 return {parry,response,start,log,frames,hits};
}

it('冰兽肩头真L接住但横深49.7；明确向它横踏才打中，普通/反向/长按不吞真正的反击',()=>{
 const toward=fight({reply:'w'}),neutral=fight(),wrong=fight({reply:'s'}),held=fight({reply:'hold'}),e=fight({reply:'e'});
 for(const a of [neutral,wrong,held,e])expect(a.frames.slice(0,122)).toEqual(toward.frames.slice(0,122));
 expect(toward.parry).toMatchObject({n:119,e:{moveId:'icecharger-0',targetId:beast}});
 expect(toward.frames[121].foot).toEqual([526.66667,445,0]);
 expect(toward.frames[121].foes[1].slice(0,4)).toEqual([beast,603.76629,395.2961,205]);
 expect(toward.response).toBe(122);
 expect(toward.start).toMatchObject({n:130,e:{moveId:'riposte',text:'横踏反刃',data:{startup:.08,active:.1,recovery:.22}}});
 expect(toward.frames[130].foot[1]).toBe(445);
 expect(toward.frames[134].foot[1]).toBe(420.92593);
 expect(toward.frames[135]).toMatchObject({foot:[532.83689,419,0],attack:['riposte','active',.08333]});
 expect(toward.frames.slice(130,137).map(x=>x.ifr)).toEqual(neutral.frames.slice(130,137).map(x=>x.ifr));
 expect(toward.hits).toEqual([[137,'riposte',beast,205],[210,'frostseer-0','player',33]]);
 expect(toward.log.find(({e})=>e.type==='kill'&&e.targetId===beast)?.n).toBe(137);
 for(const a of [neutral,wrong,held]){
  expect(a.start).toMatchObject({n:130,e:{moveId:'ground_1',text:'探锋'}});
  expect(a.frames[130].riposte).toBeGreaterThan(1);
  expect(a.hits).toEqual([[198,'frostseer-0','player',33]]);
 }
 expect(e.start?.e.moveId).toBe('sky_break');expect(e.hits).toEqual([[198,'frostseer-0','player',33]]);
});

it('同章收短前冲的代价：先真后撤后仍在原刀内，长反能中，错用横踏则空；下方横踏也确实可选',()=>{
 const long=fight({lean:-21,guard:118,back:13}),short=fight({lean:-21,guard:118,back:13,reply:'w'});
 expect(long.frames.slice(0,long.response)).toEqual(short.frames.slice(0,short.response));
 expect(long.frames[long.response-1].foot).toEqual([473.40585,395.53222,0]);
 expect(long.start?.e.text).toBe('誓隙处决');expect(short.start?.e.text).toBe('横踏反刃');
 expect(long.hits).toEqual([[158,'riposte',beast,205],[220,'frostseer-0','player',33]]);
 expect(short.hits).toEqual([[208,'frostseer-0','player',33]]);
 const mirrored=fight({walk:90,lean:-35,guard:118,reply:'s'});
 expect(mirrored.parry?.e.targetId).toBe(beast);
 expect(mirrored.start?.e.text).toBe('横踏反刃');expect(mirrored.frames[144].foot[1]).toBe(388.55371);
 expect(mirrored.hits[0]).toEqual([144,'riposte',beast,205]);
});

it('抢按或背对着空L再横向J不生反击；已经在正确刀路的原反击保持',()=>{
 for(const a of [fight({guard:100,reply:'w',dry:true}),fight({away:true,reply:'w',dry:true})]){
  expect(a.parry).toBeUndefined();expect(a.response).toBe(122);
  expect(a.log.some(({e})=>e.moveId==='riposte'||e.text==='横踏反刃')).toBe(false);
 }
 const aligned=fight({lean:-21,guard:118});
 expect(aligned.parry?.e.targetId).toBe(beast);expect(aligned.start?.e.text).toBe('誓隙处决');
 expect(aligned.hits[0]).toEqual([147,'riposte',beast,205]);
});
