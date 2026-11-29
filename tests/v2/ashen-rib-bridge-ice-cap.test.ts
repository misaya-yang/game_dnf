import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {insideMarkedGroundLane} from '../../src/game/ai/charges';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const foe='ribs/mob1',move='icecharger-0';
const raw=readFileSync(new URL('./fixtures/earned-native-sword-ribs.raw.json',import.meta.url));
type Edge=readonly [tick:number,key:string,down:boolean];
const hold=(key:string,from:number,until:number):Edge[]=>[[from,key,true],[until,key,false]];
const stem=hold('KeyD',0,46);
const side=(end:number)=>[...stem,...hold('KeyW',68,end)];
const cap=[...stem,...hold('KeyA',88,113)];
const retry=[...side(86),...hold('KeyS',138,158),...hold('KeyA',147,149),...hold('KeyJ',158,159)];
const axes={x:480.936339,y:403.613396,targetX:334.69725,targetY:462.201616,halfWidth:73.95};
const end={x:axes.targetX,y:axes.targetY};
const deltaX=end.x-axes.x,deltaY=(end.y-axes.y)*1.45,span=Math.hypot(deltaX,deltaY);
const along=(p:{x:number;y:number})=>((p.x-axes.x)*deltaX+(p.y-axes.y)*1.45*deltaY)/span;
const cross=(p:{x:number;y:number})=>((p.y-axes.y)*1.45*deltaX-(p.x-axes.x)*deltaY)/span;
const rnd=(v:number)=>+v.toFixed(6);

function play(tape:Edge[]){
 // Native CTq34lsZ checkpoint only after the real Q3→Q4 transition and all
 // three trench kills. Neither the actor nor its saved timers are replaced.
 expect(createHash('sha256').update(raw).digest('hex')).toBe('677b076335623b1593e0c7e0bc32feef6ee9797bc68ce3690bb19c6c5ab849a2');
 const c=new Campaign(JSON.parse(raw.toString()),null),cp=c.checkpoint()!;
 expect([c.state.classId,c.state.level,c.state.difficulty,c.state.run?.dungeon,c.state.runCounter,c.currentRoom()?.key,
  c.missionStatus('q3'),c.missionStatus('q4')]).toEqual(['swordsman',11,'standard','bonepass',4,'ribs','complete','active']);
 expect(c.state.run?.path).toEqual(['trench','ribs']);
 expect(c.state.run?.slain.trench).toEqual(['trench/mob0','trench/mob1','trench/mob2']);
 expect(cp).toMatchObject({time:.15,player:{hp:360,x:176,y:445}});
 const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 g.restore(cp);
 const p=g.player,b=g.enemies.find(x=>x.uid===foe)!,keys=new InputController(new EventTarget() as Window);
 const f=[],e:Array<CombatEvent&{t:number}>=[];
 try{
  for(let t=0;t<238;t++){
   for(const [at,code,down] of tape)if(t===at)keys.setKey(code,down);
   const preInv=p.invulnerable;
   g.update(1/60,keys.sample());
   const z=g.snapshot.zones.find(z=>z.owner===foe&&z.kind==='tell-charge');
   f.push({x:rnd(p.x),y:rnd(p.y),z:p.z,hp:p.hp,preInv,foe:[rnd(b.x),rnd(b.y),b.z,b.hp],
    phase:b.action?.phase,age:b.action?.elapsed,
    zone:z?{x:rnd(z.x),y:rnd(z.y),targetX:rnd(z.targetX!),targetY:rnd(z.targetY!),
       halfWidth:rnd(z.depth),on:z.active,delay:rnd(z.delay),life:rnd(z.life)}:null});
   e.push(...g.drainEvents().map(v=>({...v,t})));
  }
 }finally{keys.dispose();g.dispose();}
 return {f,e,phase:(phase:string)=>e.filter(v=>v.type==='action'&&v.actorId===foe&&v.moveId===move&&v.phase===phase),
  taken:e.filter(v=>v.type==='hit'&&v.targetId==='player')};
}

it('真肋桥只多一步换纵深就出线，返身一刀兑现收势；早一步停仍扣37',()=>{
 const short=play(side(85)),escape=play(retry);
 expect(short.f[84]).toEqual(escape.f[84]);
 expect(short.phase('windup')[0]).toEqual(escape.phase('windup')[0]);
 expect(short.phase('strike')[0]).toEqual(escape.phase('strike')[0]);
 const a=short.f[120],b=escape.f[120];
 expect(a).toMatchObject({x:377.633333,y:388.367333,z:0,hp:323,preInv:0,phase:'active'});
 expect(b).toMatchObject({x:377.633333,y:385.036,z:0,hp:360,preInv:0,phase:'active',foe:a.foe});
 expect(cross(a)).toBeCloseTo(71.005777,4);expect(cross(b)).toBeCloseTo(75.182587,4);
 expect(insideMarkedGroundLane(axes,end,a,73.95/1.45)).toBe(true);
 expect(insideMarkedGroundLane(axes,end,b,73.95/1.45)).toBe(false);
 expect(short.taken.filter(v=>v.moveId===move)).toEqual([expect.objectContaining({t:120,actorId:foe,amount:37})]);
 expect(escape.taken.filter(v=>v.moveId===move)).toHaveLength(0);
 expect(escape.phase('opening')[0]).toMatchObject({t:137,duration:1.05});
 expect(escape.e.find(v=>v.type==='hit'&&v.actorId==='player'&&v.targetId===foe)).toMatchObject({
  t:161,moveId:'ground_1',data:{opening:true}
 });
 expect(escape.taken.filter(v=>v.moveId==='icecharger-1')).toEqual([expect.objectContaining({amount:30,actorId:foe})]);
});

it('真实斜线端盖外不再撞；起冲前和末拍显示跟同一承诺对齐',()=>{
 const far=play(cap),exact=far.f[135];
 expect(far.phase('windup')[0]).toMatchObject({t:58});
 expect(far.f[116]).toMatchObject({phase:'startup',zone:{...axes,on:false,delay:.005333}});
 expect(far.phase('strike')[0]).toMatchObject({t:117});
 expect(far.f[117]).toMatchObject({phase:'active',zone:{...axes,on:true}});
 expect(exact).toMatchObject({x:268.05,y:445,z:0,hp:360,preInv:0,phase:'active',zone:{...axes,on:true}});
 expect(along(exact)-span).toBeCloseTo(45.100139,4);
 expect(insideMarkedGroundLane(axes,end,exact,73.95/1.45)).toBe(false);
 expect(far.f[136]).toMatchObject({phase:'active',zone:{on:true,life:.006047}});
 expect(far.f[137]).toMatchObject({phase:'recovery',zone:null});
 expect(far.phase('opening')[0]).toMatchObject({t:137,duration:1.05});
 expect(far.taken.filter(v=>v.moveId===move)).toHaveLength(0);
});

it('未读的真实正面撞击、冻星卜者点地与先前的出线安全都照常',()=>{
 const direct=play(stem),lateScout=play(hold('KeyD',0,25)),far=play(side(93));
 expect(direct.taken[0]).toMatchObject({t:120,actorId:foe,moveId:move,amount:37});
 expect(lateScout.taken.slice(0,2)).toEqual([expect.objectContaining({t:89,actorId:'ribs/mob0',moveId:'frostseer-0',amount:33}),
  expect.objectContaining({t:126,actorId:foe,moveId:move,amount:37})]);
 expect(far.taken.filter(v=>v.moveId===move)).toHaveLength(0);
 expect(far.phase('opening')[0]).toMatchObject({t:137,duration:1.05});
});
