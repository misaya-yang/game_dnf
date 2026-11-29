import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/steps-earned-pillar-burn.raw.json',import.meta.url));
type Plan={walk:number;row:number;field:number;answer:number;from:number;until:number;dir:string;end:number;key?:'KeyK';skipField?:true};
const glider:Plan={walk:36,row:-18,field:148,answer:209,from:209,until:221,dir:'KeyS',end:354};
const waste:Plan={walk:115,row:37,field:197,answer:290,from:289,until:299,dir:'KeyD',end:450};
function run(k:Plan){
  expect(createHash('sha256').update(raw).digest('hex')).toBe('ec029dc263f848ef87d68a50378ff10d59ddb9590398b1a7b11ea12cf17e0c63');
  const c=new Campaign(JSON.parse(raw.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.dungeon,c.currentRoom()?.key]).toEqual(['mage','standard',7,'tidalwell','steps']);
  expect(c.currentBook().skills.hearth_pillar).toBe(1);expect(c.currentBook().skills.ash_carpet).toBe(1);
  expect(c.equipSkill('hearth_pillar',4)).toBe(true);expect(c.equipSkill('ash_carpet',5)).toBe(true);
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),difficulty:c.state.difficulty,
    width:c.currentRoom()!.width||1280,seed:c.state.runCounter+17,training:false,spawn:{x:176,y:445}});
  if(c.checkpoint())s.restore(c.checkpoint()!);
  const i=new InputController(new EventTarget() as Window),keys=new Set<string>(),events:{t:number;e:CombatEvent}[]=[],frames=[];
  const tap=(b:string)=>{i.setKey(b,true);i.setKey(b,false);};
  const state=()=>({x:s.player.x,y:s.player.y,z:s.player.z,mp:s.player.mana,st:s.player.stamina,inv:s.player.invulnerable,
    fire:s.snapshot.zones.some(z=>z.owner==='player'&&z.kind==='field'&&z.element==='fire'&&z.life>0),
    column:s.player.cooldowns.hearth_pillar||0,carpet:s.player.cooldowns.ash_carpet||0,
    gliderHP:s.enemies.find(e=>e.uid==='steps/mob1')!.hp,gliderAttack:s.enemies.find(e=>e.uid==='steps/mob1')!.action?.id});
  try{
    for(let t=0;t<k.end&&!s.player.dead;t++){
      const next=new Set<string>();
      if(t<k.walk)next.add('KeyD');if(t<Math.abs(k.row))next.add(k.row>0?'KeyS':'KeyW');
      if(t>=k.from&&t<k.until)next.add(k.dir);
      for(const b of keys)if(!next.has(b)){i.setKey(b,false);keys.delete(b);}
      for(const b of next)if(!keys.has(b)){i.setKey(b,true);keys.add(b);}
      if(t===k.field&&!k.skipField)tap('KeyV');
      if(t===k.answer)tap(k.key??'KeyC');
      const pre=state();s.update(1/60,i.sample());frames.push({pre,post:state()});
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
  const pulse=(m:string)=>of(e=>e.moveId===m&&e.phase==='pulse').map(x=>x.t);
  const hit=(m:string)=>of(e=>e.moveId===m&&e.type==='hit'&&e.actorId==='player').map(({t,e})=>[t,e.targetId,e.amount]);
  const mark=(m:string)=>of(e=>e.moveId===m&&e.phase==='mark').map(({t,e})=>({t,x:e.x,y:e.y,r:e.radius}));
  const hurt=of(e=>e.type==='hit'&&e.targetId==='player').filter(({t})=>t>=k.answer).map(({t,e})=>[t,e.moveId,e.amount]);
  return {pulse,hit,mark,hurt,events,frames};
}

it('同一溺灵起手，可烧掉燎原三拍换火柱反打，也可按原折光步保留五拍并省蓝',()=>{
  const press=run(glider),escape=run({...glider,key:'KeyK'}),noField=run({...glider,skipField:true});
  expect(press.frames.slice(0,209)).toEqual(escape.frames.slice(0,209));
  expect(press.frames[209].pre).toEqual(escape.frames[209].pre);
  expect(press.frames[209].pre).toMatchObject({fire:true,gliderHP:71,gliderAttack:'drownedglider-0'});
  expect(noField.frames[148].post.mp-press.frames[148].post.mp).toBeCloseTo(22,8);
  expect(escape.frames[209].post.mp-press.frames[209].post.mp).toBeCloseTo(18,8);
  expect(press.frames[209].post.column).toBeCloseTo(6.8,8);
  expect(press.frames[209].post.st-escape.frames[209].post.st).toBeCloseTo(17,8);
  expect(press.mark('hearth_pillar')).toHaveLength(1);
  expect(press.mark('hearth_pillar')[0]).toMatchObject({t:216,r:112});
  expect(press.frames[215].post.fire).toBe(true);
  expect(press.frames[216].post.fire).toBe(false);
  expect(press.events.filter(({e})=>e.type==='message'&&e.phase==='burn-transfer').map(x=>[x.t,x.e.text])).toEqual([[216,'借燎原火 · 火柱提前']]);
  expect(escape.events.some(({e})=>e.phase==='burn-transfer')).toBe(false);
  expect(press.pulse('ash_carpet')).toEqual([156,202]);
  expect(press.pulse('hearth_pillar')).toEqual([220]);
  expect(press.hit('hearth_pillar')).toEqual([[220,'steps/mob1',71]]);
  expect(press.frames[220].post.gliderHP).toBe(0);
  expect(press.frames.slice(209).every(x=>x.post.inv===0)).toBe(true);
  expect(press.hurt).toEqual([]);expect(escape.hurt).toEqual([]);
  expect(escape.pulse('ash_carpet')).toEqual([156,202,242,279,317]);
  expect(escape.pulse('hearth_pillar')).toEqual([]);
  expect(escape.frames[353].post.gliderHP).toBeGreaterThan(0);
});
it('站住、轻点、逆退仍是原柱，而不是火场自动消耗或免伤',()=>{
  for(const arm of [run({...glider,until:209}),run({...glider,until:212}),run({...glider,dir:'KeyW'})]){
    expect(arm.frames[216].post.fire).toBe(true);
    expect(arm.events.some(({e})=>e.phase==='burn-transfer')).toBe(false);
    expect(arm.pulse('ash_carpet')).toEqual([156,202,247,284,322]);
    expect(arm.pulse('hearth_pillar')).toEqual([240]);
    expect(arm.hurt[0]).toEqual([227,'drownedglider-0',25]);
  }
});
it('潮卫局面错用借火仍会丢两段地火并后来吃到真实攻击',()=>{
  const wrong=run(waste),keep=run({...waste,until:290});
  expect(wrong.frames.slice(0,290)).toEqual(keep.frames.slice(0,290));
  expect(wrong.frames[290].pre).toEqual(keep.frames[290].pre);
  expect(wrong.frames[298].post.fire).toBe(true);
  expect(wrong.frames[299].post.fire).toBe(false);
  expect(wrong.pulse('ash_carpet')).toEqual([205,246,291]);
  expect(wrong.pulse('hearth_pillar')).toEqual([303]);
  expect(wrong.hurt).toEqual([[374,'harpooner-0',26],[425,'brineknight-0',30]]);
  expect(keep.pulse('ash_carpet')).toEqual([205,246,291,342,382]);
  expect(keep.pulse('hearth_pillar')).toEqual([318]);
  expect(keep.hurt).toEqual([]);
});
