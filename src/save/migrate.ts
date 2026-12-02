import {migrateSkillSlots} from '../domain/skillSlots';
import {content} from '../data/content';
import {freshState,initialBook,classIds,creditXP} from '../domain/progression';
import type {CampaignState,Earnings,Expedition,MissionStatus,RunResult} from '../domain/types';
import type {ClassId,CombatCheckpoint,Difficulty} from '../shared/types';

type Fields=Record<string,unknown>;
const obj=(v:unknown):Fields=>v&&typeof v==='object'&&!Array.isArray(v)?v as Fields:{};
const list=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const str=(v:unknown,d='')=>typeof v==='string'?v:d;
const num=(v:unknown,d=0)=>typeof v==='number'&&Number.isFinite(v)?v:d;
const integer=(v:unknown,d=0)=>Math.max(0,Math.floor(num(v,d)));
const bounded=(v:unknown,lo:number,hi:number,d:number)=>Math.min(hi,Math.max(lo,num(v,d)));
const strings=(v:unknown):string[]=>[...new Set(list(v).filter((x):x is string=>typeof x==='string'))];
const totals=(v:unknown)=>Object.fromEntries(Object.entries(obj(v)).filter(([,n])=>typeof n==='number'&&n>0).map(([id,n])=>[id,integer(n)]));
const truths=(v:unknown):Record<string,boolean>=>Object.fromEntries(Object.entries(obj(v)).filter(([,n])=>n===true).map(([k])=>[k,true]));
const difficulty=(v:unknown):Difficulty=>v==='challenge'||v==='explore'?v:'standard';
const classId=(v:unknown):ClassId=>v==='mage'?'mage':'swordsman';
const point=(v:unknown,fallback:{x:number;y:number})=>({x:num(obj(v).x,fallback.x),y:bounded(obj(v).y,354,536,fallback.y)});
const missionStatus=(v:unknown):v is MissionStatus=>['active','ready','complete','available','locked'].includes(str(v));
function earned(raw:unknown):Earnings{const r=obj(raw);return {xp:integer(r.xp),runes:integer(r.runes),sp:integer(r.sp),drops:totals(r.drops)};}
function normalizeBook(id:ClassId,raw:Fields,buildData:unknown,fallbackPoints=2){
  const book=initialBook(id),learned=totals(raw.skills);
  for(const [key,rank] of Object.entries(learned)){
    const s=content.skills[key];if(s?.classId===id)book.skills[key]=Math.min(rank,s.maxRank);
  }
  const slots=(v:unknown)=>migrateSkillSlots(list(v),book.skills);
  const equipped=raw.equipped??raw.equippedSkills;if(Array.isArray(equipped))book.equipped=slots(equipped);
  const builds=list(buildData||raw.builds);book.builds=[0,1,2].map(i=>Array.isArray(builds[i])?slots(builds[i]):null);
  const weapon=content.items[str(raw.weapon)];if(weapon?.kind==='weapon'&&(!weapon.classId||weapon.classId===id))book.weapon=weapon.id;
  book.points=integer(raw.points??raw.skillPoints,fallbackPoints);return book;
}
function checkpointEnemies(raw:unknown):CombatCheckpoint['enemies']{
  return list(raw).map(rawEnemy=>{
    const e=obj(rawEnemy),hp=Math.max(0,num(e.hp));
    return {uid:str(e.uid),hp,x:num(e.x,560),y:bounded(e.y,332,566,445),phase:integer(e.phase,1),dead:e.dead===true||hp===0};
  }).filter(e=>e.uid);
}
function checkpoint(raw:unknown,room:string,legacy:boolean):CombatCheckpoint|null {
  const o=obj(raw),p=legacy?o:obj(o.player);if(!Object.keys(p).length||!Number.isFinite(p.x)||!Number.isFinite(p.hp))return null;
  const foes=legacy?Object.entries(obj(o.foes)).map(([uid,rawEnemy])=>({...obj(rawEnemy),uid:room+'/'+uid})):list(o.enemies);
  const savedWard=legacy?{}:obj(o.ward),amount=num(savedWard.amount),remaining=num(savedWard.remaining);
  const ward=amount>0&&remaining>0?{ward:{amount,remaining}}:{};
  return {...ward,time:num(o.time),player:{x:num(p.x,177),y:bounded(p.y,332,566,445),hp:Math.max(0,num(p.hp)),stamina:num(p.stamina),mana:num(p.mana),flasks:integer(p.flasks),cooldowns:Object.fromEntries(Object.entries(obj(p.cooldowns)).filter((entry):entry is [string,number]=>typeof entry[1]==='number'&&Number.isFinite(entry[1])&&entry[1]>0))},
    enemies:checkpointEnemies(foes)};
}
function readRun(st:CampaignState,data:Fields,legacy:boolean):Expedition|null{
  const d=content.dungeons[str(data.dungeon)],room=d?.rooms.find(r=>r.key===data.room);if(!d||!room)return null;
  const keep=(v:unknown)=>strings(v).filter(key=>d.rooms.some(r=>r.key===key));
  const path=list(data.path).map(v=>str(v)).filter(key=>d.rooms.some(r=>r.key===key));if(path.at(-1)!==room.key)path.push(room.key);
  const kills:Record<string,string[]>={};
  for(const [key,value] of Object.entries(obj(data.slain)))if(d.rooms.some(r=>r.key===key))kills[key]=strings(value).map(slot=>legacy?key+'/'+slot:slot);
  const roomEnemies:Expedition['roomEnemies']={};
  for(const [key,values] of Object.entries(obj(data.roomEnemies))){
    if(d.rooms.some(r=>r.key===key))roomEnemies[key]=checkpointEnemies(values).filter(e=>e.uid.startsWith(key+'/'));
  }
  const oldEarnings=earned(data.earned);if(legacy)oldEarnings.drops=totals(data.drops);
  return {...(data.chapterWaves===true?{chapterWaves:true as const}:{}),...(data.chapterOneWaves===true?{chapterOneWaves:true as const}:{}),id:legacy?'legacy-'+integer(data.serial,1):str(data.id,'run-'+st.runCounter),dungeon:d.id,room:room.key,origin:d.town,difficulty:difficulty(data.difficulty),
    entryLevel:integer(data.entryLevel??data.level,st.level),path,visited:[...new Set([...keep(data.visited),room.key])],slain:kills,roomEnemies,events:truths(data.events),
    escortX:typeof data.escortX==='number'?data.escortX:null,checkpoint:checkpoint(data.checkpoint,room.key,legacy),earned:oldEarnings,
    maxCombo:integer(data.maxCombo),damageTaken:num(data.damageTaken),seconds:num(data.seconds)};
}
function readResult(st:CampaignState,data:Fields,legacy:boolean,death=false):RunResult{
  const r=st.run!,d=content.dungeons[r.dungeon],reason=death?'death':data.reason==='death'||data.reason==='retreat'?data.reason:'victory';
  return {...r.earned,drops:{...r.earned.drops},runId:r.id,dungeon:d.id,town:r.origin,reason,grade:str(data.grade,reason==='victory'?'A':'败退'),
    first:data.first===true,bonusXP:integer(data.bonusXP),bonusRunes:integer(data.bonusRunes),entryLevel:r.entryLevel,level:integer(data.level,st.level),
    visited:r.visited.length,totalRooms:d.rooms.length,maxCombo:r.maxCombo,damageTaken:r.damageTaken,seconds:r.seconds,mission:d.mission};
}
export function restoreCampaign(raw2:unknown,raw1:unknown):CampaignState|null{
  const two=obj(raw2),one=obj(raw1),v2=two.version===2&&Object.keys(obj(two.books)).length>0,
    legacy=!v2&&one.version===1&&!one.testMode;
  if(!v2&&!legacy)return null;
  const o=v2?two:one,id=classId(o.classId),st=freshState(id,difficulty(o.difficulty)),j=obj(o.journey),hasJourney=Object.keys(j).length>0;
  st.revision=integer(o.revision);st.level=bounded(integer(o.level,1),1,40,1);st.runes=integer(o.runes);
  if(legacy)st.runes+=integer(obj(o.bloodstain).runes);
  st.maxFlasks=bounded(integer(o.maxFlasks,3),1,7,3);
  const forge=obj(o.forge);
  st.forge={weapon:bounded(forge.weapon??o.weaponLevel,0,12,0),armor:bounded(forge.armor??o.armorLevel,0,10,0),flask:bounded(forge.flask??o.flaskLevel,0,8,0)};
  const equipped=obj(o.equipment),books=obj(v2?o.books:o.classLoadouts),oldBuilds=obj(o.builds);
  let budget=integer(o.skillPoints,2);
  if(legacy)for(const [key,n] of Object.entries(totals(o.skills)))if(content.skills[key]?.classId===id)budget+=Math.max(0,n-(st.books[id].skills[key]||0))*(content.skills[key].cost||1);
  for(const cid of classIds){
    const entry=obj(books[cid]),source=legacy&&cid===id?{...entry,skills:o.skills??entry.skills,equipped:o.equippedSkills??entry.equippedSkills,points:o.skillPoints??entry.skillPoints,weapon:equipped.weapon??entry.weapon}:entry;
    st.books[cid]=normalizeBook(cid,source,legacy?oldBuilds[cid]:source.builds,budget);
  }
  st.inventory={...st.inventory,...totals(o.inventory)};
  for(const book of Object.values(st.books))st.inventory[book.weapon]=Math.max(1,st.inventory[book.weapon]||0);
  const armor=str(equipped.armor),charm=str(equipped.charm||equipped.talisman);
  if(content.items[armor]?.kind==='armor'&&st.inventory[armor])st.equipment.armor=armor;
  if(content.items[charm]?.kind==='talisman'&&st.inventory[charm])st.equipment.charm=charm;
  st.flags=Object.fromEntries(Object.entries(obj(o.flags)).filter((p):p is [string,string|boolean]=>typeof p[1]==='string'||typeof p[1]==='boolean'));
  st.claims=truths(o.claims);st.defeated=strings(o.defeated).filter(key=>!!content.bosses[key]);st.clears=totals(legacy?j.clears:o.clears);
  for(const m of Object.values(content.quests)){
    let status=v2?obj(o.quests)[m.id]:st.flags[(m.side?'contract_':'mission_')+m.id];
    const d=content.dungeons[m.dungeon];
    if(legacy&&!m.side&&!status&&(st.flags['quest_'+m.id]||!hasJourney&&st.defeated.includes(d.boss||'')))status='complete';
    if(missionStatus(status)&&!['available','locked'].includes(status))st.quests[m.id]=status;
    if(status==='complete')st.claims['quest:'+m.id]=true;
    if(st.clears[d.id]||!hasJourney&&legacy&&((d.boss&&st.defeated.includes(d.boss))||m.side&&status==='complete')){
      st.clears[d.id]=Math.max(1,st.clears[d.id]||0);st.claims['first:'+d.id]=true;
    }
  }
  for(const [id,r] of Object.entries(content.recipes))if(st.flags['crafted_'+id]||st.inventory[r.output])st.claims['craft:'+id]=true;
  if(st.flags.sidequest_names)st.claims.names=true;
  let availableXP=integer(o.xp);
  if(legacy&&!hasJourney)for(let level=1;level<st.level;level++)availableXP-=85+40*(level-1)+3*(level-1)**2;
  creditXP(st,Math.max(0,availableXP));
  const desired=str(v2?o.town:j.town||o.region);
  st.town=content.towns[desired]?desired:Object.values(content.towns).filter(t=>!t.requires||st.quests[t.requires]==='complete').at(-1)?.id||'sanctuary';
  st.townPosition=point(legacy?j.townPosition:o.townPosition,content.towns[st.town].spawn);
  st.visitedTowns=[...new Set([...strings(v2?o.visitedTowns:o.visited).filter(key=>!!content.towns[key]),st.town])];
  st.runCounter=integer(legacy?j.serial:o.runCounter);st.trackedQuest=str(legacy?j.tracked:o.trackedQuest)||null;
  st.lore=strings(o.lore);st.tutorial=strings(o.tutorial);st.kills=integer(o.kills);st.deaths=integer(o.deaths);st.playtime=num(o.playtime);
  st.ending=content.endings[str(o.ending)]?str(o.ending):null;
  const settings=obj(o.settings);for(const key of Object.keys(st.settings) as Array<keyof typeof st.settings>)if(typeof settings[key]==='boolean')st.settings[key]=settings[key] as boolean;
  if(typeof settings.dangerAssist==='boolean')st.settings.dangerAssist=settings.dangerAssist;
  if(typeof settings.damageNumbers==='boolean')st.settings.damageNumbers=settings.damageNumbers;
  const rawRun=obj(legacy?j.run:o.run);st.run=readRun(st,rawRun,legacy);
  if(st.run){
    st.route='dungeon';const result=obj(legacy?rawRun.settlement:o.result);
    if(Object.keys(result).length||rawRun.retry===true||st.run.checkpoint?.player.hp===0){
      st.route='results';st.result=readResult(st,result,legacy,rawRun.retry===true||st.run.checkpoint?.player.hp===0);st.run.checkpoint=null;
    }
  }else if(Object.keys(rawRun).length){st.flags.recoveredRun=true;}
  if(legacy)st.flags.importedLegacy=true;
  return st;
}
