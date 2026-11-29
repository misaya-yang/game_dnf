import {describe,expect,it} from 'vitest';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {currentLoadout,freshState} from '../../src/domain/progression';
import {content} from '../../src/data/content';
import type {CombatEvent} from '../../src/shared/types';

const dt=1/60;
function run(foe:string,dir:1|-1,delay:number,mode:'read'|'no-hook'|'off'='read'){
 const save=freshState('swordsman');
 save.books.swordsman.equipped[4]='ember_hook';save.books.swordsman.skills.ember_hook=1;
 const b=content.enemies[foe],x=900,y=445;
 const sim=new CombatSystem({player:currentLoadout(save),width:1800,spawn:{x,y},difficulty:'standard',seed:15,
  enemies:[{id:'target',x:x+dir*(mode==='no-hook'?68:285),y:y+(mode==='off'?42:0),pack:0,definition:{...b,speed:0,moves:[]}}]});
 const guard=sim.enemies[0];guard.dir=dir===1?-1:1;sim.player.dir=dir;
 const ctl=new InputController(new EventTarget() as Window),events:CombatEvent[]=[];
 const tap=(code:string)=>{ctl.setKey(code,true);ctl.setKey(code,false);};
 const tick=()=>Math.round(sim.snapshot.time/dt);
 const hit=(id:string)=>events.find(e=>e.type==='hit'&&e.moveId===id);
 let triedE=false,triedJ=false;
 let offered:{stagger:number;pose:string}|undefined;
 try{
  if(mode==='no-hook'){tap('KeyE');triedE=true;}else tap('KeyC');
  for(let i=0;i<134;i++){
   const landed=hit('ember_hook'),released=events.find(e=>e.moveId==='ember_hook'&&e.phase==='release'&&e.type==='projectile');
   if(!triedE&&(landed&&tick()>=Math.round(landed.time/dt)+delay||mode==='off'&&released&&tick()>=35)){
    offered={stagger:guard.stagger,pose:guard.pose};tap('KeyE');triedE=true;
   }
   if(!triedJ&&events.some(e=>e.moveId==='sky_break'&&e.phase==='chase')){tap('KeyJ');triedJ=true;}
   sim.update(dt,ctl.sample());events.push(...sim.drainEvents());
  }
  return {hook:hit('ember_hook'),lift:hit('sky_break'),air:hit('air_1'),offered,
     chase:events.some(e=>e.moveId==='sky_break'&&e.phase==='chase'),
     hookPull:events.some(e=>e.moveId==='ember_hook'&&e.kind==='tether')};
 }finally{ctl.dispose();sim.dispose();}
}
describe('真牵下盾架后短时可看见也来得及接挑，未牵与回架仍按旧盾判',()=>{
 it.each([['rootguard',1],['rootguard',-1],['bellpilgrim',1],['bellpilgrim',-1]] as const)('%s/%d：钩中十二拍后看到退架，可 E→J，过期仍挡', (foe,dir)=>{
  const mid=run(foe,dir,12),late=run(foe,dir,24);
  expect(mid.hook?.data?.blocked).toBe(true);
  expect(mid.hookPull).toBe(true);
  expect(mid.offered).toMatchObject({pose:'hurt'});expect(mid.offered!.stagger).toBeGreaterThan(.14);
  expect(mid.lift?.data).toMatchObject({blocked:false,opening:false});expect(mid.chase).toBe(true);expect(mid.air?.amount).toBeGreaterThan(0);
  expect(late.lift?.data?.blocked).toBe(true);expect(late.chase).toBe(false);expect(late.air).toBeUndefined();
 });
 it('无钩、偏线与未改造的后章盾不凭空开架',()=>{
  const plain=run('rootguard',1,12,'no-hook'),off=run('rootguard',1,12,'off'),other=run('brineknight',1,12);
  expect(plain.lift?.data?.blocked).toBe(true);expect(plain.hookPull||plain.chase).toBe(false);
  expect(off.hook).toBeUndefined();expect(off.hookPull||off.chase).toBe(false);
  expect(other.hookPull).toBe(true);expect(other.lift?.data?.blocked).toBe(true);expect(other.chase).toBe(false);
 });
});
