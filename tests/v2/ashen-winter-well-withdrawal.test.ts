import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/steps-earned-pillar-burn.raw.json',import.meta.url));
type Route={walk:number,row:number,cast:number,exit:number,end:number,skip?:true};
const near:Route={walk:144,row:36,cast:365,exit:28,end:570};
function run(r:Route){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ec029dc263f848ef87d68a50378ff10d59ddb9590398b1a7b11ea12cf17e0c63');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.route,c.state.level,c.state.run?.dungeon,c.currentRoom()?.key]).toEqual(['mage','dungeon',7,'tidalwell','steps']);
  expect(c.equipSkill('winter_well',5)).toBe(true);
  expect(c.currentBook().skills.winter_well).toBe(1);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,
    width:c.currentRoom()!.width||1280,seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),keys=new Set<string>(),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const pt=()=>{const p=s.player;return {x:p.x,y:p.y,z:p.z,mana:p.mana,inv:p.invulnerable,cd:p.cooldowns.winter_well||0};};
  try{
    for(let t=0;t<r.end&&!s.player.dead;t++){
      const held=new Set<string>();
      if(t<r.walk)held.add('KeyD');
      if(t<Math.abs(r.row))held.add(r.row>0?'KeyS':'KeyW');
      if(t>=r.cast&&t<r.cast+Math.abs(r.exit))held.add(r.exit>0?'KeyS':'KeyW');
      for(const k of keys)if(!held.has(k)){i.setKey(k,false);keys.delete(k);}
      for(const k of held)if(!keys.has(k)){i.setKey(k,true);keys.add(k);}
      if(!r.skip&&t===r.cast){i.setKey('KeyV',true);i.setKey('KeyV',false);}
      const pre=pt();s.update(1/60,i.sample());frames.push({pre,post:pt()});
      for(const e of s.drainEvents()){
        if(e.type==='kill'){
          const enemy=s.enemies.find(x=>x.uid===e.targetId);
          if(enemy)c.recordKill(enemy.uid,enemy.definitionId);
        }
        events.push({t,e});
      }
    }
  }finally{i.dispose();s.dispose();}
  const of=(f:(e:CombatEvent)=>boolean)=>events.filter(({e})=>f(e));
  const marks=of(e=>e.moveId==='winter_well'&&e.phase==='mark');
  const start=of(e=>e.moveId==='winter_well'&&e.phase==='start')[0]?.e;
  const hits=of(e=>e.moveId==='winter_well'&&e.type==='hit').map(({t,e})=>[t,e.targetId,e.amount,!!e.data?.blocked]);
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=r.cast).map(({t,e})=>[t,e.moveId,e.amount]);
  return {marks,start,hits,hurt,events,frames};
}

it('真实潮井绕过近团向空道侧退，寒井才留在让出的地面；只侧退仍吃两招',()=>{
  const well=run(near),walk=run({...near,skip:true});
  expect(well.frames.slice(0,near.cast)).toEqual(walk.frames.slice(0,near.cast));
  expect(well.frames[near.cast].pre).toEqual(walk.frames[near.cast].pre);
  expect(walk.frames[near.cast].post.mana-well.frames[near.cast].post.mana).toBeCloseTo(22,7);
  expect(well.frames[near.cast].post.cd).toBeCloseTo(10.7,7);
  expect(well.marks).toHaveLength(1);
  const m=well.marks[0];
  expect(m.t).toBe(372);expect(m.e.radius).toBe(160);expect(m.e.kind).toBe('vortex');
  expect(m.e.x).toBeCloseTo(well.start!.x!,8);
  expect(m.e.y).toBeCloseTo(well.start!.y!,8);
  expect(well.start!.targetX!-m.e.x!).toBeCloseTo(240,6);
  expect(well.frames[372].post.y-m.e.y!).toBeGreaterThan(12);
  expect(well.hits.slice(0,3)).toEqual([[373,'steps/mob0',27,false],[373,'steps/mob1',30,false],[373,'steps/mob2',10,true]]);
  expect(well.hurt).toEqual([]);
  expect(walk.hurt).toEqual([[427,'brineknight-0',30],[518,'drownedglider-0',25]]);
  expect(well.frames.slice(365).every(f=>f.post.inv===0)).toBe(true);
});
it('反向走进近团和只轻点一次都不伪造撤步；早已发出的敌环照样造成真实伤害',()=>{
  const wrong=run({...near,exit:-28}),tap=run({...near,exit:1});
  for(const arm of [wrong,tap]){
    expect(arm.marks[0].e.x).toBeCloseTo(arm.start!.targetX!,8);
    expect(arm.marks[0].e.y).toBeCloseTo(arm.start!.targetY!,8);
    expect(arm.hits).toEqual([]);
  }
  expect(wrong.hurt).toEqual([[375,'drownedglider-1',18],[424,'harpooner-1',22],[539,'drownedglider-0',25]]);
  expect(tap.hurt).toEqual([[425,'brineknight-0',30],[494,'harpooner-0',26]]);
});
it('正常远处冻场仍生效，两个目标在前方覆盖时也不被侧退夺走',()=>{
  const remote=run({walk:0,row:-18,cast:95,exit:-28,end:300});
  expect(remote.marks[0].e.x).toBeCloseTo(411.1385,4);
  expect(remote.hurt).toEqual([]);
  expect(remote.hits).toHaveLength(5);expect(remote.hits.every(h=>h[1]==='steps/mob1'&&h[2]===27)).toBe(true);
  const dense=run({walk:132,row:36,cast:316,exit:28,end:521});
  expect(dense.marks[0].e.x).toBeCloseTo(dense.start!.targetX!,8);
  expect(dense.hits.slice(0,2)).toEqual([[324,'steps/mob0',30,false],[324,'steps/mob1',27,false]]);
});
