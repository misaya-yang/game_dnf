/** Root trial is an explicit optional retreat receipt, not a new campaign state or a browser test. */
import {afterEach,describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';
import type {CampaignState} from '../../src/domain/types';
import {runtime} from '../../src/game/Runtime';
import {InputController} from '../../src/game/combat/bindings';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {SAVE_KEY,type SaveStorage} from '../../src/save/storage';
import {HUD} from '../../src/ui/HUD';
import {Panels} from '../../src/ui/Panels';
import {Results} from '../../src/ui/Results';

function memory(){
 const m=new Map<string,string>();let writes=0;
 return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);writes++;},writes:()=>writes};
}
function clear(c:Campaign){for(const a of c.spawns())expect(c.recordKill(a.id,a.definition.id)).toBe(true);}
function genuine(path:string,hash:string){
 const raw=readFileSync(path,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(hash);
 const store=memory();store.setItem(SAVE_KEY,raw);
 return {c:Campaign.load(store)!,store};
}
function ready(champion:'swordsman'|'mage'){
 const env=champion==='swordsman'?'ASHEN_TRIAL_FIRST_SWORD':'ASHEN_TRIAL_FIRST_MAGE';
 const path=process.env[env];
 if(path)return genuine(path,champion==='swordsman'
  ?'40139bfbbbe34e76696eea7b65785346f12387daf2af532f4b975e3ad4245302':'1815e38f6bd01a144b97e89f008cf10a6fd6be820f38699f1750f7131eb7b8f8');
 const store=memory(),c=Campaign.newGame(champion,'standard',store);
 expect(c.acceptQuest('q1','keeper')).toBe(true);expect(c.enterDungeon('rootcourt')).toBe(true);
 for(const room of ['kiln','chief',null]){clear(c);if(room)expect(c.enterRoom(room)).toBe(true);}
 expect(c.state.result?.first).toBe(true);return {c,store};
}
function reprise(champion:'swordsman'|'mage',pick:boolean){
 const {c,store}=ready(champion);
 expect(c.missionStatus('q1')).toBe('ready');
 if(pick)expect(c.chooseRootImprint(champion==='swordsman'?'counter':'pursuit')).toBe(true);
 expect(c.retryRun()).toBe(true);return {c,store};
}
function economy(s:CampaignState){
 return structuredClone({books:s.books,inventory:s.inventory,runes:s.runes,level:s.level,xp:s.xp,
  flags:s.flags,clears:s.clears,quests:s.quests,claims:s.claims,kills:s.kills,deaths:s.deaths,defeated:s.defeated});
}
function result(c:Campaign){
 runtime.campaign=c;
 return renderToStaticMarkup(createElement(Results,{view:{...runtime.getSnapshot(),scene:'Results',screen:'results',campaign:c.state}}));
}
function mount(c:Campaign,queue:(k:string)=>void){
 runtime.campaign=c;const v=new CombatSystem({player:c.getLoadout(),width:1280,enemies:[],difficulty:c.state.difficulty});
 runtime.bindCombat(v);runtime.attachScene('Dungeon',queue);runtime.setScreen('play');
 return v;
}
function hud(){return renderToStaticMarkup(createElement(HUD,{view:runtime.getSnapshot()}));}
function panels(){return renderToStaticMarkup(createElement(Panels,{view:runtime.getSnapshot()}));}
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.attachScene('Title',()=>{});runtime.setScreen('title');runtime.campaign=null;});
describe('CIV: 一房试印收尾不成为通关、不加奖励、不改正式路径',()=>{
 it.each(['swordsman','mage'] as const)('%s 真首通的已选印，只有清掉两只怪才可收尾；冷读保持可交付',champion=>{
  const a=reprise(champion,true),store=a.store;
  let c=a.c;
  expect(c.state.run?.id).toBe('run-2');expect(c.currentRoom()?.name).toContain('回响试印');
  const bytes=store.getItem(SAVE_KEY),initial=economy(c.state);
  expect(c.canFinishRootImprintTrial()).toBe(false);expect(c.finishRootImprintTrial()).toBeNull();expect(store.getItem(SAVE_KEY)).toBe(bytes);
  expect(c.recordKill(c.spawns()[0].id)).toBe(true);expect(c.canFinishRootImprintTrial()).toBe(false);
  expect(c.recordKill(c.spawns()[0].id)).toBe(true);expect(c.canFinishRootImprintTrial()).toBe(true);
  expect(c.doorOpen('kiln')).toBe(true);expect(c.state.run?.earned).toEqual({xp:70,runes:70,sp:c.state.level-initial.level,drops:{soot_token:1}});
  c=Campaign.load(store)!;expect(c.canFinishRootImprintTrial()).toBe(true);const after=economy(c.state);const rev=c.state.revision;
  const rec=c.finishRootImprintTrial()!;
  expect(rec).toMatchObject({reason:'retreat',first:false,xp:70,runes:70,bonusXP:0,bonusRunes:0,visited:1,drops:{soot_token:1}});
  expect(c.isRootImprintTrialReceipt()).toBe(true);expect(c.state.revision).toBe(rev+1);expect(economy(c.state)).toEqual(after);
  const settled=store.getItem(SAVE_KEY),written=store.writes();
  expect(c.finishRootImprintTrial()).toBeNull();expect(c.finishRun('retreat')).toEqual(rec);
  expect(store.getItem(SAVE_KEY)).toBe(settled);expect(store.writes()).toBe(written);
  c=Campaign.load(store)!;expect(c.state.result).toEqual(rec);expect(c.isRootImprintTrialReceipt()).toBe(true);
  const view=result(c);expect(view).toContain('<h1>试印收尾</h1>');expect(view).toContain('此行已获');
  expect(view).toContain('不计再次通关');expect(view).toContain('推进剧情');expect(view).not.toContain('主动撤离');
  expect(view).not.toContain('class="result-grade"');expect(view).not.toContain('确认铭刻');
  expect(c.returnTown()).toBe(true);expect(c.isRootImprintTrialReceipt()).toBe(false);expect(economy(c.state)).toEqual(after);
  expect(c.reportQuest('q1','keeper')).toBe(true);expect(c.missionStatus('q1')).toBe('complete');
  expect(c.travelTown('greyharbor')).toBe(true);expect(c.state.inventory.camp_clasp).toBe(1);expect(c.state.inventory.rootseal).toBe(1);
 });
 it('未选、首次、回过炭窑、普通撤离都不冒用试印回执，保留完整三房',()=>{
  const pristine=Campaign.newGame('swordsman','standard',null);
  expect(pristine.acceptQuest('q1','keeper')).toBe(true);expect(pristine.enterDungeon('rootcourt')).toBe(true);clear(pristine);
  expect(pristine.canFinishRootImprintTrial()).toBe(false);
  const none=reprise('swordsman',false).c;clear(none);expect(none.canFinishRootImprintTrial()).toBe(false);
  const a=reprise('swordsman',true),c=a.c;clear(c);
  expect(c.doorOpen('kiln')).toBe(true);expect(c.enterRoom('kiln')).toBe(true);expect(c.canFinishRootImprintTrial()).toBe(false);
  expect(c.enterRoom('path',undefined,true)).toBe(true);
  const before=a.store.getItem(SAVE_KEY);
  expect(c.canFinishRootImprintTrial()).toBe(false);expect(c.finishRootImprintTrial()).toBeNull();expect(a.store.getItem(SAVE_KEY)).toBe(before);
  expect(c.doorOpen('kiln')).toBe(true);expect(c.enterRoom('kiln')).toBe(true);clear(c);
  expect(c.enterRoom('chief')).toBe(true);clear(c);
  expect(c.state.result).toMatchObject({reason:'victory',visited:3,first:false,drops:{soot_token:3}});
  expect(c.isRootImprintTrialReceipt()).toBe(false);
  const b=reprise('mage',true);clear(b.c);expect(b.c.canFinishRootImprintTrial()).toBe(true);
  b.c.finishRun('retreat');const cold=Campaign.load(b.store)!;
  expect(cold.isRootImprintTrialReceipt()).toBe(false);expect(result(cold)).toContain('主动撤离');
  expect(result(cold)).not.toContain('试印收尾');
 });
 it.skipIf(!process.env.ASHEN_TRIAL_EARNED_PATH)('从原生二刷清场真档可见并只带回真正已有的一份铜扣',()=>{
  const {c,store}=genuine(process.env.ASHEN_TRIAL_EARNED_PATH!,'c7185f4b9b2bafdb1f8ca4f2e29bab10b2eb58a35bac29ef26f07c9243f44b6d');
  expect(c.state.run?.id).toBe('run-2');expect(c.missionStatus('q1')).toBe('complete');expect(c.rootImprint()).toBe('counter');
  expect(c.canFinishRootImprintTrial()).toBe(true);
  const items=structuredClone(c.state.inventory),r=c.finishRootImprintTrial()!;
  expect(r).toMatchObject({reason:'retreat',first:false,xp:70,runes:70,drops:{soot_token:1}});
  expect(c.state.inventory).toEqual(items);expect(result(c)).toContain('委托已交付');
  const again=Campaign.load(store)!;expect(again.isRootImprintTrialReceipt()).toBe(true);
  expect(again.retryRun()).toBe(true);expect(again.state.run?.id).toBe('run-3');
  expect(again.state.run?.events).toEqual({});expect(again.state.inventory).toEqual(items);
  expect(again.canFinishRootImprintTrial()).toBe(false);
 });
 it('Runtime只在 Dungeon 已清阶段接收动作，旧过渡不会吞收据',()=>{
  const {c,store}=reprise('swordsman',true),pending:string[]=[];
  const sim=mount(c,k=>pending.push(k));
  expect(hud()).not.toContain('data-root-trial');
  const early=store.getItem(SAVE_KEY);runtime.retreat('root-imprint-trial');
  expect(store.getItem(SAVE_KEY)).toBe(early);expect(pending).toEqual([]);
  clear(c);runtime.publish();
  expect(hud()).toContain('data-root-trial="hud"');
  expect(hud()).toContain('门已开放 · 走入光门前进');
  runtime.openPanel('inventory');expect(hud()).not.toContain('data-root-trial');
  runtime.retreat('root-imprint-trial');expect(pending).toEqual([]);runtime.closePanel();
  runtime.openPanel('pause');
  expect(hud()).not.toContain('data-root-trial');
  const p=panels();expect(p).toContain('role="dialog"');expect(p).toContain('<button type="button" class="root-trial-exit" data-root-trial="pause">结束试印 · 保留收获</button>');
  expect(p).toContain('结束远征 · 保留已获物品');expect(p).toContain('保存并返回标题');
  runtime.retreat('root-imprint-trial');expect(pending).toEqual(['Results']);
  const hold=store.getItem(SAVE_KEY);expect(c.isRootImprintTrialReceipt()).toBe(true);
  runtime.returnTown();runtime.retry();runtime.retreat('root-imprint-trial');expect(store.getItem(SAVE_KEY)).toBe(hold);
  expect(pending.shift()).toBe('Results');runtime.attachScene('Results',k=>pending.push(k));runtime.setScreen('results');
  runtime.returnTown();expect(pending).toEqual(['Town']);expect(c.state.town).toBe('sanctuary');expect(c.state.result).toBeNull();
  sim.dispose();
 });
 it('使用现成暂停弹窗的原生 Tab/Space/Enter；不移用游戏 Tab 和跳跃',()=>{
  const capture=new Map<string,(e:KeyboardEvent)=>void>(),commands:string[]=[];
  const windowLike={addEventListener:(k:string,fn:(e:KeyboardEvent)=>void)=>capture.set(k,fn),
   removeEventListener:()=>{},document:{querySelector:()=>null},navigator:{}};
  const ctl=new InputController(windowLike as unknown as Window,q=>commands.push(q));
  const modalButton={matches:()=>false,closest:(s:string)=>s.includes('[role="dialog"]')||s.includes('button')?{}:null};
  const activeHudButton={matches:()=>false,closest:(s:string)=>s.includes('[role="dialog"]')?null:{}};
  const press=(code:string,target:unknown)=>{
   let canceled=false;capture.get('keydown')!({code,target,preventDefault:()=>{canceled=true;}} as KeyboardEvent);
   capture.get('keyup')!({code} as KeyboardEvent);return canceled;
  };
  for(const key of ['Tab','Space','Enter'])expect(press(key,modalButton)).toBe(false);
  expect(commands).toEqual([]);expect(ctl.sample().jump).toBe(false);
  expect(press('Tab',activeHudButton)).toBe(true);
  expect(commands).toEqual(['map']);
  ctl.dispose();
  // The game already projects its scaled UI by this variable. Assert intended
  // physical touch target geometry, not a measured browser hit region.
  const css=readFileSync(new URL('../../src/ui/styles.css',import.meta.url),'utf8');
  expect(css).toMatch(/\.location-hud \.root-trial-exit,\.pause-content \.root-trial-exit\{\s*min-height:max\(44px,calc\(44px \/ var\(--stage-scale,1\)\)\)/);
  for(const scale of [390/720,390/1280,1])expect(Math.max(44,44/scale)*scale).toBeGreaterThanOrEqual(44);
 });
});
