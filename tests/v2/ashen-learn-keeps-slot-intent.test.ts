/** Control-level verification from signed native Greyharbor arrivals. Actual
 * modal handlers, dual slot actions, and fixed-step combat; no browser claim. */
import {afterAll,afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import type {ReactElement} from 'react';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController,type UiCommand} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';
import {Skills} from '../../src/ui/Skills';

const mock=vi.hoisted(()=>({
 i:0,j:0,k:0,focus:'',state:new Map<number,unknown>(),refs:new Map<number,{current:unknown}>(),
 effects:new Map<number,readonly unknown[]>(),deferred:[] as (()=>void)[],
 cleanup:[] as (()=>void)[],
}));
vi.mock('react',async read=>({...await read<typeof import('react')>(),
 useState:<T>(start:T|(()=>T))=>{
  const i=mock.i++;
  if(!mock.state.has(i))mock.state.set(i,typeof start==='function'?(start as ()=>T)():start);
  return [mock.state.get(i) as T,(v:T)=>{mock.state.set(i,v);}];
 },
 useRef:<T>(current:T)=>{
  const i=mock.j++;if(!mock.refs.has(i))mock.refs.set(i,{current});
  return mock.refs.get(i)!;
 },
 useEffect:(fn:()=>void,deps:readonly unknown[])=>{
  const i=mock.k++,old=mock.effects.get(i);
  if(!old||old.length!==deps.length||deps.some((v,j)=>!Object.is(v,old[j]))){
   mock.effects.set(i,deps);mock.deferred.push(fn);
  }
 }
}));
type Props=Record<string,unknown>&{children?:unknown;onClick?:()=>void;disabled?:boolean;ref?:
 {current:unknown}|((ref:{focus:()=>void}|null)=>void)};
function screen(){
 mock.i=0;mock.j=0;mock.k=0;for(const clean of mock.cleanup.splice(0))clean();
 const owned=new Map<string,Props>();
 function visit(x:unknown){
  if(Array.isArray(x)){for(const child of x)visit(child);return;}
  if(!x||typeof x!=='object'||!('type' in x))return;
  const {type,props}=x as ReactElement<Props>;
  if(type==='button'){
   const p=['data-learn','data-equip-skill','data-skill','aria-label'].find(a=>a in props);
   if(p){
    const id=p+':'+props[p]+(p==='data-equip-skill'?':'+props['data-slot']:'');
    owned.set(id,props);
    const node={focus:()=>{if(!props.disabled)mock.focus=id;}},ref=props.ref;
    if(typeof ref==='function'){ref(node);mock.cleanup.push(()=>ref(null));}
    else if(ref){ref.current=node;mock.cleanup.push(()=>{ref.current=null;});}
   }
  }
  if(typeof type!=='function')visit(props.children);
 }
 visit(Skills());for(const fn of mock.deferred.splice(0))fn();return owned;
}
const label=(x:unknown):string=>Array.isArray(x)?x.map(label).join(''):typeof x==='string'?x:'';
const args=[
 {hero:'swordsman',file:'sword',sha:'0b2814e0d17a91984eff614cf8bd7bcff6446fbff7bd48088a8834f7afde8780',art:'ember_hook',print:'牵烬索',starter:'cinder_slash',starterName:'余烬斩',next:'ember_lance'},
 {hero:'mage',file:'mage',sha:'c245c49237c547e669d79d8c6d6addffbc69ecb6cf8992606ff19fd5ad96061d',art:'ice_mirror',print:'霜镜衣',starter:'cinder_bolt',starterName:'灯芯火',next:'storm_lance'},
] as const;
type Profile=(typeof args)[number];
const traces:unknown[]=[];
function game(profile:Profile){
 const raw=readFileSync(new URL('./fixtures/q1-native-'+profile.file+'-greyharbor.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(raw).digest('hex')).toBe(profile.sha);
 let disk=raw,writes=0;
 const store={getItem:(k:string)=>k===SAVE_KEY?disk:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY){disk=v;writes++;}}};
 vi.stubGlobal('localStorage',store);
 const path:string[]=[];
 runtime.attachScene('Title',k=>path.push(k));runtime.setScreen('title');runtime.continue();
 expect(path).toEqual(['Town']);runtime.attachScene('Town',()=>{});
 const c=runtime.campaign!;
 expect([c.state.classId,c.state.town,c.state.level,c.missionStatus('q1'),c.missionStatus('q2')]).toEqual([profile.hero,'greyharbor',4,'complete','available']);
 expect(c.currentBook().points).toBe(8);expect(c.currentBook().equipped.slice(4)).toEqual([null,null]);
 // This invokes the same registered KeyN menu command, not a fabricated panel state.
 const command=(runtime as unknown as {command:(key:UiCommand)=>void}).command;
 const ctl=new InputController(new EventTarget() as Window,command);
 ctl.setKey('KeyN',true);ctl.setKey('KeyN',false);
 expect(runtime.getSnapshot().panels.at(-1)?.kind).toBe('skills');
 return {c,store,ctl,disk:()=>disk,writes:()=>writes};
}
function market(c:Campaign,p:Profile,slot:'C'|'V'){
 const market=c.currentTown().peoplePositions.scribe;c.setTownPosition(market.x,market.y);
 expect(c.acceptQuest('q2','scribe')).toBe(true);expect(c.enterDungeon('belltower')).toBe(true);
 expect(c.currentRoom()?.key).toBe('market');
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const ctl=new InputController(new EventTarget() as Window),ev:Array<[number,CombatEvent]>=[];
 const tap=(key:string)=>{ctl.setKey(key,true);ctl.setKey(key,false);};
 try{
  ctl.setKey('KeyD',true);
  if(p.hero==='mage')ctl.setKey('KeyS',true);
  for(let i=0;i<165;i++){
   if(i===(p.hero==='mage'?13:46))ctl.setKey('KeyD',false);
   if(i===18&&p.hero==='mage')ctl.setKey('KeyS',false);
   if(i===(p.hero==='mage'?105:46))tap('Key'+slot);
   sim.update(1/60,ctl.sample());ev.push(...sim.drainEvents().map(e=>[i,e] as [number,CombatEvent]));
  }
  return {starts:ev.filter(([,e])=>e.type==='action'&&e.phase==='start'&&e.actorId==='player').map(([t,e])=>[t,e.moveId]),
   traits:ev.filter(([,e])=>e.moveId===p.art&&e.kind==='tether'||e.phase==='ward-absorb').map(([t,e])=>[t,e.moveId,e.phase,e.targetId]),
   damage:ev.filter(([,e])=>e.type==='hit'&&e.targetId==='player').map(([t,e])=>[t,e.moveId,e.amount])};
 }finally{ctl.dispose();sim.dispose();}
}
beforeEach(()=>{mock.i=0;mock.state.clear();mock.refs.clear();mock.effects.clear();mock.cleanup=[];mock.deferred=[];mock.focus='';vi.useFakeTimers();});
afterEach(()=>{runtime.clearPanels();runtime.pause.clear();runtime.bindCombat(null);
 runtime.attachScene('Title',()=>{});runtime.setScreen('title');runtime.campaign=null;
 vi.runOnlyPendingTimers();vi.useRealTimers();vi.unstubAllGlobals();});
const select=(art:string)=>screen().get('data-skill:'+art)!.onClick!();
const choose=(slot:'C'|'V')=>screen().get('aria-label:'+slot+' 槽 · 空槽，选择装入')!.onClick!();
const learn=(id:string)=>screen().get('data-learn:'+id);
describe('首通真档技能书，先选招再选空槽也能完成同一动作',()=>{
 it.each(args)('$hero：保留主动招，V 才会实出，C 保持为空',p=>{
  const {c,store,ctl,disk,writes}=game(p),before=disk(),n=writes();
  try{
   select(p.art);
   expect(learn(p.art)?.disabled).toBe(false);
   choose('V');
   const b=learn(p.art);
   expect(b).toMatchObject({'data-learn-slot':'V',disabled:false});
   expect(label(b!.children)).toBe('领悟并装入 V · 1 悟点');
   expect(mock.focus).toBe('data-learn:'+p.art);
   expect(disk()).toBe(before);expect(writes()).toBe(n);expect(c.currentBook().points).toBe(8);
   b!.onClick!();screen();
   expect(writes()).toBe(n+1);expect(c.currentBook().points).toBe(7);
   expect(c.currentBook().equipped.slice(4)).toEqual([null,p.art]);
   expect(mock.focus).toBe('aria-label:V 槽 · '+p.print);
   expect(runtime.getSnapshot().toast).toBe('习得「'+p.print+'」 · 已装入 V');
   ctl.setKey('KeyN',true);ctl.setKey('KeyN',false);expect(runtime.getSnapshot().panels).toEqual([]);
   const hold=disk(),cold=Campaign.load(store)!;expect(cold.currentBook().equipped[5]).toBe(p.art);
   const yes=market(cold,p,'V');store.setItem(SAVE_KEY,hold);
   const no=market(Campaign.load(store)!,p,'C');expect(no.starts).toEqual([]);
   expect(yes.starts).toEqual([[p.hero==='mage'?105:46,p.art]]);
   if(p.hero==='mage'){
    expect(yes.traits.some(e=>e[2]==='ward-absorb')).toBe(true);expect(no.traits).toEqual([]);
    expect(no.damage[0]?.[2]).toBeGreaterThan(0);
   }else{
    expect(yes.traits.some(e=>e[2]==='pulse')).toBe(true);expect(no.traits).toEqual([]);
   }
   traces.push({hero:p.hero,source:p.sha,route:'belltower/market',newAbility:p.art,destination:'V',
    discoveryAndSlotPreviewWrote:0,confirmWrote:1,coldEquip:cold.currentBook().equipped,V:yes,C:no});
  }finally{ctl.dispose();}
 });
 it.each(args)('$hero：顺序随意，不选槽时在扣点前写明实际 C；已学招仍可移到空 V',p=>{
  const {c,ctl,disk,writes}=game(p),before=disk(),n=writes();
  try{
   select(p.art);const b=learn(p.art)!;
   expect(b['data-learn-slot']).toBeUndefined();expect(label(b.children)).toBe('领悟并装入 C · 1 悟点');
   expect(disk()).toBe(before);b.onClick!();screen();
   expect(writes()).toBe(n+1);expect(c.currentBook().equipped.slice(4)).toEqual([p.art,null]);
   expect(runtime.getSnapshot().toast).toBe('习得「'+p.print+'」 · 已装入 C');
   select(p.starter);choose('V');const b2=screen().get('data-equip-skill:'+p.starter+':5')!;
   expect(mock.focus).toBe('data-equip-skill:'+p.starter+':5');expect(writes()).toBe(n+1);
   b2.onClick!();expect(c.currentBook().equipped[5]).toBe(p.starter);expect(c.currentBook().equipped[0]).toBe(null);
   expect(c.currentBook().points).toBe(7);
  }finally{ctl.dispose();}
 });
 it('满槽初学不挤掉任何已装技能，未解锁传承不在空槽获得领悟许可',()=>{
  const p=args[0],{c,ctl,disk,writes}=game(p),n=writes(),before=disk();
  try{
   select('silent_wheel');expect(learn('silent_wheel')!.disabled).toBe(true);
   choose('V');expect(screen().get('data-learn:silent_wheel')).toBeUndefined();
   expect(disk()).toBe(before);expect(writes()).toBe(n);
   expect(c.learn('ember_hook')).toBe(true);expect(c.learn('ember_lance')).toBe(true);
   const full=c.currentBook().equipped.slice(),points=c.currentBook().points;
   select('root_shatter');const stale=learn('root_shatter')!;
   expect(stale).toMatchObject({'data-learn-slot':'V',disabled:true});
   const fullSave=disk();stale.onClick!();expect(disk()).toBe(fullSave);
   screen().get('aria-label:V 槽 · 烬星投枪')!.onClick!();
   select('root_shatter');const b=learn('root_shatter')!;
   expect(label(b.children)).toBe('领悟（暂不装槽） · 1 悟点');b.onClick!();
   expect(c.currentBook().equipped).toEqual(full);expect(c.currentBook().points).toBe(points-1);
  }finally{ctl.dispose();}
 });
});

afterAll(()=>{const path=process.env.ASHEN_SLOT_INTENT_JSON;if(path)writeFileSync(path,JSON.stringify(traces,null,2)+'\n');});
