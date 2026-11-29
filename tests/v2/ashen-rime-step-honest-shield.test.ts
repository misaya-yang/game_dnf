import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {mirrorCrossInk} from '../../src/game/vfx/quietFrostStep';
import type {CombatEvent} from '../../src/shared/types';

const market=readFileSync(new URL('./fixtures/market-earned-resonance.raw.json',import.meta.url));
const path=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
const H=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const shaMarket='3321dea412fa8cf14b9c89f37ee3da790fb678f27a0b5c446ebd1b2990064dee';
const shaPath='ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364';

type Door='market'|'path';
type Plan={door:Door;hold:number;skip?:true};
function play(o:Plan){
 const raw=o.door==='market'?market:path;
 expect(H(raw)).toBe(o.door==='market'?shaMarket:shaPath);
 const c=new Campaign(JSON.parse(raw.toString()),null),room=c.currentRoom()!;
 expect([c.state.classId,c.state.difficulty,room.key,c.currentBook().equipped[3]]).toEqual(['mage','standard',o.door,'rime_step']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,seed:c.state.runCounter+17,
  width:room.width||1280,training:false,spawn:{x:176,y:445}});
 if(c.checkpoint())s.restore(c.checkpoint()!);
 const i=new InputController(new EventTarget() as Window),events:{n:number;e:CombatEvent}[]=[],adv=o.door==='market'?111:180;
 const pathRun=o.door==='path',foe=s.enemies.find(v=>v.uid===(pathRun?'path/mob1':'market/mob0'))!;
 const states=[],tap=(code:string)=>{i.setKey(code,true);i.setKey(code,false);};
 const snap=()=>({p:{x:s.player.x,y:s.player.y,z:s.player.z,hp:s.player.hp,mana:s.player.mana,
   inv:s.player.invulnerable,cd:s.player.cooldowns.rime_step??0},
  foe:{x:foe.x,y:foe.y,z:foe.z,hp:foe.hp,stagger:foe.stagger,action:foe.action&&{...foe.action}},
  liveTell:s.snapshot.zones.some(z=>z.kind==='tell-charge'&&z.owner===foe.uid&&z.life>0&&z.active)});
 try{
  if(pathRun){i.setKey('KeyD',true);i.setKey('KeyW',true);}
  for(let n=0;n<adv+35;n++){
   if(pathRun&&n===16)i.setKey('KeyW',false);
   if(pathRun&&n===65)i.setKey('KeyD',false);
   if(n===adv){i.setKey('KeyD',true);if(!o.skip)tap('KeyF');}
   if(n===adv+o.hold)i.setKey('KeyD',false);
   const pre=snap();s.update(1/60,i.sample());states.push({pre,post:snap()});
   for(const e of s.drainEvents())events.push({n,e});
  }
 }finally{i.dispose();s.dispose();}
 const choose=(selector:(e:CombatEvent)=>boolean)=>events.filter(({e})=>selector(e));
 const hits=choose(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId==='rime_step');
 const hurt=choose(e=>e.type==='hit'&&e.targetId==='player').map(({n,e})=>[n,e.moveId,e.amount]);
 const blinks=choose(e=>e.type==='action'&&e.moveId==='rime_step'&&e.phase==='blink');
 const inks=events.map(({n,e})=>({n,mark:mirrorCrossInk(e)})).filter(x=>x.mark);
 const fee=states[adv].pre.p.mana-states[adv].post.p.mana;
 return {states,events,adv,hits,hurt,blinks,inks,fee};
}

it('真二章正撞盾面：扣费、格挡伤触和敌人仍冲锋，不冒充打断，也不退回加炸落点',()=>{
 const hold=play({door:'market',hold:6}),tap=play({door:'market',hold:1}),walk=play({door:'market',hold:6,skip:true});
 expect(hold.events.filter(({n})=>n<111)).toEqual(tap.events.filter(({n})=>n<111));
 expect(hold.states[111].pre).toEqual(tap.states[111].pre);
 expect(hold.states[111].pre).toEqual(walk.states[111].pre);
 expect(hold.states[111].post.p.cd).toBe(6);expect(tap.states[111].post.p.cd).toBe(6);
 expect(hold.fee).toBeCloseTo(14,8);expect(tap.fee).toBeCloseTo(14,8);expect(walk.fee).toBeCloseTo(0,8);
 for(const a of [hold,tap]){
  expect(a.blinks.map(x=>x.n)).toEqual([114]);
  expect(a.blinks[0].e.targetX!-a.blinks[0].e.x!).toBeCloseTo(200,8);
  expect(a.states[114].pre.p.inv).toBe(0);expect(a.states[114].post.p.inv).toBe(.22);
  expect(a.hurt).toEqual([]);
 }
 const {pre,post}=hold.states[114];
 expect(pre.foe.action).toMatchObject({id:'bellpilgrim-1',phase:'active',hit:false});
 expect(post.foe.action).toMatchObject({id:'bellpilgrim-1',phase:'active'});
 expect(post.foe.x).toBeLessThan(pre.foe.x);
 expect([pre.liveTell,post.liveTell]).toEqual([true,true]);
 expect(hold.hits).toHaveLength(1);
 expect(hold.hits[0]).toMatchObject({n:114,e:{targetId:'market/mob0',amount:19,data:{impact:'guard',blocked:true}}});
 expect(hold.inks).toEqual([]);
 expect(walk.hurt).toEqual([[115,'bellpilgrim-1',18]]);
 expect(tap.hits).toHaveLength(1);
 expect(tap.hits[0]).toMatchObject({n:114,e:{targetId:'market/mob0',amount:42,data:{impact:'tap',blocked:false}}});
 expect(tap.states[114].post.foe.action).toBeNull();
 expect(tap.inks).toEqual([]); // Real landing hits never pose as crossing interceptions.
});

it('真首房同拍未先挨咬：迎过犬爪真截住、收掉落点而保留一次拦截反馈',()=>{
 const hold=play({door:'path',hold:6}),tap=play({door:'path',hold:1}),walk=play({door:'path',hold:6,skip:true});
 const at=183,{pre,post}=hold.states[at];
 expect(hold.states[180].pre).toEqual(tap.states[180].pre);
 expect(pre.p.inv).toBe(0);expect(pre.foe.action).toMatchObject({id:'thornhound-0',phase:'active',hit:false});
 expect(post.foe.action).toBeNull();
 expect(post.foe.stagger).toBeCloseTo(pre.foe.action!.duration-pre.foe.action!.elapsed,8);
 expect(hold.hits).toHaveLength(1);
 expect(hold.hits[0]).toMatchObject({n:at,e:{targetId:'path/mob1',amount:30,data:{blocked:false}}});
 expect(hold.inks).toHaveLength(1);expect(hold.inks[0].n).toBe(at);
 expect(hold.hurt).toEqual([]);expect(tap.hurt).toEqual([]);expect(tap.hits).toEqual([]);expect(tap.inks).toEqual([]);
 expect(tap.states[at].post.foe.action).toMatchObject({id:'thornhound-0',phase:'active'});
 expect(walk.hurt).toEqual([[185,'thornhound-0',18]]);
});
