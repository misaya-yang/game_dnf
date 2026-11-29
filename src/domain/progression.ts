import {migrateSkillSlots} from './skillSlots';
import {content} from '../data/content';
import type {ClassId,Difficulty,PlayerLoadout} from '../shared/types';
import type {CampaignState,SkillBook,Earnings,RootImprintId,RootImprintOption} from './types';

export const ROOT_IMPRINTS:readonly RootImprintOption[]=[
  {id:'pursuit',name:'追灯印',description:'精准闪过攻击后，趁闪避余势按 J，朝刚避过的敌人追一步再出招。单纯翻滚不会触发。',passive:'rootImprintPursuit'},
  {id:'counter',name:'折枝印',description:'成功招架后，J 反击命中可扫到紧邻的另一个敌人。没有旁敌或反击落空则不会追加。',passive:'rootImprintCounter'}
];
export function earnedRootImprint(st:CampaignState):boolean{
  return st.claims['first:rootcourt']===true&&st.clears.rootcourt>0&&st.defeated.includes('rootwarden');
}
export function selectedRootImprint(st:CampaignState):RootImprintId|null{
  if(!earnedRootImprint(st))return null;
  const choice=st.flags.rootImprint;
  return choice==='pursuit'||choice==='counter'?choice:null;
}

export const MAX_LEVEL=40;
export const classIds:ClassId[]=['swordsman','mage'];
export function xpNeeded(level:number):number{
  if(level<=3)return [100,140,200][Math.max(0,level-1)]??200;
  const n=level-3;return 200+58*n+3*n*n;
}
export function initialBook(id:ClassId):SkillBook{
  const c=content.classes[id];
  const skills=Object.fromEntries(c.initialSkills.map(key=>[key,1]));
  return {points:2,skills,equipped:migrateSkillSlots(c.initialHotbar,skills),weapon:c.startWeapon,builds:[null,null,null]};
}
export function freshState(classId:ClassId='swordsman',difficulty:Difficulty='standard'):CampaignState{
  return {version:2,revision:0,classId,difficulty,level:1,xp:0,runes:0,maxFlasks:3,forge:{weapon:0,armor:0,flask:0},
    books:{swordsman:initialBook('swordsman'),mage:initialBook('mage')},inventory:{pilgrim_sword:1,pilgrim_staff:1,pilgrim_coat:1},
    equipment:{armor:'pilgrim_coat',charm:null},town:'sanctuary',townPosition:{...content.towns.sanctuary.spawn},route:'town',run:null,result:null,
    runCounter:0,quests:{},trackedQuest:'q1',clears:{},defeated:[],visitedTowns:['sanctuary'],flags:{},claims:{},ending:null,tutorial:[],lore:[],
    deaths:0,kills:0,playtime:0,settings:{reducedShake:false,reducedFlash:true,effects:true,muted:false}};
}
export function creditSP(state:CampaignState,amount:number,earned?:Earnings){
  for(const id of classIds)state.books[id].points+=amount;
  if(earned)earned.sp+=amount;
}
export function creditXP(state:CampaignState,amount:number,earned?:Earnings):number {
  if(!Number.isFinite(amount)||amount<=0)return 0;
  amount=Math.floor(amount);const before=state.level;
  if(earned)earned.xp+=amount;
  state.xp+=amount;
  while(state.level<MAX_LEVEL&&state.xp>=xpNeeded(state.level)){state.xp-=xpNeeded(state.level);state.level++;}
  if(state.level>=MAX_LEVEL)state.xp=0;
  creditSP(state,state.level-before,earned);return state.level-before;
}
export function creditRunes(st:CampaignState,amount:number,earned?:Earnings):boolean{
  if(!Number.isInteger(amount)||st.runes+amount<0)return false;
  st.runes+=amount;if(earned&&amount>0)earned.runes+=amount;return true;
}
export function creditItem(st:CampaignState,id:string,amount=1,earned?:Earnings):boolean{
  const item=content.items[id];if(!item||amount<1)return false;
  const old=st.inventory[id]||0,cap=['weapon','armor','talisman','key'].includes(item.kind)?1:item.kind==='consumable'?99:99999;
  const delta=Math.min(amount,cap-old);if(delta<=0)return false;
  st.inventory[id]=old+delta;if(earned)earned.drops[id]=(earned.drops[id]||0)+delta;return true;
}
export function currentLoadout(st:CampaignState,training=false):PlayerLoadout{
  const id=st.classId,book=st.books[id],tree=Object.values(content.skills).filter(s=>s.classId===id);
  const skills=training?Object.fromEntries(tree.map(s=>[s.id,Math.max(1,book.skills[s.id]||0)])):{...book.skills};
  const passives:Record<string,number>={flaskBonus:st.forge.flask*.045};
  const imprint=training?null:ROOT_IMPRINTS.find(option=>option.id===selectedRootImprint(st));
  if(imprint)passives[imprint.passive]=1;
  for(const s of tree){
    const rank=skills[s.id]||0;if(!rank||s.kind!=='passive')continue;
    const boost=(s.bonus??s.power??0)*rank;
    passives[s.effect]=(passives[s.effect]||0)+boost;
    if(s.effect==='elementPower')passives['elementPower_'+s.element]=boost;
  }
  const weapon=content.items[book.weapon],armor=content.items[st.equipment.armor],charm=content.items[st.equipment.charm||''];
  const hp=220+24*(st.level-1)+8*st.forge.armor+(armor.hp||0)+(charm?.hp||0)+(passives.vitality||0);
  return {classId:id,level:st.level,skills,equipped:[...book.equipped],skillDefinitions:tree,maxFlasks:st.maxFlasks,weaponName:weapon.name,passives,
    stats:{maxHp:hp,maxStamina:110+2*(st.level-1)+(charm?.stamina||0)+(passives.stamina||0),
      maxMana:id==='mage'?100+(st.level-1)*2+(passives.mana||0):0,attack:25+3.5*(st.level-1)+5*st.forge.weapon+(weapon.attack||0),
      defense:Math.min(.55,(2*st.forge.armor+(armor.defense||0))/100),speed:263,staminaRegen:32*(1+((skills.long_breath||0)*.07)),
      manaRegen:id==='mage'?6.4:0,poise:1+(passives.poise||0)+(weapon.poiseBonus||0)}};
}
