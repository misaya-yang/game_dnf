import {describe,it,expect} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {sampleSword, SWORD_HEIGHT} from '../../src/game/animation/weaponGeometry';
import {localSocket} from '../../src/game/animation/rigSheets';
import {CHARGED_RATIO, CHARGE_BRANCH_SECONDS} from '../../src/game/combat/motions';

function draw(at:number,branch:boolean){
  const s=new CombatSystem({player:currentLoadout(freshState('swordsman')),width:1280,enemies:[],difficulty:'standard'});
  const k=new InputController(new EventTarget() as Window), ids:string[]=[], samples=[];k.setKey('KeyI',true);
  try{
    for(let n=0;n<72;n++){
      if(n===at){if(branch){k.setKey('KeyJ',true);k.setKey('KeyJ',false);}k.setKey('KeyI',false);}
      s.update(1/60,k.sample());
      for(const e of s.drainEvents())if(e.actorId==='player'&&e.phase==='start')ids.push(e.moveId!);
      const p=s.player,pose=sampleSword(p,0);
      if(p.action?.id==='sword_charge'&&n<at)samples.push({i:pose.index,sheet:pose.sheet.id,tip:localSocket(pose,'tip',SWORD_HEIGHT),power:p.charge!,age:p.action.elapsed});
    }
    return {ids,samples};
  }finally{k.dispose();s.dispose();}
}

describe('剑士持势剪影读真实快拔、剑潮和满程窗口',()=>{
  it.each([[3,'sword_heavy',0],[7,'stance_draw',1]] as const)('同采样点 J 再松 I：第 %i 拍按下前，架势图应与是否能抢拔一致',(at,move,frame)=>{
    const r=draw(at,true),q=r.samples.at(-1)!;
    expect(r.ids).toEqual(['sword_charge',move]);expect(q.sheet).toBe('charge');
    expect(q.i).toBe(frame);expect(q.age>=CHARGE_BRANCH_SECONDS).toBe(frame===1);
    if(frame===1){expect(q.tip.x).toBeLessThan(0);expect(q.tip.z).toBeGreaterThan(125);}
    else{expect(q.tip.x).toBeGreaterThan(30);expect(q.tip.z).toBeLessThan(40);}
  });
  it('只有满程才亮出最后一格；可先放且还能继续加威的剑潮保持另一个蓄姿',()=>{
    const r=draw(54,false);
    expect(r.ids).toEqual(['sword_charge','sword_crescent']);
    const stages=r.samples.map(v=>v.i).filter((i,k,all)=>!k||i!==all[k-1]);expect(stages).toEqual([0,1,2,3]);
    for(const q of r.samples){
      expect(q.i).toBe(q.power>=1?3:q.power>=CHARGED_RATIO?2:q.age>=CHARGE_BRANCH_SECONDS?1:0);
      if(q.i===2)expect(q.tip.z).toBeGreaterThan(130);else if(q.i===3)expect(q.tip.z).toBeLessThan(120);
    }
  });
});
