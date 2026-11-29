import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {laneDistance} from '../../src/game/combat/collision';
import type {CombatEvent} from '../../src/shared/types';

const pins={ribs:'677b076335623b1593e0c7e0bc32feef6ee9797bc68ce3690bb19c6c5ab849a2',camp:'a031fa96efed0286de267d97e5c13cb34c64f7d13b1830486e065b4a3d7b5193'} as const;
const r=(n:number)=>Math.round(n*1e5)/1e5;
type Route={room:keyof typeof pins;walk:number;lean:number;cast:number;side?:-1|1};
type Reply={y?:-1|1;tapOnly?:boolean;noJ?:boolean};
function run(q:Route,b:Reply={}){
 // Game-written, standard CTq34lsZ checkpoints: the native path earned Q3
 // and entered Ribs/Camp through the ordinary route. No state is injected.
 const bytes=readFileSync(new URL('./fixtures/earned-native-sword-'+q.room+'.raw.json',import.meta.url));
 expect(createHash('sha256').update(bytes).digest('hex')).toBe(pins[q.room]);
 const c=new Campaign(JSON.parse(bytes.toString()),null);
 expect([c.state.classId,c.state.level,c.state.route,c.state.run?.dungeon,c.currentRoom()?.key,c.missionStatus('q3')])
  .toEqual(['swordsman',11,'dungeon','bonepass',q.room,'complete']);
 expect(c.currentBook().equipped.slice(0,4)).toEqual(['cinder_slash','sky_break','ashen_step','reed_wave']);
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,spawn:{x:176,y:445},seed:c.state.runCounter+17});
 s.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 const lean=q.lean<0?'KeyW':'KeyS',castY=q.side===-1?'KeyW':'KeyS',replyY=b.y===-1?'KeyW':'KeyS';
 const p=s.player,frames=[],log:{n:number;e:CombatEvent}[]=[];
 let lift=-1,reply=-1;
 try{for(let n=0;n<q.cast+110;n++){
  if(n===0){if(q.walk)k.setKey('KeyD',true);if(q.lean)k.setKey(lean,true);}
  if(n===q.walk)k.setKey('KeyD',false);if(q.lean&&n===Math.abs(q.lean))k.setKey(lean,false);
  if(n===q.cast){if(q.side)k.setKey(castY,true);tap('KeyE');if(q.side)k.setKey(castY,false);}
  if(lift>=0&&n===lift+2){reply=n;if(b.y)k.setKey(replyY,true);if(!b.noJ)tap('KeyJ');if(b.y&&b.tapOnly)k.setKey(replyY,false);}
  if(reply>=0&&n===reply+17&&b.y)k.setKey(replyY,false);
  s.update(1/60,k.sample());const e=s.drainEvents();log.push(...e.map(e=>({n,e})));
  if(lift<0&&e.some(x=>x.moveId==='sky_break'&&x.phase==='chase'&&x.actorId==='player'))lift=n;
  frames.push({time:r(s.snapshot.time),foot:[p.x,p.y,p.z].map(r),chase:r(p.statuses.chase||0),ifr:r(p.invulnerable),stamina:r(p.stamina),
   cd:r(p.cooldowns.sky_break||0),action:p.action&&[p.action.id,p.action.phase],e,
   foes:s.enemies.map(v=>[v.uid,r(v.x),r(v.y),r(v.z),v.hp,v.action?.id,v.action?.phase])});
 }}finally{k.dispose();s.dispose();}
 const self=log.filter(({e,n})=>n>=q.cast&&e.actorId==='player');
 const cut=self.find(({e})=>e.type==='action'&&e.moveId==='air_1'&&e.phase==='start');
 const damage=self.filter(({e})=>e.type==='hit').map(({n,e})=>[n,e.moveId,e.targetId,e.amount]);
 const hurt=log.filter(({e,n})=>n>=q.cast&&e.type==='hit'&&e.targetId==='player').map(({n,e})=>[n,e.moveId,e.amount]);
 return {lift,reply,frames,log,cut,damage,hurt};
}
const north='camp/mob1',camp:Route={room:'camp',walk:48,lean:6,cast:146,side:1};

it('行营真E接飞切：主动朝挑起目标的反面退出锁定足印，放弃空击62，没获得新无敌',()=>{
 const leave=run(camp,{y:1}),track=run(camp,{y:-1}),neutral=run(camp),tap=run(camp,{y:1,tapOnly:true}),walk=run(camp,{y:1,noJ:true});
 expect(leave.lift).toBe(154);expect(leave.reply).toBe(156);
 for(const q of [track,neutral,tap,walk])expect(q.frames.slice(0,156)).toEqual(leave.frames.slice(0,156));
 expect(leave.frames[154].foot[2]).toBe(1);
 expect(leave.cut).toMatchObject({n:162,e:{time:expect.closeTo(2.75,7)}});
 expect(track.cut?.n).toBe(162);expect(neutral.cut?.n).toBe(162);expect(tap.cut?.n).toBe(162);
 expect(leave.frames[162]).toMatchObject({foot:[382.997,498.86414,33.04167],chase:0,ifr:0});
 expect(leave.damage).toEqual([[154,'sky_break',north,96]]);
 expect(leave.hurt).toEqual([[249,'icecharger-0',37]]);
 for(const q of [track,neutral,tap]){
  expect(q.frames[162].chase).toBeGreaterThan(.38);
  expect(q.damage).toEqual([[154,'sky_break',north,96],[166,'air_1',north,62]]);
  expect(q.hurt).toEqual([[210,'frostseer-0',33],[255,'icecharger-0',37]]);
 }
 expect(walk.cut).toBeUndefined();expect(walk.frames[162].chase).toBeGreaterThan(.38);
 const mark=(q:ReturnType<typeof run>)=>q.log.find(({e})=>e.moveId==='frostseer-0'&&e.type==='zone'&&e.phase==='pulse')!.e;
 const on=(q:ReturnType<typeof run>)=>q.log.find(({e})=>e.moveId==='frostseer-0'&&e.type==='action'&&e.phase==='strike')!;
 for(const key of ['x','y','radius','time'] as const)expect(mark(leave)[key]).toBe(mark(track)[key]);
 for(const [arm,inside] of [[leave,false],[track,true]] as const){
  const {n}=on(arm),f=arm.frames[n],e=mark(arm);
  expect(f.foot[2]).toBe(0); // genuinely landed, not a fake jump exemption
  expect(laneDistance({x:f.foot[0],y:f.foot[1]},{x:e.x!,y:e.y!})<e.radius!).toBe(inside);
 }
});

it('反向解绑不是通用躲伤：换到另一真行营读法会脱去安全路线，原有肋桥继续追击正常',()=>{
 const q:Route={room:'camp',walk:20,lean:-19,cast:94,side:1};
 const leave=run(q,{y:1}),remain=run(q);
 expect(leave.lift).toBe(101);expect(remain.lift).toBe(101);
 expect(leave.cut?.n).toBe(110);expect(leave.frames[110].chase).toBe(0);expect(remain.frames[110].chase).toBeGreaterThan(0);
 expect(leave.damage).toEqual([[101,'sky_break','camp/mob0',96],[114,'air_1','camp/mob0',62]]);
 expect(remain.damage).toEqual(leave.damage);
 expect(leave.hurt).toEqual([[202,'frostdead-0',31]]);expect(remain.hurt).toEqual([]);
 const ribs=run({room:'ribs',walk:27,lean:-16,cast:319});
 expect(ribs.lift).toBe(326);expect(ribs.cut?.n).toBe(335);expect(ribs.frames[335].chase).toBeGreaterThan(0);
 expect(ribs.damage).toEqual([[326,'sky_break','ribs/mob1',109],[341,'air_1','ribs/mob1',62]]);expect(ribs.hurt).toEqual([]);
});
