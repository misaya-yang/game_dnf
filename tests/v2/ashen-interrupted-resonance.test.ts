import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';
import real from './fixtures/market-earned-resonance.raw.json';

function pressCast(at:number,left=false){
  // DhO's natural Lv4 Greyharbor clear, legal Ember Orb learned at C and
  // normal Q2 entry. Everything below is only keyboard input at 60 Hz.
  const c=new Campaign(structuredClone(real) as ConstructorParameters<typeof Campaign>[0],null);
  expect(c.currentRoom()?.key).toBe('market');
  expect(c.currentBook().equipped[4]).toBe('ember_orb');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,difficulty:c.state.difficulty,
    spawn:{x:176,y:445},training:false,seed:c.state.runCounter+17});
  const i=new InputController(new EventTarget() as Window),tape:CombatEvent[]=[];
  const tap=(k:string)=>{i.setKey(k,true);i.setKey(k,false);};
  let earned=0,interrupt=-1,paid=0,hp=0,cooldown=0;
  try{
    for(let f=0;f<Math.max(238,at+20)&&!s.player.dead;f++){
      if(f===0)i.setKey('KeyJ',true);
      if(f===66){earned=s.player.statuses.marks||0;i.setKey('KeyJ',false);}
      if(f===at){if(left)i.setKey('KeyA',true);tap('KeyC');}
      if(left&&f===at+1)i.setKey('KeyA',false);
      if(f===175&&at<140){i.setKey('KeyD',true);tap('KeyQ');}
      if(f===176&&at<140)i.setKey('KeyD',false);
      const before=s.player.mana;s.update(1/60,i.sample());
      for(const e of s.drainEvents()){
        tape.push(e);
        if(e.type==='action'&&e.moveId==='ember_orb'&&e.phase==='start'){paid=before-s.player.mana;cooldown=s.player.cooldowns.ember_orb;}
        if(e.type==='action'&&e.moveId==='ember_orb'&&e.phase==='interrupted'){interrupt=s.player.statuses.marks||0;hp=s.player.hp;}
      }
    }
    return {tape,earned,interrupt,paid,hp,cooldown,death:s.player.dead};
  }finally{i.dispose();s.dispose();}
}
it('未出手的真打断只返回已攒三元素，不返蓝、冷却、已出手空挥或死亡',()=>{
  const late=pressCast(122),same=pressCast(119),miss=pressCast(117,true),fatal=pressCast(1465);
  for(const arm of [late,same,miss,fatal]){
    expect(arm.earned).toBe(3);expect(arm.paid).toBe(16);expect(arm.cooldown).toBe(6.2);
  }
  const released=(x:typeof late)=>x.tape.some(e=>e.type==='action'&&e.moveId==='ember_orb'&&e.phase==='strike');
  const follow=(x:typeof late)=>x.tape.find(e=>e.type==='hit'&&e.moveId==='cinder_bolt'&&e.targetId==='market/mob1'&&!e.data?.secondary)?.amount;
  expect(released(late)).toBe(false);
  expect(late).toMatchObject({interrupt:3,hp:274,death:false});
  expect(follow(late)).toBe(72);
  expect(released(same)).toBe(true);expect(same.interrupt).toBe(0);expect(follow(same)).toBe(53);
  expect(released(miss)).toBe(true);expect(miss.tape.some(e=>e.type==='hit'&&e.moveId==='ember_orb')).toBe(false);
  expect(miss.interrupt).toBe(0);expect(follow(miss)).toBe(53);
  expect(released(fatal)).toBe(false);expect(fatal).toMatchObject({interrupt:0,hp:0,death:true});
});
