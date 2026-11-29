/** Actual native standard Q3 and Q4 saves; simulate room mounting, not playing or changing combat to prove UI. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {runtime,type UiState} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import {Panels} from '../../src/ui/Panels';
import {WorldMap} from '../../src/ui/WorldMap';

const parents={
 swordsman:{q3:'32d6492b5da8943de47f83b3c25429d47892f8cfeb2f54e1a8a3ded4aa3ea2cc',q4:'d14a34b62ead7e88b415285cdf04c5d277d2b2686486c016f9ee4fc44b5c2395'},
 mage:{q3:'dcd2772636657bb6ac6175f235d4e197448f96cc40823ee267fc3385c3008915',q4:'dafa88117154770ceb22d7414a05a59e0b3d489f91ab7a78bc111fb40a7cacc7'},
} as const;
const classIds=['swordsman','mage'] as const;
const marker='data-encounter-help="ice-charge-riposte"';
function exact(hero:(typeof classIds)[number],task:'q3'|'q4'){
 const p=new URL('./fixtures/'+(task==='q3'?'mi7-':'ctq-')+hero+'-post-'+task+'.raw.json',import.meta.url);
 const raw=readFileSync(p,'utf8');expect(createHash('sha256').update(raw).digest('hex')).toBe(parents[hero][task]);
 let bytes=raw;
 const store={getItem:(k:string)=>k===SAVE_KEY?bytes:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY)bytes=v;}};
 const c=Campaign.load(store)!;runtime.campaign=c;
 expect(c.state.classId).toBe(hero);expect(c.state.difficulty).toBe('standard');
 return {c,bytes:()=>bytes};
}
function view(c:Campaign,stage:Partial<UiState>={}):UiState {
 return {...runtime.getSnapshot(),campaign:c.state,scene:c.state.route==='dungeon'?'Dungeon':'Town',
  training:false,screen:'play',combat:null,panels:[{id:1,kind:'pause'},{id:2,kind:'help'}],...stage};
}
function render(v:UiState){return renderToStaticMarkup(createElement(Panels,{view:v}));}
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);runtime.campaign=null;vi.unstubAllGlobals();});

it('真Q3交付后先不打扰月港，正式走到赤穗身边才可在主动问的帮助中看到双解',()=>{
 const {c,bytes}=exact('swordsman','q3');
 const moon=bytes();expect(render(view(c))).not.toContain(marker);expect(bytes()).toBe(moon);
 expect(c.travelTown('frostwatch')).toBe(true);
 const frozen=bytes(),v=view(c,{panels:[{id:1,kind:'pause'}]});
 expect(render(v)).not.toContain(marker);
 const html=render(view(c));
 expect(html).toContain(marker);expect(html).toContain('裂冰奔兽');expect(html).toContain('架住它的冲锋');
 expect(html).toContain('仍在地面');expect(html).toContain('W / S + J');expect(html).toContain('松开 A / D');
 expect(html).toContain('重新点 J');expect(html).toContain('前冲更短');expect(html).toContain('保留原本的前冲');
 expect(html).toContain('按住 J 不会触发横踏');
 expect(html.indexOf(marker)).toBeLessThan(html.indexOf('行路记录'));
 expect(bytes()).toBe(frozen);
});
it.each(classIds)('同章真实当前两职：%s 首房有裂冰奔兽，只有正式地面剑士帮助显示这条',hero=>{
 const {c,bytes}=exact(hero,'q3');
 expect(c.travelTown('frostwatch')).toBe(true);
 expect(c.acceptQuest('q4','standard')).toBe(true);
 expect(c.enterDungeon('bonepass')).toBe(true);
 const room=c.currentRoom()!,sim=new CombatSystem({player:c.getLoadout(),difficulty:c.state.difficulty,
  width:room.width||1280,enemies:c.spawns(),seed:c.state.runCounter+17});
 const raw=bytes();
 try{
  expect(room.key).toBe('trench');
  expect(sim.snapshot.enemies.some(e=>e.definitionId==='icecharger'&&!e.dead)).toBe(true);
  const active=view(c,{combat:sim.snapshot});
  const html=render(active);
  expect(html.includes(marker)).toBe(hero==='swordsman');
  expect(html).toContain('抓准时机后按 J 反击');
  expect(render({...active,training:true,scene:'Training'})).not.toContain(marker);
  expect(render({...active,combat:null})).not.toContain(marker);
  expect(bytes()).toBe(raw);
 }finally{sim.dispose();}
});
it('剑士新档的正常帮助不提前塞进第四章提示',()=>{
 const c=Campaign.newGame('swordsman','standard',null);runtime.campaign=c;
 const html=render(view(c));
 expect(html).not.toContain(marker);expect(html).toContain('抓准时机后按 J 反击');
});
it.each(classIds)('实际Q4交付冷档：%s 的Q5在赤穗处可直接接，没接前不让出发，接后仍默认日核冶场',hero=>{
 const {c,bytes}=exact(hero,'q4');
 expect(c.state.town).toBe('frostwatch');expect(c.state.townPosition).toEqual({x:297,y:444});
 expect(c.missionStatus('q4')).toBe('complete');expect(c.state.trackedQuest).toBe('q5');
 const raw=bytes(),v=view(c,{panels:[{id:1,kind:'dialogue',subject:'standard'}]});
 expect(c.missionStatus('q5')).toBe('available');
 expect(render(v)).toContain('data-accept="q5"');
 expect(c.enterDungeon('sunworks')).toBe(false);expect(bytes()).toBe(raw);
 expect(c.acceptQuest('q5','standard')).toBe(true);
 expect(c.trackedMission()?.dungeon).toBe('sunworks');
 const html=renderToStaticMarkup(createElement(WorldMap,{view:view(c,{scene:'WorldMap',screen:'map',panels:[]})}));
 expect(html).toContain('data-dungeon="sunworks" aria-pressed="true"');
 expect(c.state.run).toBeNull();
});
