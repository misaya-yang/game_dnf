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

type Axis='depth'|'up'|'down'|'toward';
type LaneHint={axis:Axis;mark:'↕'|'↑'|'↓'|'↔';compact:string;note:string;description:string};

export function skillLaneHint(skill:Pick<SkillDefinition,'id'|'name'>,key:string,touch:boolean):LaneHint|null{
 if(skill.id!=='spark_chain')return null;
 const near=touch?'朝弓手的 ← 或 →，再点本技能':'朝弓手按 A 或 D，再按 '+key;
 return {axis:'toward',mark:'↔',compact:skill.name+'（朝弓手）',note:near,
  description:near+'：站在拉弓预警线上时优先尝试截弓'};
}

/** One passive line above the touch bar, not one floating overlay per slot. */
export function touchLaneSummary(hints:readonly (LaneHint|null)[]){
 const active=hints.filter((h):h is LaneHint=>!!h);
 if(active.length<=1)return active[0]?.note??null;
 const groups=(['depth','up','down','toward'] as const).flatMap(axis=>{
  const arts=active.filter(h=>h.axis===axis);
  return arts.length?[arts[0].mark+' '+arts.map(h=>h.compact).join('／')]:[];
 });
 return '只按住一个方向，再点：'+groups.join(' · ');
}
