/** Start with actual native-earned Greyharbor archives, spend ordinary points,
 * and lose a real fixed-step battle. Then follow the game's Results actions.
 * React model/engine acceptance only, not newly collected Chromium footage. */
import {afterAll,afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import type {ReactElement} from 'react';
import {Campaign} from '../../src/domain/Campaign';
import {initialBook} from '../../src/domain/progression';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';
import {Results} from '../../src/ui/Results';
import {Skills} from '../../src/ui/Skills';

const model=vi.hoisted(()=>({module:'',i:0,state:new Map<string,unknown>()}));
vi.mock('react',async load=>({...await load<typeof import('react')>(),
 useEffect:()=>{},useRef:<T>(current:T)=>({current}),
 useState:<T>(value:T|(()=>T))=>{
  const k=model.module+':'+model.i++;
  if(!model.state.has(k))model.state.set(k,typeof value==='function'?(value as ()=>T)():value);
  return [model.state.get(k) as T,(v:T)=>{model.state.set(k,v);}];
 }
}));
type P=Record<string,unknown>&{children?:unknown;onClick?:()=>void;disabled?:boolean};
function view(tree:()=>unknown){
 const buttons=new Map<string,P>(),text:string[]=[];
 function visit(v:unknown){
  if(typeof v==='string'||typeof v==='number'){text.push(String(v));return;}
  if(Array.isArray(v)){for(const child of v)visit(child);return;}
  if(!v||typeof v!=='object'||!('type' in v))return;
  const {props,type}=v as ReactElement<P>;
  if(typeof type==='function'){
   if(type.name==='BookResetFooter'){model.module=type.name;model.i=0;visit((type as (pr:P)=>unknown)(props));}
   return;
  }
  if(type==='button'){
   for(const k of ['id','data-book-reset','data-skill','data-learn','aria-label']){
    if(props[k])buttons.set(k+':'+props[k],props);
   }
  }
  visit(props.children);
 }
 model.module='Skills';model.i=0;visit(tree());return {buttons,text:text.join('')};
}
const result=()=>view(()=>Results({view:runtime.getSnapshot()}));
const skillView=()=>view(()=>Skills({retryPrep:runtime.getSnapshot().panels.at(-1)?.subject==='retry-prep'}));
const reset=(phase:string)=>skillView().buttons.get('data-book-reset:'+phase);
const parent=process.env.ASHEN_Q2_ROLLOVER_PARENT==='1',traces:unknown[]=[];
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const cases=[
 {hero:'swordsman',file:'sword',source:'0b2814e0d17a91984eff614cf8bd7bcff6446fbff7bd48088a8834f7afde8780',front:'ember_lance',rear:'swallow_blades',plain:'reed_wave',adapt:'ember_hook',notHero:'mage'},
 {hero:'mage',file:'mage',source:'c245c49237c547e669d79d8c6d6addffbc69ecb6cf8992606ff19fd5ad96061d',front:'storm_lance',rear:'kiln_fan',plain:'cinder_bolt',adapt:'ice_mirror',notHero:'swordsman'},
] as const;
type Hero=(typeof cases)[number];
function openStore(bytes:string){
 let disk=bytes,writes=0;
 return {getItem:(k:string)=>k===SAVE_KEY?disk:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY){disk=v;writes++;}},disk:()=>disk,writes:()=>writes};
}
function makeBattle(c:Campaign){
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width??1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const io=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
 const key=(k:string,down:boolean)=>io.setKey(k,down),tap=(k:string)=>{key(k,true);key(k,false);};
 const tick=()=>{s.update(1/60,io.sample());const e=s.drainEvents();events.push(...e);return e;};
 return {s,key,tap,tick,events,dispose:()=>{io.dispose();s.dispose();}};
}
function loss(x:Hero){
 const source=readFileSync(new URL('./fixtures/q1-native-'+x.file+'-greyharbor.raw.json',import.meta.url),'utf8');
 expect(sha(source)).toBe(x.source);
 const storage=openStore(source),c=Campaign.load(storage)!;
 expect([c.state.classId,c.state.town,c.missionStatus('q1'),c.missionStatus('q2'),c.currentBook().points])
  .toEqual([x.hero,'greyharbor','complete','available',8]);
 // A range-first allocation consumes the exact eight points; no edits to
 // save, grants, weapon/gear, or fight resources.
 expect(c.learn(x.front,5)).toBe(true);expect(c.learn(x.rear,4)).toBe(true);
 for(let i=0;i<2;i++){
  expect(c.learn(x.front)).toBe(true);expect(c.learn(x.rear)).toBe(true);expect(c.learn(x.plain)).toBe(true);
 }
 expect(c.saveBuild(0)).toBe(true);expect(c.currentBook().points).toBe(0);
 expect(c.canLearn(x.adapt)).toBe(false);expect(c.acceptQuest('q2','scribe')).toBe(true);
 expect(c.enterDungeon('belltower','standard')).toBe(true);expect(c.currentRoom()?.key).toBe('market');
 const b=makeBattle(c);
 runtime.campaign=c;runtime.attachScene('Dungeon',()=>{});runtime.bindCombat(b.s);runtime.setScreen('play');
 try{
  // Face ordinary contact and commit the paid slot once even on the failed
  // attempt. No script grants wards/heals or changes enemy/player health.
  b.key('KeyD',true);
  for(let f=0;f<4400&&!b.s.player.dead;f++){
   if(f===46){b.key('KeyD',false);b.tap('KeyV');}
   const events=b.tick(),snapshot=b.s.snapshot;
   runtime.handleCombat(events,1/60,0,snapshot);
  }
  expect(b.events.some(e=>e.type==='action'&&e.phase==='start'&&e.moveId===x.front)).toBe(true);
  const final=b.events.find(e=>e.type==='player-death');
  expect(final).toBeDefined();expect(b.s.player.hp).toBe(0);
  expect(c.state.route).toBe('results');expect(c.state.result?.reason).toBe('death');
  expect(c.state.result?.sp).toBe(0);expect(c.currentBook().points).toBe(0);
  expect(c.canLearn(x.adapt)).toBe(false);expect(c.state.run?.id).toBe('run-2');
  return {source:x.source,storage,death:final!.time,lossReceipt:c.state.result};
 }finally{
  runtime.bindCombat(null);b.dispose();
 }
}
function bootResult(storage:ReturnType<typeof openStore>){
 vi.stubGlobal('localStorage',storage);runtime.clearPanels();
 const nav:string[]=[];
 runtime.attachScene('Title',k=>nav.push(k));runtime.setScreen('title');runtime.continue();
 expect(nav).toEqual(['Results']);expect(runtime.prepareRetrySkills()).toBe(false);
 runtime.attachScene('Results',k=>nav.push(k));return {c:runtime.campaign!,nav};
}
function probe(c:Campaign,x:Hero){
 const b=makeBattle(c);
 try{
  b.key('KeyD',true);
  if(x.hero==='mage')b.key('KeyS',true);
  for(let i=0;i<165;i++){
   if(i===(x.hero==='mage'?13:46))b.key('KeyD',false);
   if(i===18&&x.hero==='mage')b.key('KeyS',false);
   if(i===(x.hero==='mage'?105:46))b.tap('KeyV');
   b.tick();
  }
  return {starts:b.events.filter(e=>e.type==='action'&&e.phase==='start'&&e.actorId==='player').map(e=>[e.time,e.moveId]),
   hits:b.events.filter(e=>e.type==='hit'&&e.actorId==='player').map(e=>[e.time,e.moveId,e.targetId,e.amount]),
   absorbs:b.events.filter(e=>e.phase==='ward-absorb').map(e=>[e.time,e.amount,e.targetId]),
   incoming:b.events.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.time,e.amount,e.moveId]),
   links:b.events.filter(e=>e.kind==='tether').map(e=>[e.time,e.phase]),
  };
 }finally{b.dispose();}
}
beforeEach(()=>{model.state.clear();vi.useFakeTimers();});
afterEach(()=>{
 runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});
 runtime.setScreen('title');runtime.campaign=null;vi.runOnlyPendingTimers();vi.useRealTimers();vi.unstubAllGlobals();
});
describe('Q2 首败时可把真正剩在错误打法的悟点用于下一把',()=>{
 it.each(cases)('$hero 真失败收据不动，确认才退款，下一趟确实用到备选 V',x=>{
  const f=loss(x),{storage}=f,{c,nav}=bootResult(storage),before=storage.disk(),n=storage.writes(),runId=c.state.run!.id;
  const control=Campaign.load(openStore(before))!;expect(control.retryRun()).toBe(true);
  expect(control.state.run!.id).toBe('run-3');expect(control.currentBook().points).toBe(0);
  const oldBattle=probe(control,x);
  expect(oldBattle.starts[0]?.[1]).toBe(x.front);expect(oldBattle.links).toEqual([]);expect(oldBattle.absorbs).toEqual([]);
  runtime.openPanel('skills');expect(reset('review')?.disabled).toBe(true);runtime.closePanel();
  result().buttons.get('id:retrySkills')!.onClick!();
  expect(runtime.getSnapshot().panels.at(-1)).toMatchObject({kind:'skills',subject:'retry-prep'});
  expect(storage.disk()).toBe(before);expect(storage.writes()).toBe(n);
  const preview=reset('review')!;
  if(parent){
   expect(preview.disabled).toBe(true);preview.onClick!();expect(reset('confirm')).toBeUndefined();
   runtime.closePanel();result().buttons.get('id:returnTown')!.onClick!();
   expect(nav).toEqual(['Results','Town']);expect(c.state.route).toBe('town');
   expect(c.state.result).toBeNull();expect(c.state.run).toBeNull();
   runtime.attachScene('Town',()=>{});runtime.openPanel('skills');model.state.clear();
   expect(reset('review')?.disabled).toBe(false);
   traces.push({hero:x.hero,source:x.source,death:f.death,points:0,oldBattle,
    oldReviewDisabled:true,retrySameRunContext:runId,couldOnlyResetAfterConsumingReceipt:true});
   return;
  }
  expect(preview.disabled).toBe(false);preview.onClick!();
  expect(skillView().text).toContain('退还 8 悟点');expect(skillView().text).toContain('配装 1 将清空');
  expect(storage.disk()).toBe(before);expect(storage.writes()).toBe(n);
  reset('keep')!.onClick!();expect(reset('confirm')).toBeUndefined();expect(storage.disk()).toBe(before);
  reset('review')!.onClick!();
  const stale=reset('confirm')!,oldState=structuredClone(c.state);
  stale.onClick!();
  expect(storage.writes()).toBe(n+1);
  stale.onClick!();expect(storage.writes()).toBe(n+1);
  expect(c.state).toEqual({...oldState,revision:oldState.revision+1,books:
   {...oldState.books,[x.hero]:{...initialBook(x.hero),points:8}}});
  expect(c.state.result!.runId).toBe(runId);expect(c.state.result).toEqual(f.lossReceipt);
  expect(c.state.books[x.notHero]).toEqual(oldState.books[x.notHero]);
  skillView().buttons.get('data-skill:'+x.adapt)!.onClick!();
  skillView().buttons.get('aria-label:V 槽 · 空槽，选择装入')!.onClick!();
  const aim=skillView().buttons.get('data-learn:'+x.adapt)!;expect(aim.disabled).toBe(false);expect(aim['data-learn-slot']).toBe('V');
  aim.onClick!();expect(c.currentBook().points).toBe(7);
  expect(c.currentBook().equipped.slice(4)).toEqual([null,x.adapt]);expect(c.state.result).toEqual(f.lossReceipt);
  runtime.closePanel();result().buttons.get('id:retryDungeon')!.onClick!();expect(nav).toEqual(['Results','Dungeon']);
  const justRetry=storage.disk();stale.onClick!();expect(storage.disk()).toBe(justRetry);
  const fresh=Campaign.load(storage)!;
  expect(fresh.state.run).toMatchObject({id:'run-3',dungeon:'belltower',room:'market',difficulty:'standard',earned:{xp:0,runes:0,sp:0,drops:{}}});
  expect(fresh.state.result).toBeNull();expect(fresh.currentBook().points).toBe(7);
  const newBattle=probe(fresh,x);
  expect(newBattle.starts[0]?.[1]).toBe(x.adapt);
  if(x.hero==='swordsman'){
   expect(newBattle.links.some(([,p])=>p==='pulse')).toBe(true);
   expect(newBattle.hits.some(([,m,t])=>m==='ember_hook'&&t==='market/mob0')).toBe(true);
  } else expect(newBattle.absorbs[0]?.slice(1)).toEqual([17.6,'market/mob0']);
  traces.push({hero:x.hero,source:x.source,death:f.death,runId,newRunId:fresh.state.run!.id,
   initialPoints:0,refund:8,relearned:x.adapt,spare:7,oldBattle,newBattle,resultUnchangedUntilExplicitRetry:true});
 });
 it('关闭再开同一败退面板，旧确认也不能触发；当前房内、其他远征与 Q2 胜利仍锁',()=>{
  const f=loss(cases[0]),{storage}=f,{c}=bootResult(storage),save=storage.disk();
  result().buttons.get('id:retrySkills')!.onClick!();
  if(!parent){
   reset('review')!.onClick!();const abandoned=reset('confirm')!;
   runtime.closePanel();model.state.clear();result().buttons.get('id:retrySkills')!.onClick!();
   abandoned.onClick!();expect(storage.disk()).toBe(save);expect(reset('confirm')).toBeUndefined();
   expect(c.resetBook('run-1')).toBe(false);expect(c.resetBook()).toBe(false);
  }
  runtime.clearPanels();
  const source=readFileSync(new URL('./fixtures/first-bell-for-delivery-focus.raw.json',import.meta.url),'utf8');
  const victory=openStore(source),second=bootResult(victory);
  expect(second.c.state.result?.reason).toBe('victory');expect(second.c.state.result?.dungeon).toBe('belltower');
  result().buttons.get('id:retrySkills')!.onClick!();expect(reset('review')?.disabled).toBe(true);
  runtime.clearPanels();
  const ordinary=Campaign.load(openStore(save))!;
  expect(ordinary.returnTown()).toBe(true);expect(ordinary.travelTown('sanctuary')).toBe(true);
  expect(ordinary.enterDungeon('rootcourt')).toBe(true);expect(ordinary.finishRun('retreat')?.dungeon).toBe('rootcourt');
  // Use the resulting legitimate archive, not a swapped district in the save.
  const other=bootResult(openStore(JSON.stringify(ordinary.state)));
  result().buttons.get('id:retrySkills')!.onClick!();
  expect(other.c.state.result?.reason).toBe('retreat');expect(reset('review')?.disabled).toBe(true);
 });
});
afterAll(()=>{const path=process.env.ASHEN_Q2_ROLLOVER_TRACE;if(path)writeFileSync(path,JSON.stringify(traces,null,2)+'\n');});
