import{describe,expect,it}from'vitest';
import{Campaign}from'../../src/domain/Campaign';
import{CombatSystem}from'../../src/game/combat/CombatSystem';
import{InputController}from'../../src/game/combat/bindings';
import type{CombatEvent}from'../../src/shared/types';
import earned from './fixtures/first-rootcourt-chief-thorn.raw.json';

type Edge=readonly [number,string,boolean];
const prefix:Edge[]=[
  [0,'KeyD',true],[153,'KeyJ',true],[160,'KeyD',false],
  [192,'KeyJ',false],[192,'KeyS',true],[224,'KeyS',false],[275,'KeyA',true],[275,'KeyW',true],
  [288,'KeyJ',true],[308,'KeyA',false],[338,'KeyW',false],
  [680,'KeyJ',false],[680,'KeyD',true],[680,'KeyW',true],[692,'KeyW',false],[723,'KeyD',false],
];
const crown='rootwarden-3',chief='chief/chief',tPick=762;
function play(arm:'in'|'out'|'late'|'early'|'hop'|'still'){
  // Same earned Lv2 first visit, same directional P1 read, same live ring.
  // Only ordinary 60Hz key sequences fork after the wardens' first P2 crown.
  const c=new Campaign(structuredClone(earned) as unknown as ConstructorParameters<typeof Campaign>[0],null);
  const sim=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width||1280,
    difficulty:c.state.difficulty,seed:c.state.runCounter+17});
  sim.restore(c.checkpoint()!);
  const ctl=new InputController(new EventTarget() as Window);
  const keys:Edge[]=[...prefix],events:Array<CombatEvent&{tick:number}>=[];
  if(arm==='hop')keys.push([tPick,'Space',true],[tPick+1,'Space',false]);
  else if(arm!=='still'){
    const d=arm==='out'?'KeyD':'KeyA',k=arm==='early'?736:arm==='late'?781:tPick;
    keys.push([k,d,true],[k,'KeyK',true],[k+1,d,false],[k+1,'KeyK',false]);
  }
  if(arm==='in')keys.push([779,'KeyD',true],[779,'KeyJ',true],[780,'KeyD',false],[805,'KeyJ',false]);
  const boss=sim.enemies[0];
  let beforeTake:number[]|undefined;
  try{for(let step=0;step<=805;step++){
    if(step===735)beforeTake=[sim.player.x,sim.player.y,boss.x,boss.y];
    for(const [t,k,down]of keys)if(step===t)ctl.setKey(k,down);
    sim.update(1/60,ctl.sample());
    for(const e of sim.drainEvents())events.push({...e,tick:step});
  }}finally{ctl.dispose();sim.dispose();}
  const damage=events.filter(e=>e.moveId===crown&&e.type==='hit'&&e.targetId==='player');
  const open=events.filter(e=>e.moveId===crown&&e.type==='action'&&e.phase==='opening');
  const evade=events.filter(e=>e.tick>tPick&&e.moveId==='dodge'&&e.phase==='evade'&&e.targetId===chief);
  const exploited=events.filter(e=>e.tick>tPick&&e.type==='hit'&&e.targetId===chief&&e.data?.opening);
  const prior=events.filter(e=>e.moveId==='rootwarden-2'&&e.type==='action'&&e.phase==='opening');
  return{beforeTake,damage,open,evade,exploited,prior,events};
}
describe('赫尔：向外脱离可避伤，向内穿过第二相棘环才能抢攻',()=>{
  it('一相仍可错开冲线，二相按真实前锋向内滚过才有0.7秒且拔斩兑现',()=>{
    const a=play('in'),b=play('out');
    expect(a.beforeTake).toEqual(b.beforeTake);
    expect(a.prior.map(e=>[e.tick,e.duration])).toEqual([[274,1.29]]);
    expect(a.events.some(e=>e.moveId===crown&&e.text?.includes('向内闪过可反击'))).toBe(true);
    expect(a.evade.map(e=>e.tick)).toEqual([765]);
    expect(a.damage).toEqual([]);expect(b.damage).toEqual([]);
    expect(a.open.map(e=>[e.tick,e.duration])).toEqual([[768,.70]]);expect(b.open).toEqual([]);
    expect(a.exploited.map(e=>[e.tick,e.moveId,e.amount])).toEqual([[783,'sword_draw',66],[793,'ground_1',33]]);
  });
  it('仅垂直跳仍安全而无窗；过早、过晚、站在环上保留原有伤害',()=>{
    const b=play('hop');expect(b.damage).toEqual([]);expect(b.open).toEqual([]);
    for(const key of ['early','late','still']as const){
      const a=play(key);expect(a.damage.map(e=>e.amount)).toEqual([26]);expect(a.open).toEqual([]);
    }
  });
});
