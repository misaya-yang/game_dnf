import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {insideMarkedGroundLane} from '../../src/game/ai/charges';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';

const uid='market/mob0',move='bellpilgrim-1';
const raw=readFileSync(new URL('./fixtures/first-mage-greyharbor-mirror-choice.raw.json',import.meta.url));
type Edge=readonly [tick:number,key:string,down:boolean];
const hold=(key:string,from:number,until:number):Edge[]=>[[from,key,true],[until,key,false]];
const fixed=hold('KeyD',0,20);
const retreat=[...fixed,...hold('KeyW',25,37),...hold('KeyA',55,70)];
const rewind=(back:number):Edge[]=>[...retreat,...hold('KeyS',back,156)];
const rnd=(z:number)=>+z.toFixed(6);

function actual(tape:Edge[]){
 expect(createHash('sha256').update(raw).digest('hex')).toBe('e8e92d5e45e3c07106a816558462f93e3cae7dff93669a21f0316b91278ed591');
 const c=new Campaign(JSON.parse(raw.toString()),null);
 expect([c.state.route,c.state.classId,c.state.level,c.state.town,c.missionStatus('q1')]).toEqual(['town','mage',4,'greyharbor','complete']);
 expect(c.learn('ice_mirror',4)).toBe(true);expect(c.acceptQuest('q2','scribe')).toBe(true);
 expect(c.enterDungeon('belltower','standard')).toBe(true);
 expect([c.currentRoom()?.key,c.state.runCounter,c.currentBook().equipped[4]]).toEqual(['market',2,'ice_mirror']);
 const g=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
   difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 const p=g.player,board=g.enemies.find(v=>v.uid===uid)!,k=new InputController(new EventTarget() as Window);
 const e:Array<CombatEvent&{t:number}>=[],f=[];
 try{
  for(let t=0;t<155;t++){
   for(const [n,key,on] of tape)if(n===t)k.setKey(key,on);
   const inv=p.invulnerable;
   g.update(1/60,k.sample());
   const action=board.action,mark=g.snapshot.zones.find(z=>z.owner===uid&&z.kind==='tell-charge');
   f.push({x:rnd(p.x),y:rnd(p.y),z:p.z,hp:p.hp,mp:p.mana,inv,ward:p.statuses.ward||0,
    boardX:rnd(board.x),boardY:rnd(board.y),phase:action?.phase,age:action?.elapsed,
    zone:mark?{x:rnd(mark.x),y:rnd(mark.y),targetX:rnd(mark.targetX!),targetY:rnd(mark.targetY!),
      active:mark.active,delay:rnd(mark.delay),life:rnd(mark.life),depth:mark.depth}:null});
   e.push(...g.drainEvents().map(x=>({...x,t})));
  }
 }finally{k.dispose();g.dispose();}
 return {f,e,cue:(phase:string)=>e.filter(a=>a.type==='action'&&a.actorId===uid&&a.moveId===move&&a.phase===phase),
  hits:e.filter(a=>a.type==='hit'&&a.targetId==='player'&&a.actorId===uid&&a.moveId===move)};
}

it('真墓市告解板仍在起手时，地面轴不提前亮；真正出手和站在线内的原伤不变',()=>{
 const a=actual(fixed),axis={x:464.123802,y:442.192264,targetX:186.376672,targetY:445.631365,depth:50.75};
 expect(a.cue('windup')[0]).toMatchObject({t:17,duration:1.0584});
 expect(a.f[80]).toMatchObject({phase:'startup',boardX:464.123802,zone:{...axis,active:false,delay:.0084}});
 expect(a.cue('strike')[0]).toMatchObject({t:81});
 expect(a.f[81]).toMatchObject({phase:'active',boardX:461.313687,zone:{...axis,active:true,delay:0}});
 expect(a.hits).toEqual([expect.objectContaining({t:103,amount:18})]);
 expect(a.f[103]).toMatchObject({x:263.666667,y:445,z:0,inv:0,hp:274});
});

it('晚回一步能读到真实末拍：收势之前回线实扣18，第一帧收势回线则无伤',()=>{
 const inTime=actual(rewind(128)),after=actual(rewind(129));
 expect(inTime.f[127]).toEqual(after.f[127]);
 expect(inTime.cue('windup')).toEqual(after.cue('windup'));expect(inTime.cue('strike')).toEqual(after.cue('strike'));
 const d=inTime.f[129],z=d.zone!,outside=after.f[129];
 expect(d).toMatchObject({x:197.916667,y:411.686667,z:0,inv:0,phase:'active',hp:274,zone:{active:true,life:.008797}});
 expect(insideMarkedGroundLane(z,{x:z.targetX,y:z.targetY},d,z.depth/1.45)).toBe(true);
 expect(insideMarkedGroundLane(z,{x:z.targetX,y:z.targetY},outside,z.depth/1.45)).toBe(false);
 expect(inTime.hits).toEqual([expect.objectContaining({t:129,amount:18})]);
 expect(inTime.cue('opening')).toEqual([]);
 expect(after.f[130]).toMatchObject({x:d.x,y:d.y,z:0,inv:0,phase:'recovery',hp:292,zone:null});
 expect(after.hits).toEqual([]);
 expect(after.cue('opening')).toEqual([expect.objectContaining({t:130,duration:1.05})]);
});

it('已正规学装的冰镜仍在同一个真实最后冲撞拍扣盾，不变成减伤、闪避或假破绽',()=>{
 const physical=actual(rewind(128)),paid=actual([...rewind(128),...hold('KeyC',105,106)]);
 expect(paid.cue('windup')).toEqual(physical.cue('windup'));expect(paid.cue('strike')).toEqual(physical.cue('strike'));
 expect(paid.e.filter(a=>a.moveId==='ice_mirror'&&a.phase==='start')).toEqual([expect.objectContaining({t:105})]);
 expect(paid.f[104].mp-paid.f[105].mp).toBe(16);
 expect(paid.e.filter(a=>a.phase==='ward-absorb')).toEqual([expect.objectContaining({t:129,actorId:'player',targetId:uid,
   amount:17.6,data:{sourceMove:move}})]);
 expect(paid.f[129]).toMatchObject({x:physical.f[129].x,y:physical.f[129].y,z:physical.f[129].z,hp:292,inv:0,phase:'active'});
 expect(paid.f[128].ward-paid.f[129].ward).toBeCloseTo(17.6,6);
 expect(paid.hits).toEqual([]);expect(paid.cue('opening')).toEqual([]);
});
