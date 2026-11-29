import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {Soundscape} from '../../src/game/audio/Soundscape';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent,ProjectileViewState,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const receipt=readFileSync(new URL('./fixtures/first-mage-path-explicit-aim.raw.json',import.meta.url));
type Key=readonly [number,string,boolean];
const tap=(t:number,k:string):Key[]=>[[t,k,true],[t,k,false]];
const withDir=(t:number,d:string,k:string):Key[]=>[[t,d,true],...tap(t,k),[t,d,false]];
const stage:Key[]=[[0,'KeyD',true],[0,'KeyW',true],[18,'KeyW',false],[120,'KeyD',false]];
type Noise=readonly [from:number,to:number,time:number,gain:number,q?:number,pan?:number];
type Note=readonly [from:number,to:number,time:number,gain:number,w?:OscillatorType,delay?:number];
const paid=[585,1840,2535],ordinary=3645;
const world=(e:CombatEvent)=>e.actorId==='player'&&(e.moveId==='cinder_bolt'||e.moveId==='mage_spark');
const release=(e:CombatEvent)=>world(e)&&e.type==='projectile'&&e.phase==='release';

function run(entry:'town'|'path',keys:readonly Key[],cap:number,settings=low){
 const c=entry==='town'?Campaign.create('mage','standard',null):new Campaign(JSON.parse(receipt.toString()),null);
 if(entry==='path'){
  expect(createHash('sha256').update(receipt).digest('hex')).toBe('ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364');
  expect([c.state.level,c.state.run?.room,c.currentBook().equipped[0]]).toEqual([1,'path','cinder_bolt']);
 }
 const width=entry==='path'?c.currentRoom()!.width||1280:c.currentTown().width;
 const s=new CombatSystem({player:c.getLoadout(),width,difficulty:'standard',enemies:entry==='path'?c.spawns():[],
   spawn:entry==='path'?{x:176,y:445}:c.state.townPosition,seed:c.state.runCounter+17});
 if(entry==='path')s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),mix=new Soundscape({} as never);
 const api=mix as unknown as {ready():boolean;rustle(...a:Noise):void;note(...a:Note):void};
 const noise=vi.spyOn(api,'rustle').mockImplementation(()=>{}),note=vi.spyOn(api,'note').mockImplementation(()=>{}),
  ready=vi.spyOn(api,'ready').mockReturnValue(true);
 const events:Array<CombatEvent&{t:number}>=[],track:Array<{t:number;fire:ProjectileViewState;hp:number}>=[];
 const frames:Array<readonly [x:number,y:number,z:number,hp:number,mana:number]>=[];
 const audio=new Map<number,{n:Note[];f:Noise[]}>();
 try{
  for(let t=0;t<=cap;t++){
   for(const [n,key,b]of keys)if(n===t)k.setKey(key,b);
   s.update(1/60,k.sample());const batch=s.drainEvents(),{player:p,projectiles}=s.snapshot;
   events.push(...batch.map(e=>({...e,t})));frames.push([p.x,p.y,p.z,p.hp,p.mana]);
   const fire=projectiles.find(v=>v.team==='player'&&v.element==='fire'&&v.kind==='bolt');
   if(fire)track.push({t,fire:{...fire},hp:p.hp});
   noise.mockClear();note.mockClear();mix.consume(batch,settings,p);
   if(noise.mock.calls.length||note.mock.calls.length)audio.set(t,{n:note.mock.calls.slice(),f:noise.mock.calls.slice()});
  }
  return {width,events,frames,audio,track,ready:ready.mock.calls.length,shot:events.find(release),
   contacts:events.filter(e=>world(e)&&e.type==='hit'&&!e.data?.secondary),
   at:(t:number)=>audio.get(t)??{f:[],n:[]}};
 }finally{k.dispose();s.dispose();mix.destroy();}
}
const bright:Noise=[3645,2020,.043,.085,1.42];
const front:Noise=[585,182,.074,.094,.86];
const plume:Noise=[1840,420,.193,.123,.82],bank:Noise=[2535,865,.126,.106,1.15];
const cues=(r:ReturnType<typeof run>,which:number[])=>[...r.audio].flatMap(([t,v])=>v.f.filter(f=>which.includes(f[0])).map(f=>[t,f] as const));

describe('灯芯火的重量是施压与火尾，不是大号平 A 或假命中',()=>{
 it('同一真首访起点，J1 是干火屑，付费 Q 有低压和余焰；新声只挂真实杖口出手',()=>{
  const q=run('path',[...stage,...withDir(120,'KeyA','KeyQ')],170),
    j=run('path',[...stage,...withDir(120,'KeyA','KeyJ')],170);
  expect(q.frames.slice(0,120)).toEqual(j.frames.slice(0,120));
  for(const [a,id,parts] of [[q,'cinder_bolt',[front,plume]],[j,'mage_spark',[bright]]] as const){
   const shot=a.shot!,start=a.events.find(e=>e.actorId==='player'&&e.moveId===id&&e.phase==='start')!;
   expect(start.t).toBe(120);expect(shot.t).toBeGreaterThan(start.t);expect(shot.moveId).toBe(id);
   expect(cues(a,[...paid,ordinary])).toEqual(parts.map(p=>[shot.t,p]));
   const mix=a.at(shot.t);
   expect(mix).toEqual({f:parts,n:[]});
   expect(parts.reduce((sum,p)=>sum+p[3],0)).toBeLessThan(.22);
  }
  const contact=q.contacts[0];
  expect(contact).toMatchObject({targetId:'path/mob0',amount:47,dir:-1});
  expect(contact.t).toBeGreaterThan(q.shot!.t);
  expect(q.at(contact.t).n.map(v=>v[0])).toContain(156);
  expect(q.at(contact.t).f.map(v=>v[0])).not.toContain(585);
 });
 it('实贴墙飞灭、实飞空垂尽、实斜射漏敌都只有本来出手，不造终点音',()=>{
  const road=run('town',tap(0,'KeyQ'),86),
   wall=run('town',[[0,'KeyA',true],[42,'KeyA',false],...tap(50,'KeyQ')],92),
   side=run('path',withDir(0,'KeyW','KeyQ'),75);
  expect(road.track.length).toBeGreaterThan(40);expect(wall.track.length).toBeGreaterThan(0);
  for(const a of [road,wall,side]){
   const end=a.track.at(-1)!;
   expect(a.shot?.kind).toBe('bolt');expect(a.contacts).toEqual([]);
   expect(end.t+1).toBeLessThan(a.frames.length);
   expect(a.at(end.t+1)).toEqual({f:[],n:[]});
  }
  const openEnd=road.track.at(-1)!.fire,wallEnd=wall.track.at(-1)!.fire;
  expect(openEnd.life).toBeLessThan(1/60);expect(openEnd.x).toBeLessThan(road.width-100);
  expect(wallEnd.life).toBeGreaterThan(.20);expect(wallEnd.x+wallEnd.vx/60).toBeLessThan(18);
  expect(side.shot?.data?.manualLane).toBe(true);
  expect(road.at(road.shot!.t)).toEqual({f:[front,plume],n:[]});
  expect(wall.at(wall.shot!.t)).toEqual(road.at(road.shot!.t));
  expect(side.at(side.shot!.t)).toEqual({f:[front,bank],n:[]});
  const air=run('town',[...tap(0,'Space'),...tap(12,'KeyQ')],86),a=air.shot!;
  expect(air.frames[a.t][2]).toBeGreaterThan(1);expect(air.contacts).toEqual([]);
  expect(air.at(a.t)).toEqual(road.at(road.shot!.t));
  expect(air.at(air.track.at(-1)!.t+1)).toEqual({f:[],n:[]});
 });
 it('付费起手被真柴刀打断时不播火；低FX、减闪、静音不重写事实',()=>{
  const whiff=run('path',withDir(0,'KeyW','KeyQ'),75),
    full=run('path',withDir(0,'KeyW','KeyQ'),75,{...low,effects:true,reducedFlash:false,reducedShake:false}),
    mute=run('path',withDir(0,'KeyW','KeyQ'),75,{...low,muted:true}),
    denied=run('path',tap(196,'KeyQ'),210);
  expect(denied.events.find(e=>e.moveId==='cinder_bolt'&&e.phase==='start')).toMatchObject({t:196,actorId:'player'});
  expect(denied.frames[195][4]-denied.frames[196][4]).toBe(10);
  expect(denied.events.find(e=>e.moveId==='cinder_bolt'&&e.phase==='interrupted')).toMatchObject({t:197,actorId:'player'});
  expect(denied.events.find(e=>e.type==='hit'&&e.targetId==='player')).toMatchObject({t:197,moveId:'ashbone-0',amount:14});
  expect(denied.shot).toBeUndefined();expect(cues(denied,paid)).toEqual([]);
  expect(full.events).toEqual(whiff.events);expect(full.audio).toEqual(whiff.audio);
  expect(mute.events).toEqual(whiff.events);expect(mute.audio.size).toBe(0);expect(mute.ready).toBe(0);
 });
 it('同一真柴刀击发拍，Q实出手也不改敌声或盖成另一种打中',()=>{
  const q=run('path',tap(190,'KeyQ'),210),wait=run('path',[],210),t=197;
  expect(q.shot).toMatchObject({t,type:'projectile',moveId:'cinder_bolt'});
  expect(q.events.find(e=>e.t===t&&e.phase==='strike'&&e.moveId==='ashbone-0')).toBeDefined();
  expect(q.events.find(e=>e.t===t&&e.type==='hit'&&e.targetId==='player')).toMatchObject({moveId:'ashbone-0',amount:14});
  expect(q.at(t).n).toEqual(wait.at(t).n);
  expect(q.at(t).f.filter(v=>!paid.includes(v[0]))).toEqual(wait.at(t).f);
  expect(q.at(t).f.filter(v=>paid.includes(v[0]))).toEqual([front,plume]);
  expect(q.contacts.filter(e=>e.t===t)).toEqual([]);
 });
});
