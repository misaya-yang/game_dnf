/** Actual learning controls, exact earned Q1 save, then real C or V via 60Hz input.
 * Mocked hooks preserve component state; this is not browser evidence. */
import {afterAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import type {ReactElement} from 'react';
import {Skills} from '../../src/ui/Skills';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';

const hooks=vi.hoisted(()=>({i:0,state:new Map<number,unknown>()}));
vi.mock('react',async read=>({...await read<typeof import('react')>(),
 useEffect:()=>{},useRef:<T>(current:T)=>({current}),
 useState:<T>(start:T|(()=>T))=>{
  const index=hooks.i++;if(!hooks.state.has(index))hooks.state.set(index,typeof start==='function'?(start as ()=>T)():start);
  return [hooks.state.get(index) as T,(v:T)=>{hooks.state.set(index,v);}];
 }
}));
type Button={children?:unknown;onClick?:()=>void;disabled?:boolean;'data-learn-slot'?:string};
function screen(){
 hooks.i=0;const out=new Map<string,Button>();
 function visit(x:unknown){
  if(Array.isArray(x)){for(const a of x)visit(a);return;}
  if(!x||typeof x!=='object'||!('type' in x))return;
  const {type,props}=x as ReactElement<Button&Record<string,unknown>>;
  if(type==='button')for(const k of ['data-skill','data-learn','aria-label','data-build-load'])if(props[k]!=null)out.set(k+':'+props[k],props);
  if(typeof type!=='function')visit(props.children);
 }
 visit(Skills());return out;
}
const cases=[
 {id:'swordsman',file:'sword',sha:'b117679cfc921a95d14c76b5f59e26e5dddede283111b47bbc52cc45dbc53f95',abilities:['ember_hook','ember_lance'],imprint:'pursuit',walk:40,wait:0},
 {id:'mage',file:'mage',sha:'d5473ace330851ae019f614c38e395e8a6c536cffd914a27d3d31785493919c2',abilities:['ice_mirror','storm_lance'],imprint:'counter',walk:40,wait:0},
] as const;
type Profile=(typeof cases)[number];
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const oldTrace=process.env.ASHEN_LEARN_PARENT==='1',traces:unknown[]=[];
function game(p:Profile){
 let bytes=readFileSync(new URL('./fixtures/equip-growth-'+p.file+'-greyharbor.raw.json',import.meta.url),'utf8'),writes=0;
 expect(sha(bytes)).toBe(p.sha);
 const store={getItem:(k:string)=>k===SAVE_KEY?bytes:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY){bytes=v;writes++;}}};
 const c=Campaign.load(store)!;expect(c.missionStatus('q1')).toBe('complete');expect(c.state.classId).toBe(p.id);expect(c.state.level).toBe(4);
 expect(c.travelTown('sanctuary')).toBe(true);const keeper=c.currentTown().peoplePositions.keeper;
 c.setTownPosition(keeper.x,keeper.y,true);expect(c.chooseRootImprint(p.imprint)).toBe(true);
 expect(c.currentBook().points).toBe(8);expect(c.currentBook().equipped.slice(4)).toEqual([null,null]);
 runtime.campaign=c;runtime.training=false;
 return {c,store,disk:()=>bytes,writes:()=>writes};
}
function learnThroughUi(skill:string,aim:boolean){
 if(aim)screen().get('aria-label:V 槽 · 空槽，选择装入')!.onClick!();
 screen().get('data-skill:'+skill)!.onClick!();
 return screen().get('data-learn:'+skill)!;
}
function fight(c:Campaign,p:Profile,key:string,recipe={walk:p.walk,wait:p.wait,side:0,follow:-1} as {walk:number;wait:number;side:number;follow:number}){
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});
 const io=new InputController(new EventTarget() as Window),t=recipe.walk+recipe.wait,actor=sim.player;
 const hits:unknown[]=[],hurts:unknown[]=[],paid:unknown[]=[],ward:unknown[]=[],links:unknown[]=[],edges:unknown[]=[];
 const set=(f:number,k:string,b:boolean)=>{io.setKey(k,b);edges.push([f,k,b]);};
 try{
  set(0,'KeyD',true);if(recipe.side)set(0,'KeyS',true);let cost=-1,entry:unknown;
  for(let f=0;f<t+84;f++){
   if(f===recipe.walk)set(f,'KeyD',false);
   if(recipe.side&&f===recipe.side)set(f,'KeyS',false);
   if(f===recipe.follow){set(f,'KeyE',true);set(f,'KeyE',false);}
   if(f===t){entry=[actor.x,actor.y,actor.hp,sim.enemies.map(e=>[e.uid,e.x,e.y,e.hp])];set(f,key,true);set(f,key,false);}
   sim.update(1/60,io.sample());
   if(f===t)cost=p.id==='mage'?actor.maxMana-actor.mana:actor.maxStamina-actor.stamina;
   for(const e of sim.drainEvents()){
    if(e.type==='action'&&e.phase==='start'&&e.actorId==='player')paid.push([f,e.moveId]);
    if(e.type==='hit'&&e.actorId==='player')hits.push([e.moveId,e.targetId,e.amount]);
    if(e.type==='hit'&&e.targetId==='player')hurts.push([e.moveId,e.amount]);
    if(e.phase==='ward-absorb')ward.push([e.moveId,e.targetId,e.amount]);
    if(e.kind==='tether'&&e.actorId==='player')links.push([e.moveId,e.targetId,e.phase]);
   }
  }
  return {entry,edges,cost,paid,hits,hurts,ward,links};
 }finally{io.dispose();sim.dispose();}
}
beforeEach(()=>{hooks.state.clear();runtime.campaign=null;runtime.training=false;});
describe('首通回城，选择空 V 槽后的一次领悟要兑现为真实新招',()=>{
 for(const p of cases)for(const skill of p.abilities)it(p.id+' '+skill+' 在选中 V 后学习，冷读仍对键',()=>{
  const {c,store,disk,writes}=game(p),initial=disk(),ui=learnThroughUi(skill,true);
  expect(disk()).toBe(initial);expect(ui.disabled).toBe(false);
  expect(ui['data-learn-slot']).toBe(oldTrace?undefined:'V');
  const n=writes();ui.onClick!();expect(writes()).toBe(n+1);
  expect(c.currentBook().points).toBe(8-content.skills[skill].cost);
  expect(c.currentBook().equipped.slice(4)).toEqual(oldTrace?[skill,null]:[null,skill]);
  const townSave=disk(),cold=Campaign.load(store)!;expect(cold.currentBook().equipped).toEqual(c.currentBook().equipped);
  expect(cold.enterDungeon('rootcourt')).toBe(true);
  const run=Campaign.load(store)!;
  const v=fight(run,p,'KeyV'),controlC=fight(run,p,'KeyC');
  const winning=oldTrace?controlC:v,missing=oldTrace?v:controlC;
  expect(winning.paid).toEqual([[p.walk+p.wait,skill]]);
  expect(winning.cost).toBe(p.id==='mage'?content.skills[skill].mana:content.skills[skill].stamina);
  expect(missing.paid).toEqual([]);expect(missing.hits).toEqual([]);expect(missing.cost).toBe(0);
  expect(missing.entry).toEqual(winning.entry);
  const effects={ember_hook:[[skill,'path/mob0',46]],ember_lance:[[skill,'path/mob0',85],[skill,'path/mob1',78]],ice_mirror:[],storm_lance:[[skill,'path/mob0',78],[skill,'path/mob1',78]]};
  expect(winning.hits).toEqual(effects[skill]);
  if(skill==='ember_hook')expect(winning.links).toEqual([[skill,undefined,'mark'],[skill,undefined,'pulse']]);
  traces.push({source:p.sha,hero:p.id,skill,eq:run.getLoadout().equipped,uiTarget:ui['data-learn-slot']??null,
   v,controlC,townSaveSHA256:sha(townSave)});
 });
 it.each(cases)('$id：同一个所选键，敌阵散开时两种早期领悟的实际后果',p=>{
  const out=p.abilities.map(skill=>{
   hooks.state.clear();const {c,store}=game(p),ui=learnThroughUi(skill,true);ui.onClick!();
   const cold=Campaign.load(store)!;expect(cold.enterDungeon('rootcourt')).toBe(true);
   const room=Campaign.load(store)!;expect(room.currentRoom()?.key).toBe('path');
   // Re-time only the sword pressure replay for FR1.1, keeping both
   // builds on the exact same physical inputs and the original outcomes.
   const recipe=p.id==='swordsman'
     ? (oldTrace?{walk:60,wait:30,side:13,follow:104}:{walk:58,wait:43,side:9,follow:113})
     : {walk:60,wait:30,side:0,follow:-1};
   const r=fight(room,p,oldTrace?'KeyC':'KeyV',recipe);
   return {skill,r};
  });
  const [control,pierce]=out.map(x=>x.r);
  expect(control.entry).toEqual(pierce.entry);expect(control.edges).toEqual(pierce.edges);
  expect(control.hurts).toEqual([]);expect(pierce.hurts).toEqual([['thornhound-0',18]]);
  if(p.id==='swordsman'){
   expect(control.hits).toEqual([['ember_hook','path/mob0',46],['sky_break','path/mob0',54]]);
   expect(pierce.hits).toEqual([['ember_lance','path/mob0',85]]);
  }else{
   expect(control.ward).toEqual([['ward','path/mob1',18.48]]);
   expect(pierce.hits).toEqual([]);
  }
  traces.push({source:p.sha,hero:p.id,late:out});
 });
 it.each(cases)('$id：普通领悟照旧；V 已占或过界不扣，V 初招升阶不自动搬',p=>{
  if(oldTrace)return;
  const {c,disk}=game(p),skill=p.abilities[0],other=p.abilities[1];
  const first=learnThroughUi(skill,false);expect(first['data-learn-slot']).toBeUndefined();first.onClick!();
  expect(c.currentBook().equipped.slice(4)).toEqual([skill,null]);
  const stale=learnThroughUi(other,true);expect(stale['data-learn-slot']).toBe('V');
  expect(c.equipSkill(skill,5)).toBe(true);const snap=disk();
  stale.onClick!();
  expect(disk()).toBe(snap);expect(c.currentBook().skills[other]||0).toBe(0);
  expect(c.learn(other,-1)).toBe(false);expect(c.learn(other,6)).toBe(false);expect(c.learn(other,4.5)).toBe(false);
  expect(c.learn(skill,4)).toBe(false);expect(disk()).toBe(snap);
  expect(c.learn(skill)).toBe(true);expect(c.currentBook().skills[skill]).toBe(2);expect(c.currentBook().equipped.slice(4)).toEqual([null,skill]);
  expect(c.learn(other)).toBe(true);expect(c.currentBook().equipped.slice(4)).toEqual([other,skill]);
 });
 it('纯被动仍只领悟，被拒绝的定向被动不能扣费',()=>{
  if(oldTrace)return;
  const {c,disk}=game(cases[0]),s='living_ember';
  const before=disk();expect(c.learn(s,5)).toBe(false);expect(disk()).toBe(before);
  const p=learnThroughUi(s,true);expect(p['data-learn-slot']).toBeUndefined();p.onClick!();
  expect(c.currentBook().skills[s]).toBe(1);expect(c.currentBook().equipped.slice(4)).toEqual([null,null]);
 });
});
afterAll(()=>{const p=process.env.ASHEN_LEARN_TRACE;if(p)writeFileSync(p,JSON.stringify(traces,null,2)+'\n');});
