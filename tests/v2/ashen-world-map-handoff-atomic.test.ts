/** Real React map/Runtime and exact earned saves with a paused Phaser start callback. Not browser timing. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {content} from '../../src/data/content';
import {Campaign} from '../../src/domain/Campaign';
import type {CampaignState} from '../../src/domain/types';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import {WorldMap} from '../../src/ui/WorldMap';

const natural={
 first:{name:'剑士首胜回城未交付',classId:'swordsman',env:'ASHEN_MAP_FIRST_SWORD',sha:'40139bfbbbe34e76696eea7b65785346f12387daf2af532f4b975e3ad4245302'},
 mage:{name:'法师真二刷回守火庭',classId:'mage',env:'ASHEN_MAP_REPLAY_MAGE',sha:'508b44ab6e387786b91ea4f7a3a76273871c67069ef0876c434949db4af31549'},
 late:{name:'剑士交钟圣后到水都',classId:'swordsman',env:'ASHEN_MAP_LATE_SWORD',sha:'13f43e5a71ee43a4d07108d5c11133b10da6fff2f198f9b935ba8c8997e23a1e'},
} as const;
type Fixture=keyof typeof natural;
type Action='enterDungeon'|'travel'|'closeMap';
const arms:{fixture:Fixture;action:Action}[]=[
 {fixture:'first',action:'enterDungeon'},
 {fixture:'mage',action:'travel'},{fixture:'late',action:'travel'},
 {fixture:'mage',action:'closeMap'},{fixture:'late',action:'closeMap'},
];
function memory(){
 const m=new Map<string,string>();let writes=0;
 return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);writes++;},writes:()=>writes};
}
function clear(c:Campaign){for(const f of c.spawns())expect(c.recordKill(f.id,f.definition.id)).toBe(true);}
function takeroute(c:Campaign,...steps:string[]){for(const step of steps){clear(c);expect(c.enterRoom(step)).toBe(true);}clear(c);}
function seed(f:Fixture){
 const store=memory(),data=natural[f],path=process.env[data.env];
 if(path){
  const bytes=readFileSync(path,'utf8');expect(createHash('sha256').update(bytes).digest('hex')).toBe(data.sha);
  store.setItem(SAVE_KEY,bytes);
 }else{
  // Optional exact fixtures; ordinary repository tests exercise the same legal progression in the domain.
  const c=Campaign.newGame(data.classId,'standard',store);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);takeroute(c,'kiln','chief');
  if(f!=='first'){
   expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
   if(f==='late'){
    expect(c.travelTown('greyharbor')).toBe(true);
    const p=content.towns.greyharbor.peoplePositions.scribe;c.setTownPosition(p.x,p.y);
    expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);takeroute(c,'script','choir','chief');
    expect(c.returnTown()).toBe(true);expect(c.reportQuest('q2','scribe')).toBe(true);expect(c.travelTown('moonquay')).toBe(true);
   }else{
    expect(c.enterDungeon('rootcourt')).toBe(true);takeroute(c,'kiln','chief');expect(c.returnTown()).toBe(true);
   }
  }
 }
 return store;
}
const render=()=>renderToStaticMarkup(createElement(WorldMap,{view:runtime.getSnapshot()}));
const rewards=(s:CampaignState)=>({inventory:s.inventory,books:s.books,runes:s.runes,xp:s.xp,level:s.level,flags:s.flags,claims:s.claims,clears:s.clears,defeated:s.defeated,quests:s.quests});
function take(a:Action){
 if(a==='enterDungeon')runtime.enterDungeon('rootcourt',runtime.campaign!.state.difficulty);
 else if(a==='travel')runtime.travel('greyharbor');
 else runtime.closeMap();
}
function town(f:Fixture){
 const store=seed(f),queued:string[]=[];
 const queue=(key:string)=>queued.push(key);
 vi.stubGlobal('localStorage',store);runtime.attachScene('Title',queue);runtime.setScreen('title');runtime.continue();
 if(f==='first'){
  expect(queued.shift()).toBe('Results');runtime.attachScene('Results',queue);runtime.setScreen('results');runtime.returnTown();
 }
 expect(queued.shift()).toBe('Town');runtime.attachScene('Town',queue);runtime.setScreen('play');
 const c=runtime.campaign!;
 expect(c.state.classId).toBe(natural[f].classId);expect(c.state.route).toBe('town');expect(c.state.run).toBeNull();
 expect(c.state.inventory.rootseal).toBe(1);expect(c.state.inventory.camp_clasp).toBe(1);
 expect(c.state.town).toBe(f==='late'?'moonquay':'sanctuary');
 expect(c.missionStatus('q1')).toBe(f==='first'?'ready':'complete');
 if(f==='late')expect(c.state.inventory.bellseal).toBe(1);
 return {c,store,queue,queued};
}
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.attachScene('Title',()=>{});runtime.setScreen('title');vi.unstubAllGlobals();});

describe('舆图的页面可先渲染，出发/驿路/返回只可在场景挂接后消费',()=>{
 it.each(arms)('$fixture $action 未挂接不误写且晚一帧可执行一次',({fixture,action})=>{
  const {c,store,queue,queued}=town(fixture),raw=store.getItem(SAVE_KEY),writes=store.writes(),rev=c.state.revision,st=structuredClone(c.state);
  runtime.openMap();
  expect(queued).toEqual(['WorldMap']);expect(runtime.transitioning).toBe(true);
  expect(runtime.getSnapshot().scene).toBe('Town');expect(runtime.getSnapshot().screen).toBe('map');
  const early=render();
  if(action==='enterDungeon'){
   expect(c.canEnter('rootcourt')).toBe(true);
   expect(early.match(/<button[^>]+id="enterDungeon"[^>]*>/)?.[0]).not.toMatch(/\bdisabled\b/);
  }else if(action==='travel'){
   expect(c.townUnlocked('greyharbor')).toBe(true);
   expect(early.match(/<button[^>]+data-town="greyharbor"[^>]*>/)?.[0]).not.toMatch(/\bdisabled\b/);
  }else expect(early).toContain('返回城镇');

  take(action);
  expect.soft(queued).toEqual(['WorldMap']);
  expect.soft(runtime.getSnapshot().screen).toBe('map');
  expect.soft(store.getItem(SAVE_KEY)).toBe(raw);expect.soft(store.writes()).toBe(writes);
  expect.soft(c.state.route).toBe('town');expect.soft(c.state.town).toBe(st.town);
  expect.soft(c.state.run).toBeNull();expect.soft(c.state.runCounter).toBe(st.runCounter);
  expect(queued.shift()).toBe('WorldMap');runtime.attachScene('WorldMap',queue);runtime.setScreen('map');
  expect(runtime.getSnapshot().scene).toBe('WorldMap');expect(c.state.route).toBe('town');

  // Do not check aggregate paused: the legitimate mounted click may follow focus recovery.
  runtime.pause.add('focus');expect(runtime.paused).toBe(true);
  take(action);
  const dest=action==='enterDungeon'?'Dungeon':'Town',mutates=action!=='closeMap'?1:0;
  expect(queued).toEqual([dest]);expect(c.state.revision).toBe(rev+mutates);expect(store.writes()).toBe(writes+mutates);
  expect(rewards(c.state)).toEqual(rewards(st));
  if(action==='enterDungeon'){
   expect(c.state.route).toBe('dungeon');expect(c.state.run).toMatchObject({id:'run-'+(st.runCounter+1),dungeon:'rootcourt',room:'path',difficulty:st.difficulty,earned:{xp:0,runes:0,sp:0,drops:{}}});
  }else{
   expect(c.state.route).toBe('town');expect(c.state.town).toBe(action==='travel'?'greyharbor':st.town);expect(c.state.run).toBeNull();
  }
  const after=store.getItem(SAVE_KEY);
  for(const command of ['enterDungeon','travel','closeMap'] as const)take(command);
  expect(queued).toEqual([dest]);expect(store.getItem(SAVE_KEY)).toBe(after);
  expect(queued.shift()).toBe(dest);runtime.attachScene(dest,queue);runtime.setScreen('play');runtime.pause.remove('focus');
  expect(runtime.paused).toBe(false);expect(runtime.getSnapshot().screen).toBe('play');
  const cold=Campaign.load(store)!.state;
  expect(rewards(cold)).toEqual(rewards(st));expect(cold.run?.id).toBe(c.state.run?.id);expect(cold.town).toBe(c.state.town);
 });
 it('过期地图事件在 Town 或非 map 屏不改存档、不改画面，合法热键关闭仍可走 closeMap',()=>{
  const {c,store,queue,queued}=town('mage'),state=store.getItem(SAVE_KEY);
  for(const command of ['enterDungeon','travel','closeMap'] as const)take(command);
  expect(queued).toEqual([]);expect(store.getItem(SAVE_KEY)).toBe(state);expect(c.state.run).toBeNull();
  runtime.attachScene('WorldMap',queue);runtime.setScreen('play');
  for(const command of ['enterDungeon','travel','closeMap'] as const)take(command);
  expect(queued).toEqual([]);expect(store.getItem(SAVE_KEY)).toBe(state);expect(runtime.getSnapshot().screen).toBe('play');
  runtime.setScreen('map');runtime.closeMap();
  expect(queued).toEqual(['Town']);expect(store.getItem(SAVE_KEY)).toBe(state);
 });
});
