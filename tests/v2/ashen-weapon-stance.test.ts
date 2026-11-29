import {describe,it,expect} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {canCancel,forms} from '../../src/game/combat/motions';

function branch(mode:'freshJ'|'tapRelease'|'fullRelease'|'heldJ'){
 const sim=new CombatSystem({player:currentLoadout(freshState('swordsman')),enemies:[],width:1280,
   difficulty:'standard',spawn:{x:360,y:445},seed:23});
 const target=new EventTarget(),device=new InputController(target as Window),rows=Array.from({length:70},(_,i)=>{
  if(i===0)device.setKey('KeyI',true);
  if(mode==='freshJ'&&i===10)device.setKey('KeyJ',true);
  if(mode==='freshJ'&&i===11)device.setKey('KeyJ',false);
  if(mode==='fullRelease'&&i===43||mode!=='fullRelease'&&i===17)device.setKey('KeyI',false);
  const frame=device.sample();
  sim.update(1/60,mode==='heldJ'?{...frame,light:i<17}:frame);
  return sim.drainEvents();
 }).flat();
 device.dispose();sim.dispose();
 return rows.filter(e=>e.actorId==='player'&&e.type==='action'&&e.phase==='start').map(e=>e.moveId);
}

describe('抱锋架势不吞原招也不自动触发',()=>{
 it('按住重击后点轻击才快拔，松重击不叠第二招；快/蓄力松手仍分开',()=>{
  expect(branch('freshJ')).toEqual(['sword_charge','stance_draw']);
  expect(branch('tapRelease')).toEqual(['sword_charge','sword_heavy']);
  expect(branch('fullRelease')).toEqual(['sword_charge','sword_crescent']);
  expect(branch('heldJ')).toEqual(['sword_charge','sword_heavy']);
 });
 it('空挥保留承诺，命中才允快接',()=>{
  const m=forms.stance;
  expect(canCancel(m,m.startup+.10,false,'light',false)).toBe(false);
  expect(canCancel(m,m.startup+.10,false,'skill',false)).toBe(false);
  expect(canCancel(m,m.startup+.10,false,'dodge',false)).toBe(false);
  expect(canCancel(m,m.startup+.10,true,'light',false)).toBe(true);
  expect(canCancel(m,m.startup+.10,true,'skill',false)).toBe(true);
  expect(canCancel(m,m.startup+m.active+m.recovery-.015,false,'dodge',false)).toBe(true);
 });
});
