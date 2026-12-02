import {chapterBossGraph} from './chapterBossMoves';
import worldData from './world-content.json';
import combatData from './combat-content.json';
import storyData from './story-content.json';
import {herlGraph} from './herlMoves';
import type {BossGraph} from '../game/ai/BossMoveGraph';
import type { ClassId, Difficulty, EnemyDefinition, EnemyAttackSpec, EnemyRole, EnemyTier, SkillDefinition } from '../shared/types';

export interface Spot {x:number; y:number}
export interface TownDefinition {
  id:string; name:string; art:string; district:string; faction:string; level:number; requires:string|null;
  rumor:string; inn:string; gate:string; guild:string; people:string[]; peoplePositions:Record<string,Spot>;
  width:number; board:Spot; innSpot:Spot; gateSpot:Spot; spawn:Spot; grace:Spot & {name:string}; background:string;
}
export interface RoomObject extends Spot {id:string; name:string; prop:string; message:string; optional?:true}
type FoePlacement=Spot & {type:string;pack:number};
export interface RoomDefinition {
  key:string; sceneId:string; name:string; exits:string[]; foes:FoePlacement[];
  waves?:boolean; legacyFoes?:FoePlacement[]; reinforcements?:FoePlacement[]; rewardScale?:{xp:number;runes:number};
  feature?:string; forkHint?:string; optional?:boolean; chief?:boolean; width?:number; objects?:RoomObject[];
  escort?:{name:string;body:string;start:number;end:number;y:number};
}
export interface DungeonDefinition {
  id:string; name:string; region:string; town:string; mission:string; level:number; chapter:number; side:boolean;
  boss?:string; elite?:string; hook:string; rooms:RoomDefinition[]; firstXP:number; bossXP:number;
  firstItem:string; salvage:string; requirements?:string[];
}
export type ChapterLine=string|({text:string;whenTrue:string}&({flag:string}|{claim:string}));
export interface QuestDefinition {
  id:string; title:string; host:string; town:string; dungeon:string; side:boolean; requires:string|null;
  conversation?:{arrive?:ChapterLine;active:ChapterLine;ready:ChapterLine;depart?:ChapterLine;settled:ChapterLine};
  returnObjective?:string;
  brief:string; report:string; reward:{xp:number;runes:number;skillPoints:number;item?:string;shards?:number};
}
export interface ItemDefinition {
  id:string;name:string;kind:string;description:string;effect?:string;power?:number;price?:number;sell?:number;attack?:number;
  defense?:number;hp?:number;stamina?:number;classId?:string;poiseBonus?:number;requiresBoss?:string;rarity?:string;
}
export interface NpcDefinition {
  id:string;name:string;role:string;title:string;body?:string;portrait?:string;
  dialogue:{greeting:string;topics:Array<{title:string;text:string;requiresBoss?:string}>};
  branches:Array<{id:string;label:string;response:string;flag:string;requiresBoss?:string}>;
  shop?:string[];sideQuest?:{id:string;name:string;objective:string;requires:string[];reward:{runes:number;skillPoints:number}};
  classDialogues?:Record<string,{greeting:string;topic:string;text:string}>;
}
interface OriginalMove {
  name:string;type:string;windup:number;cooldown:number;range:number;damage:number;phase?:number;radius?:number;speed?:number;
  interval?:number;projectiles?:number;spread?:number;hits?:number;summon?:string;count?:number;targeted?:boolean;width?:number;color?:string;
}
interface OriginalEnemy {
  id:string;name:string;kind?:string;hp:number;damage:number;speed:number;range?:number;poise:number;xp:number;reward:number;
  color:string;scale:number;telegraph?:number;attackCooldown?:number;block?:number;altitude?:number;projectileSpeed?:number;
  shots?:number;comboHits?:number;tier?:string;elite?:boolean;boss?:boolean;description?:string;phaseAt?:number;phaseName?:string;phaseGuard?:number;
  intro?:string;defeat?:string;lore?:string;relic?:string;fieldMove?:OriginalMove;moves?:OriginalMove[];
  signature?:{id:string;name:string;tell:string;counter:string;reward:string};
}
export interface BossDefinition extends EnemyDefinition {
  graph?:BossGraph; relic?:string; tell?:string; counter?:string; signatureName?:string; phaseGuard?:number;
}
const kinds:Record<string,EnemyAttackSpec['kind']>={sweep:'melee',slam:'slam',charge:'charge',projectile:'bolt',beam:'beam',nova:'ring',combo:'combo',summon:'summon'};
function moveSpec(e:OriginalEnemy,m:OriginalMove,i:number):EnemyAttackSpec {
  const kind=kinds[m.type]||'melee';
  return {id:e.id+'-'+i,name:m.name,kind,windup:m.windup,active:kind==='charge'?.43:kind==='combo'?(m.hits??2)*(m.interval??.25):.15,
    recovery:kind==='charge'||kind==='slam'?1.05:kind==='bolt'?.72:.83,cooldown:m.cooldown,damage:m.damage,range:m.range,depth:m.width??(kind==='melee'?36:51),
    radius:m.radius,speed:m.speed||e.projectileSpeed,hits:m.hits,interval:m.interval,projectiles:m.projectiles,spread:m.spread,summon:m.summon,count:m.count,
    minPhase:m.phase??1,targeted:m.targeted,color:m.color||e.color};
}
function asEnemy(e:OriginalEnemy):BossDefinition {
  const role:EnemyRole=e.boss?'boss':e.kind as EnemyRole;
  const firstType=role==='ranged'?'projectile':role==='caster'?'slam':role==='charger'||role==='flier'?'charge':e.comboHits?'combo':'sweep';
  const defaultMove:OriginalMove={name:e.name+' · '+({ranged:'瞄射',caster:'结印',charger:'冲锋',flier:'俯冲',shield:'盾击',melee:'斩击',boss:'誓击'}[role]),
    type:firstType,windup:e.telegraph??.8,damage:e.damage,range:e.range??120,cooldown:e.attackCooldown??2,phase:1,projectiles:e.shots||1,
    speed:e.projectileSpeed,hits:e.comboHits,interval:.3,targeted:role==='caster'?true:undefined,radius:role==='caster'?86:undefined};
  const moves=(e.moves||[defaultMove,...(e.fieldMove?[e.fieldMove]:[])]).map((m,i)=>moveSpec(e,m,i));
  if(e.id==='rootwarden')moves.push({id:'rootwarden-thorn',name:'远根叩地',kind:'slam',windup:1.16,active:.16,recovery:1.14,cooldown:4.2,damage:26,range:930,depth:43,radius:85,targeted:true,minPhase:1,color:e.color});
  if(e.signature)moves.push({id:e.id+'-rite',name:e.signature.name,kind:'ritual',windup:1.15,active:5.3,recovery:1.5,cooldown:9.7,damage:e.damage,
    range:1250,depth:120,mechanic:e.signature.id,minPhase:1,color:e.color});
  const material:EnemyDefinition['material']=e.id==='rootwarden'||e.id==='rootguard'?'wood':
    e.id==='ashbone'||e.id==='frostdead'?'bone':role==='shield'?'metal':
    role==='flier'||role==='caster'?'spirit':'flesh';
  return {id:e.id,name:e.name,graph:e.id==='rootwarden'?herlGraph:chapterBossGraph(e.id,moves),kind:role,material,visualId:e.boss?e.id:role,hp:e.hp,damage:e.damage,speed:e.speed,range:e.range??240,poise:e.poise,
    xp:e.xp,reward:e.reward,scale:e.scale,color:e.color,tier:e.tier as EnemyTier|undefined,elite:e.elite,boss:e.boss,block:e.block,altitude:e.altitude,description:e.description,
    phaseAt:e.phaseAt,phaseName:e.phaseName,phaseGuard:e.phaseGuard,intro:e.intro,defeat:e.defeat,lore:e.lore,moves,signature:e.signature?.id,relic:e.relic,
    tell:e.signature?.tell,counter:e.signature?.counter,signatureName:e.signature?.name};
}
const foes=Object.values(combatData.enemies).map(asEnemy);
const chiefs=Object.values(combatData.bosses).map(asEnemy);
const indexById=<T extends {id:string}>(list:T[]):Record<string,T>=>Object.fromEntries(list.map(v=>[v.id,v]));
const classes=combatData.classes as Record<ClassId,{id:ClassId;name:string;resourceName:string;startWeapon:string;description:string;branches:string[];initialSkills:string[];initialHotbar:Array<string|null>}>;
export const content={
  towns:worldData.towns as Record<string,TownDefinition>, regions:worldData.regions as Record<string,(typeof worldData.regions)['ashwood']>,
  dungeons:worldData.dungeons as Record<string,DungeonDefinition>, quests:worldData.quests as Record<string,QuestDefinition>,
  skills:combatData.skills as Record<string,SkillDefinition>, enemies:indexById([...foes,...chiefs]),bosses:indexById(chiefs),classes,
  difficulties:combatData.difficulties as Record<Difficulty,(typeof combatData.difficulties)['standard']>,
  items:storyData.items as Record<string,ItemDefinition>,npcs:storyData.npcs as unknown as Record<string,NpcDefinition>,
  chronicleAftermath:storyData.chronicleAftermath as Record<string,Record<string,string>>,contractAftermath:storyData.contractAftermath as Record<string,string>,
  chronicles:storyData.chronicles,recipes:storyData.recipes as Record<string,(typeof storyData.recipes)['river_temper']>,
  endings:storyData.endings as Record<string,(typeof storyData.endings)['break']>,opening:storyData.opening,tutorial:storyData.tutorial,
};
export function validateContent(): string[]{
  const errors:string[]=[];
  for(const [classId,c] of Object.entries(content.classes)){
    const tree=Object.values(content.skills).filter(s=>s.classId===classId);
    if(tree.length!==30||tree.filter(s=>s.kind==='active').length!==24)errors.push('职业传承数量 '+classId);
    for(const id of c.initialSkills)if(!tree.some(s=>s.id===id))errors.push('初始技能 '+id);
    if(c.initialHotbar.length!==5||c.initialHotbar.some((id,i)=>id!==null&&(!c.initialSkills.includes(id)||content.skills[id]?.kind!=='active'||!!content.skills[id]?.ultimate!==(i===4))))errors.push('初始装备槽 '+classId);
    for(const s of tree)if(s.prerequisites?.some(id=>!content.skills[id])||s.requiresBoss&&!content.bosses[s.requiresBoss])errors.push('技能前置 '+s.id);
  }
  for(const t of Object.values(content.towns)){
    for(const id of t.people){const p=t.peoplePositions[id];if(!content.npcs[id]||!p||p.x<38||p.x>t.width-38||p.y<332||p.y>566)errors.push('居民或位置 '+t.id+'/'+id);}
    if(t.requires&&!content.quests[t.requires])errors.push('驿路前置 '+t.id);
  }
  for(const n of Object.values(content.npcs))if(n.shop?.some(id=>!content.items[id]))errors.push('货架 '+n.id);
  for(const e of Object.values(content.enemies)){
    if(!(e.hp>0&&e.speed>0&&e.poise>0)||e.moves.length<2||e.moves.some(m=>!(m.windup>0&&m.recovery>0&&m.cooldown>0&&m.range>0)||m.summon&&!content.enemies[m.summon]))errors.push('敌人动作 '+e.id);
  }
  for(const q of Object.values(content.quests)){
    const visited=new Set<string>();let id:string|null=q.id;
    while(id&&!visited.has(id)){visited.add(id);id=content.quests[id]?.requires||null;}
    if(id)errors.push('委托前置成环 '+q.id);
  }
  for(const d of Object.values(content.dungeons)){
    const q=content.quests[d.mission],t=content.towns[d.town];
    if(!q||!t?.people.includes(q.host)||q.dungeon!==d.id||q.requires&&!content.quests[q.requires]||!content.regions[d.region])errors.push('远征委托 '+d.id);
    if(!content.enemies[d.boss||d.elite||'']||d.rooms.length<3||d.rooms.length>6)errors.push('首领或房间 '+d.id);
    const objects=d.rooms.flatMap(r=>(r.objects||[]).map(o=>o.id));
    if(!content.items[d.salvage]||!content.items[d.firstItem]||d.rooms.filter(r=>r.chief).length!==1||new Set(d.rooms.map(r=>r.key)).size!==d.rooms.length||
      d.requirements?.some(id=>id!=='escorted'&&!objects.includes(id)))errors.push('远征目标或掉落 '+d.id);
    const seen=new Set<string>(),pending=[d.rooms[0]?.key];
    while(pending.length){const k=pending.pop();if(!k||seen.has(k))continue;const r=d.rooms.find(v=>v.key===k);if(!r){errors.push('房门 '+d.id+'/'+k);continue;}seen.add(k);pending.push(...r.exits);}
    if(seen.size!==d.rooms.length)errors.push('孤立房间 '+d.id);
    for(const r of d.rooms)for(const f of [...r.foes,...r.reinforcements??[]])if(!content.enemies[f.type])errors.push('敌人 '+f.type);
  }
  return errors;
}
