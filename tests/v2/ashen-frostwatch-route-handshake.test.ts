/** Two game-written standard Q3 hand-ins, complete and cold, no fixture edits or battle shortcuts. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import type {CampaignState} from '../../src/domain/types';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import {Panels} from '../../src/ui/Panels';
import {WorldMap} from '../../src/ui/WorldMap';

const provenance=[
  {file:'mi7-mage-post-q3',job:'mage',sha:'dcd2772636657bb6ac6175f235d4e197448f96cc40823ee267fc3385c3008915'},
  {file:'mi7-swordsman-post-q3',job:'swordsman',sha:'32d6492b5da8943de47f83b3c25429d47892f8cfeb2f54e1a8a3ded4aa3ea2cc'},
] as const;
const rewards=(s:CampaignState)=>({inventory:s.inventory,books:s.books,forges:s.forge,runes:s.runes,xp:s.xp,
  level:s.level,flags:s.flags,claims:s.claims,clears:s.clears,defeated:s.defeated});
function cold(f:(typeof provenance)[number]){
  const original=readFileSync(new URL('./fixtures/'+f.file+'.raw.json',import.meta.url),'utf8');
  expect(createHash('sha256').update(original).digest('hex')).toBe(f.sha);
  const disk=new Map([[SAVE_KEY,original]]),q:string[]=[];
  const store={getItem:(k:string)=>disk.get(k)??null,setItem:(k:string,v:string)=>{disk.set(k,v);}};
  const attach=(name:string)=>runtime.attachScene(name,k=>q.push(k));
  const arrive=(name:string)=>{expect(q.shift()).toBe(name);attach(name);};
  vi.stubGlobal('localStorage',store);
  attach('Title');runtime.setScreen('title');runtime.continue();arrive('Town');
  const c=runtime.campaign!;
  expect([c.state.classId,c.state.level,c.state.town,c.missionStatus('q3'),c.state.run,c.state.trackedQuest])
    .toEqual([f.job,10,'moonquay','complete',null,'q4']);
  expect(c.state.flags.tideFerryHome).toBeUndefined();
  expect(c.acceptQuest('q4','standard')).toBe(false);
  expect(c.enterDungeon('bonepass')).toBe(false);
  runtime.openMap();arrive('WorldMap');runtime.travel('frostwatch');arrive('Town');
  expect(c.state.town).toBe('frostwatch');
  expect(c.state.townPosition).toEqual({x:282,y:445});
  expect(c.state.run).toBeNull();
  return {c,q,store,arrive,load:()=>Campaign.load(store)!};
}
const panel=()=>renderToStaticMarkup(createElement(Panels,{view:runtime.getSnapshot()}));
const selected=(id:string)=>expect(renderToStaticMarkup(createElement(WorldMap,{view:runtime.getSnapshot()})))
  .toContain('data-dungeon="'+id+'" aria-pressed="true"');
function commission(){
  runtime.openPanel('dialogue','standard');
  const s=panel();expect(s).toContain('data-accept="q4"');expect(s).toContain('data-accept="banner_hem"');
  expect(s).not.toContain('data-quest-route');
}
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.attachScene('Title',()=>{});runtime.setScreen('title');vi.unstubAllGlobals();});

it.each(provenance)('$job 真交付冷档：同台追加支线不抢主线，明确选择查看任一地图不出发、不改追踪',f=>{
  const {c,q,store,arrive,load}=cold(f),before=rewards(structuredClone(c.state));
  commission();
  expect(c.acceptQuest('q4','standard')).toBe(true);
  expect(c.acceptQuest('banner_hem','standard')).toBe(true);
  // The authored same-desk add-on should not silently swap the destination
  // the player had accepted for the chapter. Observe the actual default map.
  expect(c.state.trackedQuest).toBe('q4');
  runtime.openMap();selected('bonepass');arrive('WorldMap');runtime.closeMap();arrive('Town');
  runtime.openPanel('dialogue','standard');
  expect(load().trackedMission()?.dungeon).toBe('bonepass');
  expect(rewards(c.state)).toEqual(before);
  expect(c.missionStatus('q5')).toBe('locked');
  const s=panel();
  expect(s).toContain('data-quest-route="q4"');expect(s).toContain('data-quest-route="banner_hem"');
  expect(s).not.toContain('data-quest-route="q5"');
  const raw=store.getItem(SAVE_KEY),id=c.state.runCounter;
  runtime.openMap('bannertrail');
  // A stale click during the scene transition must not consume either route.
  runtime.openMap('bonepass');
  runtime.enterDungeon('bannertrail','standard');
  expect(q).toEqual(['WorldMap']);selected('bannertrail');
  expect([c.state.route,c.state.run,c.state.runCounter]).toEqual(['town',null,id]);
  arrive('WorldMap');runtime.closeMap();arrive('Town');
  expect(store.getItem(SAVE_KEY)).toBe(raw);
  expect(runtime.getSnapshot().mapFocus).toBeUndefined();
  runtime.openMap();selected('bonepass');arrive('WorldMap');runtime.closeMap();arrive('Town');
  expect(c.state.trackedQuest).toBe('q4');

  expect(c.trackQuest('banner_hem')).toBe(true);
  const tracked=store.getItem(SAVE_KEY);
  runtime.openPanel('dialogue','standard');runtime.openMap('bonepass');selected('bonepass');arrive('WorldMap');
  runtime.closeMap();arrive('Town');
  expect(store.getItem(SAVE_KEY)).toBe(tracked);
  expect(load().trackedMission()?.dungeon).toBe('bannertrail');
  runtime.openMap();selected('bannertrail');arrive('WorldMap');runtime.closeMap();arrive('Town');
  expect(rewards(c.state)).toEqual(before);
});

it.each(provenance)('$job 支线先接仍独立可走，重试只重开已选路线，不凭浏览完成主线',f=>{
  const {c,q,arrive,load}=cold(f),before=rewards(structuredClone(c.state));
  commission();
  expect(c.acceptQuest('banner_hem','standard')).toBe(true);
  expect(c.state.trackedQuest).toBe('banner_hem');
  expect(c.missionStatus('q4')).toBe('available');
  expect(c.canEnter('bonepass')).toBe(false);
  expect(panel()).toContain('data-quest-route="banner_hem"');
  expect(panel()).not.toContain('data-quest-route="q4"');
  runtime.openMap('bonepass');expect(q).toEqual([]);
  runtime.openMap('bannertrail');selected('bannertrail');arrive('WorldMap');
  runtime.enterDungeon('bannertrail','standard');arrive('Dungeon');
  expect(runtime.getSnapshot().mapFocus).toBeUndefined();
  expect(c.state.run).toMatchObject({room:'fork',dungeon:'bannertrail',path:['fork'],events:{}});
  runtime.retreat();arrive('Results');
  expect(c.state.result).toMatchObject({first:false,reason:'retreat',xp:0,runes:0,sp:0,drops:{}});
  runtime.retry();arrive('Dungeon');
  const saved=load().state;
  expect(saved.run).toMatchObject({room:'fork',dungeon:'bannertrail',path:['fork'],events:{},difficulty:'standard'});
  expect(saved.trackedQuest).toBe('banner_hem');
  expect(saved.quests.q4).toBeUndefined();
  expect(saved.quests.banner_hem).toBe('active');
  expect(rewards(saved)).toEqual(before);
});

it.each(provenance)('$job 支线先接受后才明确接受白骨军径：保留显式追踪和地图确认语义',f=>{
  const {c,q,arrive,load}=cold(f),orig=rewards(structuredClone(c.state));
  expect(c.acceptQuest('banner_hem','standard')).toBe(true);
  expect(c.state.trackedQuest).toBe('banner_hem');
  expect(c.acceptQuest('q4','standard')).toBe(true);
  expect(c.state.trackedQuest).toBe('q4');
  expect(c.trackQuest('banner_hem')).toBe(true);
  runtime.openMap('bonepass');arrive('WorldMap');selected('bonepass');
  runtime.enterDungeon('bonepass','standard');arrive('Dungeon');
  const last=load().state;
  expect(last.quests).toMatchObject({q3:'complete',q4:'active',banner_hem:'active'});
  expect(last.run).toMatchObject({dungeon:'bonepass',room:'trench',path:['trench']});
  expect(last.trackedQuest).toBe('banner_hem');
  expect(last.quests.q5).toBeUndefined();
  expect(last.runCounter).toBe(4);
  expect(rewards(last)).toEqual(orig);
});
