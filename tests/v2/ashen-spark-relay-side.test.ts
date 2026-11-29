import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';
import playFixture from './fixtures/steps-earned-spark-relay.raw.json';

function play(walk:number,press:number,prime?:number){
  // The DOyc native Q1/Q2 clear reached Moonquay at Lv7; Campaign lawfully
  // accepted Q3 and opened the first room. This fixture changes no actor.
  const c=new Campaign(structuredClone(playFixture) as ConstructorParameters<typeof Campaign>[0],null);
  expect(c.state.level).toBe(7);expect(c.currentRoom()?.key).toBe('steps');
  expect(c.state.quests).toMatchObject({q1:'complete',q2:'complete',q3:'active'});
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,spawn:{x:176,y:445},training:false,seed:c.state.runCounter+17});
  const key=new InputController(new EventTarget() as Window);
  const tape:CombatEvent[]=[];const guard=new Map<number,{dir:number;frost:number}>();let payment=0;
  try{
    const tap=(name:string)=>{key.setKey(name,true);key.setKey(name,false);};
    for(let f=0;f<=press+39;f++){
      if(f===0){key.setKey('KeyD',true);key.setKey('KeyS',true);}
      if(f===14)key.setKey('KeyS',false);
      if(f===walk)key.setKey('KeyD',false);
      if(f===prime){key.setKey('KeyD',true);tap('KeyE');}
      if(prime!==undefined&&f===prime+1)key.setKey('KeyD',false);
      if(f===press){key.setKey('KeyA',true);tap('KeyR');}
      if(f===press+1)key.setKey('KeyA',false);
      const mana=sim.player.mana;sim.update(1/60,key.sample());
      for(const e of sim.drainEvents()){
        tape.push(e);
        if(e.type==='action'&&e.phase==='start'&&e.moveId==='spark_chain')payment=mana-sim.player.mana;
        if(e.type==='projectile'&&e.moveId==='spark_chain'&&e.phase==='arc'){
          const salt=sim.enemies.find(a=>a.uid==='steps/mob2')!;
          guard.set(e.time,{dir:salt.dir,frost:salt.statuses.skillFrostTime||0});
        }
      }
    }
    const chain=tape.filter(e=>e.actorId==='player'&&e.moveId==='spark_chain'&&e.type==='projectile'&&e.phase==='arc');
    const receipts=chain.map(e=>({e,salt:guard.get(e.time),hit:tape.find(h=>h.type==='hit'&&h.targetId===e.targetId&&h.moveId==='spark_chain'&&h.time===e.time&&!h.data?.secondary)}));
    return {chain:receipts,tape,payment};
  }finally{key.dispose();sim.dispose();}
}
it('叩星电逐跳区分盐甲前后，真盾保霜，手里起手不是回跳的来向',()=>{
  const f=play(149,150),b=play(171,172),m=play(103,211,177);
  expect(f.payment).toBe(12);expect(b.payment).toBe(12);
  expect(f.chain[0].hit?.dir).toBe(-1);expect(b.chain[0].hit?.dir).toBe(-1);
  expect(f.chain).toHaveLength(3);expect(b.chain).toHaveLength(3);
  for(const v of [f.chain[1],b.chain[2],m.chain[1]]){
    expect(v.e.targetId).toBe('steps/mob2');
    expect(v.e.targetX!-v.e.x!).toBeGreaterThan(65);
    expect(v.hit?.dir).toBe(1);
  }
  expect(f.chain[1]).toMatchObject({salt:{dir:-1},hit:{amount:8,data:{blocked:true}}});
  expect(b.chain[2]).toMatchObject({salt:{dir:1},hit:{amount:20,data:{blocked:false}}});
  expect(m.chain[1]).toMatchObject({e:{data:{primed:true}},salt:{dir:-1},hit:{amount:8,data:{blocked:true}}});
  expect(m.chain[1].salt!.frost).toBeGreaterThan(1);
  expect(m.tape.some(e=>e.type==='hit'&&e.moveId==='rime_bolt'&&e.targetId==='steps/mob2')).toBe(true);
  expect(m.tape.some(e=>e.type==='hit'&&e.moveId==='spark_chain'&&e.targetId==='steps/mob2'&&e.data?.secondary)).toBe(false);
});
