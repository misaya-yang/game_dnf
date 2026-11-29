import {describe,it,expect} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';

const dt=1/60;
function setup(stamina=110,bowX=800){
 const initial=currentLoadout(freshState('swordsman'));
 const book={...initial,stats:{...initial.stats,maxStamina:stamina},skills:{...initial.skills,bell_counter:1},
  equipped:['cinder_slash','sky_break','ashen_step','reed_wave','bell_counter',null]};
 const s=new CombatSystem({player:book,width:1280,difficulty:'standard',spawn:{x:200,y:445},
  enemies:[{id:'bow',x:bowX,y:445,definition:{...content.enemies.cinderbow,hp:330,speed:0,moves:[]},pack:0}]});
 const io=new InputController(new EventTarget() as Window);
 const t=(n=1)=>{for(let i=0;i<n;i++)s.update(dt,io.sample());};
 const k=(key:string)=>{io.setKey(key,true);io.setKey(key,false);t();};
 const strike=(parryable=true)=>s.hit(s.player,{attacker:s.enemies[0],move:parryable?'cinderbow-0':'fixture-ground-seal',
  dir:-1,amount:20,poise:12,element:'physical',parryable});
 return {s,p:s.player,bow:s.enemies[0],t,k,strike};
}
describe('回响守势只在正在举刃时保留付费格挡和自动反斩',()=>{
 it('持架接住照原规则还击一次；保留气力和冷却',()=>{
  const {s,p,bow,t,k,strike}=setup();
  k('KeyC');expect(p.stamina).toBe(93);expect(p.cooldowns.bell_counter).toBeCloseTo(8.5,6);
  t(30);expect(p.action?.id).toBe('bell_counter');expect(p.statuses.guard).toBeGreaterThan(.5);
  strike();const ev=s.drainEvents();
  expect(ev.filter(e=>e.type==='parry').map(e=>e.targetId)).toEqual(['bow']);
  const hit=ev.filter(e=>e.type==='hit'&&e.moveId==='bell_counter');
  expect(hit.map(e=>e.targetId)).toEqual(['bow']);expect(bow.hp).toBeLessThan(bow.maxHp);
  expect(p.hp).toBe(p.maxHp);expect(p.statuses.guard).toBe(0);expect(p.statuses.counter).toBe(0);
 });
 it.each([['KeyJ','ground_1'],['KeyQ','cinder_slash']])('%s成功起新动作不继承守势', (key,move)=>{
  const {s,p,bow,t,k,strike}=setup();
  k('KeyC');t(22);expect(p.statuses.guard).toBeGreaterThan(0);k(key);
  expect(p.action?.id).toBe(move);expect(p.statuses.guard).toBe(0);expect(p.statuses.counter).toBe(0);
  strike();const ev=s.drainEvents();
  expect(ev.some(e=>e.type==='action'&&e.moveId==='bell_counter'&&e.phase==='cancel'&&e.kind===move)).toBe(true);
  expect(ev.some(e=>e.type==='parry')).toBe(false);
  expect(ev.some(e=>e.type==='hit'&&e.targetId==='player')).toBe(true);
  expect(bow.hp).toBe(bow.maxHp);expect(p.hp).toBeLessThan(p.maxHp);
 });
 it('正确时间切普通L仍可正常招架，不带来旧付费反斩',()=>{
  const {s,p,bow,t,k,strike}=setup(110,274);
  k('KeyC');t(24);k('KeyL');
  expect(p.action?.id).toBe('parry');expect(p.statuses.guard).toBeCloseTo(.193,6);expect(p.statuses.counter).toBe(0);
  strike();const ev=s.drainEvents();
  expect(ev.some(e=>e.type==='parry'&&e.targetId==='bow')).toBe(true);
  expect(p.statuses.riposte).toBeGreaterThan(0);expect(bow.hp).toBe(bow.maxHp);expect(p.hp).toBe(p.maxHp);
  k('KeyJ');t(22);
  expect(s.drainEvents().filter(e=>e.type==='hit'&&e.moveId==='riposte').map(e=>e.targetId)).toEqual(['bow']);
 });
 it('转滚仍有原闪避，不继承守势状态',()=>{
  const {s,p,bow,t,k,strike}=setup();
  k('KeyC');t(24);k('KeyK');
  expect(p.action?.id).toBe('dodge');expect(p.invulnerable).toBeGreaterThan(0);expect(p.statuses.guard).toBe(0);
  expect(p.statuses.counter).toBe(0);strike();const ev=s.drainEvents();
  expect(ev.some(e=>e.type==='action'&&e.phase==='evade')).toBe(true);
  expect(ev.some(e=>e.type==='parry')).toBe(false);expect(bow.hp).toBe(bow.maxHp);
 });
 it('敌人的不可格地印仍打断，打断同拍清除守势',()=>{
  const {s,p,bow,t,k,strike}=setup();
  k('KeyC');t(20);expect(p.statuses.guard).toBeGreaterThan(0);strike(false);const ev=s.drainEvents();
  expect(ev.some(e=>e.type==='action'&&e.phase==='interrupted'&&e.moveId==='bell_counter')).toBe(true);
  expect(ev.some(e=>e.type==='parry')).toBe(false);
  expect(p.hp).toBeLessThan(p.maxHp);expect(bow.hp).toBe(bow.maxHp);
  expect(p.statuses.guard).toBe(0);expect(p.statuses.counter).toBe(0);
 });
 it('资源不够无法真转招，现有守势不被一次拒绝输入取消',()=>{
  const {s,p,t,k,strike}=setup(28);
  k('KeyC');t(13);k('KeyQ');
  expect(p.stamina).toBeLessThan(14);expect(p.action?.id).toBe('bell_counter');
  expect(p.statuses.guard).toBeGreaterThan(0);
  expect(s.drainEvents().some(e=>e.type==='message'&&e.text==='气力不足')).toBe(true);
  strike();expect(s.drainEvents().some(e=>e.type==='hit'&&e.moveId==='bell_counter')).toBe(true);
 });
 it('守势提前用完不会保留下一次保护',()=>{
  const {s,p,bow,t,k,strike}=setup();
  k('KeyC');t(90);expect(p.statuses.guard).toBe(0);expect(p.statuses.counter).toBe(0);
  strike();const ev=s.drainEvents();
  expect(ev.some(e=>e.type==='parry')).toBe(false);expect(bow.hp).toBe(bow.maxHp);
  expect(p.hp).toBeLessThan(p.maxHp);
 });
});
