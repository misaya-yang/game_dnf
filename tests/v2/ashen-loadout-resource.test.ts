import {describe,it,expect} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';

function setup(){
  const base=currentLoadout(freshState('mage'));
  const sim=new CombatSystem({player:base,enemies:[],width:1280,difficulty:'standard'});
  const next={...base,stats:{...base.stats,maxHp:base.stats.maxHp+23,maxMana:base.stats.maxMana+29,maxStamina:base.stats.maxStamina+17}};
  const cp=sim.checkpoint();
  Object.assign(cp.player,{hp:37,mana:3,stamina:7,flasks:1,cooldowns:{ember_orb:4}});
  sim.restore(cp);return {sim,base,next};
}
describe('配装不是免费药瓶',()=>{
  it('上限装备可更换但不能重复恢复资源，重载后同样保持数值',()=>{
    const {sim,base,next}=setup();
    for(let i=0;i<6;i++){sim.applyLoadout(next);sim.applyLoadout(base);}
    sim.applyLoadout(next);
    expect(sim.player).toMatchObject({hp:37,mana:3,stamina:7,flasks:1,cooldowns:{ember_orb:4},
      maxHp:next.stats.maxHp,maxMana:next.stats.maxMana,maxStamina:next.stats.maxStamina});
    const restored=new CombatSystem({player:next,enemies:[],width:1280,difficulty:'standard'});
    restored.restore(sim.checkpoint());
    expect(restored.player).toMatchObject({hp:37,mana:3,stamina:7,flasks:1});
    Object.assign(restored.player,{hp:next.stats.maxHp,mana:next.stats.maxMana,stamina:next.stats.maxStamina});
    restored.applyLoadout(base);restored.applyLoadout(next);
    expect(restored.player).toMatchObject({hp:base.stats.maxHp,mana:base.stats.maxMana,stamina:base.stats.maxStamina});
  });
  it('实际同职业升阶仍授予新增上限，重复应用同一本不会再加',()=>{
    const {sim,base,next}=setup(),earned={...next,level:base.level+1};
    sim.applyLoadout(earned);sim.applyLoadout(earned);
    expect(sim.player).toMatchObject({hp:60,mana:32,stamina:24,flasks:1});
    sim.player.hp=0;sim.player.dead=true;
    sim.applyLoadout({...earned,level:earned.level+1,stats:{...earned.stats,maxHp:earned.stats.maxHp+8}});
    expect(sim.player.hp).toBe(0);
  });
});
