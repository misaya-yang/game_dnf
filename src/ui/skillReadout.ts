import type {ActorViewState,SkillDefinition} from '../shared/types';
import {skillCost} from '../game/combat/skillCost';

type Vitals=Pick<ActorViewState,'cooldowns'|'stamina'|'mana'>;
export function skillReadout(skill:SkillDefinition,player:Vitals){
 const {kind,amount}=skillCost(skill);
 const remaining=player.cooldowns[skill.id]??0;
 if(remaining>0){
  // Never show '0.0' while the simulation still refuses the cast. Round away
  // only the numerical noise of exact tenths from the repeated 60 Hz updates.
  const label=(Math.max(1,Math.ceil(remaining*10-1e-8))/10).toFixed(1);
  return {state:'cooldown',label,description:'冷却 '+label+' 秒'} as const;
 }
 if(player[kind]<skillCost(skill,true).amount){
  return {state:'resource',label:'缺'+(kind==='mana'?'星':'气'),description:kind==='mana'?'星辉不足':'气力不足'} as const;
 }
 if(player[kind]<amount){
  return {state:'confirm',label:'接斩',description:'气力只够在地面轻击命中后接余烬斩'} as const;
 }
 return null;
}

/** Read the equipped skill, never assume the default Q/F binding. */
export function skillLaneHint(skill:Pick<SkillDefinition,'id'|'name'>,key:string,touch:boolean){
 const hint=skill.id==='reed_wave'?{short:'斜切邻线',effect:'斜切邻线，距离较短，只打首敌'}
  :skill.id==='cinder_bolt'?{short:'手动斜射',effect:'手动斜射，不借近敌瞄准'}:null;
 if(!hint)return null;
 const note='只按住 ↑ 或 ↓，再点「'+skill.name+'」'+hint.short;
 const chord=touch?'只按住 ↑ 或 ↓，再点本技能':'只按住 W 或 S（也可用 ↑ 或 ↓），再按 '+key;
 return {note,description:chord+'：'+hint.effect} as const;
}
