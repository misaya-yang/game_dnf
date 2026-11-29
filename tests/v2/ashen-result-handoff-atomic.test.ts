/** Exercised actual Runtime/Campaign + React Results with a delayed Phaser scene attach, not browser timing. */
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
import {Results} from '../../src/ui/Results';

const fixtures=[
 {name:'剑士自然二刷结算',id:'swordsman',kind:'replay',env:'ASHEN_RECEIPT_SWORD_REPLAY',sha:'229a46d9943e85800dfdfa68367e1f3e62af403f737c5e3525f829d46d60cfd9'},
 {name:'法师自然二刷结算',id:'mage',kind:'replay',env:'ASHEN_RECEIPT_MAGE_REPLAY',sha:'a66a136ae876258aa9cd0595ae2bb4eda59f21eccc16d1fcb0ee9beafd6077df'},
 {name:'首通后缠根二刷已赚铜扣',id:'swordsman',kind:'root-retreat',env:'ASHEN_RECEIPT_ROOT_RETREAT',sha:'c7185f4b9b2bafdb1f8ca4f2e29bab10b2eb58a35bac29ef26f07c9243f44b6d'},
 {name:'首通后钟堂已取原页',id:'swordsman',kind:'bell-retreat',env:'ASHEN_RECEIPT_BELL_RETREAT',sha:'1b34cd442bbc7171d70df7325453cf48bd24397a5e2750c172f643b9769ea199'}
] as const;
type Fixture=typeof fixtures[number];
const arms=fixtures.flatMap(f=>(['returnTown','retry'] as const).map(action=>({...f,action})));
function memory(){
 const m=new Map<string,string>();let writes=0;
 return {getItem:(key:string)=>m.get(key)??null,setItem:(key:string,value:string)=>{m.set(key,value);writes++;},writeCount:()=>writes};
}
function clear(c:Campaign){for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);}
function reach(c:Campaign,...path:string[]){
 while(path.length){clear(c);expect(c.enterRoom(path.shift()!)).toBe(true);}
 clear(c);
}
function fixture(f:Fixture){
 const store=memory(),path=process.env[f.env];
 if(path){
  const input=readFileSync(path,'utf8');expect(createHash('sha256').update(input).digest('hex')).toBe(f.sha);
  store.setItem(SAVE_KEY,input);
 }else{
  // Self-contained domain fallback; exact A/B additionally runs with all four earned source paths.
  const c=Campaign.newGame(f.id,'standard',store);
  expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);reach(c,'kiln','chief');
  expect(c.returnTown()).toBe(true);expect(c.reportQuest('q1','keeper')).toBe(true);
  if(f.kind==='bell-retreat'){
   expect(c.travelTown('greyharbor')).toBe(true);
   const p=content.towns.greyharbor.peoplePositions.scribe;c.setTownPosition(p.x,p.y);
   expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);
   reach(c,'vestry');const obj=c.currentRoom()!.objects![0];expect(c.inspectObject(obj.id,obj)).toBe(true);
  }else{
   expect(c.enterDungeon('rootcourt')).toBe(true);
   if(f.kind==='replay')reach(c,'kiln','chief');else clear(c);
  }
 }
 return store;
}
const rewards=(s:CampaignState)=>({
 inventory:s.inventory,books:s.books,runes:s.runes,xp:s.xp,level:s.level,flags:s.flags,
 claims:s.claims,clears:s.clears,quests:s.quests,defeated:s.defeated,kills:s.kills,
});
const layout=()=>renderToStaticMarkup(createElement(Results,{view:runtime.getSnapshot()}));
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.attachScene('Title',()=>{});runtime.setScreen('title');vi.unstubAllGlobals();});

function approachResults(f:Fixture){
 const store=fixture(f),queued:string[]=[];
 const queue=(k:string)=>queued.push(k);
 vi.stubGlobal('localStorage',store);
 runtime.attachScene('Title',queue);runtime.setScreen('title');runtime.continue();
 const c=runtime.campaign!;expect(c.state.classId).toBe(f.id);expect(c.missionStatus('q1')).toBe('complete');
 const cBefore=structuredClone(rewards(c.state));
 expect(c.state.inventory.rootseal).toBe(1);expect(c.state.inventory.camp_clasp).toBe(1);
 if(f.kind!=='replay'){
  expect(queued.shift()).toBe('Dungeon');expect(c.state.route).toBe('dungeon');
  runtime.attachScene('Dungeon',queue);runtime.setScreen('play');runtime.openPanel('pause');
  const initial=structuredClone(c.state.run!.earned);
  expect(initial.drops).toMatchObject(f.kind==='bell-retreat'?{bell_roll_original:1}:{soot_token:1});
  runtime.retreat();
  expect(c.state.result?.reason).toBe('retreat');
  expect(c.state.result?.drops).toEqual(initial.drops);
  expect(c.state.result?.bonusXP).toBe(0);
 }else{
  expect(c.state.result?.reason).toBe('victory');expect(c.state.result?.drops.soot_token).toBeGreaterThan(0);
  expect(c.state.result?.drops).not.toHaveProperty('rootseal');
  expect(c.state.result?.drops).not.toHaveProperty('camp_clasp');
 }
 expect(c.state.result?.first).toBe(false);
 expect(queued).toEqual(['Results']);expect(runtime.transitioning).toBe(true);
 expect(rewards(c.state)).toEqual(cBefore);
 return {store,c,queued,queue};
}

describe('结算切换需等场景挂载，防止回城/重试吞掉显示但未接上目的地',()=>{
 it.each(arms)('$name 在 Results 真挂载前不消费 $action；挂载后只执行一次且收益不变',f=>{
  const {store,c,queued,queue}=approachResults(f);
  const before=store.getItem(SAVE_KEY),beforeRev=c.state.revision,writes=store.writeCount(),initialResult=c.state.result,old=c.state.run!;
  const earned=structuredClone(rewards(c.state));
  expect(runtime.getSnapshot().screen).toBe('results');
  expect(runtime.getSnapshot().scene).toBe(f.kind==='replay'?'Title':'Dungeon');
  // Real Results markup is already present; the Phaser start request has not yet attached it.
  expect(layout()).toContain(f.action==='returnTown'?'id="returnTown"':'id="retryDungeon"');

  runtime[f.action]();
  expect.soft(queued).toEqual(['Results']);
  expect.soft(store.getItem(SAVE_KEY)).toBe(before);
  expect.soft(store.writeCount()).toBe(writes);
  expect.soft(c.state.revision).toBe(beforeRev);
  expect.soft(c.state.result).toBe(initialResult);
  expect.soft(c.state.route).toBe('results');

  expect(queued.shift()).toBe('Results');runtime.attachScene('Results',queue);runtime.setScreen('results');
  expect(runtime.transitioning).toBe(false);expect(layout()).toContain('id="returnTown"');
  // Do not use aggregate paused (focus/overlay can coexist with a newly attached scene).
  runtime.pause.add('focus');expect(runtime.paused).toBe(true);
  runtime[f.action]();
  const dest=f.action==='returnTown'?'Town':'Dungeon';
  expect(queued).toEqual([dest]);expect(c.state.revision).toBe(beforeRev+1);expect(store.writeCount()).toBe(writes+1);
  expect(c.state.result).toBeNull();expect(rewards(c.state)).toEqual(earned);
  if(dest==='Town'){
   expect(c.state.route).toBe('town');expect(c.state.town).toBe(old.origin);expect(c.state.run).toBeNull();
  }else{
   expect(c.state.route).toBe('dungeon');expect(c.state.run).toMatchObject({
    room:content.dungeons[old.dungeon].rooms[0].key,difficulty:old.difficulty,
    earned:{xp:0,runes:0,sp:0,drops:{}},events:{},slain:{},
   });expect(c.state.run!.id).not.toBe(old.id);
  }
  const after=store.getItem(SAVE_KEY);
  runtime.returnTown();runtime.retry();expect(queued).toEqual([dest]);expect(store.getItem(SAVE_KEY)).toBe(after);
  expect(queued.shift()).toBe(dest);runtime.attachScene(dest,queue);runtime.setScreen('play');
  runtime.pause.remove('focus');expect(runtime.paused).toBe(false);
  expect(runtime.getSnapshot().scene).toBe(dest);expect(runtime.getSnapshot().screen).toBe('play');
  const cold=Campaign.load(store)!.state;
  expect(rewards(cold)).toEqual(earned);
  expect(cold.result).toBeNull();expect(cold.route).toBe(c.state.route);
 });
 it('拒绝 stale/非结算屏幕的事件，哪怕正式域层仍有真实结算',()=>{
  const f=fixtures[1],{store,c,queued,queue}=approachResults(f);
  expect(queued.shift()).toBe('Results');runtime.attachScene('WorldMap',queue);runtime.setScreen('map');
  const before=store.getItem(SAVE_KEY),r=c.state.result;
  runtime.retry();runtime.returnTown();expect(queued).toEqual([]);
  expect(store.getItem(SAVE_KEY)).toBe(before);expect(c.state.result).toBe(r);
  runtime.attachScene('Results',queue);runtime.setScreen('play');
  runtime.returnTown();runtime.retry();expect(queued).toEqual([]);
  expect(store.getItem(SAVE_KEY)).toBe(before);expect(c.state.result).toBe(r);
 });
});
