/** Pure render + domain gates; an optional pair reads byte-checked native B2 saves. */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {afterEach,describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {runtime} from '../../src/game/Runtime';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {SAVE_KEY} from '../../src/save/storage';
import type {ClassId} from '../../src/shared/types';
import {HUD} from '../../src/ui/HUD';
import {Panels} from '../../src/ui/Panels';

function memory(){
  const data=new Map<string,string>();let writes=0;
  return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);writes++;},writes:()=>writes};
}
function go(c:Campaign,dungeon:string,ids:string[]){
  const d=content.dungeons[dungeon],q=content.quests[d.mission],town=content.towns[q.town],host=town.peoplePositions[q.host];
  if(c.state.town!==d.town)expect(c.travelTown(d.town)).toBe(true);
  c.setTownPosition(host.x,host.y);
  expect(c.acceptQuest(q.id,q.host)).toBe(true);expect(c.enterDungeon(dungeon)).toBe(true);
  for(const k of [...ids,null]){
    for(const e of c.spawns())expect(c.recordKill(e.id,e.definition.id)).toBe(true);
    if(k)expect(c.enterRoom(k)).toBe(true);
  }
  expect(c.state.result?.reason).toBe('victory');expect(c.returnTown()).toBe(true);
  expect(c.reportQuest(q.id,q.host)).toBe(true);
}
function validTownHint(c:Campaign){
  runtime.campaign=c;
  const sim=new CombatSystem({player:c.getLoadout(),width:1880,enemies:[],difficulty:c.state.difficulty});
  const html=renderToStaticMarkup(createElement(HUD,{view:{...runtime.getSnapshot(),scene:'Town',screen:'play',campaign:c.state,
    combat:sim.snapshot,training:false,panels:[],imprintCue:null,interaction:null},nativeCombat:true}));
  sim.dispose();
  const clip=html.match(/class="location-hud"[^>]*>.*?<p>(.*?)<\/p>/);
  expect(clip).not.toBeNull();return clip![1];
}
function offersQ3(c:Campaign){
  runtime.campaign=c;
  const html=renderToStaticMarkup(createElement(Panels,{view:{...runtime.getSnapshot(),campaign:c.state,training:false,
    panels:[{id:1,kind:'dialogue',subject:'pilot'}]}}));
  expect(html).toContain('织沫');
  return html.includes('data-accept="q3"');
}
afterEach(()=>{runtime.campaign=null;});
const arms=[
 ['swordsman','ASHEN_B2_SWORD_MOONQUAY','a2ab74624bc89c44a496b512bdceff5c2bef34891155da8f8f1fa439112783db'],
 ['mage','ASHEN_B2_MAGE_MOONQUAY','af0a5ef8da9af0e65dceef380e248167aa73b900cc45e130b23f2818e970499a']
] as const;

describe('第二章已交的第三章新手导航，不改可接取/进入/存档规则',()=>{
 it.each(arms)('%s 灰港织沫不发第三章；舆图到沉月水都才可接', (hero,fileVar,hash)=>{
  const storage=memory(),file=process.env[fileVar];
  if(file){
   const raw=readFileSync(file,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(hash);storage.setItem(SAVE_KEY,raw);
  }else{
   const fixture=Campaign.newGame(hero,'standard',storage);
   go(fixture,'rootcourt',['kiln','chief']);go(fixture,'belltower',['script','choir','chief']);
   expect(fixture.travelTown('moonquay')).toBe(true);
  }
  const c=Campaign.load(storage)!;
  expect(c.state.classId).toBe(hero);expect(c.state.town).toBe('moonquay');
  expect(c.state.quests).toEqual({q1:'complete',q2:'complete'});
  const q3=content.quests.q3;
  expect(c.missionStatus('q3')).toBe('available');expect(c.canEnter('tidalwell')).toBe(false);
  expect(c.travelTown('greyharbor')).toBe(true); // legitimate map transfer; Q3 stays unaccepted
  expect(c.currentTown().people).toContain(q3.host);
  const differentDesk=c.currentTown().peoplePositions.pilot;c.setTownPosition(differentDesk.x,differentDesk.y);
  expect(c.atQuestDesk(q3,false,'pilot')).toBe(false);expect(offersQ3(c)).toBe(false);
  expect(c.acceptQuest('q3','pilot')).toBe(false);expect(c.townUnlocked('moonquay')).toBe(true);
  const remote=storage.getItem(SAVE_KEY),writes=storage.writes();
  expect(validTownHint(c)).toBe('舆图 → 沉月水都 · 找织沫接取任务');
  expect(storage.getItem(SAVE_KEY)).toBe(remote);expect(storage.writes()).toBe(writes);
  expect(c.travelTown('moonquay')).toBe(true);expect(validTownHint(c)).toBe('向 织沫 接取任务');
  expect(c.canEnter('tidalwell')).toBe(false);
  const npc=content.towns.moonquay.peoplePositions.pilot;c.setTownPosition(npc.x,npc.y);expect(offersQ3(c)).toBe(true);
  expect(c.acceptQuest('q3','pilot')).toBe(true);expect(c.canEnter('tidalwell')).toBe(true);
  expect(validTownHint(c)).toBe('按 Tab 选择 倒月潮井');
  expect(c.travelTown('greyharbor')).toBe(true);expect(validTownHint(c)).toBe('按 Tab 选择 倒月潮井');
 });
});
