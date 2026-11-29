import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {Soundscape} from '../../src/game/audio/Soundscape';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';

const low:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:false};
const saves={
 sword:['first-rootcourt-path-entry','c0809b826d9757da69ec00bc551e00dd2c3d1a855f1368a44c33b027aa9f5e26','swordsman'],
 mage:['first-mage-path-explicit-aim','ed10f9e19f1249448a6132857b24f91812f1466218b9132fc8440019501fa364','mage']
} as const;
type Entry=keyof typeof saves|'swordTown'|'mageTown';
type Edge=readonly [number,string,boolean];
const tap=(t:number,k:string):Edge[]=>[[t,k,true],[t,k,false]];
const press=(t:number,a:string,b:string):Edge[]=>[[t,a,true],...tap(t,b),[t,a,false]];
const lane:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[18,'KeyD',false],[31,'KeyW',false]];
const closeWall:Edge[]=[[0,'KeyD',true],[480,'KeyD',false]];
type Noise=readonly [from:number,to:number,duration:number,volume:number,q?:number,pan?:number];
type Note=readonly [from:number,to:number,duration:number,volume:number,wave?:OscillatorType,delay?:number];
const brake=1145,flight=2415,sole=1685,wallFrost=2235;
const skill=(e:CombatEvent,move:string,phase:string)=>e.type==='action'&&e.actorId==='player'&&e.moveId===move&&e.phase===phase;
function run(name:Entry,keys:readonly Edge[],cap:number,settings=low){
 let c:Campaign;
 if(name==='mageTown'||name==='swordTown')c=Campaign.create(name==='mageTown'?'mage':'swordsman','standard',null);
 else{
  const [file,hash,cls]=saves[name],before=readFileSync(new URL('./fixtures/'+file+'.raw.json',import.meta.url));
  expect(createHash('sha256').update(before).digest('hex')).toBe(hash);
  c=new Campaign(JSON.parse(before.toString()),null);
  expect([c.state.classId,c.state.difficulty,c.state.level,c.state.run?.room]).toEqual([cls,'standard',1,'path']);
 }
 const town=!c.state.run,width=town?c.currentTown().width:c.currentRoom()!.width||1280;
 const sim=new CombatSystem({player:c.getLoadout(),width,enemies:town?[]:c.spawns(),difficulty:'standard',
  spawn:town?c.state.townPosition:{x:176,y:445},seed:c.state.runCounter+17});
 if(c.checkpoint())sim.restore(c.checkpoint()!);
 const inp=new InputController(new EventTarget() as Window),sound=new Soundscape({} as never),engine=sound as unknown as {
  ready():boolean;rustle(...a:Noise):void;note(...a:Note):void
 };
 const ready=vi.spyOn(engine,'ready').mockReturnValue(true),rustle=vi.spyOn(engine,'rustle').mockImplementation(()=>{}),
  note=vi.spyOn(engine,'note').mockImplementation(()=>{});
 const events:Array<CombatEvent&{t:number}>=[],frames:Array<{x:number;y:number;z:number;id?:string;phase?:string;elapsed?:number}>=[];
 const audio=new Map<number,{f:Noise[];n:Note[]}>();
 try{
  for(let t=0;t<=cap;t++){
   for(const [n,k,on]of keys)if(n===t)inp.setKey(k,on);
   sim.update(1/60,inp.sample());const a=sim.drainEvents(),p=sim.snapshot.player;
   frames.push({x:p.x,y:p.y,z:p.z,id:p.action?.id,phase:p.action?.phase,elapsed:p.action?.elapsed});
   events.push(...a.map(e=>({...e,t})));
   rustle.mockClear();note.mockClear();sound.consume(a,settings,p);
   if(rustle.mock.calls.length||note.mock.calls.length)audio.set(t,{f:rustle.mock.calls.slice(),n:note.mock.calls.slice()});
  }
  return {width,events,frames,audio,ready:ready.mock.calls.length,
   at:(t:number)=>audio.get(t)??{f:[],n:[]},
   hits:(move:string)=>events.filter(e=>e.type==='hit'&&e.actorId==='player'&&e.moveId===move).map(e=>[e.t,e.targetId,e.amount]),
   cue:(f:number)=>[...audio].flatMap(([t,a])=>a.f.filter(a=>a[0]===f).map(a=>[t,a] as const))
  };
 }finally{inp.dispose();sim.dispose();sound.destroy();}
}
const drift=(u:{x:number;y:number},v:{x:number;y:number})=>Math.hypot(u.x-v.x,(u.y-v.y)*1.6);

describe('技能脚点发声必须跟实际位移同步，不拿空挥充中刀',()=>{
 it('剑 R 旧线空挥和下斜三刀都只在同一真实收身边给一次鞋底声，不改中刀时序',()=>{
  const empty=run('sword',[...lane,...tap(37,'KeyR')],79),hit=run('sword',[...lane,...press(37,'KeyS','KeyR')],79);
  expect(empty.frames.slice(0,37)).toEqual(hit.frames.slice(0,37));
  expect(empty.hits('ashen_step')).toEqual([]);
  expect(hit.hits('ashen_step').map(a=>a.slice(1))).toEqual([['path/mob0',16],['path/mob0',16],['path/mob0',22]]);
  for(const cut of [empty,hit]){
   const t=cut.frames.findIndex(f=>f.id==='ashen_step'&&f.phase==='recovery');
   expect(t).toBeGreaterThan(41);expect(cut.frames[t-1].phase).toBe('active');expect(cut.frames[t].z).toBe(0);
   expect(drift(cut.frames[t],cut.frames[37])).toBeGreaterThan(180);
   expect(drift(cut.frames[t],cut.frames[t-1])).toBeLessThan(1.1);
   expect(cut.cue(brake)).toEqual([[t,[brake,332,.110,.103,1.1]]]);
   expect(cut.at(t).n).toEqual([]);
  }
  expect(empty.events.filter(e=>e.type==='hit'&&e.actorId==='player')).toEqual([]);
  expect(hit.cue(brake)[0][0]).toBeGreaterThan(empty.cue(brake)[0][0]); // actual per-hit stop, not wall-clock scheduling
 });
 it('剑 R 取消、空中、贴墙和仍沿方向走的反例不响已收脚',()=>{
  const diverted=run('sword',[...lane,...tap(37,'KeyR'),...tap(51,'KeyK')],84);
  expect(diverted.events.some(e=>skill(e,'ashen_step','strike'))).toBe(true);
  expect(diverted.events.some(e=>skill(e,'ashen_step','cancel')&&e.kind==='dodge')).toBe(true);
  expect(diverted.frames.some(e=>e.id==='ashen_step'&&e.phase==='recovery')).toBe(false);
  const air=run('swordTown',[...tap(0,'Space'),...tap(10,'KeyR')],58),
   wall=run('swordTown',[...closeWall,...tap(481,'KeyR')],520),
   walk=run('swordTown',[[0,'KeyD',true],...tap(10,'KeyR'),[48,'KeyD',false]],53);
  expect(air.frames.find(e=>e.id==='ashen_step'&&e.phase==='recovery')?.z).toBeGreaterThan(1);
  expect(drift(wall.frames[481],wall.frames.find((e,t)=>t>481&&e.id==='ashen_step'&&e.phase==='recovery')!)).toBe(0);
  const t=walk.frames.findIndex(e=>e.id==='ashen_step'&&e.phase==='recovery');
  expect(drift(walk.frames[t-1],walk.frames[t])).toBeGreaterThan(1.1);
  for(const r of [diverted,air,wall,walk])expect(r.cue(brake)).toEqual([]);
 });
 it('霜影 F 非出招时先静音；真 blink 只有其离位/脚跟，不播空转铃或假中刀',()=>{
  const early=run('mage',tap(189,'KeyF'),209),late=run('mage',tap(196,'KeyF'),209);
  expect(early.frames.slice(0,189)).toEqual(late.frames.slice(0,189));
  const blink=early.events.find(e=>skill(e,'rime_step','blink'))!;
  expect(blink).toMatchObject({t:192,data:{targetZ:0}});
  expect(blink.targetX!-blink.x!).toBe(200);expect(early.frames[192]).toMatchObject({x:blink.targetX,y:blink.targetY,z:0});
  expect(early.hits('rime_step')).toEqual([]);
  expect(early.at(189)).toEqual({f:[],n:[]});
  expect(early.at(192)).toEqual({f:[[flight,3690,.062,.064,1.4,-.6396],[sole,432,.093,.124,1.42]],n:[]});
  expect(late.events).toContainEqual(expect.objectContaining({t:197,type:'hit',moveId:'ashbone-0',targetId:'player',amount:14}));
  expect(late.events.some(e=>skill(e,'rime_step','interrupted'))).toBe(true);
  expect(late.events.some(e=>skill(e,'rime_step','blink'))).toBe(false);
  expect(late.cue(flight)).toEqual([]);expect(late.cue(sole)).toEqual([]);
 });
 it('F 真打中仍交给原 hit，贴墙只响薄霜，空中过位不响鞋底，低 FX/静音不谎报',()=>{
  const crossing:Edge[]=[[0,'KeyD',true],[0,'KeyW',true],[18,'KeyW',false],[98,'KeyD',false],
    [173,'KeyA',true],...tap(173,'KeyF'),[178,'KeyA',false]];
  const hit=run('mage',crossing,187),full=run('mage',crossing,187,{...low,effects:true}),
   muted=run('mage',crossing,187,{...low,muted:true});
  expect(hit.hits('rime_step')).toEqual([[176,'path/mob1',30]]);
  expect(hit.events.some(e=>e.t===176&&skill(e,'rime_step','mirror-cross'))).toBe(true);
  expect(hit.cue(sole)).toEqual([[176,[sole,432,.093,.124,1.42]]]);
  expect(hit.at(176).n.map(a=>a[0])).toContain(156);expect(hit.at(176).n.map(a=>a[0])).not.toContain(740);
  expect(full.audio).toEqual(hit.audio);expect(muted.events).toEqual(hit.events);expect(muted.audio.size).toBe(0);expect(muted.ready).toBe(0);
  const wall=run('mageTown',[...closeWall,...tap(481,'KeyF')],511),air=run('mageTown',[...tap(0,'Space'),...tap(10,'KeyF')],75);
  const foot=wall.events.find(e=>skill(e,'rime_step','blink'))!,fly=air.events.find(e=>skill(e,'rime_step','blink'))!;
  expect(Math.abs(foot.targetX!-foot.x!)).toBeLessThanOrEqual(6);
  expect(wall.cue(wallFrost).map(a=>a[0])).toEqual([foot.t]);expect(wall.cue(flight)).toEqual([]);expect(wall.cue(sole)).toEqual([]);
  expect(Number(fly.data?.targetZ)).toBeGreaterThan(1);
  expect(air.cue(flight).map(a=>a[0])).toEqual([fly.t]);expect(air.cue(sole)).toEqual([]);
  const actualLand=air.events.find(e=>e.type==='land'&&e.actorId==='player')!;
  expect(actualLand.t).toBeGreaterThan(fly.t);expect(air.at(actualLand.t).f[0][0]).toBe(670);
 });
});
