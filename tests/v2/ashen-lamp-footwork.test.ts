import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {sampleSword} from '../../src/game/animation/weaponGeometry';
import type {CombatEvent} from '../../src/shared/types';

const raw=readFileSync(new URL('./fixtures/equip-growth-sword-greyharbor.raw.json',import.meta.url));
const rnd=(n:number)=>Math.round(n*1e5)/1e5;
type Arm='pursue'|'other'|'against'|'early'|'hold';
function replay(arm:Arm){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.classId,c.state.level,c.state.clears.rootcourt,c.missionStatus('q1')]).toEqual(['swordsman',4,1,'complete']);
 expect(c.travelTown('sanctuary')).toBe(true);
 const host=c.currentTown().peoplePositions.keeper;c.setTownPosition(host.x,host.y,true);
 expect(c.chooseRootImprint(arm==='other'?'counter':'pursuit')).toBe(true);
 expect(c.enterDungeon('rootcourt','standard')).toBe(true);
 expect(c.state.runCounter).toBe(2);
 expect(c.currentBook().equipped).toEqual(['cinder_slash','sky_break','ashen_step','reed_wave',null,null]);
 const s=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width||1280,enemies:c.spawns(),seed:c.state.runCounter+17,
  spawn:{x:176,y:445},difficulty:'standard'});
 if(c.checkpoint())s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),tap=(name:string)=>{k.setKey(name,true);k.setKey(name,false);};
 const p=s.player,frames=[],journal:{n:number;e:CombatEvent}[]=[];
 try{for(let n=0;n<214;n++){
  if(n===0)k.setKey('KeyD',true);if(n===52)k.setKey('KeyD',false);
  if(n===(arm==='early'?85:171))tap('KeyK');
  if(n===179){
   if(arm==='against')k.setKey('KeyD',true);
   if(arm==='hold')k.setKey('KeyJ',true);else tap('KeyJ');
   if(arm==='against')k.setKey('KeyD',false);
  }
  if(n===205)k.setKey('KeyJ',false);
  s.update(1/60,k.sample());
  const pose=sampleSword(p,0),tape=s.drainEvents();journal.push(...tape.map(e=>({n,e})));
  frames.push({foot:[p.x,p.y,p.z].map(rnd),hp:p.hp,stamina:rnd(p.stamina),ifr:rnd(p.invulnerable),
   phase:p.action?.phase,act:p.action?.id,variant:p.action?.variant,art:[pose.sheet.id,pose.index],tape});
 }}finally{s.dispose();k.dispose();}
 return {frames,journal,steps:journal.filter(({e})=>e.phase==='imprint-pursuit'),
  hurt:journal.filter(({e})=>e.type==='hit'&&e.targetId==='player'),
  draw:journal.filter(({e})=>e.type==='hit'&&e.moveId==='sword_draw').map(({n,e})=>[n,e.targetId,e.amount])};
}

it('首通回刷的一次真实K/J追犬：落步逐帧经过原有蓄势、到脚才回执，仍在原活跃帧碰到原刀口',()=>{
 const p=replay('pursue'),other=replay('other'),held=replay('hold');
 expect(p.frames.slice(0,181)).toEqual(other.frames.slice(0,181));
 expect(p.frames[181]).toMatchObject({foot:[501.43333,445,0],phase:'startup',act:'sword_draw',variant:'lamp-pursuit-turn',art:['turn',1]});
 expect(p.frames[182].foot[1]).toBeCloseTo(453.51154,4);
 expect(p.frames[183].foot[1]).toBeCloseTo(462.02309,4);
 expect(p.frames[184]).toMatchObject({foot:[483.30833,467.13002,0],phase:'startup',art:['draw',1]});
 expect(p.steps).toHaveLength(1);
 expect(p.steps[0]).toMatchObject({n:184,e:{targetId:'path/mob1',dir:-1}});
 expect(p.steps[0].e.targetX).toBeCloseTo(p.frames[184].foot[0],4);
 expect(p.steps[0].e.targetY).toBeCloseTo(p.frames[184].foot[1],4);
 expect(p.frames[185]).toMatchObject({phase:'active',art:['draw',1]});
 expect(p.draw).toEqual([[185,'path/mob1',66]]);
 expect(p.hurt).toEqual([]);
 expect(held.steps).toEqual(p.steps);expect(held.draw).toEqual(p.draw);
 expect(other.steps).toEqual([]);expect(other.draw).toEqual([]);
});

it('空滚不触发，真正闪过后明确往反面拔剑仍是原普通起势',()=>{
 const wrong=replay('against'),early=replay('early');
 expect(wrong.journal.find(({e})=>e.phase==='evade')).toMatchObject({n:178,e:{targetId:'path/mob1'}});
 expect(wrong.frames[181]).toMatchObject({phase:'startup',act:'sword_draw',art:['draw',0]});
 expect(wrong.frames[181].foot.slice(1)).toEqual([445,0]);
 expect(wrong.frames[181].variant).toBeUndefined();
 expect(wrong.steps).toEqual([]);expect(early.steps).toEqual([]);
});
