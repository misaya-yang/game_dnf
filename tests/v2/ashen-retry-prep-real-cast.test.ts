/** Real settled saves and actual UI handlers (not browser input), then the
 * ordinary restart path and real key input in the restarted room. */
import {afterAll,afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createElement,type ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Campaign} from '../../src/domain/Campaign';
import {runtime} from '../../src/game/Runtime';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';
import {Results} from '../../src/ui/Results';
import {Skills} from '../../src/ui/Skills';
import {Panels} from '../../src/ui/Panels';
import type {CampaignState} from '../../src/domain/types';

const hooks=vi.hoisted(()=>({i:0,state:new Map<number,unknown>()}));
vi.mock('react',async read=>({...await read<typeof import('react')>(),
 useEffect:()=>{},useRef:<T>(current:T)=>({current}),
 useState:<T>(start:T|(()=>T))=>{
  const index=hooks.i++;if(!hooks.state.has(index))hooks.state.set(index,typeof start==='function'?(start as ()=>T)():start);
  return [hooks.state.get(index) as T,(v:T)=>{hooks.state.set(index,v);}];
 }
}));
const sha=(raw:string)=>createHash('sha256').update(raw).digest('hex');
const parent=process.env.ASHEN_RETRY_PREP_PARENT==='1',trace:unknown[]=[];
type P=Record<string,unknown>&{children?:unknown;onClick?:()=>void;disabled?:boolean};
function find(tree:unknown,k:string,n:string|number):P|undefined{
 if(Array.isArray(tree)){
  for(const e of tree){const b=find(e,k,n);if(b)return b;}return undefined;
 }
 if(!tree||typeof tree!=='object'||!('type' in tree))return;
 const e=tree as ReactElement<P>;
 if(e.type==='button'&&e.props[k]===n)return e.props;
 return typeof e.type==='function'?undefined:find(e.props.children,k,n);
}
const cfg=[
 {hero:'swordsman',label:'old-rescue-routine',control:'ember_hook',pierce:'ember_lance',sha:'13b1ca491a3c8c5b6edd0bd696b5511712e28f119e83975370eed8ab174d38c1'},
 {hero:'mage',label:'old-missing-routine',control:'ice_mirror',pierce:'storm_lance',sha:'3476c8891449ebb7131dc3e2b7b102525de075c48f7bf98035930d4b0064fa2c'},
] as const;
type F=(typeof cfg)[number];
function gear(c:Campaign,f:F){
 // Every point and each of the two saved presets uses the real book APIs.
 expect(c.currentBook().skills[f.control]).toBe(1);expect(c.learn(f.pierce)).toBe(true);
 expect(c.equipSkill(f.pierce,5)).toBe(true);expect(c.saveBuild(0)).toBe(true);
 expect(c.equipSkill(f.control,5)).toBe(true);expect(c.saveBuild(1)).toBe(true);
 expect(c.loadBuild(0)).toBe(true);
}
function rewards(s:CampaignState){return {quest:s.quests,claims:s.claims,clears:s.clears,items:s.inventory,
 xp:s.xp,runes:s.runes,kills:s.kills,level:s.level,points:s.books[s.classId].points,flags:s.flags,work:s.defeated};}
function start(f:F){
 let disk=readFileSync(new URL('./fixtures/root-receipt-'+f.label+'.raw.json',import.meta.url),'utf8'),writes=0;
 expect(sha(disk)).toBe(f.sha);
 const store={getItem:(k:string)=>k===SAVE_KEY?disk:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY){disk=v;writes++;}}};
 const orig=Campaign.load(store)!;expect(orig.state.classId).toBe(f.hero);expect(orig.state.route).toBe('results');
 expect(orig.missionStatus('q1')).toBe('complete');expect(orig.state.run?.id).toBe('run-2');expect(orig.state.result?.reason).toBe('victory');
 const init=JSON.stringify(rewards(orig.state));
 gear(orig,f);
 expect(JSON.stringify({...rewards(orig.state),points:JSON.parse(init).points})).toBe(init);
 const mountedDisk=disk;
 const pending:string[]=[],queue=(x:string)=>pending.push(x);
 vi.stubGlobal('localStorage',store);
 runtime.attachScene('Title',queue);runtime.setScreen('title');runtime.continue();
 expect(runtime.getSnapshot().screen).toBe('results');expect(pending).toEqual(['Results']);
 if(process.env.ASHEN_RETRY_PREP_SAVE)writeFileSync(process.env.ASHEN_RETRY_PREP_SAVE+'/'+f.hero+'-real-victory-presets.raw.json',mountedDisk);
 return {game:runtime.campaign!,store,disk:()=>disk,writes:()=>writes,pending,queue};
}
function fight(c:Campaign,f:F,cell:'line'|'pressure'){
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width??1280,
  seed:c.state.runCounter+17,spawn:{x:176,y:445},difficulty:c.state.difficulty});
 const io=new InputController(new EventTarget() as Window),p=sim.player;
 const replay=f.hero==='swordsman',side=cell==='pressure'&&replay;
 // FR1.1 only changes the sword pressure replay; settings, presets, and line stay identical.
 const walk=cell==='line'?40:replay?(parent?62:58):60;
 const tapAt=cell==='line'?40:replay?(parent?74:95):90;
 const follow=replay?(cell==='line'?61:parent?88:107):-1;
 const edges:unknown[]=[],hits:unknown[]=[],hurts:unknown[]=[],absorb:unknown[]=[],starts:unknown[]=[],opened:unknown[]=[];
 const set=(i:number,k:string,b:boolean)=>{io.setKey(k,b);edges.push([i,k,b]);};
 try{
  set(0,'KeyD',true);if(side)set(0,'KeyS',true);
  for(let i=0;i<tapAt+84;i++){
   if(side&&i===(parent?7:4))set(i,'KeyS',false);
   if(i===walk)set(i,'KeyD',false);
   if(i===tapAt){
    opened.push([p.x,p.y,p.hp,p.mana,p.stamina,sim.enemies.map(a=>[a.uid,a.x,a.y,a.hp])]);
    set(i,'KeyV',true);set(i,'KeyV',false);
   }
   if(i===follow){set(i,'KeyE',true);set(i,'KeyE',false);}
   sim.update(1/60,io.sample());
   for(const e of sim.drainEvents()){
    if(e.actorId==='player'&&e.type==='action'&&e.phase==='start')starts.push([i,e.moveId]);
    if(e.actorId==='player'&&e.type==='hit')hits.push([i,e.moveId,e.targetId,e.amount]);
    if(e.targetId==='player'&&e.type==='hit')hurts.push([i,e.moveId,e.amount]);
    if(e.phase==='ward-absorb')absorb.push([i,e.targetId,e.amount]);
   }
  }
  return {edges,opened,starts,hits,hurts,absorb};
 }finally{io.dispose();sim.dispose();}
}
beforeEach(()=>{hooks.state.clear();vi.useFakeTimers();});
afterEach(()=>{
 runtime.clearPanels();runtime.pause.clear();runtime.attachScene('Title',()=>{});runtime.setScreen('title');
 vi.runOnlyPendingTimers();vi.useRealTimers();vi.unstubAllGlobals();runtime.campaign=null;
});
describe('原路重试前能用同一页更换已存打法，触屏不必回城重走',()=>{
 it.each(cfg)('$hero 结算选择曾经保存的另一套，再次挑战后真出这套 V 技能',f=>{
  const group=[];
  for(const index of [0,1]) {
   hooks.state.clear();
   const s=start(f),game=s.game,cold=s.disk(),r=game.state.result,economy=structuredClone(rewards(game.state)),difficulty=game.state.run?.difficulty;
   const getResult=()=>Results({view:runtime.getSnapshot()});
   let target=find(getResult(),'id','retrySkills');
   expect(target!=null).toBe(!parent);
   if(target){
    target.onClick!();expect(runtime.getSnapshot().panels).toEqual([]);expect(s.disk()).toBe(cold);
    expect(s.pending).toEqual(['Results']);
   }
   expect(s.pending.shift()).toBe('Results');runtime.attachScene('Results',s.queue);runtime.setScreen('results');
   target=find(getResult(),'id','retrySkills');const w=s.writes();
   if(parent){
    // Existing keyboard-accessible path to the very same book, not a touch claim.
    runtime.openPanel('skills');
   }else{
    expect(target).toBeDefined();target!.onClick!();target!.onClick!();
    const shown=renderToStaticMarkup(createElement(Panels,{view:runtime.getSnapshot()}));
    expect(shown).toContain('aria-label="重试前整备"');expect(shown).toContain('data-retry-prep="true"');
   }
   expect(runtime.getSnapshot().panels).toHaveLength(1);expect(s.disk()).toBe(cold);expect(s.writes()).toBe(w);
   hooks.i=0;
   const selected=find(Skills(),'data-build-load',index);expect(selected?.disabled).toBe(false);selected!.onClick!();
   expect(s.writes()).toBe(w+1);expect(game.state.result).toBe(r);expect(rewards(game.state)).toEqual(economy);
   expect(game.getLoadout().equipped[5]).toBe(index?f.control:f.pierce);
   runtime.closePanel();expect(s.pending).toEqual([]);expect(runtime.getSnapshot().screen).toBe('results');
   find(getResult(),'id','retryDungeon')!.onClick!();find(getResult(),'id','retryDungeon')?.onClick!();
   expect(s.pending).toEqual(['Dungeon']);expect(s.writes()).toBe(w+2);expect(rewards(game.state)).toEqual(economy);
   const again=Campaign.load(s.store)!;expect(again.state.run).toMatchObject({id:'run-3',dungeon:'rootcourt',room:'path',difficulty,earned:{xp:0,runes:0,sp:0,drops:{}}});
   expect(again.getLoadout().equipped[5]).toBe(index?f.control:f.pierce);
   const line=fight(again,f,'line'),pressure=fight(again,f,'pressure');
   expect(line.starts[0]).toEqual([40,index?f.control:f.pierce]);
   expect(pressure.starts[0]).toEqual([f.hero==='swordsman'?(parent?74:95):90,index?f.control:f.pierce]);
   group.push({index,noWriteOnOpen:true,receipt:r,book:again.currentBook(),line,pressure});
   runtime.clearPanels();runtime.attachScene('Title',()=>{});runtime.setScreen('title');
  }
  const [pierce,control]=group;
  expect(pierce.line.opened).toEqual(control.line.opened);expect(pierce.line.edges).toEqual(control.line.edges);
  expect(pierce.pressure.opened).toEqual(control.pressure.opened);expect(pierce.pressure.edges).toEqual(control.pressure.edges);
  expect(pierce.line.hits.map(e=>(e as [number,string,string,number]).slice(2))).toEqual(f.hero==='swordsman'?[['path/mob0',100],['path/mob1',78]]:[['path/mob0',86],['path/mob1',78]]);
  expect(control.pressure.hurts).toEqual([]);expect(pierce.pressure.hurts).toEqual([[f.hero==='swordsman'?(parent?157:178):155,'thornhound-0',18]]);
  if(f.hero==='mage')expect(control.pressure.absorb).toEqual([[155,'path/mob1',18.48]]);
  else expect(control.pressure.hits).toEqual([[parent?83:103,'ember_hook','path/mob0',55],[parent?98:127,'sky_break','path/mob0',45]]);
  trace.push({hero:f.hero,sha:f.sha,group});
 });
});
afterAll(()=>{const path=process.env.ASHEN_RETRY_PREP_JSON;if(path)writeFileSync(path,JSON.stringify(trace,null,2)+'\n');});
