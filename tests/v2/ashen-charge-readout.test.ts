import {describe,it,expect} from 'vitest';
import {InputController} from '../../src/game/combat/bindings';
import {chargeReadout} from '../../src/ui/chargeReadout';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {currentLoadout,freshState} from '../../src/domain/progression';

describe('抱锋/合棱状态从动作固定步的真实阈值读出',()=>{
  it('剑士的合法轻枝和剑潮按实际准备进度显示，放招即撤掉',()=>{
    const sim=new CombatSystem({player:currentLoadout(freshState('swordsman')),width:1280,enemies:[],difficulty:'standard'});
    const keys=new InputController(new EventTarget() as Window);
    keys.setKey('KeyI',true);sim.update(1/60,keys.sample());
    expect(chargeReadout(sim.player)?.stage).toBe('gather');
    for(let i=0;i<8;i++)sim.update(1/60,keys.sample());
    expect(chargeReadout(sim.player)?.stage).toBe('branch');
    for(let i=0;i<21;i++)sim.update(1/60,keys.sample());
    expect(chargeReadout(sim.player)).toMatchObject({stage:'charged',fill:100});
    keys.setKey('KeyI',false);sim.update(1/60,keys.sample());sim.update(1/60,keys.sample());
    expect(sim.player.action?.id).toBe('sword_crescent');
    expect(chargeReadout(sim.player)).toBeNull();keys.dispose();sim.dispose();
  });
  it('低星辉显示普通棱光而非虚假的蓄满',()=>{
    const sim=new CombatSystem({player:currentLoadout(freshState('mage')),width:1280,enemies:[],difficulty:'standard'});
    sim.player.mana=7;sim.player.statuses.manaDelay=.8;
    const keys=new InputController(new EventTarget() as Window);
    keys.setKey('KeyI',true);sim.update(1/60,keys.sample());
    for(let i=0;i<25;i++)sim.update(1/60,keys.sample());
    expect(chargeReadout(sim.player)?.stage).toBe('limited');
    keys.setKey('KeyI',false);sim.update(1/60,keys.sample());sim.update(1/60,keys.sample());
    expect(sim.player.action?.name).toBe('棱光');
    expect(chargeReadout(sim.player)).toBeNull();keys.dispose();sim.dispose();
  });
  it('剑士气竭时中立重击反馈一次；保留便宜方向技，恢复后抱锋仍在松手时付费',()=>{
    // A fresh sword book, real key down/up edges and real resource spending.
    // Do not set stamina, cooldowns, resource delays or action eligibility.
    type Arm='idle'|'tap'|'hold'|'rise'|'parry'|'recovered';
    const prep:Record<number,string>={0:'Q',17:'E',34:'F',51:'K',73:'L',96:'K',118:'L',141:'R',164:'I'};
    function run(arm:Arm){
      const sim=new CombatSystem({player:currentLoadout(freshState('swordsman')),width:1280,enemies:[],difficulty:'standard'});
      const keys=new InputController(new EventTarget() as Window),tap=(k:string)=>{keys.setKey('Key'+k,true);keys.setKey('Key'+k,false);};
      const receipts:string[]=[],starts:string[]=[],ledger:number[]=[];
      try{
        for(let t=0;t<=214;t++){
          if(prep[t])tap(prep[t]);
          if(t===194){
            expect(sim.player.action).toBeNull();expect(sim.player.stamina).toBeGreaterThan(6);expect(sim.player.stamina).toBeLessThan(8);
            if(arm==='tap')tap('I');
            if(arm==='hold')keys.setKey('KeyI',true);
            if(arm==='parry')tap('L');
            if(arm==='rise'){keys.setKey('KeyW',true);tap('I');keys.setKey('KeyW',false);}
          }
          if(t===203&&arm==='recovered')keys.setKey('KeyI',true);
          if(t===210&&(arm==='recovered'||arm==='hold'))keys.setKey('KeyI',false);
          sim.update(1/60,keys.sample());ledger.push(sim.player.stamina);
          for(const e of sim.drainEvents())if(t>=194){
            if(e.type==='message')receipts.push(e.text||'');
            if(e.actorId==='player'&&e.type==='action'&&e.phase==='start')starts.push(e.moveId||'');
          }
        }
        return {receipts,starts,ledger};
      }finally{keys.dispose();sim.dispose();}
    }
    const idle=run('idle');
    expect(idle.receipts).toEqual([]);expect(idle.starts).toEqual([]);
    for(const arm of ['tap','hold','parry'] as const){
      const v=run(arm);expect(v.receipts).toEqual(['气力不足']);expect(v.starts).toEqual([]);expect(v.ledger).toEqual(idle.ledger);
    }
    const rise=run('rise');expect(rise.receipts).toEqual([]);expect(rise.starts).toEqual(['sword_rise']);
    expect(idle.ledger[194]-rise.ledger[194]).toBeCloseTo(6,8);
    const paid=run('recovered');expect(paid.receipts).toEqual([]);expect(paid.starts).toEqual(['sword_charge','sword_heavy']);
    expect(paid.ledger.slice(194,210)).toEqual(idle.ledger.slice(194,210));
    expect(idle.ledger[210]-paid.ledger[210]).toBeCloseTo(9,8);
  });
});
