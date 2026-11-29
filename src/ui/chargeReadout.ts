import {CHARGE_BRANCH_SECONDS,CHARGED_RATIO,clamp} from '../game/combat/motions';
import type {ActorViewState} from '../shared/types';

export function chargeReadout(p:ActorViewState){
  const action=p.action;if(p.dead||!action)return null;
  const charge=p.charge??0,ready=charge>=CHARGED_RATIO,fill=100*clamp(charge/CHARGED_RATIO,0,1);
  if(action.id==='sword_charge'){
    const quick=action.elapsed>=CHARGE_BRANCH_SECONDS&&p.stamina>=8;
    return {name:'抱锋',stage:ready?'charged':quick?'branch':'gather',fill,
      hint:ready?(quick?'松开重击放剑潮 · 点轻击快拔':'松开重击放剑潮'):quick?'松开重击压锋 · 点轻击快拔':'松开重击压锋 · 可继续蓄力'};
  }
  if(action.id==='mage_charge'){
    // Three pulses unlock partway through the real strength ramp. Range and
    // the release price still rise after that point. The actor's charge is
    // already capped by live mana in the fixed step, not by the rounded HUD MP.
    const cap=clamp((p.mana-6)/8,0,1);
    // unleash() starts the paid cast immediately (new pose clock, new MP).
    // Its action view is published on the next tick. Never reinterpret that
    // already-spent MP as a newly depleted gathering stance.
    if((p.poseTime===0&&action.elapsed>0)||p.mana<6||charge>cap)return null;
    const power=clamp(charge,0,1);
    const stage=power>=1?'full':power>=CHARGED_RATIO?(cap<1&&power>=cap?'capped':'charged')
      :cap<CHARGED_RATIO?'limited':'gather';
    const hint=stage==='full'?'已蓄满 · 松开释放贯日'
      :stage==='capped'?'贯日可放 · 已到当前星辉上限'
      :stage==='charged'?(cap<1?'贯日可放 · 星辉暂限增程':'贯日可放 · 续蓄更远')
      :stage==='limited'?'星辉暂不足以贯日 · 松开出棱光':'松开出棱光 · 可继续蓄力';
    return {name:'合棱凝光',stage,hint,fill:100*power,prismGate:100*CHARGED_RATIO};
  }
  return null;
}
