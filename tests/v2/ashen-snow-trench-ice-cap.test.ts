import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {insideMarkedGroundLane} from '../../src/game/ai/charges';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const foe='trench/mob1',move='icecharger-0';
const raw=readFileSync(new URL('./fixtures/mi7-mage-post-q3.raw.json',import.meta.url));
type Edge=readonly [tick:number,key:string,down:boolean];
const hold=(key:string,from:number,until:number):Edge[]=>[[from,key,true],[until,key,false]];
const stem=[...hold('KeyD',0,73)];
const turn=(to:number):Edge[]=>[...stem,...hold('KeyA',74,to)];
const chargeBack=[...turn(127),...hold('KeyD',154,164),...hold('KeyR',164,166)];
const rnd=(v:number)=>+v.toFixed(6);

function play(tape:Edge[]){
 // Actual native MI7feutP chapter-three turn-in, not a manufactured chapter jump.
 expect(createHash('sha256').update(raw).digest('hex')).toBe('dcd2772636657bb6ac6175f235d4e197448f96cc40823ee267fc3385c3008915');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.route,c.state.classId,c.state.level,c.state.town,c.state.run,c.missionStatus('q3')]).toEqual(['town','mage',10,'moonquay',null,'complete']);
 expect(c.travelTown('frostwatch')).toBe(true);
 expect(c.acceptQuest('q4','standard')).toBe(true);expect(c.enterDungeon('bonepass','standard')).toBe(true);
 expect([c.currentRoom()?.key,c.state.runCounter,c.currentBook().equipped.slice(4)]).toEqual(['trench',4,['storm_lance','ice_mirror']]);
 const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
  difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const p=g.player,b=g.enemies.find(x=>x.uid===foe)!,keys=new InputController(new EventTarget() as Window);
 const f=[],e:Array<CombatEvent&{t:number}>=[];
 try{
  for(let t=0;t<212;t++){
   for(const [at,code,down] of tape)if(t===at)keys.setKey(code,down);
   const inv=p.invulnerable;
   g.update(1/60,keys.sample());
   const z=g.snapshot.zones.find(z=>z.owner===foe&&z.kind==='tell-charge');
   f.push({x:rnd(p.x),y:rnd(p.y),z:p.z,hp:p.hp,inv,foe:[rnd(b.x),rnd(b.y),b.z,b.hp],
    phase:b.action?.phase,age:b.action?.elapsed,
    zone:z?{x:rnd(z.x),y:rnd(z.y),targetX:rnd(z.targetX!),targetY:rnd(z.targetY!),
       halfWidth:rnd(z.depth),on:z.active,delay:rnd(z.delay),life:rnd(z.life)}:null});
   e.push(...g.drainEvents().map(v=>({...v,t})));
  }
 }finally{keys.dispose();g.dispose();}
 return {f,e,phase:(phase:string)=>e.filter(v=>v.type==='action'&&v.actorId===foe&&v.moveId===move&&v.phase===phase),
  taken:e.filter(v=>v.type==='hit'&&v.targetId==='player')};
}
const axes={x:649.504145,y:383.919852,targetX:356.54782,targetY:456.786067,halfWidth:73.95};

it('真霜望冰兽，锁线端头外再回去能拿真实破绽；同一条斜线内仍扣37',()=>{
 const escaped=play(chargeBack),inside=play(turn(111));
 expect(escaped.f[73]).toEqual(inside.f[73]);
 expect(escaped.phase('windup')[0]).toEqual(inside.phase('windup')[0]);
 expect(escaped.phase('strike')[0]).toEqual(inside.phase('strike')[0]);
 expect(inside.f[143]).toMatchObject({x:369.558808,y:445,z:0,inv:0,phase:'active',zone:{...axes,on:true}});
 const beyond=escaped.f[153],v=beyond.zone!,cap={x:v.targetX,y:v.targetY};
 expect(beyond).toMatchObject({x:299.418988,y:445,z:0,inv:0,hp:409,foe:[370.245522,453.379076,0,205],
   phase:'active',zone:{...axes,on:true}});
 expect(insideMarkedGroundLane(v,cap,inside.f[143],v.halfWidth/1.45)).toBe(true);
 expect(insideMarkedGroundLane(v,cap,beyond,v.halfWidth/1.45)).toBe(false);
 const dx=cap.x-v.x,dy=1.45*(cap.y-v.y),span=Math.hypot(dx,dy);
 const along=((beyond.x-v.x)*dx+(beyond.y-v.y)*1.45*dy)/span;
 expect(along-span).toBeCloseTo(47.942620,5);
 expect(along).toBeGreaterThan(span);
 expect(inside.taken.map(x=>[x.t,x.moveId,x.amount])).toEqual([[77,'frostdead-1',27],[144,move,37],[203,'frostseer-0',33]]);
 expect(escaped.taken.map(x=>[x.t,x.moveId,x.amount])).toEqual([[77,'frostdead-1',27]]);
 expect(inside.phase('opening')).toEqual([]);
 expect(escaped.phase('opening')).toEqual([expect.objectContaining({t:155,duration:1.05})]);
 expect(escaped.e.find(v=>v.type==='hit'&&v.moveId==='spark_chain'&&v.targetId===foe))
  .toMatchObject({t:173,amount:76,data:{opening:true}});
});

it('同一条真预警线不再抢拍亮，贯穿整个冲身有效期',()=>{
 const out=play(turn(127));
 expect(out.phase('windup')[0]).toMatchObject({t:55});
 expect(out.phase('windup')[0].duration).toBeCloseTo(.972,9);
 expect(out.f[118]).toMatchObject({phase:'startup',zone:{...axes,on:false,delay:.005333}});
 expect(out.phase('strike')[0]).toMatchObject({t:119});
 expect(out.f[119]).toMatchObject({phase:'active',zone:{...axes,on:true,delay:0}});
 expect(out.f[154]).toMatchObject({phase:'active',zone:{...axes,on:true}});
 expect(out.f[155]).toMatchObject({phase:'recovery',zone:null});
});

it('真正面冰兽和另外两个敌人的实伤如旧，不能白抢收势',()=>{
 const stand=play(stem),short=play(turn(111));
 expect(stand.taken.map(x=>[x.t,x.moveId,x.amount])).toEqual([[123,move,37],[198,'frostseer-0',33]]);
 expect(short.taken.map(x=>[x.t,x.moveId,x.amount])).toEqual([[77,'frostdead-1',27],[144,move,37],[203,'frostseer-0',33]]);
 expect(stand.phase('opening').length).toBe(0);expect(short.phase('opening').length).toBe(0);
});

it('冰兽斜线侧边只差一步：提前松W脚在73.95内仍中，晚松出线才安全',()=>{
 const depth=(up:number)=>play([...hold('KeyD',0,80),...hold('KeyW',60,up)]);
 const short=depth(89),escape=depth(90),alreadySafe=depth(94);
 expect(short.f[88]).toEqual(escape.f[88]);
 expect(short.phase('windup')[0]).toEqual(escape.phase('windup')[0]);
 expect(short.phase('strike')[0]).toEqual(escape.phase('strike')[0]);
 const a=short.f[123],b=escape.f[123],z=b.zone!,cap={x:z.targetX,y:z.targetY};
 const dx=cap.x-z.x,dy=(cap.y-z.y)*1.45,span=Math.hypot(dx,dy);
 const cross=(p:{x:number;y:number})=>(dx*(p.y-z.y)*1.45-dy*(p.x-z.x))/span;
 expect([a.x,b.x]).toEqual([500.989694,500.989694]);
 expect(cross(a)).toBeCloseTo(72.228828,4);expect(cross(b)).toBeCloseTo(76.772773,4);
 expect(insideMarkedGroundLane(z,cap,a,z.halfWidth/1.45)).toBe(true);
 expect(insideMarkedGroundLane(z,cap,b,z.halfWidth/1.45)).toBe(false);
 expect(short.taken.filter(v=>v.actorId===foe)).toEqual([expect.objectContaining({t:123,amount:37})]);
 expect(b).toMatchObject({phase:'active',inv:0,hp:436,zone:{...axes,on:true}});
 expect(escape.taken.filter(v=>v.actorId===foe)).toHaveLength(0);
 expect(escape.phase('opening')).toEqual([expect.objectContaining({t:150,duration:1.05})]);
 expect(alreadySafe.taken.filter(v=>v.actorId===foe)).toHaveLength(0);
});
