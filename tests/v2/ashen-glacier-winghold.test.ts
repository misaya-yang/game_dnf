import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

type Plan={fresh?:boolean,row:number,cast:number,end:number,move?:true,bolt?:true};
const route:Plan={row:32,cast:269,end:503};
function play(k:Plan){
  const name=k.fresh?'first-mage-greyharbor-mirror-choice':'first-mage-market-winghold';
  const raw=readFileSync(new URL('./fixtures/'+name+'.raw.json',import.meta.url));
  expect(createHash('sha256').update(raw).digest('hex')).toBe(k.fresh?
    'e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591':
    '9c613a935ecef8df6999db57947f5c4eb4af901ad5b32b72b9086e8bf94418e8');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect(c.state.classId).toBe('mage');
  if(!c.currentBook().skills.glacier_fan)expect(c.learn('glacier_fan')).toBe(true);
  expect(c.equipSkill('glacier_fan',5)).toBe(true);
  if(k.fresh){
    const scribe=c.currentTown().peoplePositions.scribe;
    c.setTownPosition(scribe.x,scribe.y);expect(c.acceptQuest('q2','scribe')).toBe(true);
    expect(c.enterDungeon('belltower','standard')).toBe(true);
  }
  expect(c.currentRoom()?.key).toBe('market');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),events:{t:number;e:CombatEvent}[]=[],frames=[];
  function tap(n:string){i.setKey(n,true);i.setKey(n,false);}
  try{
    i.setKey('KeyS',true);
    for(let t=0;t<k.end&&!s.player.dead;t++){
      if(t===k.row)i.setKey('KeyS',false);
      if(t===k.cast){tap('KeyV');tap('KeyS');}
      if(k.move&&t===412)i.setKey('KeyW',true);
      if(k.move&&t===430)i.setKey('KeyW',false);
      if(k.bolt&&t===320)tap('KeyR');
      s.update(1/60,i.sample());
      const foe=s.enemies.find(e=>e.uid==='market/mob1')!;
      frames.push({z:foe.z,hp:foe.hp,move:foe.action?.id,phase:foe.action?.phase,
        wing:foe.statuses.fanWingFrost||0,frost:foe.statuses.skillFrost||0,
        inv:s.player.invulnerable,mp:s.player.mana,cd:s.player.cooldowns.spark_chain||0});
      events.push(...s.drainEvents().map(e=>({t,e})));
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const fan=of(e=>e.type==='hit'&&e.moveId==='glacier_fan'&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount]);
  const catches=of(e=>e.phase==='wing-catch').map(({t,e})=>[t,e.targetId,e.kind]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=k.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  const diving=of(e=>e.type==='action'&&e.actorId==='market/mob1'&&e.moveId==='moth-0'&&e.phase==='windup').map(({t})=>t);
  return{fan,catches,hurt,diving,frames,events};
}
it('墓市：相同两片、同等伤害；留住翼霜才能赢得原地等待没有的换位窗口',()=>{
  const dodge=play({...route,move:true}),wait=play({...route,end:475});
  expect(dodge.frames.slice(0,412)).toEqual(wait.frames.slice(0,412));
  expect(dodge.fan).toEqual([[287,'market/mob1',28],[287,'market/mob1',28]]);
  expect(dodge.catches).toEqual([[287,'market/mob1','ice-wing']]);
  expect(wait.frames[287]).toMatchObject({wing:.42,frost:1,hp:49,inv:0});
  expect(wait.frames[390].wing).toBe(.42);expect(wait.frames[391].wing).toBe(0);
  expect(wait.diving).toEqual([391]);expect(wait.hurt).toEqual([[443,'moth-0',20]]);
  expect(dodge.hurt).toEqual([]);
});
it('可提前花真实蓝耗用叩星电消耗翼霜，普通命中之后敌人仍活，旧碎霜脉冲才击杀',()=>{
  const r=play({...route,bolt:true}),wait=play(route);
  expect(r.catches).toEqual([[287,'market/mob1','ice-wing']]);
  expect(wait.frames[320].mp-r.frames[320].mp).toBeCloseTo(12,7);
  expect(r.frames[320].cd).toBeCloseTo(4.5,7);
  expect(r.frames[328].wing).toBe(.42);
  expect(r.frames[329]).toMatchObject({wing:0,frost:0,hp:11});
  expect(r.frames[344].hp).toBe(11);
  expect(r.frames[345].hp).toBe(0);
});
it('已起招的飞蛾不会被翼霜回溯封招，靠得太近仍可从地面出爪',()=>{
  const late=play({fresh:true,row:32,cast:318,end:388});
  expect(late.frames[329]).toMatchObject({move:'moth-0',phase:'startup',wing:0});
  expect(late.fan).toEqual(Array.from({length:3},()=>[330,'market/mob1',28]));
  expect(late.catches).toEqual([]);
  const greed=play({fresh:true,row:42,cast:285,end:462});
  expect(greed.catches).toEqual([[302,'market/mob1','ice-wing']]);
  expect(greed.hurt).toEqual([[446,'moth-1',16]]);
});
