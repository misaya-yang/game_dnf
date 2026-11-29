/** Profile provenance: untouched browser-earned first Q2 entries, with the
 * previous Market genuinely clear. Learn the ward, walk to both actual doors
 * and cast/encounter using InputController fixed steps. Not new browser footage. */
import {afterAll,describe,expect,it,vi} from 'vitest';
import type Phaser from 'phaser';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {runtime} from '../../src/game/Runtime';
import {HUD} from '../../src/ui/HUD';
import {CombatEffects} from '../../src/game/vfx/CombatEffects';
import {SAVE_KEY} from '../../src/save/storage';
import type {CombatEvent} from '../../src/shared/types';

vi.mock('phaser',()=>({default:{BlendModes:{NORMAL:0,ADD:1},WEBGL:2}}));
vi.mock('../../src/game/animation/ActorView',()=>({actorHand:()=>null,actorGeometry:()=>undefined}));
const cases=[
 {hero:'swordsman',from:'script',file:'first-sword-bell-script-guard',sha:'c58dd78fafbaae7044b568cf4ed064bbfc6156d17ef459ebf5dc0a7fe8c70266',spell:'orbit_ward',resource:'stamina',cost:19},
 {hero:'mage',from:'vestry',file:'vestry-first-mage-double-cut',sha:'69860e114198663d80272bd33065ee17b2d23a2d29b12dc4e3eb67c0e96a84f7',spell:'ice_mirror',resource:'mana',cost:16},
] as const;
type Profile=typeof cases[number];
type Arm='ready'|'none'|'expired'|'winding';
const trace:unknown[]=[],boundaries:unknown[]=[];
const old=process.env.ASHEN_WARD_DOOR_PARENT==='1';
const expectsStart=(spell:string,e:CombatEvent)=>e.type==='action'&&e.actorId==='player'&&e.moveId===spell&&e.phase==='start';
const hash=(data:string)=>createHash('sha256').update(data).digest('hex');

function prepare(x:Profile){
 const raw=readFileSync(new URL('./fixtures/'+x.file+'.raw.json',import.meta.url),'utf8');
 expect(hash(raw)).toBe(x.sha);
 let saved=raw;
 const storage={getItem:(k:string)=>k===SAVE_KEY?saved:null,setItem:(k:string,v:string)=>{if(k===SAVE_KEY)saved=v;}};
 const c=Campaign.load(storage)!;
 expect([c.state.classId,c.state.difficulty,c.missionStatus('q1'),c.missionStatus('q2'),c.state.run?.dungeon,c.currentRoom()?.key])
  .toEqual([x.hero,'standard','complete','active','belltower',x.from]);
 expect(c.state.run?.slain.market.slice().sort()).toEqual(['market/mob0','market/mob1','market/mob2']);
 expect(c.currentBook().equipped.slice(4)).toEqual([null,null]);expect(c.currentBook().skills[x.spell]).toBeUndefined();
 expect(c.learn(x.spell,5)).toBe(true);
 expect(c.currentBook().points).toBe(JSON.parse(raw).books[x.hero].points-content.skills[x.spell].cost);
 expect(c.getLoadout().equipped[5]).toBe(x.spell);expect(c.getLoadout().equipped[4]).toBeNull();
 return {c,storage,saved:()=>saved};
}
function room(c:Campaign){
 const s=new CombatSystem({player:c.getLoadout(),width:c.currentRoom()!.width??1280,
  difficulty:c.state.difficulty,enemies:c.spawns(),seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const cp=c.checkpoint();if(cp)s.restore(cp);return s;
}
function input(s:CombatSystem){
 const i=new InputController(new EventTarget() as Window),es:CombatEvent[]=[];
 const tick=(n=1)=>{for(let f=0;f<n;f++){s.update(1/60,i.sample());es.push(...s.drainEvents());}};
 const tap=(code:string)=>{i.setKey(code,true);i.setKey(code,false);tick();};
 const walk=(code:string,until:()=>boolean)=>{
  i.setKey(code,true);let f=0;while(!until()&&f<190){tick();f++;}
  i.setKey(code,false);expect(until()).toBe(true);
 };
 return {i,es,tick,tap,walk};
}
function returnMarket(c:Campaign){
 const s=room(c),io=input(s);
 try{
  io.walk('KeyA',()=>s.player.x<=115);
  expect(s.player.x).toBeGreaterThan(86);
  expect(Math.hypot(s.player.x-90,(s.player.y-445)*1.32)).toBeLessThan(43);
  const cp=s.checkpoint();
  expect(c.enterRoom('market',cp,true)).toBe(true);
  expect(c.currentRoom()?.key).toBe('market');expect(c.roomClear()).toBe(true);
 }finally{io.i.dispose();s.dispose();}
}
function moveNearLower(c:Campaign,s:CombatSystem,io:ReturnType<typeof input>){
 expect(c.doorOpen('vestry')).toBe(true);
 io.walk('KeyD',()=>s.player.x>=1118);
 io.walk('KeyS',()=>s.player.y>=516);
 io.tick(8);
 const d=Math.hypot(s.player.x-(s.width-103),(s.player.y-519)*1.32);
 // This is a genuine G interaction range but not the automatic threshold:
 // the user can choose to cast before actually entering the neighboring room.
 expect(d).toBeGreaterThan(43);expect(d).toBeLessThan(85);
 return [s.player.x,s.player.y];
}
function transfer(x:Profile,arm:Arm,tryGuard=false){
 const {c,storage}=prepare(x);returnMarket(c);
 const start=room(c),io=input(start);
 try{
  const pos=moveNearLower(c,start,io),pre=start.player[x.resource];
  if(arm!=='none')io.tap('KeyV');
  const cost=pre-start.player[x.resource];
  expect(cost).toBe(arm==='none'?0:x.cost);
  if(arm==='ready')io.tick(23);
  if(arm==='expired')io.tick(250);
  if(arm==='none')io.tick(24);
  if(tryGuard){io.tap('KeyL');expect(start.player.statuses.guard).toBeGreaterThan(0);}
  const cp=start.checkpoint(),a=structuredClone(c.state.run!.earned),balance=c.currentBook().points;
  if(arm==='none')expect(io.es.some(e=>expectsStart(x.spell,e))).toBe(false);
  else expect(io.es.filter(e=>expectsStart(x.spell,e))).toHaveLength(1);
  expect(!!cp.ward).toBe(arm==='ready');
  if(arm!=='none')expect(cp.player.cooldowns[x.spell]).toBeGreaterThan(0);
  if(cp.ward){
   expect(cp.ward.amount).toBeCloseTo(start.player.maxHp*content.skills[x.spell].wardFraction!,8);
   expect(cp.ward.remaining).toBeLessThan(content.skills[x.spell].duration!);
  }
  const sameId=c.state.run!.id,points=c.currentBook().points;
  expect(c.enterRoom('vestry',cp)).toBe(true);
  const valid=Campaign.load(storage)!;expect(valid.state.run!.id).toBe(sameId);expect(valid.currentRoom()?.key).toBe('vestry');
  expect(valid.state.run!.earned).toEqual(a);expect(valid.currentBook().points).toBe(balance);
  expect(valid.checkpoint()?.player[x.resource]).toBe(cp.player[x.resource]);
  expect(valid.checkpoint()?.player.cooldowns[x.spell]??0).toBe(cp.player.cooldowns[x.spell]??0);
  return {c:valid,storage,cp,pos,cost,entry:valid.checkpoint()!,points};
 }finally{io.i.dispose();start.dispose();}
}

function nextCombat(c:Campaign,x:Profile){
 const s=room(c),io=input(s);
 try{
  expect(s.drainEvents()).toEqual([]);
  const entry={hp:s.player.hp,ward:s.checkpoint().ward??null,zones:s.snapshot.zones.filter(z=>z.kind==='ward').length,cd:s.player.cooldowns[x.spell]??0};
  io.walk('KeyD',()=>s.player.x>=423);
  io.tick(134);
  const hp=s.player.hp,firstCombat=[...io.es];io.tick(54);
  return {entry,hp,final:s.checkpoint().ward??null,
   absorbs:firstCombat.filter(e=>e.phase==='ward-absorb').map(e=>[e.time,e.targetId,e.amount,e.data?.sourceMove]),
   incoming:firstCombat.filter(e=>e.type==='hit'&&e.targetId==='player').map(e=>[e.time,e.actorId,e.amount,e.moveId]),
   mirrorReady:io.es.some(e=>e.phase==='mirror-counter')||!!s.snapshot.mirrorCounter,
   newCast:io.es.some(e=>expectsStart(x.spell,e)),
  };
 }finally{io.i.dispose();s.dispose();}
}

function display(c:Campaign,sim:CombatSystem,effects:boolean){
 const paint:Array<Array<[string,...number[]]>>=[];
 const fake=(graphics=false)=>{
  const log:Array<[string,...number[]]>=[];if(graphics)paint.push(log);
  const brush:unknown=new Proxy({},{get:(_target,k)=>k==='clear'?()=>{log.length=0;return brush;}:
    (...args:number[])=>{if(graphics)log.push([String(k),...args]);return brush;}});
  return brush;
 };
 const scene={add:{graphics:()=>fake(true),particles:()=>fake(),image:()=>fake()},registry:{set(){}},
  sys:{updateList:{remove(){}},game:{renderer:{type:1}}},cameras:{main:{worldView:{left:0,right:1280,top:0,bottom:720}}}} as unknown as Phaser.Scene;
 const fx=new CombatEffects(scene,{effects,reducedFlash:true,reducedShake:true,muted:true});
 runtime.campaign=c;runtime.attachScene('Dungeon',()=>{});runtime.bindCombat(sim);runtime.setScreen('play');
 try{
  fx.sync(sim.snapshot,0);
  const html=renderToStaticMarkup(createElement(HUD,{view:runtime.getSnapshot()}));
  const color=(c:number)=>paint[0].filter(q=>(q[0]==='lineStyle'?q[2]:q[1])===c).length;
  return {sword:color(0xb4edd1),glints:color(0xd4e1cc),glass:color(0x72bfcf),crack:color(0xe1fcf2),
   pool:html.includes('data-ward-pool'),callout:html.includes('data-mirror-counter=')||html.includes('已吸收')};
 }finally{fx.destroy();runtime.bindCombat(null);runtime.campaign=null;runtime.attachScene('Title',()=>{});runtime.setScreen('title');}
}
describe('付费个人护壳维持到同一次远征的下一房，非升阶/补给或反击漏洞',()=>{
 it.each(cases)('$hero 主动买并提前布防，进铅封衣室只续原余量，在真正第一击有效',x=>{
  const r=transfer(x,'ready'),n=transfer(x,'none');
  expect(r.cp.ward).toBeDefined();expect(n.cp.ward).toBeUndefined();
  expect(r.pos).toEqual(n.pos);expect(r.entry.player.hp).toBe(n.entry.player.hp);
  const real=nextCombat(r.c,x),control=nextCombat(n.c,x);
  trace.push({hero:x.hero,sha:x.sha,from:x.from,launchFoot:r.pos,cost:r.cost,exactDoorWard:r.cp.ward,real,control});
  expect(real.newCast||control.newCast||real.mirrorReady||control.mirrorReady).toBe(false);
  expect(control.incoming.length).toBeGreaterThan(0);expect(control.absorbs).toHaveLength(0);
  if(old){expect(real.entry.ward).toBeNull();expect(real.hp).toBe(control.hp);expect(real.absorbs).toEqual([]);return;}
  expect(r.entry.ward).toEqual(r.cp.ward);
  expect(real.entry.ward).toEqual(r.cp.ward);expect(real.entry.zones).toBe(1);
  expect(real.absorbs[0].slice(1)).toEqual(['vestry/mob0',22.88,'bellsentinel-1']);
  expect(real.hp).toBeGreaterThan(control.hp);
  expect(real.final).toBeNull();
 });
 it.each(cases)('$hero：回门只能带走更短的同一护壳，不从先前房间或冷读补满',x=>{
  const {c,storage,entry}=transfer(x,'ready');
  if(old){expect(entry.ward).toBeUndefined();return;}
  const s=room(c),io=input(s);
  try{
   io.walk('KeyA',()=>s.player.x<=115);
   expect(Math.hypot(s.player.x-90,(s.player.y-445)*1.32)).toBeLessThan(43);
   const remaining=s.checkpoint();
   expect(remaining.ward?.amount).toBe(entry.ward?.amount);
   expect(remaining.ward!.remaining).toBeLessThan(entry.ward!.remaining-.1);
   expect(c.enterRoom('market',remaining,true)).toBe(true);
   const cold=room(Campaign.load(storage)!);
   try {
    expect(cold.checkpoint().ward).toEqual(remaining.ward);
    expect(cold.snapshot.zones.filter(z=>z.kind==='ward')).toHaveLength(1);
    expect(cold.drainEvents()).toEqual([]);
   } finally {cold.dispose();}
  }finally{io.i.dispose();s.dispose();}
 });
 it.each(cases)('$hero 入下一房走原护盾显示，不延续 L，法师旧盾也不能借 E 绕起手',x=>{
  const f=transfer(x,'ready',true),g=transfer(x,'none'),s=room(f.c),zero=room(g.c),io=input(s);
  try{
   for(const engine of [s,zero]){
    expect(engine.player.statuses.guard).toBeUndefined();
    expect(engine.player.statuses.riposte).toBeUndefined();
    expect(engine.player.statuses.guardCatch).toBeUndefined();
    expect(engine.snapshot.mirrorCounter).toBeUndefined();
    expect(engine.drainEvents()).toEqual([]);
   }
   const full=display(f.c,s,true),low=display(f.c,s,false),blank=display(g.c,zero,true);
   expect(blank).toEqual({sword:0,glints:0,glass:0,crack:0,pool:false,callout:false});
   const visual={hero:x.hero,full,low,blank};boundaries.push(visual);
   if(old){expect(full).toEqual(blank);expect(low).toEqual(blank);return;}
   if(x.hero==='swordsman'){
    expect(full).toEqual({...blank,sword:1});
    // The quiet version uses only the two live sword glints, never a full
    // ground orbit or numeric HUD. This is the same carried personal ward.
    expect(low).toEqual({...blank,glints:2});return;
   }
   expect(full).toEqual({...blank,glass:2,pool:true});expect(low).toEqual(full);
   io.walk('KeyD',()=>s.player.x>=423);
   for(let j=0;j<160&&!io.es.some(e=>e.phase==='ward-absorb');j++)io.tick();
   expect(io.es.find(e=>e.phase==='ward-absorb')).toMatchObject({targetId:'vestry/mob0',amount:22.88});
   expect(s.player.statuses.ward).toBeGreaterThan(0);
   expect(s.snapshot.mirrorCounter).toBeUndefined();
   io.i.setKey('KeyD',true);io.i.setKey('KeyE',true);io.i.setKey('KeyE',false);io.i.setKey('KeyD',false);io.tick(14);
   expect(io.es.some(e=>e.phase==='mirror-counter'||e.type==='parry')).toBe(false);
   expect(io.es.some(e=>expectsStart('rime_bolt',e))).toBe(true);
   expect(s.player.statuses.ward).toBeGreaterThan(0);
  }finally{io.i.dispose();s.dispose();zero.dispose();}
 });
 it.each(cases)('$hero 真实战斗死亡应清除过门存下的旧壳，重试生成新远征',x=>{
  const f=transfer(x,'ready'),s=room(f.c),io=input(s),run=f.c.state.run!.id,deaths=f.c.state.deaths;
  runtime.campaign=f.c;runtime.attachScene('Dungeon',()=>{});runtime.bindCombat(s);runtime.setScreen('play');
  try{
   // No healing, no fake death: keep this test checkpoint stale intentionally,
   // then route the first real enemy lethal event through Runtime as usual.
   expect(!!f.c.checkpoint()?.ward).toBe(!old);
   io.walk('KeyD',()=>s.player.x>=423);
   for(let j=0;j<6600&&!s.player.dead;j++)io.tick();
   const lethal=io.es.find(e=>e.type==='player-death');
   expect(lethal).toBeDefined();expect(s.player.hp).toBe(0);expect(s.checkpoint().ward).toBeUndefined();
   expect(!!f.c.checkpoint()?.ward).toBe(!old);
   // The same Runtime callback handles the actual death event, while omitted
   // elapsed samples purposely keep the original checkpoint older.
   runtime.handleCombat([lethal!],1/60,0,s.snapshot);
   expect(f.c.state.route).toBe('results');expect(f.c.state.result?.reason).toBe('death');
   expect(f.c.state.deaths).toBe(deaths+1);expect(f.c.checkpoint()).toBeNull();
   expect(f.c.saveCheckpoint(f.entry)).toBe(false);
   expect(JSON.parse(f.storage.getItem(SAVE_KEY)!).run.checkpoint).toBeNull();
   const cold=Campaign.load(f.storage)!;expect(cold.state.result?.reason).toBe('death');expect(cold.checkpoint()).toBeNull();
   expect(cold.retryRun()).toBe(true);expect(cold.state.run?.id).not.toBe(run);
   expect(cold.currentRoom()?.key).toBe('market');expect(cold.checkpoint()).toBeNull();
   const again=room(Campaign.load(f.storage)!);
   try{expect(again.checkpoint().ward).toBeUndefined();expect(again.drainEvents()).toEqual([]);}
   finally{again.dispose();}
   boundaries.push({hero:x.hero,realDeath:{time:lethal!.time,run,losses:cold.state.deaths,fresh:cold.state.run?.id,
    hadStalePaidShell:!old,afterDeathCheckpoint:f.c.checkpoint(),afterRetryCheckpoint:cold.checkpoint()}});
  }finally{
   io.i.dispose();s.dispose();runtime.bindCombat(null);runtime.campaign=null;
   runtime.attachScene('Title',()=>{});runtime.setScreen('title');
  }
 });
 it.each(cases)('$hero 空放／过期／尚在起手时均不凭空得到护盾，重试与回城不续盾',x=>{
  for(const arm of ['none','expired','winding'] as const){
   const f=transfer(x,arm);expect(f.entry.ward).toBeUndefined();
   const r=nextCombat(f.c,x);expect(r.entry.ward).toBeNull();expect(r.entry.zones).toBe(0);expect(r.absorbs).toHaveLength(0);
  }
  const f=transfer(x,'ready'),before=f.c.state.run!.id;
  expect(f.c.finishRun('retreat')?.reason).toBe('retreat');expect(f.c.checkpoint()).toBeNull();
  expect(f.c.saveCheckpoint(f.entry)).toBe(false);expect(JSON.parse(f.storage.getItem(SAVE_KEY)!).run.checkpoint).toBeNull();
  expect(f.c.retryRun()).toBe(true);expect(f.c.state.run!.id).not.toBe(before);expect(f.c.checkpoint()).toBeNull();
  expect(f.c.currentRoom()?.key).toBe('market');expect(f.c.currentBook().points).toBe(f.points);
  expect(f.c.finishRun('retreat')?.reason).toBe('retreat');expect(f.c.returnTown()).toBe(true);
  expect(f.c.state.town).toBe('greyharbor');expect(f.c.checkpoint()).toBeNull();expect(f.c.state.run).toBeNull();
  expect(Campaign.load(f.storage)?.checkpoint()).toBeNull();
 });
});
afterAll(()=>{const out=process.env.ASHEN_WARD_DOOR_TRACE;if(out)writeFileSync(out,JSON.stringify({encounters:trace,boundaries},null,2)+'\n');});
