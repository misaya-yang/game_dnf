import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {content} from '../../src/data/content';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {EMPTY_INPUT,type Direction} from '../../src/shared/types';

interface Arm {dx?:number;dy?:number;z?:number;mirror?:boolean;explicit?:Direction;held?:boolean;bare?:boolean;broken?:boolean;wrongMove?:boolean;
 otherActor?:boolean;immune?:boolean;dead?:boolean;delay?:number;unparryable?:boolean}
const attack=(a:Arm={})=>{
 const face=a.mirror?-1:1,spawn={x:400,y:445},dy=a.dy??6,dt=1/60;
 const dog=a.otherActor?'ashbone':'thornhound',data={...content.enemies[dog],hp:256,speed:0,moves:[]};
 const other={...content.enemies.ashbone,hp:256,speed:0,moves:[]};
 const sim=new CombatSystem({player:currentLoadout(freshState('swordsman')),enemies:[
   {id:'pounce',definition:data,x:spawn.x+face*(a.dx!==undefined&&a.dx>0?a.dx:-27),y:spawn.y,pack:1},
   {id:'decoy',definition:other,x:spawn.x+(face*56),y:spawn.y+4,pack:0}],
   width:1280,difficulty:'standard',spawn});
 const p=sim.player,e=sim.enemies[0],io=new InputController(new EventTarget() as Window);
 p.dir=face;
 const key=(id:string)=>{io.setKey(id,true);io.setKey(id,false);};
 if(a.broken)sim.hit(e,{attacker:p,move:'fixture-break',amount:1,poise:200,dir:face===1?-1:1,element:'physical'});
 else {
   key('KeyL');sim.update(dt,io.sample());
   if(!a.bare)sim.hit(p,{attacker:e,move:a.wrongMove?'thornhound-1':'thornhound-0',amount:21,poise:15,
     dir:face,element:'physical',parryable:!a.unparryable});
 }
 const receipt=sim.drainEvents();
 if(receipt.some(h=>h.type==='parry')){
   // Negative controls alter only the attacker coordinate at response time.
   // Natural movement and true hit events are separately covered by the field replay.
   e.x=p.x+face*(a.dx??-27);e.y=p.y+dy;e.z=a.z??0;
   if(e.z)e.vz=0;
   if(a.immune)e.invulnerable=1;
   if(a.dead){e.hp=0;e.dead=true;}
 }
 const before=sim.snapshot.time,delay=a.delay??3;
 for(let i=0;i<120&&sim.snapshot.time-before<(delay-.000001)*dt;i++)sim.update(dt,io.sample());
 sim.drainEvents();
 if(a.explicit)io.setKey(a.explicit>0?'KeyD':'KeyA',true);
 if(!a.held)key('KeyJ');
 sim.update(dt,a.held?{...EMPTY_INPUT,light:true}:io.sample());
 if(a.explicit)io.setKey(a.explicit>0?'KeyD':'KeyA',false);
 for(let i=0;i<34;i++)sim.update(dt,io.sample());
 const events=sim.drainEvents(),first=events.find(h=>h.actorId==='player'&&h.type==='action'&&h.phase==='start');
 const riposte=events.filter(h=>h.actorId==='player'&&h.moveId==='riposte'&&h.type==='hit');
 const result={first,riposte,catch:receipt.find(h=>h.type==='parry'),hp:p.hp,maxHp:p.maxHp};
 io.dispose();sim.dispose();return result;
};

describe('首章冲扑的有效 L 只补旧架锋与反击之间近身方向缝',()=>{
 it.each([{}, {mirror:true}, {dx:-48}, {delay:18}])('鲜按无方向可接同一只 %j',arm=>{
  const r=attack(arm);expect(r.catch).toMatchObject({targetId:'pounce',moveId:'thornhound-0'});
  expect(r.first).toMatchObject({moveId:'riposte',dir:arm.mirror?1:-1});
  expect(r.riposte.map(h=>h.targetId)).toEqual(['pounce']);expect(r.hp).toBe(r.maxHp);
 });
 it('本来正脸和主动转回来不变',()=>{
   for(const a of [{dx:37},{explicit:-1 as const}]){
     const r=attack(a);expect(r.first?.moveId).toBe('riposte');
     // Existing heavy sweep still contacts a co-planar other body in front.
     expect(r.riposte.map(x=>x.targetId)).toEqual(a.dx?['pounce','decoy']:['pounce']);
   }
 });
 it.each([
  {explicit:1 as const}, {dx:-49}, {dx:161}, {dy:44}, {z:185}, {held:true}, {bare:true}, {broken:true},
  {wrongMove:true}, {otherActor:true}, {immune:true}, {dead:true}, {delay:86}, {unparryable:true}
 ])('不替玩家转身、不接受越界或伪架锋 %j',(a:Arm)=>{
   const r=attack(a);
   expect(r.first?.moveId).not.toBe('riposte');expect(r.riposte).toEqual([]);
 });
});
