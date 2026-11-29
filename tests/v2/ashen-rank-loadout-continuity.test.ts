import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';
import type {ClassId} from '../../src/shared/types';

const cases=[
 {id:'swordsman',file:'sword',sha:'b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95',off:'ember_lance',swap:'swallow_blades',first:'ember_hook',imprint:'pursuit',walk:51,wait:0},
 {id:'mage',file:'mage',sha:'d5473ace330851ae019f614c38e395e8a6c536cffd914a27d3d31785493919c2',off:'storm_lance',swap:'kiln_fan',first:'ice_mirror',imprint:'counter',walk:86,wait:4},
] as const;
type Profile=(typeof cases)[number];

function configure(x:Profile,mode:'rank-only'|'new-choice'|'explicit'){
 // Raw profiles are actual completed first commissions from independent Q1 browser runs.
 const raw=readFileSync(new URL('./fixtures/equip-growth-'+x.file+'-greyharbor.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(x.sha);
 let save=raw;
 const store={getItem:(key:string)=>key===SAVE_KEY?save:null,setItem:(key:string,value:string)=>{if(key===SAVE_KEY)save=value;}};
 let c=Campaign.load(store)!;expect(c.state.classId).toBe(x.id satisfies ClassId);
 expect(c.missionStatus('q1')).toBe('complete');expect(c.state.level).toBe(4);expect(c.currentBook().points).toBe(8);
 expect(c.travelTown('sanctuary')).toBe(true);
 const npc=content.towns.sanctuary.peoplePositions.keeper;c.setTownPosition(npc.x,npc.y,true);
 expect(c.chooseRootImprint(x.imprint)).toBe(true);
 const first=c.currentBook().equipped[0]!;
 expect(c.saveBuild(0)).toBe(true);
 expect(c.learn(x.off)).toBe(true);
 expect(c.currentBook().equipped[4]).toBe(x.off); // first learning retains auto-equip
 expect(c.saveBuild(2)).toBe(true);expect(c.loadBuild(0)).toBe(true);
 expect(c.equipSkill(first,4)).toBe(true);expect(c.learn(x.swap)).toBe(true);expect(c.equipSkill(x.swap,5)).toBe(true);
 const reserved=[...c.currentBook().equipped];expect(reserved[0]).toBeNull();expect(reserved.slice(1).every(Boolean)).toBe(true);
 expect(c.saveBuild(1)).toBe(true);expect(c.loadBuild(2)).toBe(true);
 expect(c.currentBook().equipped[4]).toBe(x.off);
 expect(c.loadBuild(1)).toBe(true);expect(c.getLoadout().equipped).toEqual(reserved);
 if(mode==='explicit')expect(c.equipSkill(x.off,0)).toBe(true);
 const oldPoints=c.currentBook().points;
 expect(c.learn(x.off)).toBe(true);
 expect(c.currentBook().skills[x.off]).toBe(2);expect(c.currentBook().points).toBe(oldPoints-content.skills[x.off].cost);
 expect(c.currentBook().builds[1]).toEqual(reserved);
 const onRank=[...c.getLoadout().equipped];
 if(mode==='new-choice'){
  expect(c.learn(x.first)).toBe(true);expect(c.currentBook().skills[x.first]).toBe(1);
  expect(c.saveBuild(1)).toBe(true);expect(c.loadBuild(0)).toBe(true);expect(c.loadBuild(1)).toBe(true);
 }
 c=Campaign.load(store)!;const townLoadout=[...c.getLoadout().equipped];
 expect(c.enterDungeon('rootcourt','standard')).toBe(true);
 c=Campaign.load(store)!;expect(c.getLoadout().equipped).toEqual(townLoadout);
 expect(c.state.run?.id).toBe('run-2');expect(c.currentRoom()?.key).toBe('path');
 expect(c.rootImprint()).toBe(x.imprint);expect(c.state.inventory.rootseal).toBe(1);
 return {c,reserved,onRank,townLoadout};
}

function sameQ(c:Campaign,x:Profile){
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});
 const io=new InputController(new EventTarget() as Window);const p=sim.player;
 const actions:string[]=[],hits:[string,string,number][]=[],absorbed:number[]=[],hitBy:[string,number][]=[];
 try{
  io.setKey('KeyD',true);
  const q=x.walk+x.wait;
  let spent=NaN;
  for(let f=0;f<q+135;f++){
   if(f===x.walk)io.setKey('KeyD',false);
   if(f===q){io.setKey('KeyQ',true);io.setKey('KeyQ',false);}
   sim.update(1/60,io.sample());
   if(f===q)spent=x.id==='mage'?p.maxMana-p.mana:p.maxStamina-p.stamina;
   for(const e of sim.drainEvents()){
    if(e.actorId==='player'&&e.type==='action'&&e.phase==='start')actions.push(e.moveId!);
    if(e.actorId==='player'&&e.type==='hit')hits.push([e.moveId!,e.targetId!,e.amount!]);
    if(e.actorId==='player'&&e.type==='action'&&e.phase==='ward-absorb')absorbed.push(e.amount!);
    if(e.targetId==='player'&&e.type==='hit')hitBy.push([e.moveId!,e.amount!]);
   }
  }
  return {actions,hits,absorbed,hitBy,spent};
 }finally{io.dispose();sim.dispose();}
}

describe('升阶和装配是不同的操作，共用一个按键的打法需要明确选择',()=>{
 it.each(cases)('$id 保留 Q 空位，首次学的新招冷读后在第2趟实战占 Q',x=>{
  const {c,onRank,reserved,townLoadout}=configure(x,'new-choice'),f=sameQ(c,x);
  expect(f.actions).toEqual([x.first]); // Old source actually casts the different learned-but-unbound rank-up.
  expect(onRank).toEqual(reserved);
  expect(townLoadout).toEqual([x.first,...reserved.slice(1)]);
  expect(f.spent).toBe(x.id==='mage'?16:15);expect(f.hitBy).toEqual([]);
  if(x.id==='mage')expect(f.absorbed).toEqual([18.48]); // not a cosmetic cast: absorbs the actual lunge
  else expect(f.hits).toEqual([['ember_hook','path/mob0',46]]);
 });
 it.each(cases)('$id 单纯升阶后的保留空位不会开招或扣资源',x=>{
  const {c}=configure(x,'rank-only'),f=sameQ(c,x);
  expect(f.actions).toEqual([]);expect(f.spent).toBe(0);
  if(x.id==='mage')expect(f.hitBy).toEqual([['thornhound-0',18]]);
 });
 it.each(cases)('$id 明确装入旧招才改变 Q，已装招升阶仍保留原槽和实战伤害',x=>{
  const {c,onRank,reserved}=configure(x,'explicit'),f=sameQ(c,x);
  expect(onRank).toEqual([x.off,...reserved.slice(1)]);
  expect(f.actions).toEqual([x.off]);
  expect(f.spent).toBe(x.id==='mage'?15:18);
  expect(f.hits).toEqual(x.id==='mage'
   ?[['storm_lance','path/mob1',78]]
   :[['ember_lance','path/mob0',100],['ember_lance','path/mob1',78]]);
 });
});
