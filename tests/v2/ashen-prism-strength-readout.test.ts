import {describe,expect,it} from 'vitest';
import {freshState,currentLoadout} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {CHARGED_RATIO} from '../../src/game/combat/motions';
import {chargeReadout} from '../../src/ui/chargeReadout';

describe('贯日三段就绪不等于实际射程已满',()=>{
  it('同一真实按住输入的形态门、满强度、松手以及剑士分支不混写',()=>{
    for(const cls of ['mage','swordsman'] as const){
      const sim=new CombatSystem({player:currentLoadout(freshState(cls)),width:1280,enemies:[],difficulty:'standard'});
      const input=new InputController(new EventTarget() as Window);
      try{
        input.setKey('KeyI',true);const step=()=>sim.update(1/60,input.sample());
        step();let early=false,ready=false,full=false,last=0;
        for(let n=0;n<53;n++,step()){
          const a=chargeReadout(sim.player)!;expect(a.fill).toBeGreaterThanOrEqual(last);last=a.fill;
          if(cls==='mage'){
            expect(a.prismGate).toBeCloseTo(100*CHARGED_RATIO,8);
            expect(a.fill).toBeCloseTo((sim.player.charge||0)*100,8);
            if(a.fill<100*CHARGED_RATIO){early=true;expect(a.stage).toBe('gather');}
            else if(a.fill<100){ready=true;expect(a.stage).toBe('charged');expect(a.hint).toContain('续蓄更远');}
            else{full=true;expect(a.stage).toBe('full');expect(a.hint).toContain('已蓄满');}
          }else{
            expect(a.prismGate).toBeUndefined();
            if(a.stage==='charged')expect(a.fill).toBe(100);
          }
        }
        if(cls==='mage')expect([early,ready,full]).toEqual([true,true,true]);
        input.setKey('KeyI',false);step();
        if(cls==='mage')expect(chargeReadout(sim.player)).toBeNull();
        step();expect(chargeReadout(sim.player)).toBeNull();
      }finally{sim.dispose();input.dispose();}
    }
  });
  it('已就绪但星辉中途封顶时，显示当前实际可放力度，不误报最大或让继续空等',()=>{
    // Isolate the HUD decision from regen and enemy contact; natural, unedited
    // encounter comparisons are exercised separately in the persisted QA file.
    const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1280,enemies:[],difficulty:'standard'});
    const keys=new InputController(new EventTarget() as Window);
    try{
      keys.setKey('KeyI',true);sim.update(1/60,keys.sample());const p=sim.player,gateMana=6+8*CHARGED_RATIO;
      const limited={...p,mana:gateMana-.01,charge:(gateMana-.01-6)/8};
      expect(chargeReadout(limited)).toMatchObject({stage:'limited'});
      // 10.00 and 9.90 both round to a 10-MP label; the true cost-limited
      // branch falls on opposite sides of the three-pulse gate.
      const justBelow=9.90;expect(chargeReadout({...p,mana:justBelow,charge:(justBelow-6)/8})?.stage).toBe('limited');
      const capped=chargeReadout({...p,mana:10,charge:.5})!;
      expect(capped).toMatchObject({stage:'capped',fill:50});expect(capped.hint).toContain('当前星辉上限');
      const recovering=chargeReadout({...p,mana:11,charge:.52})!;
      expect(recovering).toMatchObject({stage:'charged',fill:52});expect(recovering.hint).toContain('星辉暂限增程');
    }finally{sim.dispose();keys.dispose();}
  });
});
