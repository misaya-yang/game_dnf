import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {runtime,type Panel,type UiState} from '../../src/game/Runtime';
import {Panels} from '../../src/ui/Panels';
import {WorldMap} from '../../src/ui/WorldMap';
import {SAVE_KEY} from '../../src/save/storage';

function finishBell(){
 // Exact authenticated standard chapter-2 checkpoint, then normal 60 Hz keyboard boss win;
 // never insert a boss kill, reward, quest flag, or story state into the save.
 let save=readFileSync(new URL('./fixtures/first-bell-for-delivery-focus.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(save).digest('hex')).toBe('b85a51fce5ae6c58501500540d07a1dfcf4caf542c68d0e3b08480684312522a');
 const store={getItem:(k:string)=>k===SAVE_KEY?save:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY)save=v;}};
 const c=Campaign.load(store)!;
 expect(c.state.result).toMatchObject({runId:'run-2',dungeon:'belltower',reason:'victory',first:true,drops:{bell_chip:4,bellseal:1,tongue_wrap:1}});
 expect(c.returnTown()).toBe(true);expect(c.state.town).toBe('greyharbor');
 expect(c.state.inventory.bellseal).toBe(1);expect(c.missionStatus('q2')).toBe('ready');
 return {c,store};
}
function view(c:Campaign,panels:Panel[],paint:(v:UiState)=>string){
 const prior=runtime.campaign;runtime.campaign=c;
 try{return paint({...runtime.getSnapshot(),campaign:c.state,panels});}
 finally{runtime.campaign=prior;}
}
function panel(c:Campaign,kind:Panel['kind'],subject?:string){
 return view(c,[{id:1,kind,subject}],v=>renderToStaticMarkup(createElement(Panels,{view:v})));
}
function article(html:string,title:string){return (html.match(/<article\b[\s\S]*?<\/article>/g)||[]).find(a=>a.includes('<h3>'+title+'</h3>'))!;}
function map(c:Campaign){
 return view(c,[],v=>renderToStaticMarkup(createElement(WorldMap,{view:v})));
}
function report(c:Campaign){
 const prog=()=>[c.state.runes,c.state.xp,c.currentBook().points];
 const previous=prog();expect(c.reportQuest('q2','scribe')).toBe(true);
 expect(prog().map((x,i)=>x-previous[i])).toEqual([400,270,1]);expect(c.state.inventory.bellseal).toBe(1);
 expect(c.townUnlocked('moonquay')).toBe(true);expect(c.missionStatus('q3')).toBe('available');
 expect(c.reportQuest('q2','scribe')).toBe(false);
}

describe('同一NPC交付一个委托，不该丢掉另一个已选远征',()=>{
 it('首胜钟圣后明确追踪封蜡卷宗库，交声誓印后冷读仍能直接踏入自己的图',()=>{
  const {c,store}=finishBell();
  const dialogue=()=>panel(c,'dialogue','scribe'),journal=()=>panel(c,'journal');
  expect(dialogue()).toMatch(/<button[^>]*data-accept="bell_wax"/);
  expect(c.acceptQuest('bell_wax','scribe')).toBe(true);
  expect(c.trackQuest('q2')).toBe(true); // the journal lets a player select a ready objective
  expect(article(journal(),'给沉默者一份副本')).toMatch(/<button>追踪委托/);
  expect(c.trackQuest('bell_wax')).toBe(true);
  expect(article(journal(),'给沉默者一份副本')).toMatch(/<button disabled="">正在追踪/);
  expect(dialogue()).toMatch(/<button class="primary small" data-report="q2">交付委托/);
  report(c);
  const cold=Campaign.load(store)!;expect(cold.missionStatus('bell_wax')).toBe('active');
  const html=map(cold);
  expect(html).toMatch(/data-dungeon="waxarchive"[^>]*aria-pressed="true"/);
  expect(html).toMatch(/<button class="primary embark" id="enterDungeon">踏入 封蜡卷宗库/);
  expect(cold.enterDungeon(cold.trackedMission()!.dungeon)).toBe(true);expect(cold.currentRoom()?.key).toBe('press');
 });
 it('不另改追踪，只交自己正在追踪的 main task，照常自动指向已解锁的第三章',()=>{
  const {c,store}=finishBell();expect(c.state.trackedQuest).toBe('q2');
  report(c);
  const cold=Campaign.load(store)!;const html=map(cold);
  expect(cold.state.trackedQuest).toBe('q3');
  expect(html).toMatch(/data-dungeon="tidalwell"[^>]*aria-pressed="true"/);
  expect(html).toMatch(/<button class="primary embark" id="enterDungeon" disabled=""/); // available before its actual NPC acceptance
 });
});
