import {expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {StarterSwordPass} from '../../src/game/vfx/starterSwordPass';
import type {CombatEvent,VisualSettings} from '../../src/shared/types';
import raw from './fixtures/first-rootcourt-path-entry.raw.json';

type G=Parameters<StarterSwordPass['draw']>[0];
const settings:VisualSettings={effects:false,reducedFlash:true,reducedShake:true,muted:true};
const socket={x:345,y:388,tipX:406,tipY:394};
class Ink{
 points:Array<[number,number]>=[];lines:number[]=[];fill:number[]=[];
 beginPath(){return this;}closePath(){return this;}
 lineStyle(_width:number,c:number){this.lines.push(c);return this;}
 fillStyle(c:number){this.fill.push(c);return this;}
 moveTo(x:number,y:number){this.points.push([x,y]);return this;}
 lineTo(x:number,y:number){return this.moveTo(x,y);}
 strokePath(){return this;}fillPath(){return this;}
 get g(){return this as unknown as G;}
}
const render=(fx:StarterSwordPass,t:number)=>{
 const air=new Ink(),ground=new Ink();fx.draw(air.g,ground.g,t,settings);
 const h=air.points.map(p=>p[1]);return {air,ground,h:h.length?Math.max(...h)-Math.min(...h):0};
};

function route(armed:boolean,inRoom=true){
 const c=inRoom?new Campaign(structuredClone(raw) as unknown as ConstructorParameters<typeof Campaign>[0],null):
  Campaign.newGame('swordsman','standard',null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:inRoom?c.spawns():[],width:c.currentRoom()?.width??1280,
  difficulty:'standard',seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 if(inRoom&&c.checkpoint())sim.restore(c.checkpoint()!);
 const k=new InputController(new EventTarget() as Window),viz=new StarterSwordPass(),events:CombatEvent[]=[];
 let lead:ReturnType<typeof render>|undefined,strike:ReturnType<typeof render>|undefined;
 const tap=(key:string)=>{k.setKey(key,true);k.setKey(key,false);};
 try{
  if(inRoom){k.setKey('KeyD',true);k.setKey('KeyW',true);}
  for(let t=0;t<108;t++){
   if(t===1)k.setKey('KeyW',false);
   if(t===37){k.setKey('KeyD',false);if(armed)tap('KeyJ');}
   if(t===(armed?41:48))tap('KeyQ');
   sim.update(1/60,k.sample());const e=sim.drainEvents();events.push(...e);
   viz.consume(e,()=>socket);
   if(e.some(v=>v.moveId==='cinder_slash'&&v.phase==='confirm'))lead=render(viz,sim.snapshot.time);
   if(e.some(v=>v.moveId==='cinder_slash'&&v.phase==='strike'))strike=render(viz,sim.snapshot.time+.03);
  }
 }finally{k.dispose();sim.dispose();}
 return {events,lead,strike};
}
it('real confirmed Q starts on the sword and releases an independent low fire cut; regular Q is unchanged',()=>{
 const yes=route(true),plain=route(false),town=route(true,false);
 expect(yes.events.filter(e=>e.type==='hit'&&e.moveId==='ground_1').at(0)?.amount).toBe(23);
 expect(yes.events.some(e=>e.moveId==='cinder_slash'&&e.phase==='confirm')).toBe(true);
 expect(yes.lead?.air.lines).toEqual([0x79332a,0xffc77d]);
 expect(yes.lead?.ground.points.length).toBe(0);
 for(const p of yes.lead!.air.points)
  expect(Math.abs((p[0]-socket.x)*(socket.tipY-socket.y)-(p[1]-socket.y)*(socket.tipX-socket.x))).toBeLessThan(.000001);
 expect(yes.strike?.ground.fill).toEqual([0x63272f,0xd06130]);expect(yes.strike?.air.lines).toContain(0xffe9ba);
 const q=plain.strike!,c=town.strike!;
 expect(q.ground.fill).toEqual([0x451831,0xdb4920,0xefa638]);
 expect(c.ground.fill).toEqual(q.ground.fill);
 expect(q.h).toBeGreaterThan(yes.strike!.h*1.8);
 expect([plain.lead,town.lead]).toEqual([undefined,undefined]);
 expect(town.events.some(e=>e.type==='hit')).toBe(false);
 expect(yes.events.some(e=>e.type==='hit'&&e.moveId==='cinder_slash')).toBe(true);
});
it('a real relay can be interrupted or expire without colouring another cast; missing painted socket invents no prelude',()=>{
 const yes=route(true),start=yes.events.find(e=>e.moveId==='cinder_slash'&&e.phase==='start')!;
 const lead=yes.events.find(e=>e.moveId==='cinder_slash'&&e.phase==='confirm')!;
 const cast=yes.events.find(e=>e.moveId==='cinder_slash'&&e.phase==='strike')!;
 for(const fail of ['interrupted','newStart','expiry','wrongActor'] as const){
  const v=new StarterSwordPass();
  v.consume([start,fail==='wrongActor'?{...lead,actorId:'notPlayer'}:lead],()=>socket);
  if(fail==='interrupted')v.consume([{...start,phase:fail,time:lead.time+.015}],()=>socket);
  if(fail==='newStart')v.consume([{...start,time:lead.time+.015}],()=>socket);
  if(fail==='expiry')expect(render(v,lead.time+.25).air.lines).toEqual([]);
  const at=fail==='expiry'?lead.time+.29:cast.time;
  v.consume([{...cast,time:at}],()=>socket);
  expect(render(v,at).ground.fill).toEqual([0x451831,0xdb4920,0xefa638]);
 }
 const v=new StarterSwordPass();v.consume([start,lead],()=>undefined);
 expect(render(v,lead.time+.02).air.lines).toEqual([]);
 v.consume([],()=>socket);
 expect(render(v,lead.time+.04).air.lines).toHaveLength(2);
 v.clear();expect(render(v,lead.time+.05).air.lines).toEqual([]);
});
