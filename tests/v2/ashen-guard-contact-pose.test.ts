import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {content} from '../../src/data/content';
import {EMPTY_INPUT,type ClassId} from '../../src/shared/types';
import {sampleSword} from '../../src/game/animation/weaponGeometry';
import {mageClip,samplePaintedMage} from '../../src/game/animation/mageRig';

function setup(id:ClassId){
 const book=currentLoadout(freshState(id));
 const sim=new CombatSystem({player:book,enemies:[{id:'test-front',x:468,y:445,pack:0,definition:{...content.enemies.ashbone,speed:0,moves:[]}}],
   width:1280,difficulty:'standard',spawn:{x:400,y:445}});
 const p=sim.player, e=sim.enemies[0];
 const attack=(parryable=true)=>sim.hit(p,{attacker:e,amount:20,poise:9,move:'fixture-swing',dir:-1,element:'physical',parryable});
 const draw=()=>id==='mage'?samplePaintedMage(p,mageClip(p),0):sampleSword(p,0);
 return {sim,p,attack,draw};
}
describe('真 L 接触时定架，收势不钉住动作输入',()=>{
 it.each(['swordsman','mage'] as const)('%s 真接触格跨停顿，鲜按J仍首步反击',id=>{
   const {sim,p,attack,draw}=setup(id);
   sim.update(1/60,{...EMPTY_INPUT,parry:true});attack();
   const block=sim.drainEvents();
   expect(block.some(x=>x.type==='parry')).toBe(true);expect(p.hp).toBe(p.maxHp);
   const at=sim.snapshot.time;
   expect(draw()).toMatchObject({sheet:{id:'guard'},index:id==='mage'?1:2});
   expect(sim.snapshot.hitstop).toBeCloseTo(10/60,9);
   sim.update(1/60,{...EMPTY_INPUT,light:true,lightPressed:true});
   for(let i=1;i<10;i++){
     expect(sim.snapshot.time).toBe(at);
     expect(draw()).toMatchObject({sheet:{id:'guard'},index:id==='mage'?1:2});
     sim.update(1/60,EMPTY_INPUT);
   }
   sim.update(1/60,EMPTY_INPUT);
   const action=sim.drainEvents().find(e=>e.type==='action'&&e.phase==='start');
   expect(action).toMatchObject({moveId:id==='mage'?'mage_riposte':'riposte'});
   expect(action!.time-at).toBeCloseTo(1/60,6);
   expect(draw().sheet.id).not.toBe('guard');
 });
 it.each(['swordsman','mage'] as const)('%s 格中后真行走当即用脚步帧，不锁脚滑行',id=>{
   const {sim,p,attack,draw}=setup(id);
   sim.update(1/60,{...EMPTY_INPUT,parry:true});attack();
   for(let i=0;i<10;i++)sim.update(1/60,{...EMPTY_INPUT,x:1});
   expect(p.x).toBe(400);
   sim.update(1/60,{...EMPTY_INPUT,x:1});
   expect(p.statuses.guardCatch).toBeGreaterThan(0);
   expect(p.x).toBeGreaterThan(400);expect(p.pose).toBe('run');expect(draw().sheet.id).toBe('run');
 });
 it.each(['swordsman','mage'] as const)('%s 未格中和不可格招不亮定架状态',id=>{
   const {sim,p,attack}=setup(id);
   sim.update(1/60,{...EMPTY_INPUT,parry:true});
   expect(p.statuses.guardCatch??0).toBe(0);
   attack(false);expect(p.statuses.guardCatch??0).toBe(0);expect(p.hp).toBeLessThan(p.maxHp);
 });
});
