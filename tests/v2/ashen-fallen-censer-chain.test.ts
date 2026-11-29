import {describe,expect,it} from 'vitest';
import {Campaign} from '../../src/domain/Campaign';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import type {CombatEvent} from '../../src/shared/types';
import earned from './fixtures/first-sword-bell-choir-standard.raw.json';

const censer='choir/mob1',shield='choir/mob2';
type Edge=readonly [number,string,0|1];
const TARGET_LINE:Edge[]=[
 [0,'KeyD',1],[0,'KeyS',1],[22,'KeyS',0],[106,'KeyW',1],[111,'KeyW',0],[133,'KeyJ',1],[147,'KeyD',0],
 [162,'KeyD',1],[162,'KeyW',1],[181,'KeyD',0],
];
const OFF_LINE:Edge[]=[
 [0,'KeyD',1],[0,'KeyS',1],[13,'KeyS',0],[132,'KeyJ',1],[151,'KeyD',0],[153,'KeyD',1],[154,'KeyD',0],[157,'KeyS',1],
 [159,'KeyJ',0],[159,'KeyS',0],[159,'KeyD',1],[159,'KeyW',1],[167,'KeyJ',1],[187,'KeyD',0],[208,'KeyA',1],
];
const SHORTEST:Edge[]=[
 [0,'KeyD',1],[0,'KeyS',1],[22,'KeyS',0],[106,'KeyW',1],[109,'KeyW',0],[132,'KeyJ',1],[147,'KeyD',0],
 [161,'KeyD',1],[161,'KeyW',1],[180,'KeyD',0],
];
const tape=(keys:Edge[])=>{
 const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
 const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,spawn:{x:176,y:445},
   difficulty:c.state.difficulty,seed:c.state.runCounter+17});sim.restore(c.checkpoint()!);
 const ctl=new InputController(new EventTarget() as Window),events:Array<CombatEvent&{tick:number}>=[],victim=sim.enemies.find(a=>a.uid===censer)!,
   guard=sim.enemies.find(a=>a.uid===shield)!;
 let open:{stagger:number;hp:number;poise:number;pending:unknown;front:number;prior:number;lane:number}|undefined;
 try{
  for(let tick=0;tick<=211;tick++){
   for(const [n,key,down]of keys)if(n===tick)ctl.setKey(key,!!down);
   sim.update(1/60,ctl.sample());
   for(const e of sim.drainEvents()){
    if(e.phase==='shield-open'&&e.kind==='fallen-censer')open={stagger:guard.stagger,hp:guard.hp,poise:guard.poise,pending:guard.action,
       front:(victim.x-guard.x)*e.dir!,prior:(victim.previous.x-guard.x)*e.dir!,lane:Math.abs(victim.y-guard.y)};
    events.push({...e,tick});
   }
  }
 }finally{ctl.dispose();sim.dispose();}
 const killed=events.find(e=>e.type==='kill'&&e.targetId===censer),wind=events.find(e=>e.actorId===shield&&e.moveId==='bellpilgrim-1'&&e.phase==='windup');
 const relay=events.filter(e=>e.targetId===shield&&e.phase==='shield-open'&&e.kind==='fallen-censer');
 const reply=events.filter(e=>e.type==='hit'&&e.tick>killed!.tick&&e.targetId===shield).map(e=>[e.tick,e.moveId,e.amount,e.data?.opening,e.data?.blocked]);
 const hurt=events.filter(e=>e.type==='hit'&&e.targetId==='player'&&e.moveId==='bellpilgrim-1');
 return{killed,wind,relay,open,reply,hurt};
};

describe('灰港唱席：贯步的实际倒炉撞正面，后续普攻才有续斩窗口',()=>{
 it.each([[TARGET_LINE,163,176,188],[SHORTEST,162,175,187]]as const)('两个真实前推脚位均可兑现短窗口', (recipe,kill,open,j4)=>{
  const q=tape(recipe);
  expect(q.killed).toMatchObject({tick:kill,moveId:'ground_3'});
  expect(q.wind?.tick).toBeLessThan(kill);expect(open).toBeGreaterThan(kill);
  expect(q.relay).toHaveLength(1);expect(q.relay[0]).toMatchObject({tick:open,duration:.52,actorId:censer,targetId:shield});
  expect(q.open).toMatchObject({stagger:.52,hp:157,pending:null});
  expect(q.open!.prior).toBeGreaterThan(45);expect(q.open!.front).toBeLessThanOrEqual(45);expect(q.open!.lane).toBeLessThanOrEqual(32);
  expect(q.reply[0]).toEqual([j4,'ground_4',53,true,false]);expect(q.reply[1].slice(1)).toEqual(['ground_5',59,true,false]);
  expect(q.hurt).toEqual([]);
 });
 it('同一实得存档从外线照样杀司祭，倒炉碰不到盾，后续仍是原真格挡与冲击',()=>{
  const q=tape(OFF_LINE);expect(q.killed).toMatchObject({tick:162,moveId:'ground_3'});
  expect(q.relay).toEqual([]);expect(q.reply[0]).toEqual([187,'ground_4',19,false,true]);
  expect(q.hurt.map(e=>[e.tick,e.amount])).toEqual([[211,18]]);
 });
});
