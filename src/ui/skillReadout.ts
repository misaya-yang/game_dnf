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

/** Read the equipped skill, never assume its default Q/E/R/F binding. */
export function skillLaneHint(skill:Pick<SkillDefinition,'id'|'name'>,key:string,touch:boolean):LaneHint|null{
 const hint=skill.id==='reed_wave'?{short:'斜切邻线',effect:'斜切邻线，距离较短，只打首敌'}
  :skill.id==='cinder_bolt'?{short:'手动斜射',effect:'手动斜射，不借近敌瞄准'}
  :skill.id==='sky_break'?{short:'跨步挑月',effect:'跨一步再挑，真挑起敌人才追身升空'}
  :skill.id==='ashen_step'&&!touch?{short:'斜掠换线',effect:'缩短前冲换纵向位移，三刀只扫身体实际走过的线路'}
  :skill.id==='swallow_blades'?{short:'只打回程',effect:'去程不伤，回程能切盾背'}
  :skill.id==='moon_thrust'?{short:'驻月刺',effect:'短进并在实体前收脚，保留同侧普攻；远处够不到'}
  :skill.id==='spark_chain'?{short:'优先截弓',effect:'站在拉弓预警线上时优先尝试截弓，不先借霜标传导'}:null;
 if(!hint)return null;
 const down=skill.id==='moon_thrust',grounded=skill.id==='sky_break'||skill.id==='ashen_step'||down?'在地面':'',toward=skill.id==='spark_chain',up=skill.id==='swallow_blades',axis=toward?'toward':up?'up':down?'down':'depth';
 const arrows=toward?'朝弓手的 ← 或 →':up?'↑':down?'↓':'↑ 或 ↓';
 const keys=toward?'朝弓手的 A 或 D（也可用 ← 或 →）':up?'W（也可用 ↑）':down?'S（也可用 ↓）':'W 或 S（也可用 ↑ 或 ↓）';
 const hold=grounded+'只按住'+(toward?'':' ');
 const note=hold+arrows+'，再点「'+skill.name+'」'+hint.short;
 const chord=hold+(touch?arrows+'，再点本技能':keys+'，再按 '+key);
 return {axis,mark:toward?'↔':up?'↑':down?'↓':'↕',note,description:chord+'：'+hint.effect,
  compact:skill.name+(grounded?'（地面）':toward?'（朝弓手）':'')};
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
