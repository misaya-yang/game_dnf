import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';
import sword from './fixtures/first-sword-bell-vestry-natural-cpu.raw.json';
import mage from './fixtures/vestry-first-mage-double-cut.raw.json';

const reap='bellsentinel-1',moth='moth-0';
type Edge=readonly [number,string,0|1];
const swordRead:Edge[]=[
 [0,'KeyD',1],[84,'KeyW',1],[85,'KeyD',0],[99,'KeyW',0],[446,'KeyS',1],[462,'KeyS',0],
 [462,'KeyJ',1],[462,'KeyD',1],[463,'KeyJ',0],[463,'KeyD',0],
];
const firstDive:Edge[]=[
 [0,'KeyD',1],[0,'KeyS',1],[26,'KeyS',0],[120,'KeyD',0],[120,'KeyA',1],[120,'KeyW',1],
 [129,'KeyW',0],[136,'KeyA',0],[145,'KeyW',1],[151,'KeyS',1],[152,'KeyW',0],[153,'KeyS',0],
 [159,'KeyJ',1],[159,'KeyA',1],[160,'KeyJ',0],[160,'KeyA',0],
];
const mageRead:Edge[]=[
 [0,'KeyD',1],[74,'KeyD',0],[84,'KeyW',1],[99,'KeyW',0],[423,'KeyS',1],[439,'KeyS',0],
 [439,'KeyJ',1],[439,'KeyD',1],[440,'KeyJ',0],[440,'KeyD',0],
];
function replay(hero:'sword'|'mage',first=false){
 // These are two normal first-entry records. Continue only through the
 // original input controller; phase and contact are never copied into actors.
 const fixture=hero==='sword'?sword:mage,keys=first?firstDive:hero==='sword'?swordRead:mageRead;
 const c=new Campaign(structuredClone(fixture) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
   difficulty:c.state.difficulty,seed:c.state.runCounter+17,spawn:{x:176,y:445}});
 sim.restore(c.checkpoint()!);
 const ctl=new InputController(new EventTarget() as Window),events:Array<CombatEvent&{tick:number}>=[];
 try{for(let tick=0;tick<=(first?190:hero==='sword'?492:465);tick++){
  for(const [n,key,down]of keys)if(n===tick)ctl.setKey(key,!!down);
  sim.update(1/60,ctl.sample());for(const e of sim.drainEvents())events.push({...e,tick});
 }}finally{ctl.dispose();sim.dispose();}
 return events;
}
describe('铅封衣室：首扑照旧，后续俯冲才为已锁定的真实第二挥留拍',()=>{
 it.each([
   ['sword',421,439,448,462,465,45,470],
   ['mage',398,416,425,439,444,34,444],
 ]as const)('同一首访 %s：读完两真刀、短回击得果，蛾仍随后俯冲',(hero,first,second,open,j,hit,amount,fly)=>{
  const e=replay(hero),reapEvents=e.filter(x=>x.moveId===reap&&x.tick>=first&&x.tick<=open);
  expect(reapEvents.filter(x=>x.type==='action'&&x.phase==='strike').map(x=>x.tick)).toEqual([first,second]);
  expect(reapEvents.filter(x=>x.type==='zone'&&x.phase==='pulse').map(x=>x.tick)).toEqual([first,second]);
  expect(reapEvents.find(x=>x.phase==='opening')).toMatchObject({tick:open,duration:.97});
  const move=hero==='sword'?'ground_1':'mage_spark';
  expect(e.find(x=>x.actorId==='player'&&x.moveId===move&&x.phase==='start'&&x.tick>=open)).toMatchObject({tick:j});
  expect(e.find(x=>x.targetId==='vestry/mob0'&&x.type==='hit'&&x.tick>=open)).toMatchObject({tick:hit,amount,data:{opening:true}});
  expect(e.filter(x=>x.type==='hit'&&x.targetId==='player'&&x.tick>=first&&x.tick<=fly+12)).toEqual([]);
  expect(e.find(x=>x.moveId===moth&&x.phase==='strike'&&x.tick>=second)).toMatchObject({tick:fly});
  expect(e.some(x=>x.moveId===moth&&x.phase==='windup'&&x.tick>=first&&x.tick<second)).toBe(true);
 });
 it('同一剑士真档的首次俯冲仍照原排程，贴线依旧吃原20',()=>{
  const e=replay('sword',true);
  expect(e.find(x=>x.moveId===moth&&x.phase==='windup')).toMatchObject({tick:108});
  expect(e.find(x=>x.moveId===moth&&x.phase==='strike')).toMatchObject({tick:151});
  expect(e.find(x=>x.moveId===moth&&x.targetId==='player'&&x.type==='hit')).toMatchObject({tick:161,amount:20});
 });
});
