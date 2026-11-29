import {content} from '../data/content';
import {currentLoadout,ROOT_IMPRINTS,selectedRootImprint} from '../domain/progression';
import type {CampaignState,RootImprintId,SkillBook} from '../domain/types';
import {BINDINGS} from '../game/combat/bindings';
import type {ClassId,PlayerLoadout,SkillDefinition} from '../shared/types';

export const SKILL_KEYS=[BINDINGS.slot0[0],BINDINGS.slot1[0],BINDINGS.slot2[0],BINDINGS.slot3[0],BINDINGS.slot4[0],BINDINGS.slot5[0]].map(code=>code.slice(3));

export function boundSkillKey(book:Pick<SkillBook,'equipped'|'skills'>,id:string):string|null{
 return book.skills[id]>0?SKILL_KEYS[book.equipped.indexOf(id)]??null:null;
}

export function mageRelayBindings(book:Pick<SkillBook,'equipped'|'skills'>){
 return (['rime_bolt','spark_chain'] as const).map(id=>({id,name:content.skills[id].name,key:boundSkillKey(book,id),learned:book.skills[id]>0}));
}

export function liveSkillCooldown(skill:SkillDefinition,rank:number,passives:PlayerLoadout['passives']):number|null{
 if(skill.kind!=='active')return null;
 const blink=skill.effect==='blink'?1-Math.min(.48,Math.max(0,passives.blinkHaste??0)):1;
 return Math.max(.4,(skill.cooldown??4)*(1-(skill.rankCooldown??.06)*Math.max(0,rank-1))*blink);
}

export function rootImprintTactic(id:RootImprintId,classId:ClassId):string{
 if(id==='counter')return '面向敌人按 L 招架，成功后立刻按 J。反击命中时，只波及紧邻目标的一名敌人。';
 const gesture=classId==='mage'?'折光步（K / Shift，不是技能折镜步）':'翻滚（K / Shift）';
 return '用'+gesture+'闪过攻击，立刻按 J。攻击者仍在附近且有距离时才追一步；空闪不触发。';
}
export function equippedImprintTip(state:CampaignState){
 const option=ROOT_IMPRINTS.find(o=>o.id===selectedRootImprint(state));if(!option)return null;
 return {name:option.name,description:rootImprintTactic(option.id,state.classId)};
}

type Stat=keyof PlayerLoadout['stats'];
const compareStats=[['attack','攻击'],['defense','减伤'],['maxHp','生命上限'],['maxStamina','气力上限'],['maxMana','星辉上限'],['poise','架势']] as const satisfies ReadonlyArray<readonly [Stat,string]>;

export function equipmentImpact(state:CampaignState,id:string,training=false){
 const item=content.items[id],book=state.books[state.classId];
 if(!item||!state.inventory[id]||item.classId&&item.classId!==state.classId)return null;
 const slot=item.kind==='weapon'?'weapon':item.kind==='armor'?'armor':item.kind==='talisman'?'charm':null;
 if(!slot)return null;
 const old=slot==='weapon'?book.weapon:state.equipment[slot];
 if(old===id)return null;
 const next:CampaignState=slot==='weapon'
  ?{...state,books:{...state.books,[state.classId]:{...book,weapon:id}}}
  :{...state,equipment:{...state.equipment,[slot]:id}};
 const base=currentLoadout(state,training).stats,after=currentLoadout(next,training).stats;
 return {replaces:old?content.items[old].name:null,delta:compareStats.flatMap(([key,label])=>{
  const value=Math.round((after[key]-base[key])*(key==='defense'?100:1)*100)/100;
  return value?[{label,value,unit:key==='defense'?'个百分点':''}]:[];
 })};
}
