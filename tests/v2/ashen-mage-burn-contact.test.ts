import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';
import earned from './fixtures/steps-earned-pillar-burn.raw.json';

it('火柱的首撞照常挑起，后续灼烧命中实体而非旧碰撞点，不伪造再次挑空',()=>{
  // AFQ actual two-chapter native win (Moonquay e26db8f9…99f1), then
  // legal Lv7 purchases and normal Q3 acceptance/entry via Campaign.
  const c=new Campaign(structuredClone(earned) as ConstructorParameters<typeof Campaign>[0],null);
  expect(c.state.quests).toMatchObject({q1:'complete',q2:'complete',q3:'active'});
  expect(c.currentRoom()?.key).toBe('steps');expect(c.currentBook().equipped[4]).toBe('hearth_pillar');
  const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()?.width||1280,
    difficulty:c.state.difficulty,spawn:{x:176,y:445},training:false,seed:c.state.runCounter+17});
  const keys=new InputController(new EventTarget() as Window);
  const fire:CombatEvent[]=[];let firstLaunch=0,saltOnFloorAtTick=false;
  try{
    for(let i=0;i<=250;i++){
      if(i===0){keys.setKey('KeyD',true);keys.setKey('KeyW',true);}
      if(i===32)keys.setKey('KeyW',false);
      if(i===87)keys.setKey('KeyD',false);
      if(i===116){keys.setKey('KeyC',true);keys.setKey('KeyC',false);}
      s.update(1/60,keys.sample());
      for(const e of s.drainEvents()){
        if(e.type!=='hit'||e.actorId!=='player'||e.moveId!=='hearth_pillar')continue;
        fire.push(e);
        if(i===145&&e.targetId==='steps/mob0'&&!e.data?.secondary)firstLaunch=s.enemies.find(a=>a.uid===e.targetId)!.vz;
        if(i===246&&e.targetId==='steps/mob2'&&e.data?.secondary){const a=s.enemies.find(a=>a.uid===e.targetId)!;saltOnFloorAtTick=a.z===0&&a.vz===0;}
      }
    }
    expect(firstLaunch).toBe(300);
    const salt=fire.filter(e=>e.targetId==='steps/mob2');
    expect(salt.map(e=>e.amount)).toEqual([48,2,2,6]);
    const first=salt[0],late=salt.at(-1)!;
    expect(late.data).toMatchObject({secondary:true,impact:'tap',blocked:false});
    expect(saltOnFloorAtTick).toBe(true);
    expect(Math.hypot(late.x!-first.x!,late.y!-first.y!)).toBeGreaterThan(350);
    expect(late.x).toBe(late.targetX);expect(late.y).toBe(late.targetY);
  }finally{keys.dispose();s.dispose();}
});
